import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomInt } from "crypto";
import type { Server } from "socket.io";
import { PrismaService } from "../prisma/prisma.service";
import { ProgressionService } from "../progression/progression.service";
import { ENGINES } from "./engines";
import { actingSeats, type Outcome, type TurnEngine } from "./engines/types";
import { assertCanPlayOnline } from "../common/verified";

/**
 * Live multiplayer rooms. Authoritative game state lives in this process's memory
 * (rooms/matches are persisted to Postgres for history). This is deliberate for a
 * single free-tier instance; running several API instances would need a shared
 * store (e.g. Redis adapter) – see docs/ARCHITECTURE.md.
 */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RECONNECT_GRACE_MS = 30_000;
const IDLE_PLAYER_MS = 60_000;
const MAX_ROOMS = 2_000;

interface Player { userId: string; username: string; displayName: string; avatarUrl: string | null; seat: number; connected: boolean; rematch: boolean; lastSeen: number }
interface LiveMatch {
  id: string; state: unknown; moves: { seat: number; move: unknown; at: number }[]; outcome: Outcome; endReason: string | null; finished: boolean;
  startedAt: number;
  /** When the current turn is forfeited (epoch ms), if the engine has a turn timer. */
  deadline: number | null;
  turnTimer?: NodeJS.Timeout;
  /** Bumped on every (re)arm so a stale timer callback can tell it was superseded. */
  timerSeq: number;
}
interface LiveRoom {
  code: string; roomId: string; gameId: string; gameSlug: string; moduleKey: string; title: string; accentColor: string; thumbnailUrl: string | null;
  isPrivate: boolean; hostId: string; createdAt: number;
  players: Player[]; match: LiveMatch | null; graceTimers: Map<string, NodeJS.Timeout>;
  /** Set when this room hosts a tournament match: only `allowed` may sit, and the result is final once `decided`. */
  tournament?: { tournamentMatchId: string; allowed: string[]; decided: boolean };
}

/** Result of a finished match in a tournament room, handed to the tournaments module. */
export interface TournamentRoomResult { tournamentMatchId: string; matchId: string; winnerId: string | null; reason: string; playerIds: string[] }
/** Implemented by TournamentsService (registered at startup to avoid a circular module dependency). */
export interface TournamentRoomHook { onRoomMatchFinished(result: TournamentRoomResult): Promise<{ decided: boolean }> }

@Injectable()
export class RoomsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Rooms");
  private rooms = new Map<string, LiveRoom>();
  private queues = new Map<string, string[]>(); // gameSlug -> userIds waiting
  private server: Server | null = null;
  private sweep?: NodeJS.Timeout;
  private tournamentHook: TournamentRoomHook | null = null;
  private tournamentRoomsPending = new Map<string, Promise<string>>();

  constructor(private prisma: PrismaService, private progression: ProgressionService) {}

  attach(server: Server) { this.server = server; }
  setTournamentHook(hook: TournamentRoomHook) { this.tournamentHook = hook; }

  async onModuleInit() {
    // Any room left open by a previous process can't be resumed (state was in memory).
    await this.prisma.gameRoom.updateMany({ where: { status: { in: ["WAITING", "PLAYING"] } }, data: { status: "CLOSED" } });
    await this.prisma.multiplayerMatch.updateMany({ where: { status: "IN_PROGRESS" }, data: { status: "ABORTED", resultReason: "server_restart", endedAt: new Date() } });
    this.sweep = setInterval(() => void this.cleanup(), 15_000);
  }
  onModuleDestroy() { if (this.sweep) clearInterval(this.sweep); }

  private engine(room: LiveRoom): TurnEngine<unknown, unknown> {
    return ENGINES[room.moduleKey];
  }

  private async newCode() {
    for (let i = 0; i < 20; i++) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
      if (!this.rooms.has(code) && !(await this.prisma.gameRoom.findUnique({ where: { code } }))) return code;
    }
    throw new Error("Could not allocate room code");
  }

  async multiplayerGames() {
    const games = await this.prisma.game.findMany({
      where: { status: "ACTIVE", multiplayer: true, moduleKey: { in: Object.keys(ENGINES) } },
      orderBy: [{ featured: "desc" }, { playCount: "desc" }, { title: "asc" }],
      select: { slug: true, title: true, shortDescription: true, thumbnailUrl: true, accentColor: true, moduleKey: true },
    });
    return games.map((g) => ({
      ...g,
      seats: ENGINES[g.moduleKey].seats,
      turnTimeMs: ENGINES[g.moduleKey].turnTimeMs ?? null,
      liveMatches: [...this.rooms.values()].filter((r) => r.gameSlug === g.slug && r.match && !r.match.finished).length,
      openRooms: [...this.rooms.values()].filter((r) => r.gameSlug === g.slug && !r.isPrivate && !r.match && r.players.length < this.engine(r).seats).length,
      inQueue: this.queues.get(g.slug)?.length ?? 0,
    }));
  }

  publicRooms(gameSlug?: string) {
    return [...this.rooms.values()]
      .filter((r) => !r.isPrivate && !r.match && r.players.length < this.engine(r).seats && (!gameSlug || r.gameSlug === gameSlug))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((r) => ({ code: r.code, game: { slug: r.gameSlug, title: r.title }, host: r.players.find((p) => p.userId === r.hostId)?.displayName ?? "Player", players: r.players.length, seats: this.engine(r).seats, createdAt: new Date(r.createdAt) }));
  }

  stats() {
    const rooms = [...this.rooms.values()];
    return {
      openRooms: rooms.filter((r) => !r.isPrivate && !r.match && r.players.length < this.engine(r).seats).length,
      liveMatches: rooms.filter((r) => r.match && !r.match.finished).length,
    };
  }

  private async profile(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true, profile: { select: { displayName: true, avatarUrl: true } } } });
    return { username: u.username, displayName: u.profile?.displayName ?? u.username, avatarUrl: u.profile?.avatarUrl ?? null };
  }

  async createRoom(userId: string, gameSlug: string, isPrivate: boolean) {
    await assertCanPlayOnline(this.prisma, userId);
    if (this.rooms.size >= MAX_ROOMS) throw new BadRequestException("Multiplayer is at capacity right now. Please try again shortly.");
    const game = await this.prisma.game.findFirst({ where: { slug: gameSlug, status: "ACTIVE", multiplayer: true }, select: { id: true, slug: true, title: true, moduleKey: true, accentColor: true, thumbnailUrl: true } });
    if (!game || !ENGINES[game.moduleKey]) throw new NotFoundException("This game doesn't support online play");
    // One open room per host keeps the lobby clean.
    for (const r of this.rooms.values()) if (r.hostId === userId && !r.match && r.players.length <= 1) await this.closeRoom(r, "replaced");
    this.leaveQueues(userId);
    const code = await this.newCode();
    const row = await this.prisma.gameRoom.create({ data: { code, gameId: game.id, hostId: userId, isPrivate, maxPlayers: ENGINES[game.moduleKey].seats } });
    const room: LiveRoom = {
      code, roomId: row.id, gameId: game.id, gameSlug: game.slug, moduleKey: game.moduleKey, title: game.title, accentColor: game.accentColor, thumbnailUrl: game.thumbnailUrl, isPrivate, hostId: userId,
      createdAt: Date.now(), players: [], match: null, graceTimers: new Map(),
    };
    room.players.push({ userId, ...(await this.profile(userId)), seat: 0, connected: false, rematch: false, lastSeen: Date.now() });
    this.rooms.set(code, room);
    return { code };
  }

  roomSummary(code: string) {
    const r = this.rooms.get(code);
    if (!r) throw new NotFoundException("Room not found or closed");
    return { code: r.code, game: { slug: r.gameSlug, title: r.title }, players: r.players.length, seats: this.engine(r).seats, isPrivate: r.isPrivate };
  }

  /** Validates that `userId` may invite someone into this room: they're seated and a seat is free. */
  inviteTarget(code: string, userId: string) {
    const r = this.rooms.get(String(code).toUpperCase());
    if (!r) throw new NotFoundException("Room not found or closed");
    if (!r.players.some((p) => p.userId === userId)) throw new ForbiddenException("Join the room before inviting friends");
    if (r.tournament) throw new BadRequestException("Tournament rooms are reserved for the two drawn players");
    if (r.players.length >= this.engine(r).seats) throw new BadRequestException("This room is already full");
    return { code: r.code, title: r.title };
  }

  /** Public state broadcast to everyone in the room. */
  private snapshot(r: LiveRoom) {
    const e = this.engine(r);
    return {
      code: r.code, isPrivate: r.isPrivate, hostId: r.hostId, seats: e.seats,
      // A decided tournament match can't be replayed in this room; the client hides Rematch.
      tournamentDecided: !!r.tournament?.decided,
      game: { slug: r.gameSlug, title: r.title, moduleKey: r.moduleKey, accentColor: r.accentColor, thumbnailUrl: r.thumbnailUrl },
      players: r.players.map(({ lastSeen: _l, ...p }) => p),
      match: r.match && {
        id: r.match.id, view: e.view(r.match.state), currentSeat: r.match.finished ? null : e.currentSeat(r.match.state),
        actingSeats: r.match.finished ? [] : actingSeats(e, r.match.state),
        // Remaining time, not a timestamp: client clocks can't be trusted to match ours.
        turnRemainingMs: r.match.finished || !r.match.deadline ? null : Math.max(0, r.match.deadline - Date.now()),
        turnTimeMs: e.turnTimeMs ?? null, elapsedMs: Date.now() - r.match.startedAt,
        outcome: r.match.outcome, endReason: r.match.endReason, finished: r.match.finished, moveCount: r.match.moves.length,
      },
    };
  }

  private broadcast(r: LiveRoom) { this.server?.to(`room:${r.code}`).emit("room:state", this.snapshot(r)); }

  /** Called when a socket joins a room. Adds the user as a player if there's a free seat. */
  async join(code: string, userId: string, socketId: string) {
    const r = this.rooms.get(code);
    if (!r) throw new NotFoundException("Room not found or closed");
    let p = r.players.find((x) => x.userId === userId);
    if (!p) {
      await assertCanPlayOnline(this.prisma, userId);
      const seats = this.engine(r).seats;
      if (r.tournament && !r.tournament.allowed.includes(userId)) throw new ForbiddenException("This room is reserved for a tournament match");
      if (r.players.length >= seats) throw new ForbiddenException("This room is full");
      // Tournament pairings are drawn by the server; a block can't be used to dodge (or deny) a bracket match.
      const blocked = r.tournament ? null : await this.prisma.block.findFirst({ where: { OR: r.players.flatMap((o) => [{ blockerId: o.userId, blockedId: userId }, { blockerId: userId, blockedId: o.userId }]) } });
      if (blocked) throw new ForbiddenException("You can't join this room");
      const used = new Set(r.players.map((x) => x.seat));
      const seat = [...Array(seats).keys()].find((s) => !used.has(s))!;
      p = { userId, ...(await this.profile(userId)), seat, connected: true, rematch: false, lastSeen: Date.now() };
      r.players.push(p);
      this.leaveQueues(userId);
    }
    p.connected = true;
    p.lastSeen = Date.now();
    const t = r.graceTimers.get(userId);
    if (t) { clearTimeout(t); r.graceTimers.delete(userId); }
    this.server?.in(socketId).socketsJoin(`room:${code}`);
    await this.maybeStart(r);
    this.broadcast(r);
    return this.snapshot(r);
  }

  private async maybeStart(r: LiveRoom) {
    const e = this.engine(r);
    if (r.players.length !== e.seats || !r.players.every((p) => p.connected)) return;
    if (r.match && !r.match.finished) return;
    if (r.match?.finished && !r.players.every((p) => p.rematch)) return;
    if (r.tournament?.decided) return;
    if (r.match?.finished) {
      // Rematch: rotate seats so the first move alternates.
      r.players.forEach((p) => { p.seat = (p.seat + 1) % e.seats; p.rematch = false; });
    }
    const match = await this.prisma.multiplayerMatch.create({
      data: { roomId: r.roomId, gameId: r.gameId, participants: { create: r.players.map((p) => ({ userId: p.userId, seat: p.seat })) } },
    });
    r.match = { id: match.id, state: e.init(), moves: [], outcome: null, endReason: null, finished: false, startedAt: Date.now(), deadline: null, timerSeq: 0 };
    this.armTurnTimer(r);
    await this.prisma.gameRoom.update({ where: { id: r.roomId }, data: { status: "PLAYING" } });
    await this.prisma.game.update({ where: { id: r.gameId }, data: { playCount: { increment: r.players.length } } });
  }

  async move(code: string, userId: string, raw: unknown) {
    const r = this.rooms.get(code);
    if (!r?.match || r.match.finished) throw new BadRequestException("No active match");
    const p = r.players.find((x) => x.userId === userId);
    if (!p) throw new ForbiddenException("You are not in this match");
    const e = this.engine(r);
    const move = e.parseMove(raw);
    if (move === null) throw new BadRequestException("Invalid move");
    const res = e.apply(r.match.state, p.seat, move);
    if ("error" in res) throw new BadRequestException(res.error);
    const before = actingSeats(e, r.match.state).length;
    r.match.state = res.state;
    r.match.moves.push({ seat: p.seat, move, at: Date.now() });
    const outcome = e.outcome(r.match.state);
    if (outcome) await this.finish(r, outcome, outcome.reason);
    // A simultaneous-pick game keeps the same clock until every pick is in;
    // a new turn (or a new ball/kick) gets a fresh one.
    else if (actingSeats(e, r.match.state).length >= before) this.armTurnTimer(r);
    this.broadcast(r);
  }

  async resign(code: string, userId: string) {
    const r = this.rooms.get(code);
    if (!r?.match || r.match.finished) return;
    const p = r.players.find((x) => x.userId === userId);
    if (!p) return;
    const winner = r.players.find((x) => x.userId !== userId);
    await this.finish(r, { winnerSeat: winner?.seat ?? null, reason: "win" }, "resign");
    this.broadcast(r);
  }

  async rematch(code: string, userId: string) {
    const r = this.rooms.get(code);
    if (!r?.match?.finished) return;
    const p = r.players.find((x) => x.userId === userId);
    if (!p) return;
    if (r.tournament?.decided) throw new BadRequestException("This tournament match is decided – head back to the tournament page for your next match.");
    p.rematch = true;
    await this.maybeStart(r);
    this.broadcast(r);
  }

  /**
   * Starts the clock for the current turn. Whoever still owes a move when it
   * runs out loses the match ("timeout"); if every player is out of time
   * (simultaneous picks) it's a draw. Stops one idle player stalling a room.
   */
  private armTurnTimer(r: LiveRoom) {
    const m = r.match;
    if (!m) return;
    if (m.turnTimer) clearTimeout(m.turnTimer);
    const ms = this.engine(r).turnTimeMs;
    if (!ms || m.finished) { m.deadline = null; return; }
    m.deadline = Date.now() + ms;
    const seq = ++m.timerSeq;
    m.turnTimer = setTimeout(() => {
      if (r.match !== m || m.finished || m.timerSeq !== seq) return;
      const late = actingSeats(this.engine(r), m.state);
      const onTime = r.players.filter((p) => !late.includes(p.seat));
      const winnerSeat = onTime.length === 1 ? onTime[0].seat : null;
      void this.finish(r, { winnerSeat, reason: winnerSeat === null ? "draw" : "win" }, "timeout").then(() => this.broadcast(r));
    }, ms);
  }

  /** Persist the result exactly once. */
  private async finish(r: LiveRoom, outcome: NonNullable<Outcome>, reason: string) {
    const m = r.match!;
    if (m.finished) return;
    m.finished = true;
    if (m.turnTimer) clearTimeout(m.turnTimer);
    m.deadline = null;
    m.outcome = outcome;
    m.endReason = reason;
    const winner = outcome.winnerSeat === null ? null : r.players.find((p) => p.seat === outcome.winnerSeat) ?? null;
    try {
      await this.prisma.$transaction([
        this.prisma.multiplayerMatch.update({
          where: { id: m.id },
          data: { status: "COMPLETED", winnerId: winner?.userId ?? null, resultReason: reason, endedAt: new Date(), moves: m.moves as unknown as Prisma.InputJsonValue },
        }),
        ...r.players.map((p) => this.prisma.matchParticipant.update({
          where: { matchId_userId: { matchId: m.id, userId: p.userId } },
          data: { result: !winner ? "DRAW" : p.userId === winner.userId ? "WIN" : "LOSS" },
        })),
        this.prisma.gameRoom.update({ where: { id: r.roomId }, data: { status: "WAITING" } }),
      ]);
      for (const p of r.players) await this.progression.afterMatch(p.userId, !winner ? "DRAW" : p.userId === winner.userId ? "WIN" : "LOSS", m.id);
    } catch (e) {
      this.log.error(`Failed to persist match ${m.id}`, e as Error);
    }
    if (r.tournament && this.tournamentHook) {
      try {
        const res = await this.tournamentHook.onRoomMatchFinished({
          tournamentMatchId: r.tournament.tournamentMatchId, matchId: m.id, winnerId: winner?.userId ?? null, reason, playerIds: r.players.map((p) => p.userId),
        });
        if (res.decided) { r.tournament.decided = true; this.broadcast(r); }
      } catch (e) {
        this.log.error(`Tournament hook failed for match ${m.id}`, e as Error);
      }
    }
  }

  /** Socket disconnected. Starts a grace timer if a match is in progress. */
  disconnected(userId: string, stillConnectedRooms: Set<string>) {
    for (const r of this.rooms.values()) {
      const p = r.players.find((x) => x.userId === userId);
      if (!p || stillConnectedRooms.has(r.code)) continue;
      p.connected = false;
      p.lastSeen = Date.now();
      if (r.match && !r.match.finished && !r.graceTimers.has(userId)) {
        r.graceTimers.set(userId, setTimeout(() => {
          r.graceTimers.delete(userId);
          const still = r.players.find((x) => x.userId === userId);
          if (still && !still.connected && r.match && !r.match.finished) {
            const other = r.players.find((x) => x.userId !== userId);
            void this.finish(r, { winnerSeat: other?.seat ?? null, reason: "win" }, "disconnect").then(() => this.broadcast(r));
          }
        }, RECONNECT_GRACE_MS));
      }
      this.broadcast(r);
    }
    this.leaveQueues(userId);
  }

  async leave(code: string, userId: string, socketId: string) {
    const r = this.rooms.get(code);
    this.server?.in(socketId).socketsLeave(`room:${code}`);
    if (!r) return;
    if (r.match && !r.match.finished) await this.resign(code, userId);
    r.players = r.players.filter((p) => p.userId !== userId);
    if (!r.players.length) return this.closeRoom(r, "empty");
    if (r.hostId === userId) r.hostId = r.players[0].userId;
    r.players.forEach((p) => (p.rematch = false));
    if (r.match?.finished) r.match = null; // back to waiting for a new opponent
    this.broadcast(r);
  }

  private async closeRoom(r: LiveRoom, reason: string) {
    r.graceTimers.forEach((t) => clearTimeout(t));
    if (r.match?.turnTimer) clearTimeout(r.match.turnTimer);
    this.rooms.delete(r.code);
    this.server?.to(`room:${r.code}`).emit("room:closed", { code: r.code, reason });
    this.server?.in(`room:${r.code}`).socketsLeave(`room:${r.code}`);
    await this.prisma.gameRoom.update({ where: { id: r.roomId }, data: { status: "CLOSED" } }).catch(() => undefined);
  }

  private async cleanup() {
    const now = Date.now();
    for (const r of [...this.rooms.values()]) {
      if (r.match && !r.match.finished) continue;
      const before = r.players.length;
      r.players = r.players.filter((p) => p.connected || now - p.lastSeen < IDLE_PLAYER_MS);
      if (!r.players.length) await this.closeRoom(r, "idle");
      else if (r.players.length !== before) {
        if (!r.players.some((p) => p.userId === r.hostId)) r.hostId = r.players[0].userId;
        if (r.match?.finished) r.match = null;
        this.broadcast(r);
      }
    }
  }

  /* ---------------- tournament rooms ---------------- */

  /** Code of the live room for a tournament match, if one is open. */
  tournamentRoomCode(tournamentMatchId: string): string | null {
    for (const r of this.rooms.values()) if (r.tournament?.tournamentMatchId === tournamentMatchId) return r.code;
    return null;
  }

  /** Tournament match hosted by a room (for the room-page banner). */
  roomTournamentMatch(code: string): string | null {
    return this.rooms.get(code)?.tournament?.tournamentMatchId ?? null;
  }

  /**
   * Returns the private room for a tournament match, creating it if needed. Both players are
   * seated up front (playerA in seat 0) and nobody else can join. Concurrent calls share one room.
   */
  async openTournamentRoom(tournamentMatchId: string, gameId: string, playerAId: string, playerBId: string): Promise<string> {
    const existing = this.tournamentRoomCode(tournamentMatchId);
    if (existing) return existing;
    const pending = this.tournamentRoomsPending.get(tournamentMatchId);
    if (pending) return pending;
    const p = (async () => {
      if (this.rooms.size >= MAX_ROOMS) throw new BadRequestException("Multiplayer is at capacity right now. Please try again shortly.");
      const game = await this.prisma.game.findFirst({ where: { id: gameId, status: "ACTIVE", multiplayer: true }, select: { id: true, slug: true, title: true, moduleKey: true, accentColor: true, thumbnailUrl: true } });
      if (!game || !ENGINES[game.moduleKey]) throw new NotFoundException("This game doesn't support online play");
      const code = await this.newCode();
      const row = await this.prisma.gameRoom.create({ data: { code, gameId: game.id, hostId: playerAId, isPrivate: true, maxPlayers: ENGINES[game.moduleKey].seats } });
      const now = Date.now();
      const room: LiveRoom = {
        code, roomId: row.id, gameId: game.id, gameSlug: game.slug, moduleKey: game.moduleKey, title: game.title, accentColor: game.accentColor, thumbnailUrl: game.thumbnailUrl,
        isPrivate: true, hostId: playerAId, createdAt: now, players: [], match: null, graceTimers: new Map(),
        tournament: { tournamentMatchId, allowed: [playerAId, playerBId], decided: false },
      };
      room.players.push({ userId: playerAId, ...(await this.profile(playerAId)), seat: 0, connected: false, rematch: false, lastSeen: now });
      room.players.push({ userId: playerBId, ...(await this.profile(playerBId)), seat: 1, connected: false, rematch: false, lastSeen: now });
      this.rooms.set(code, room);
      return code;
    })();
    this.tournamentRoomsPending.set(tournamentMatchId, p);
    try { return await p; } finally { this.tournamentRoomsPending.delete(tournamentMatchId); }
  }

  /** Closes the rooms of the given tournament matches without a result (e.g. the tournament was cancelled). */
  async closeTournamentRooms(tournamentMatchIds: string[]) {
    const ids = new Set(tournamentMatchIds);
    for (const r of [...this.rooms.values()]) {
      if (!r.tournament || !ids.has(r.tournament.tournamentMatchId)) continue;
      if (r.match && !r.match.finished) {
        r.match.finished = true;
        if (r.match.turnTimer) clearTimeout(r.match.turnTimer);
        await this.prisma.multiplayerMatch.update({ where: { id: r.match.id }, data: { status: "ABORTED", resultReason: "tournament_cancelled", endedAt: new Date() } }).catch(() => undefined);
      }
      await this.closeRoom(r, "tournament_cancelled");
    }
  }

  /* ---------------- matchmaking ---------------- */

  leaveQueues(userId: string) {
    for (const [k, q] of this.queues) {
      const next = q.filter((u) => u !== userId);
      if (next.length) this.queues.set(k, next); else this.queues.delete(k);
    }
  }

  /** Returns a room code when matched, otherwise null (waiting). */
  async enqueue(userId: string, gameSlug: string): Promise<string | null> {
    await assertCanPlayOnline(this.prisma, userId);
    this.leaveQueues(userId);
    const q = this.queues.get(gameSlug) ?? [];
    let opponent: string | undefined;
    const skipped: string[] = [];
    while (q.length && !opponent) {
      const cand = q.shift()!;
      if (cand === userId) continue;
      const blocked = await this.prisma.block.findFirst({ where: { OR: [{ blockerId: cand, blockedId: userId }, { blockerId: userId, blockedId: cand }] } });
      // A player we can't be paired with keeps their place in the queue for someone else.
      if (blocked) skipped.push(cand); else opponent = cand;
    }
    q.unshift(...skipped);
    if (!opponent) {
      q.push(userId);
      this.queues.set(gameSlug, q);
      return null;
    }
    if (q.length) this.queues.set(gameSlug, q); else this.queues.delete(gameSlug);
    const { code } = await this.createRoom(opponent, gameSlug, true);
    const r = this.rooms.get(code)!;
    r.players.push({ userId, ...(await this.profile(userId)), seat: 1, connected: false, rematch: false, lastSeen: Date.now() });
    return code;
  }
}
