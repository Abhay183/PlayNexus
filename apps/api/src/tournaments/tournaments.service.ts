import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { Prisma, type TournamentFormat } from "@prisma/client";
import { randomBytes } from "crypto";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/types";
import { ENGINES } from "../multiplayer/engines";
import { RoomsService, type TournamentRoomHook, type TournamentRoomResult } from "../multiplayer/rooms.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ProgressionService } from "../progression/progression.service";
import {
  buildRoundRobin, buildSingleElimination, computeStandings, eliminationRank, placeWinner, RR_POINTS, roundLabel, secureShuffle,
} from "./bracket";
import { MAX_PLAYERS, SUPPORTED_FORMATS, type CreateTournamentDto, type SupportedFormat, type UpdateTournamentDto } from "./tournaments.dto";
import { assertCanPlayOnline } from "../common/verified";

/**
 * Tournaments.
 *
 * Fair play: results only ever come from the server-side multiplayer engine. A tournament match is
 * played in a private room that only its two drawn players can sit in (RoomsService.openTournamentRoom);
 * when that room's match ends, RoomsService calls `onRoomMatchFinished` and the bracket advances.
 * There is no endpoint that accepts a score.
 *
 * Results that count: engine wins, resignations, leaving mid-game (= resign), disconnect forfeits
 * (30 s grace) and turn timeouts – exactly what RoomsService records for any match.
 *
 * Draws: in single elimination a draw decides nothing – the tournament match stays READY and the
 * two players replay (the room's Rematch button, or a fresh room via "Play your match"), until there
 * is a winner. In round robin a draw is a result worth 1 point each.
 *
 * Formats: SINGLE_ELIMINATION and ROUND_ROBIN. DOUBLE_ELIMINATION is in the schema but deliberately
 * NOT implemented or offered; the DTOs reject it.
 *
 * No-show policy: none is automated. An admin can cancel a stalled tournament.
 *
 * Concurrency: every state change of a running tournament happens in a transaction that first takes
 * a row lock on the tournament (SELECT … FOR UPDATE), so two matches finishing at once (or a finish
 * racing a cancel) are applied one after the other against fresh data.
 */

const userSelect = { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } } } as const;
type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;
const pub = (u: UserRow | null | undefined) =>
  u ? { id: u.id, username: u.username, displayName: u.profile?.displayName ?? u.username, avatarUrl: u.profile?.avatarUrl ?? null } : null;

const gameSelect = { slug: true, title: true, thumbnailUrl: true, accentColor: true, moduleKey: true } as const;

interface Note { userId: string; title: string; body?: string; link: string }

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "tournament";

@Injectable()
export class TournamentsService implements OnModuleInit, TournamentRoomHook {
  private readonly log = new Logger("Tournaments");

  constructor(
    private prisma: PrismaService,
    private rooms: RoomsService,
    private notifications: NotificationsService,
    private progression: ProgressionService,
    private audit: AuditService,
  ) {}

  onModuleInit() { this.rooms.setTournamentHook(this); }

  private lock(tx: Prisma.TransactionClient, id: string) {
    return tx.$queryRaw`SELECT id FROM "Tournament" WHERE id = ${id} FOR UPDATE`;
  }

  private async notifyAll(notes: Note[]) {
    for (const n of notes) {
      try { await this.notifications.notify(n.userId, "TOURNAMENT", n.title, { body: n.body, link: n.link }); }
      catch (e) { this.log.error(`Notification to ${n.userId} failed`, e as Error); }
    }
  }

  /* ---------------- public ---------------- */

  async list() {
    const rows = await this.prisma.tournament.findMany({
      where: { status: { in: ["REGISTRATION", "IN_PROGRESS", "COMPLETED"] } },
      orderBy: [{ startsAt: "asc" }],
      take: 200,
      select: {
        id: true, slug: true, title: true, format: true, status: true, maxParticipants: true, startsAt: true, registrationClosesAt: true, endedAt: true,
        game: { select: gameSelect }, winner: { select: userSelect }, _count: { select: { participants: true } },
      },
    });
    return rows.map(({ _count, winner, game, ...t }) => ({
      ...t, game: { slug: game.slug, title: game.title, thumbnailUrl: game.thumbnailUrl, accentColor: game.accentColor },
      participantCount: _count.participants, winner: pub(winner), registrationOpen: this.registrationOpen(t, _count.participants),
    }));
  }

  private registrationOpen(t: { status: string; registrationClosesAt: Date | null; maxParticipants: number }, count: number) {
    return t.status === "REGISTRATION" && (!t.registrationClosesAt || t.registrationClosesAt > new Date()) && count < t.maxParticipants;
  }

  async detail(slug: string, viewerId?: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { slug },
      include: {
        game: { select: gameSelect },
        winner: { select: userSelect },
        participants: { include: { user: { select: userSelect } }, orderBy: [{ seed: "asc" }, { joinedAt: "asc" }] },
        matches: { orderBy: [{ bracket: "asc" }, { round: "asc" }, { position: "asc" }] },
      },
    });
    if (!t || t.status === "DRAFT") throw new NotFoundException("Tournament not found");
    const users = new Map(t.participants.map((p) => [p.userId, pub(p.user)!]));
    const rounds = t.matches.reduce((m, x) => Math.max(m, x.round), 0);
    const standings = t.format === "ROUND_ROBIN" && t.matches.length
      ? computeStandings(
        t.participants.map((p) => ({ userId: p.userId, seed: p.seed ?? 9999 })),
        t.matches.map((m) => ({ playerA: m.playerAId!, playerB: m.playerBId!, winner: m.winnerId, completed: m.status === "COMPLETED" })),
      ).map(({ userId, ...r }) => ({ ...r, user: users.get(userId) ?? null }))
      : null;
    const engine = ENGINES[t.game.moduleKey];
    return {
      id: t.id, slug: t.slug, title: t.title, description: t.description, rules: t.rules, format: t.format, status: t.status,
      maxParticipants: t.maxParticipants, registrationClosesAt: t.registrationClosesAt, startsAt: t.startsAt, endedAt: t.endedAt,
      game: { slug: t.game.slug, title: t.game.title, thumbnailUrl: t.game.thumbnailUrl, accentColor: t.game.accentColor, turnTimeMs: engine?.turnTimeMs ?? null },
      participantCount: t.participants.length,
      registrationOpen: this.registrationOpen(t, t.participants.length),
      winner: pub(t.winner),
      rounds,
      participants: t.participants.map((p) => ({ user: users.get(p.userId)!, seed: p.seed, eliminated: p.eliminated, finalRank: p.finalRank, points: p.points })),
      matches: t.matches.map((m) => ({
        id: m.id, bracket: m.bracket, round: m.round, position: m.position, status: m.status,
        label: t.format === "SINGLE_ELIMINATION" ? roundLabel(m.round, rounds) : `Round ${m.round}`,
        playerA: m.playerAId ? users.get(m.playerAId) ?? null : null,
        playerB: m.playerBId ? users.get(m.playerBId) ?? null : null,
        winnerId: m.winnerId, completedAt: m.completedAt,
        roomOpen: m.status === "READY" && t.status === "IN_PROGRESS" && !!this.rooms.tournamentRoomCode(m.id),
      })),
      standings,
      viewer: viewerId ? {
        registered: users.has(viewerId),
        readyMatchIds: t.status === "IN_PROGRESS" ? t.matches.filter((m) => m.status === "READY" && (m.playerAId === viewerId || m.playerBId === viewerId)).map((m) => m.id) : [],
      } : null,
    };
  }

  async register(slug: string, userId: string) {
    await assertCanPlayOnline(this.prisma, userId);
    const t = await this.prisma.tournament.findUnique({ where: { slug }, select: { id: true } });
    if (!t) throw new NotFoundException("Tournament not found");
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, t.id);
      const cur = await tx.tournament.findUniqueOrThrow({ where: { id: t.id }, include: { participants: { select: { userId: true } } } });
      if (cur.status !== "REGISTRATION") throw new BadRequestException("Registration isn't open for this tournament");
      if (cur.registrationClosesAt && cur.registrationClosesAt <= new Date()) throw new BadRequestException("Registration has closed");
      if (cur.participants.some((p) => p.userId === userId)) return;
      if (cur.participants.length >= cur.maxParticipants) throw new BadRequestException("This tournament is full");
      const others = cur.participants.map((p) => p.userId);
      if (others.length) {
        const blocked = await tx.block.findFirst({ where: { OR: [{ blockerId: userId, blockedId: { in: others } }, { blockerId: { in: others }, blockedId: userId }] } });
        if (blocked) throw new ForbiddenException("You can't join this tournament because of a block between you and a registered player");
      }
      await tx.tournamentParticipant.create({ data: { tournamentId: t.id, userId } });
    });
    return { registered: true };
  }

  async withdraw(slug: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { slug }, select: { id: true } });
    if (!t) throw new NotFoundException("Tournament not found");
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, t.id);
      const cur = await tx.tournament.findUniqueOrThrow({ where: { id: t.id }, select: { status: true } });
      if (cur.status !== "REGISTRATION") throw new BadRequestException("You can only withdraw while registration is open");
      await tx.tournamentParticipant.deleteMany({ where: { tournamentId: t.id, userId } });
    });
    return { registered: false };
  }

  /** Returns (creating if needed) the private room for one of the caller's READY matches. */
  async play(slug: string, matchId: string, userId: string) {
    const m = await this.prisma.tournamentMatch.findFirst({
      where: { id: matchId, tournament: { slug } },
      select: { id: true, status: true, playerAId: true, playerBId: true, tournament: { select: { status: true, gameId: true } } },
    });
    if (!m) throw new NotFoundException("Match not found");
    if (m.playerAId !== userId && m.playerBId !== userId) throw new ForbiddenException("This isn't your match");
    if (m.tournament.status !== "IN_PROGRESS") throw new BadRequestException("This tournament isn't running");
    if (m.status !== "READY" || !m.playerAId || !m.playerBId) throw new BadRequestException(m.status === "COMPLETED" ? "This match has already been decided" : "This match isn't ready yet");
    const code = await this.rooms.openTournamentRoom(m.id, m.tournament.gameId, m.playerAId, m.playerBId);
    return { code };
  }

  /** Banner info for a room page. Only the two players of the match get it. */
  async roomInfo(code: string, userId: string) {
    const tmId = this.rooms.roomTournamentMatch(code);
    if (!tmId) return null;
    const m = await this.prisma.tournamentMatch.findUnique({
      where: { id: tmId },
      select: { round: true, status: true, playerAId: true, playerBId: true, tournament: { select: { slug: true, title: true, format: true, _count: { select: { matches: { where: { bracket: "WINNERS", round: 1 } } } } } } },
    });
    if (!m || (m.playerAId !== userId && m.playerBId !== userId)) return null;
    const rounds = m.tournament.format === "SINGLE_ELIMINATION" ? Math.log2(m.tournament._count.matches * 2) : 0;
    return {
      slug: m.tournament.slug, title: m.tournament.title, format: m.tournament.format, status: m.status,
      label: m.tournament.format === "SINGLE_ELIMINATION" ? roundLabel(m.round, rounds) : `Round ${m.round}`,
    };
  }

  /* ---------------- results (called by RoomsService) ---------------- */

  async onRoomMatchFinished(r: TournamentRoomResult): Promise<{ decided: boolean }> {
    const ref = await this.prisma.tournamentMatch.findUnique({ where: { id: r.tournamentMatchId }, select: { tournamentId: true } });
    if (!ref) return { decided: true }; // tournament was deleted – nothing left to play for
    const notes: Note[] = [];
    let champion: string | null = null;
    const decided = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, ref.tournamentId);
      const t = await tx.tournament.findUniqueOrThrow({ where: { id: ref.tournamentId }, select: { id: true, slug: true, title: true, format: true, status: true } });
      const tm = await tx.tournamentMatch.findUniqueOrThrow({ where: { id: r.tournamentMatchId } });
      if (tm.status === "COMPLETED") return true;
      if (t.status !== "IN_PROGRESS" || tm.status !== "READY" || !tm.playerAId || !tm.playerBId) return false;
      const expected = [tm.playerAId, tm.playerBId].sort().join("|");
      if ([...r.playerIds].sort().join("|") !== expected) {
        this.log.warn(`Room players don't match tournament match ${tm.id}; result ignored`);
        return false;
      }
      if (r.winnerId && r.winnerId !== tm.playerAId && r.winnerId !== tm.playerBId) return false;
      if (r.winnerId === null && t.format !== "ROUND_ROBIN") return false; // elimination draw → replay

      const winnerIsA = r.winnerId === tm.playerAId;
      await tx.tournamentMatch.update({
        where: { id: tm.id },
        data: {
          status: "COMPLETED", winnerId: r.winnerId, matchId: r.matchId, completedAt: new Date(),
          scoreA: r.winnerId === null ? 0 : winnerIsA ? 1 : 0, scoreB: r.winnerId === null ? 0 : winnerIsA ? 0 : 1,
        },
      });

      if (t.format === "ROUND_ROBIN") {
        for (const uid of [tm.playerAId, tm.playerBId]) {
          const pts = r.winnerId === null ? RR_POINTS.draw : r.winnerId === uid ? RR_POINTS.win : RR_POINTS.loss;
          if (pts) await tx.tournamentParticipant.update({ where: { tournamentId_userId: { tournamentId: t.id, userId: uid } }, data: { points: { increment: pts } } });
        }
        const left = await tx.tournamentMatch.count({ where: { tournamentId: t.id, status: { notIn: ["COMPLETED", "BYE"] } } });
        if (left === 0) {
          const parts = await tx.tournamentParticipant.findMany({ where: { tournamentId: t.id }, select: { userId: true, seed: true } });
          const all = await tx.tournamentMatch.findMany({ where: { tournamentId: t.id }, select: { playerAId: true, playerBId: true, winnerId: true, status: true } });
          const table = computeStandings(parts.map((p) => ({ userId: p.userId, seed: p.seed ?? 9999 })),
            all.map((m) => ({ playerA: m.playerAId!, playerB: m.playerBId!, winner: m.winnerId, completed: m.status === "COMPLETED" })));
          for (const row of table) await tx.tournamentParticipant.update({ where: { tournamentId_userId: { tournamentId: t.id, userId: row.userId } }, data: { finalRank: row.rank } });
          champion = table[0].userId;
          await tx.tournament.update({ where: { id: t.id }, data: { status: "COMPLETED", winnerId: champion, endedAt: new Date() } });
          for (const p of parts) notes.push(p.userId === champion
            ? { userId: p.userId, title: `You won ${t.title}!`, body: "Champion – top of the round-robin table.", link: `/tournaments/${t.slug}` }
            : { userId: p.userId, title: `${t.title} is complete`, body: "See the final standings.", link: `/tournaments/${t.slug}` });
        }
        return true;
      }

      // Single elimination
      const winner = r.winnerId!;
      const loser = winner === tm.playerAId ? tm.playerBId : tm.playerAId;
      const rounds = (await tx.tournamentMatch.aggregate({ where: { tournamentId: t.id }, _max: { round: true } }))._max.round ?? tm.round;
      await tx.tournamentParticipant.update({ where: { tournamentId_userId: { tournamentId: t.id, userId: loser } }, data: { eliminated: true, finalRank: eliminationRank(tm.round, rounds) } });
      if (tm.nextMatchId && tm.nextSlot !== null) {
        const next = await tx.tournamentMatch.findUniqueOrThrow({ where: { id: tm.nextMatchId } });
        const placed = placeWinner({ playerA: next.playerAId, playerB: next.playerBId }, tm.nextSlot as 0 | 1, winner);
        await tx.tournamentMatch.update({ where: { id: next.id }, data: { playerAId: placed.playerA, playerBId: placed.playerB, status: placed.status } });
        if (placed.status === "READY") {
          const label = roundLabel(next.round, rounds);
          for (const uid of [placed.playerA!, placed.playerB!]) {
            notes.push({ userId: uid, title: `Your ${label.toLowerCase()} match in ${t.title} is ready`, body: "Both players are set – jump in when you're ready.", link: `/tournaments/${t.slug}/play/${next.id}` });
          }
        }
      } else {
        champion = winner;
        await tx.tournamentParticipant.update({ where: { tournamentId_userId: { tournamentId: t.id, userId: winner } }, data: { finalRank: 1 } });
        await tx.tournament.update({ where: { id: t.id }, data: { status: "COMPLETED", winnerId: winner, endedAt: new Date() } });
        const parts = await tx.tournamentParticipant.findMany({ where: { tournamentId: t.id }, select: { userId: true } });
        for (const p of parts) notes.push(p.userId === winner
          ? { userId: p.userId, title: `You won ${t.title}!`, body: "Champion – you won the final.", link: `/tournaments/${t.slug}` }
          : { userId: p.userId, title: `${t.title} is complete`, body: "See the final bracket.", link: `/tournaments/${t.slug}` });
      }
      return true;
    }, { timeout: 15_000 });

    await this.notifyAll(notes);
    if (champion) {
      try { await this.progression.unlock(champion, "TOURNAMENT_CHAMPION"); }
      catch (e) { this.log.error("Failed to award TOURNAMENT_CHAMPION", e as Error); }
    }
    return { decided };
  }

  /* ---------------- admin ---------------- */

  async adminList() {
    const rows = await this.prisma.tournament.findMany({
      orderBy: [{ createdAt: "desc" }], take: 300,
      include: { game: { select: { slug: true, title: true } }, winner: { select: userSelect }, _count: { select: { participants: true, matches: true } } },
    });
    return rows.map(({ _count, winner, createdById: _c, gameId: _g, winnerId: _w, ...t }) => ({ ...t, participantCount: _count.participants, matchCount: _count.matches, winner: pub(winner) }));
  }

  /** Games a tournament can use: active, multiplayer, with a two-seat server engine. */
  async eligibleGames() {
    const games = await this.prisma.game.findMany({ where: { status: "ACTIVE", multiplayer: true }, orderBy: { title: "asc" }, select: { id: true, slug: true, title: true, moduleKey: true } });
    return games.filter((g) => ENGINES[g.moduleKey]?.seats === 2).map(({ slug, title }) => ({ slug, title }));
  }

  private async gameId(slug: string) {
    const g = await this.prisma.game.findFirst({ where: { slug, status: "ACTIVE", multiplayer: true }, select: { id: true, moduleKey: true } });
    if (!g || ENGINES[g.moduleKey]?.seats !== 2) throw new BadRequestException("Pick a game with online head-to-head play");
    return g.id;
  }

  private checkDates(startsAt: Date, closes: Date | null) {
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException("Invalid start time");
    if (closes && Number.isNaN(closes.getTime())) throw new BadRequestException("Invalid registration close time");
    if (closes && closes > startsAt) throw new BadRequestException("Registration must close before the tournament starts");
  }

  private checkSize(format: TournamentFormat, max: number, current = 0) {
    if (!SUPPORTED_FORMATS.includes(format as SupportedFormat)) throw new BadRequestException("This format isn't supported");
    const cap = MAX_PLAYERS[format as SupportedFormat];
    if (max > cap) throw new BadRequestException(`${format === "ROUND_ROBIN" ? "Round robin" : "Single elimination"} supports at most ${cap} players`);
    if (max < current) throw new BadRequestException(`${current} players are already registered`);
  }

  async create(actor: AuthUser, dto: CreateTournamentDto, ip?: string) {
    const startsAt = new Date(dto.startsAt);
    const closes = dto.registrationClosesAt ? new Date(dto.registrationClosesAt) : null;
    this.checkDates(startsAt, closes);
    if (startsAt <= new Date()) throw new BadRequestException("The start time must be in the future");
    this.checkSize(dto.format, dto.maxParticipants);
    const gameId = await this.gameId(dto.gameSlug);
    const slug = `${slugify(dto.title)}-${randomBytes(3).toString("hex")}`;
    const t = await this.prisma.tournament.create({
      data: { slug, title: dto.title, description: dto.description, rules: dto.rules, gameId, format: dto.format, maxParticipants: dto.maxParticipants, startsAt, registrationClosesAt: closes, createdById: actor.id },
    });
    await this.audit.record(actor.id, "tournament.create", "Tournament", t.id, { title: t.title, format: t.format }, ip);
    return { id: t.id, slug: t.slug };
  }

  async update(actor: AuthUser, id: string, dto: UpdateTournamentDto, ip?: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const t = await tx.tournament.findUnique({ where: { id }, include: { _count: { select: { participants: true } } } });
      if (!t) throw new NotFoundException("Tournament not found");
      if (t.status !== "DRAFT" && t.status !== "REGISTRATION") throw new BadRequestException("Only draft or registration-stage tournaments can be edited");
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : t.startsAt;
      const closes = dto.registrationClosesAt === undefined ? t.registrationClosesAt : dto.registrationClosesAt ? new Date(dto.registrationClosesAt) : null;
      this.checkDates(startsAt, closes);
      const format = dto.format ?? t.format;
      this.checkSize(format, dto.maxParticipants ?? t.maxParticipants, t._count.participants);
      await tx.tournament.update({
        where: { id },
        data: {
          title: dto.title, description: dto.description, rules: dto.rules, format, maxParticipants: dto.maxParticipants,
          startsAt, registrationClosesAt: closes, ...(dto.gameSlug ? { gameId: await this.gameId(dto.gameSlug) } : {}),
        },
      });
    });
    await this.audit.record(actor.id, "tournament.update", "Tournament", id, dto as unknown as Prisma.InputJsonValue, ip);
    return { ok: true };
  }

  async openRegistration(actor: AuthUser, id: string, ip?: string) {
    const res = await this.prisma.tournament.updateMany({ where: { id, status: "DRAFT" }, data: { status: "REGISTRATION" } });
    if (!res.count) throw new ConflictException("Only draft tournaments can open registration");
    await this.audit.record(actor.id, "tournament.open_registration", "Tournament", id, undefined, ip);
    return { ok: true };
  }

  async start(actor: AuthUser, id: string, ip?: string) {
    const notes: Note[] = [];
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const t = await tx.tournament.findUnique({ where: { id }, include: { participants: { select: { userId: true } } } });
      if (!t) throw new NotFoundException("Tournament not found");
      if (t.status !== "REGISTRATION") throw new ConflictException("Only tournaments in registration can be started");
      if (t.participants.length < 2) throw new BadRequestException("At least 2 registered players are needed to start");
      if (!SUPPORTED_FORMATS.includes(t.format as SupportedFormat)) throw new BadRequestException("This format isn't supported");

      const order = secureShuffle(t.participants.map((p) => p.userId));
      for (const [i, userId] of order.entries()) await tx.tournamentParticipant.update({ where: { tournamentId_userId: { tournamentId: id, userId } }, data: { seed: i + 1 } });

      const now = new Date();
      const ready = new Map<string, string[]>(); // userId -> ready match ids
      if (t.format === "SINGLE_ELIMINATION") {
        const plan = buildSingleElimination(order);
        const ids = new Map<string, string>();
        // Create from the final backwards so each match can point at its (already created) next match.
        for (const m of [...plan].sort((a, b) => b.round - a.round || a.position - b.position)) {
          const row = await tx.tournamentMatch.create({
            data: {
              tournamentId: id, bracket: "WINNERS", round: m.round, position: m.position, playerAId: m.playerA, playerBId: m.playerB,
              status: m.status, winnerId: m.winner, completedAt: m.status === "BYE" ? now : null,
              nextMatchId: m.next ? ids.get(`${m.next.round}:${m.next.position}`)! : null, nextSlot: m.next?.slot ?? null,
            },
          });
          ids.set(`${m.round}:${m.position}`, row.id);
          if (m.status === "READY") for (const u of [m.playerA!, m.playerB!]) ready.set(u, [...(ready.get(u) ?? []), row.id]);
        }
      } else {
        const plan = buildRoundRobin(order);
        for (const m of plan) {
          const row = await tx.tournamentMatch.create({ data: { tournamentId: id, bracket: "ROUND_ROBIN", round: m.round, position: m.position, playerAId: m.playerA, playerBId: m.playerB, status: "READY" } });
          for (const u of [m.playerA!, m.playerB!]) ready.set(u, [...(ready.get(u) ?? []), row.id]);
        }
      }
      await tx.tournament.update({ where: { id }, data: { status: "IN_PROGRESS" } });
      for (const userId of order) {
        const mine = ready.get(userId) ?? [];
        notes.push({
          userId,
          title: `${t.title} has started`,
          body: t.format === "ROUND_ROBIN" ? `You have ${mine.length} ${mine.length === 1 ? "match" : "matches"} to play.`
            : mine.length ? "Your first match is ready – jump in when you're ready." : "You drew a bye into the next round. We'll notify you when your match is ready.",
          link: mine.length === 1 ? `/tournaments/${t.slug}/play/${mine[0]}` : `/tournaments/${t.slug}`,
        });
      }
    }, { timeout: 30_000 });
    await this.audit.record(actor.id, "tournament.start", "Tournament", id, undefined, ip);
    await this.notifyAll(notes);
    return { ok: true };
  }

  async cancel(actor: AuthUser, id: string, ip?: string) {
    const notes: Note[] = [];
    let matchIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const t = await tx.tournament.findUnique({ where: { id }, include: { participants: { select: { userId: true } }, matches: { select: { id: true } } } });
      if (!t) throw new NotFoundException("Tournament not found");
      if (t.status === "COMPLETED" || t.status === "CANCELLED") throw new ConflictException("This tournament has already ended");
      await tx.tournament.update({ where: { id }, data: { status: "CANCELLED", endedAt: new Date() } });
      matchIds = t.matches.map((m) => m.id);
      if (t.status !== "DRAFT") for (const p of t.participants) notes.push({ userId: p.userId, title: `${t.title} was cancelled`, body: "The organisers cancelled this tournament.", link: `/tournaments/${t.slug}` });
    });
    await this.rooms.closeTournamentRooms(matchIds);
    await this.audit.record(actor.id, "tournament.cancel", "Tournament", id, undefined, ip);
    await this.notifyAll(notes);
    return { ok: true };
  }

  async remove(actor: AuthUser, id: string, ip?: string) {
    const res = await this.prisma.tournament.deleteMany({ where: { id, status: { in: ["DRAFT", "CANCELLED"] } } });
    if (!res.count) throw new ConflictException("Only draft or cancelled tournaments can be deleted");
    await this.audit.record(actor.id, "tournament.delete", "Tournament", id, undefined, ip);
    return { ok: true };
  }
}
