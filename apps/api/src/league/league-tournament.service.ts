import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import {
  buildCompetition, competitionBracket, competitionMatchCount, competitionTable, computeAwards, DEFAULT_POINTS_RULE, ENGINE_VERSION, groupTables, initialCompetitionFixtures,
  isConditions, leaders, sanitizeCompetitionName, validateCompetitionOptions, validatePointsRule,
  type CompetitionStructure, type Conditions, type PlayerSeasonStats, type PointsRule,
} from "./engine";
import type { CreateTournamentDto } from "./league.dto";
import { LeagueDatasetService } from "./league-dataset.service";
import { flushSeasonWrites, forgetSeasonMatches, key, LeagueService, LIGHT, MAX_ACTIVE_TOURNAMENTS } from "./league.service";

const json = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * Custom tournaments: user-created competitions over a subset of the published dataset's teams.
 * Stored as LeagueSeason rows with kind = TOURNAMENT (+ name, format, structure) so matches, the match centre,
 * anti-abuse, stats, XP and replay all reuse the season code paths; the format logic is in engine/competition.ts.
 */
@Injectable()
export class LeagueTournamentService {
  constructor(private prisma: PrismaService, private league: LeagueService, private datasets: LeagueDatasetService) {}

  async list(userId: string) {
    const rows = await this.prisma.leagueSeason.findMany({
      where: { userId, kind: "TOURNAMENT" }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, name: true, format: true, structure: true, teamId: true, datasetId: true, overs: true, difficulty: true, status: true, championTeamId: true, createdAt: true, completedAt: true, _count: { select: { matches: true } } },
    });
    const ids = rows.map((s) => s.id);
    const done = ids.length ? await this.prisma.leagueMatch.groupBy({ by: ["seasonId"], where: { seasonId: { in: ids }, status: "COMPLETED" }, _count: { _all: true } }) : [];
    const doneMap = new Map(done.map((d) => [d.seasonId, d._count._all]));
    return rows.map(({ _count, structure, ...s }) => {
      const st = structure as unknown as CompetitionStructure;
      return {
        ...s, teams: st.seeds.length, rounds: st.rounds, finish: st.finish, matchesCompleted: doneMap.get(s.id) ?? 0,
        // Knockout rounds are created as they unlock, so the total is the format's full match count.
        matchesTotal: competitionMatchCount(st.format, st.seeds.length, st.rounds, st.finish).total, matchesScheduled: _count.matches,
      };
    });
  }

  async create(userId: string, dto: CreateTournamentDto) {
    const n = sanitizeCompetitionName(dto.name);
    if ("error" in n) throw new BadRequestException(n.error);
    const active = await this.prisma.leagueSeason.count({ where: { userId, kind: "TOURNAMENT", status: "ACTIVE" } });
    if (active >= MAX_ACTIVE_TOURNAMENTS) throw new ConflictException(`You can have at most ${MAX_ACTIVE_TOURNAMENTS} tournaments in progress – finish, abandon or delete one first`);
    const ds = await this.datasets.published();
    const options = { format: dto.format, teamIds: dto.teamIds, seeding: dto.seeding, rounds: dto.rounds ?? 1, finish: dto.finish ?? "NONE" } as const;
    const bad = validateCompetitionOptions(options, ds.data.teams.map((t) => t.id));
    if (bad) throw new BadRequestException(bad);
    if (!dto.teamIds.includes(dto.teamId)) throw new BadRequestException("Your team must be one of the tournament teams");
    const pointsRule: PointsRule = dto.pointsRule ? { win: dto.pointsRule.win, tie: dto.pointsRule.tie, noResult: dto.pointsRule.noResult ?? DEFAULT_POINTS_RULE.noResult, loss: dto.pointsRule.loss } : { ...DEFAULT_POINTS_RULE };
    const badRule = validatePointsRule(pointsRule);
    if (badRule) throw new BadRequestException(badRule);
    const conditionsMode = dto.conditionsMode ?? "RANDOM";
    let conditions: Conditions | null = null;
    if (conditionsMode === "FIXED") {
      const c = dto.conditions ? { pitch: dto.conditions.pitch, weather: dto.conditions.weather, night: dto.conditions.night } : null;
      if (!isConditions(c)) throw new BadRequestException("Choose the pitch and weather for fixed conditions");
      conditions = c;
    } else if (dto.conditions) throw new BadRequestException("Conditions are only set when the mode is FIXED");
    const seed = randomBytes(16).toString("hex");
    const roster = await this.datasets.roster(ds.id);
    const structure = buildCompetition(options, roster, seed);
    const fixtures = initialCompetitionFixtures(structure, seed);
    const t = await this.prisma.leagueSeason.create({
      data: {
        userId, kind: "TOURNAMENT", name: n.name, format: dto.format, structure: json(structure), teamId: dto.teamId, datasetId: ds.id, overs: dto.overs,
        length: structure.rounds === 2 ? "FULL" : "QUICK", difficulty: dto.difficulty, seed, engineVersion: ENGINE_VERSION,
        pointsRule: json(pointsRule), tieRule: dto.tieRule ?? "SUPER_OVER", conditionsMode, ...(conditions ? { conditions: json(conditions) } : {}),
        matches: {
          create: fixtures.map((f) => ({
            stage: f.stage, matchday: f.matchday, homeTeamId: f.home, awayTeamId: f.away, group: f.group ?? null, round: f.round ?? null, slot: f.slot ?? null,
            isUserMatch: f.home === dto.teamId || f.away === dto.teamId,
          })),
        },
      },
    });
    return this.get(userId, t.id);
  }

  async get(userId: string, id: string) {
    // One round trip: the tournament (ownership check) and its fixtures in parallel; the fixtures are discarded on a 404.
    const [t, matches] = await Promise.all([this.league.ownSeason(userId, id, "TOURNAMENT"), this.prisma.leagueMatch.findMany({ where: { seasonId: id }, select: LIGHT })]);
    const st = t.structure as unknown as CompetitionStructure;
    matches.sort((a, b) => key(a) - key(b) || (a.slot ?? 0) - (b.slot ?? 0) || a.id.localeCompare(b.id));
    const ds = await this.datasets.byId(t.datasetId);
    const rule = LeagueService.pointsRule(t);
    const played = LeagueService.played(matches);
    const stats = (t.stats as unknown as PlayerSeasonStats[] | null) ?? [];
    const l = leaders(stats);
    const top = (arr: PlayerSeasonStats[]) => arr.slice(0, 5);
    const next = matches.find((m) => m.isUserMatch && m.status !== "COMPLETED") ?? null;
    const pendingAi = matches.filter((m) => !m.isUserMatch && m.status === "SCHEDULED" && (!next || key(m) <= key(next))).length;
    const nextAction = t.status !== "ACTIVE" ? "DONE" : next && pendingAi === 0 ? "PLAY" : "ADVANCE";
    const league = matches.filter((m) => m.stage === "LEAGUE");
    const leagueComplete = league.length > 0 && league.every((m) => m.status === "COMPLETED");
    const fx = (m: (typeof matches)[number]) => this.league.fixtureSummary(m, st);
    const byStage = (s: string) => { const m = matches.find((x) => x.stage === s); return m ? fx(m) : null; };
    const table = st.format === "ROUND_ROBIN" ? competitionTable(st, played, rule) : null;
    return {
      tournament: { ...this.league.seasonSummary(t), kind: "TOURNAMENT" as const, name: t.name ?? "Tournament", format: st.format, structure: st },
      dataset: LeagueDatasetService.ref(ds),
      fixtures: matches.map(fx),
      table,
      groups: st.format === "GROUPS" ? groupTables(st, played, rule) : [],
      bracket: competitionBracket(st, played, rule),
      playoffs: st.format === "ROUND_ROBIN" && st.finish !== "NONE"
        ? { leagueComplete, qualified: leagueComplete && table ? table.slice(0, st.finish === "PLAYOFFS" ? 4 : 2).map((r) => r.teamId) : [], q1: byStage("Q1"), elim: byStage("ELIM"), q2: byStage("Q2"), final: byStage("FINAL") }
        : null,
      leaders: { runs: top(l.runs), wickets: top(l.wickets), mvp: top(l.mvp), sixes: top(l.sixes) },
      nextMatch: next ? { ...fx(next), pendingAiBefore: pendingAi } : null,
      nextAction,
      progress: { completed: matches.filter((m) => m.status === "COMPLETED").length, scheduled: matches.length, total: competitionMatchCount(st.format, st.seeds.length, st.rounds, st.finish).total },
    };
  }

  async stats(userId: string, id: string) {
    const t = await this.league.ownSeason(userId, id, "TOURNAMENT");
    const stats = (t.stats as unknown as PlayerSeasonStats[] | null) ?? [];
    const roster = await this.datasets.roster(t.datasetId);
    return { players: stats, awards: t.awards ?? (stats.length ? computeAwards(stats, roster) : null), provisional: t.status !== "COMPLETED" };
  }

  async advance(userId: string, id: string) {
    const t = await this.league.ownSeason(userId, id, "TOURNAMENT");
    if (t.status !== "ACTIVE") throw new ConflictException("This tournament is not in progress");
    const simulated = await this.league.withLock(id, () => this.league.advanceInternal(t));
    return { simulated, ...(await this.get(userId, id)) };
  }

  async abandon(userId: string, id: string) {
    const t = await this.league.ownSeason(userId, id, "TOURNAMENT");
    if (t.status !== "ACTIVE") throw new ConflictException("Only a tournament in progress can be abandoned");
    await flushSeasonWrites(id);
    await this.prisma.leagueSeason.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "ABANDONED", completedAt: new Date() } });
    forgetSeasonMatches(id);
    return { ok: true };
  }

  /** Deletes the user's own tournament and its matches (any status). XP already earned stays. */
  async remove(userId: string, id: string) {
    await this.league.ownSeason(userId, id, "TOURNAMENT");
    await flushSeasonWrites(id);
    await this.league.withLock(id, () => this.prisma.leagueSeason.deleteMany({ where: { id, userId, kind: "TOURNAMENT" } }));
    return { ok: true };
  }
}
