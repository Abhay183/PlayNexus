import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, type LeagueMatch, type LeagueSeason, type LeagueStage } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { ProgressionService } from "../progression/progression.service";
import {
  aggregateStats, AI_AGGRESSION_DELTA, AI_RATING_DELTA, applyAction, buildScorecard, computeAwards, computeTable, conditionsFor, createMatch, DEFAULT_POINTS_RULE,
  DIFFICULTIES, DIFFICULTY_TUNING, ENGINE_VERSION, FIELD_PRESETS, finalFixture, generateFixtures, isConditions, leaders, MAX_OVERS, MAX_OVERSEAS, MAX_SUPER_OVERS,
  maxOutfielders, maxOversPerBowler, MIN_BOWLING_OPTIONS, MIN_OVERS, OVERS_PRESETS, parseBatInput, PITCHES, PRESET_OUT, validatePointsRule, WEATHERS, type Conditions,
  type PointsRule, parseBowlInput, phaseOf, playoffStart, qualifier2, redactState, simulateMatch, subRoster, SUPPORTED_ENGINE_VERSIONS, TIMING_CLAMP_MS,
  userBallCount, leagueGamesPerTeam, competitionFinish, competitionStageLabel, COMPETITION_LIMITS, progressCompetition, type CompetitionStructure, type PlayedFixture, type BallEvent, type Difficulty, type Fixture, type MatchAction, type MatchConfig, type MatchResult, type MatchState, type Overs,
  type PlayerSeasonStats, type Roster, type Scorecard, type SeasonLength, type TableRow,
} from "./engine";
import type { CreateSeasonDto } from "./league.dto";
import { LeagueDatasetService } from "./league-dataset.service";
import { StaleMatchException } from "./stale-match";

/** Max ACTIVE seasons per user. */
export const MAX_ACTIVE_SEASONS = 3;
/** Max ACTIVE custom tournaments per user (separate from the active seasons). */
export const MAX_ACTIVE_TOURNAMENTS = 5;
/**
 * Anti-abuse: minimum real time between user-input balls (bat/bowl). An /over submission of k balls
 * must arrive at least k × this after the previous ball. Timing values themselves are client-measured.
 */
export const MIN_BALL_INTERVAL_MS = 1200;
/** XP: per completed user match (only if the user played ≥ MIN_BALLS_FOR_XP balls themselves). */
export const XP_MATCH = 15;
export const XP_MATCH_WIN_BONUS = 10;
export const XP_TITLE = 100;
export const MIN_BALLS_FOR_XP = 6;
/**
 * Custom tournament title XP: 4 per team in the tournament (12–48 – less than a season title's 100), only when the user
 * played ≥ MIN_BALLS_FOR_XP balls themselves in the deciding match (the final, or their last match when a round robin
 * has no final). Match XP is the same as in seasons. Once per tournament (refKey = tournament id).
 */
export const XP_TOURNAMENT_TITLE_PER_TEAM = 4;

export const CONDITIONS_MODES = ["RANDOM", "FIXED"] as const;
export const TIE_RULES = ["SUPER_OVER", "SHARED"] as const;

const STAGE_ORDER: Record<LeagueStage, number> = { LEAGUE: 0, Q1: 1, ELIM: 1, KO: 1, Q2: 2, FINAL: 3 };
/** Play order: matchday, then stage (playoff rounds share a matchday number with nothing else). Exported for the tournament service. */
export const key = (m: { stage: LeagueStage; matchday: number }) => m.matchday * 10 + STAGE_ORDER[m.stage];
const json = (v: unknown) => v as Prisma.InputJsonValue;

export type LightMatch = Pick<LeagueMatch, "id" | "stage" | "matchday" | "homeTeamId" | "awayTeamId" | "isUserMatch" | "status" | "result" | "completedAt" | "group" | "round" | "slot">;
export const LIGHT = { id: true, stage: true, matchday: true, homeTeamId: true, awayTeamId: true, isUserMatch: true, status: true, result: true, completedAt: true, group: true, round: true, slot: true } as const;

/** A season row is either a full-league SEASON or a custom TOURNAMENT (see LeagueTournamentService). */
export type SeasonKind = "SEASON" | "TOURNAMENT";

export interface Records {
  highestTotal: { teamId: string; runs: number; wickets: number; overs: string; vs: string; matchId: string } | null;
  bestBatting: { playerId: string; name: string; teamId: string; runs: number; balls: number; notOut: boolean; matchId: string } | null;
  bestBowling: { playerId: string; name: string; teamId: string; wickets: number; runs: number; matchId: string } | null;
  mostSixes: { playerId: string; name: string; teamId: string; sixes: number } | null;
}

/** Idempotency metadata of a match action (see ActMetaDto). */
export interface ActMeta { seq?: number; key?: string }
/** LeagueMatch.lastAction: the last applied action's response, kept for idempotent retries. */
interface StoredAction { key: string; seq: number; events: BallEvent[]; ballsPlayed: number }

@Injectable()
export class LeagueService {
  private readonly log = new Logger("League");
  /** Per-season in-process lock so concurrent advance/complete calls don't double-simulate (single API instance). */
  private locks = new Map<string, Promise<unknown>>();

  constructor(private prisma: PrismaService, private progression: ProgressionService, private datasets: LeagueDatasetService) {}

  /** Per-season lock (also used by LeagueTournamentService). */
  async withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    this.locks.set(id, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(id) === run) this.locks.delete(id);
    }
  }

  /* ------------------------------ meta ------------------------------ */

  /** Public: rules + the currently PUBLISHED dataset (league / award names, teams, squads) – used by the hub, wizard and exhibition. */
  async meta() {
    const ds = await this.datasets.published();
    return {
      engineVersion: ENGINE_VERSION,
      dataset: { id: ds.id, name: ds.name, version: ds.version, publishedAt: ds.publishedAt, data: ds.data },
      teams: ds.data.teams,
      players: ds.data.players,
      rules: {
        leagueGamesPerTeam: { QUICK: leagueGamesPerTeam(ds.data.teams.length, "QUICK"), FULL: leagueGamesPerTeam(ds.data.teams.length, "FULL") },
        overs: OVERS_PRESETS, minOvers: MIN_OVERS, maxOvers: MAX_OVERS,
        maxOversPerBowler: Object.fromEntries(OVERS_PRESETS.map((o) => [o, maxOversPerBowler(o)])),
        phases: Object.fromEntries(OVERS_PRESETS.map((o) => [o, Array.from({ length: o }, (_, i) => phaseOf(i, o))])),
        fieldRestrictions: Object.fromEntries(OVERS_PRESETS.map((o) => [o, Array.from({ length: o }, (_, i) => maxOutfielders(i, o))])),
        fieldPresets: Object.fromEntries(FIELD_PRESETS.map((p) => [p, { out: PRESET_OUT[p] }])),
        conditions: { pitches: PITCHES, weathers: WEATHERS, modes: CONDITIONS_MODES },
        maxOverseas: MAX_OVERSEAS, minBowlingOptions: MIN_BOWLING_OPTIONS, maxSuperOvers: MAX_SUPER_OVERS,
        pointsRule: DEFAULT_POINTS_RULE, tieRules: TIE_RULES, timingClampMs: TIMING_CLAMP_MS,
        difficulty: Object.fromEntries(DIFFICULTIES.map((d) => [d, { ...DIFFICULTY_TUNING[d], aiRatingDelta: AI_RATING_DELTA[d], aiAggression: AI_AGGRESSION_DELTA[d] }])),
        maxActiveSeasons: MAX_ACTIVE_SEASONS, minBallIntervalMs: MIN_BALL_INTERVAL_MS,
        tournaments: { maxActive: MAX_ACTIVE_TOURNAMENTS, limits: COMPETITION_LIMITS, xpTitlePerTeam: XP_TOURNAMENT_TITLE_PER_TEAM },
        xp: { match: XP_MATCH, winBonus: XP_MATCH_WIN_BONUS, title: XP_TITLE, minBallsForXp: MIN_BALLS_FOR_XP },
      },
    };
  }

  /* ------------------------------ seasons ------------------------------ */

  async listSeasons(userId: string) {
    const seasons = await this.prisma.leagueSeason.findMany({
      where: { userId, kind: "SEASON" }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, teamId: true, datasetId: true, overs: true, length: true, difficulty: true, status: true, championTeamId: true, createdAt: true, completedAt: true, _count: { select: { matches: true } } },
    });
    const ids = seasons.map((s) => s.id);
    const done = ids.length ? await this.prisma.leagueMatch.groupBy({ by: ["seasonId"], where: { seasonId: { in: ids }, status: "COMPLETED" }, _count: { _all: true } }) : [];
    const doneMap = new Map(done.map((d) => [d.seasonId, d._count._all]));
    return seasons.map(({ _count, ...s }) => ({ ...s, matchesTotal: _count.matches, matchesCompleted: doneMap.get(s.id) ?? 0 }));
  }

  async createSeason(userId: string, dto: CreateSeasonDto) {
    const active = await this.prisma.leagueSeason.count({ where: { userId, status: "ACTIVE", kind: "SEASON" } });
    if (active >= MAX_ACTIVE_SEASONS) throw new ConflictException(`You can have at most ${MAX_ACTIVE_SEASONS} active seasons – finish or abandon one first`);
    // New seasons always use the PUBLISHED dataset; the season keeps that version id for good.
    const ds = await this.datasets.published();
    if (!ds.data.teams.some((t) => t.id === dto.teamId)) throw new BadRequestException("Unknown team");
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
    const fixtures = generateFixtures(ds.data.teams.map((t) => t.id), dto.length as SeasonLength, seed);
    const season = await this.prisma.leagueSeason.create({
      data: {
        userId, teamId: dto.teamId, datasetId: ds.id, overs: dto.overs, length: dto.length, difficulty: dto.difficulty, seed, engineVersion: ENGINE_VERSION,
        pointsRule: json(pointsRule), tieRule: dto.tieRule ?? "SUPER_OVER", conditionsMode, ...(conditions ? { conditions: json(conditions) } : {}),
        matches: { create: fixtures.map((f) => ({ stage: f.stage, matchday: f.matchday, homeTeamId: f.home, awayTeamId: f.away, isUserMatch: f.home === dto.teamId || f.away === dto.teamId })) },
      },
    });
    return this.getSeason(userId, season.id);
  }

  /** The user's own season (or tournament with kind = TOURNAMENT); 404 for anyone else's or the other kind. */
  async ownSeason(userId: string, id: string, kind: SeasonKind = "SEASON") {
    const s = await this.prisma.leagueSeason.findFirst({ where: { id, userId, kind } });
    if (!s) throw new NotFoundException(kind === "SEASON" ? "Season not found" : "Tournament not found");
    return s;
  }

  async getSeason(userId: string, id: string) {
    const season = await this.ownSeason(userId, id);
    const matches = await this.prisma.leagueMatch.findMany({ where: { seasonId: id }, select: LIGHT });
    matches.sort((a, b) => key(a) - key(b) || a.id.localeCompare(b.id));
    const ds = await this.datasets.byId(season.datasetId);
    const roster = await this.datasets.roster(season.datasetId);
    const table = this.table(matches, roster, season);
    const stats = (season.stats as unknown as PlayerSeasonStats[] | null) ?? [];
    const l = leaders(stats);
    const top = (arr: PlayerSeasonStats[]) => arr.slice(0, 5);
    const next = matches.find((m) => m.isUserMatch && m.status !== "COMPLETED") ?? null;
    const pendingAi = matches.filter((m) => !m.isUserMatch && m.status === "SCHEDULED" && (!next || key(m) <= key(next))).length;
    const leagueDone = matches.filter((m) => m.stage === "LEAGUE").every((m) => m.status === "COMPLETED");
    const nextAction = season.status !== "ACTIVE" ? "DONE" : next && pendingAi === 0 ? "PLAY" : "ADVANCE";
    const byStage = (s: LeagueStage) => matches.find((m) => m.stage === s) ?? null;
    return {
      season: this.seasonSummary(season),
      dataset: LeagueDatasetService.ref(ds),
      fixtures: matches.map((m) => this.fixtureSummary(m)),
      table,
      leaders: { runs: top(l.runs), wickets: top(l.wickets), mvp: top(l.mvp), sixes: top(l.sixes) },
      nextMatch: next ? { ...this.fixtureSummary(next), pendingAiBefore: pendingAi } : null,
      nextAction,
      playoffs: {
        leagueComplete: leagueDone,
        qualified: leagueDone ? table.slice(0, 4).map((r) => r.teamId) : [],
        q1: byStage("Q1") && this.fixtureSummary(byStage("Q1")!), elim: byStage("ELIM") && this.fixtureSummary(byStage("ELIM")!),
        q2: byStage("Q2") && this.fixtureSummary(byStage("Q2")!), final: byStage("FINAL") && this.fixtureSummary(byStage("FINAL")!),
      },
      progress: { completed: matches.filter((m) => m.status === "COMPLETED").length, total: matches.length, leagueMatches: matches.filter((m) => m.stage === "LEAGUE").length },
    };
  }

  async seasonStats(userId: string, id: string) {
    const season = await this.ownSeason(userId, id);
    const stats = (season.stats as unknown as PlayerSeasonStats[] | null) ?? [];
    const matches = await this.prisma.leagueMatch.findMany({ where: { seasonId: id, status: "COMPLETED" }, select: LIGHT });
    const roster = await this.datasets.roster(season.datasetId);
    return { players: stats, teams: this.table(matches.filter((m) => m.stage === "LEAGUE"), roster, season), awards: season.awards ?? (stats.length ? computeAwards(stats, roster) : null), provisional: season.status !== "COMPLETED" };
  }

  async abandon(userId: string, id: string) {
    const s = await this.ownSeason(userId, id);
    if (s.status !== "ACTIVE") throw new ConflictException("Only active seasons can be abandoned");
    await this.prisma.leagueSeason.update({ where: { id }, data: { status: "ABANDONED", completedAt: new Date() } });
    return { ok: true };
  }

  async advance(userId: string, id: string) {
    const season = await this.ownSeason(userId, id);
    if (season.status !== "ACTIVE") throw new ConflictException("This season is not active");
    const simulated = await this.withLock(id, () => this.advanceInternal(season));
    return { simulated, ...(await this.getSeason(userId, id)) };
  }

  /** Simulates AI fixtures up to the user's next match, creating playoff / knockout rounds as they unlock. */
  async advanceInternal(season: LeagueSeason): Promise<ReturnType<LeagueService["fixtureSummary"]>[]> {
    const simulated: ReturnType<LeagueService["fixtureSummary"]>[] = [];
    const roster = await this.datasets.roster(season.datasetId);
    for (let guard = 0; guard < 20; guard++) {
      const matches = await this.prisma.leagueMatch.findMany({ where: { seasonId: season.id }, select: LIGHT });
      matches.sort((a, b) => key(a) - key(b) || a.id.localeCompare(b.id));
      const next = matches.find((m) => m.isUserMatch && m.status !== "COMPLETED");
      const todo = matches.filter((m) => !m.isUserMatch && m.status === "SCHEDULED" && (!next || key(m) <= key(next)));
      for (const m of todo) {
        const st = simulateMatch(this.config(season, m, false, roster));
        const result = st.result!;
        const scorecard = buildScorecard(st);
        const upd = await this.prisma.leagueMatch.updateMany({
          where: { id: m.id, status: "SCHEDULED" },
          data: { status: "COMPLETED", result: json(result), scorecard: json(scorecard), completedAt: new Date(), version: { increment: 1 } },
        });
        if (upd.count) simulated.push(this.fixtureSummary({ ...m, status: "COMPLETED", result: json(result) as Prisma.JsonValue, completedAt: new Date() }));
      }
      if (todo.length) await this.refreshStats(season.id, roster);
      if (next) break;
      if (!(await this.progressStages(season, roster))) break;
    }
    return simulated;
  }

  /** Creates the next playoff round or completes the season. Returns true if something changed. */
  private async progressStages(season: LeagueSeason, roster: Roster): Promise<boolean> {
    if (season.kind === "TOURNAMENT") return this.progressTournament(season, roster);
    const matches = await this.prisma.leagueMatch.findMany({ where: { seasonId: season.id }, select: LIGHT });
    const league = matches.filter((m) => m.stage === "LEAGUE");
    if (league.some((m) => m.status !== "COMPLETED")) return false;
    const lastDay = Math.max(...league.map((m) => m.matchday));
    const get = (s: LeagueStage) => matches.find((m) => m.stage === s);
    const done = (m?: LightMatch) => !!m && m.status === "COMPLETED";
    const res = (m: LightMatch) => m.result as unknown as MatchResult;
    const create = async (fx: Fixture[], day: number) => {
      await this.prisma.$transaction(async (tx) => {
        const exists = await tx.leagueMatch.count({ where: { seasonId: season.id, stage: { in: fx.map((f) => f.stage) } } });
        if (exists) return;
        await tx.leagueMatch.createMany({
          data: fx.map((f) => ({ seasonId: season.id, stage: f.stage, matchday: day, homeTeamId: f.home, awayTeamId: f.away, isUserMatch: f.home === season.teamId || f.away === season.teamId })),
        });
      });
      return true;
    };
    if (!get("Q1")) return create(playoffStart(this.table(league, roster, season)), lastDay + 1);
    const q1 = get("Q1")!, elim = get("ELIM")!;
    if (!get("Q2")) return done(q1) && done(elim) ? create([qualifier2(res(q1), res(elim))], lastDay + 2) : false;
    const q2 = get("Q2")!;
    if (!get("FINAL")) return done(q2) ? create([finalFixture(res(q1), res(q2))], lastDay + 3) : false;
    const fin = get("FINAL")!;
    if (!done(fin)) return false;
    await this.completeSeason(season, matches, roster);
    return false;
  }

  private async completeSeason(season: LeagueSeason, matches: LightMatch[], roster: Roster) {
    const fresh = await this.prisma.leagueSeason.findUnique({ where: { id: season.id } });
    if (!fresh || fresh.status !== "ACTIVE") return;
    const fin = matches.find((m) => m.stage === "FINAL")!;
    const champion = (fin.result as unknown as MatchResult).winner;
    const stats = await this.refreshStats(season.id, roster);
    const cards = (await this.prisma.leagueMatch.findMany({ where: { seasonId: season.id, status: "COMPLETED" }, select: { id: true, scorecard: true } }))
      .map((m) => ({ id: m.id, card: m.scorecard as unknown as Scorecard }));
    const table = this.table(matches.filter((m) => m.stage === "LEAGUE"), roster, season);
    const team = season.teamId;
    const played = (s: LeagueStage) => matches.some((m) => m.stage === s && (m.homeTeamId === team || m.awayTeamId === team));
    const stageReached = champion === team ? "CHAMPION" : played("FINAL") ? "FINAL" : played("Q2") ? "Q2" : played("Q1") ? "Q1" : played("ELIM") ? "ELIM" : "LEAGUE";
    const awards = {
      ...computeAwards(stats, roster),
      records: this.records(cards, stats),
      userFinish: { leaguePosition: table.find((r) => r.teamId === team)?.position ?? null, stageReached },
    };
    const upd = await this.prisma.leagueSeason.updateMany({ where: { id: season.id, status: "ACTIVE" }, data: { status: "COMPLETED", championTeamId: champion, awards: json(awards), completedAt: new Date() } });
    if (!upd.count) return;
    if (champion === team) {
      const final = await this.prisma.leagueMatch.findUnique({ where: { id: fin.id }, select: { userBalls: true } });
      if ((final?.userBalls ?? 0) >= MIN_BALLS_FOR_XP) {
        await this.progression.awardXp(season.userId, XP_TITLE, "LEAGUE_TITLE", season.id).catch((e) => this.log.warn(`XP title failed: ${e}`));
      }
    }
  }

  /** Stored matches as engine fixtures (results only for completed matches). */
  static played(matches: LightMatch[]): PlayedFixture[] {
    return matches.map((m) => ({
      stage: m.stage, matchday: m.matchday, home: m.homeTeamId, away: m.awayTeamId, group: m.group, round: m.round, slot: m.slot,
      result: m.status === "COMPLETED" && m.result ? (m.result as unknown as MatchResult) : null,
    }));
  }

  /** Tournament: schedules the next knockout / playoff fixtures (engine competition.ts) or completes it. */
  private async progressTournament(season: LeagueSeason, roster: Roster): Promise<boolean> {
    const st = season.structure as unknown as CompetitionStructure;
    const matches = await this.prisma.leagueMatch.findMany({ where: { seasonId: season.id }, select: LIGHT });
    const p = progressCompetition(st, LeagueService.played(matches), LeagueService.pointsRule(season));
    if (p.create.length) {
      const created = await this.prisma.$transaction(async (tx) => {
        let n = 0;
        for (const f of p.create) {
          const exists = await tx.leagueMatch.count({ where: { seasonId: season.id, stage: f.stage, round: f.round ?? null, slot: f.slot ?? null } });
          if (exists) continue;
          await tx.leagueMatch.create({
            data: {
              seasonId: season.id, stage: f.stage, matchday: f.matchday, homeTeamId: f.home, awayTeamId: f.away, group: f.group ?? null, round: f.round ?? null, slot: f.slot ?? null,
              isUserMatch: f.home === season.teamId || f.away === season.teamId,
            },
          });
          n++;
        }
        return n;
      });
      return created > 0;
    }
    if (p.champion) await this.completeTournament(season, st, matches, p.champion, roster);
    return false;
  }

  private async completeTournament(season: LeagueSeason, st: CompetitionStructure, matches: LightMatch[], champion: string, roster: Roster) {
    const fresh = await this.prisma.leagueSeason.findUnique({ where: { id: season.id } });
    if (!fresh || fresh.status !== "ACTIVE") return;
    const stats = await this.refreshStats(season.id, roster);
    const cards = (await this.prisma.leagueMatch.findMany({ where: { seasonId: season.id, status: "COMPLETED" }, select: { id: true, scorecard: true } }))
      .map((m) => ({ id: m.id, card: m.scorecard as unknown as Scorecard }));
    const team = season.teamId;
    const awards = {
      ...computeAwards(stats, roster),
      records: this.records(cards, stats),
      userFinish: competitionFinish(st, LeagueService.played(matches), team, champion, LeagueService.pointsRule(season)),
    };
    const upd = await this.prisma.leagueSeason.updateMany({ where: { id: season.id, status: "ACTIVE" }, data: { status: "COMPLETED", championTeamId: champion, awards: json(awards), completedAt: new Date() } });
    if (!upd.count || champion !== team) return;
    // Deciding match = the user's last match (the final, or their last league match without one).
    const last = matches.filter((m) => m.isUserMatch).sort((a, b) => key(b) - key(a))[0];
    const decider = last ? await this.prisma.leagueMatch.findUnique({ where: { id: last.id }, select: { userBalls: true } }) : null;
    if ((decider?.userBalls ?? 0) >= MIN_BALLS_FOR_XP) {
      const xp = XP_TOURNAMENT_TITLE_PER_TEAM * st.seeds.length;
      await this.progression.awardXp(season.userId, xp, "LEAGUE_TOURNAMENT_TITLE", season.id).catch((e) => this.log.warn(`XP tournament title failed: ${e}`));
    }
  }

  private records(cards: { id: string; card: Scorecard }[], stats: PlayerSeasonStats[]): Records {
    const r: Records = { highestTotal: null, bestBatting: null, bestBowling: null, mostSixes: null };
    for (const { id, card } of cards) {
      for (const inn of card.innings) {
        if (!r.highestTotal || inn.runs > r.highestTotal.runs) r.highestTotal = { teamId: inn.battingTeam, runs: inn.runs, wickets: inn.wickets, overs: inn.overs, vs: inn.bowlingTeam, matchId: id };
        for (const b of inn.batting) {
          if (!r.bestBatting || b.runs > r.bestBatting.runs || (b.runs === r.bestBatting.runs && b.balls < r.bestBatting.balls)) {
            r.bestBatting = { playerId: b.playerId, name: b.name, teamId: inn.battingTeam, runs: b.runs, balls: b.balls, notOut: !b.out, matchId: id };
          }
        }
        for (const w of inn.bowling) {
          if (!r.bestBowling || w.wickets > r.bestBowling.wickets || (w.wickets === r.bestBowling.wickets && w.runs < r.bestBowling.runs)) {
            r.bestBowling = { playerId: w.playerId, name: w.name, teamId: inn.bowlingTeam, wickets: w.wickets, runs: w.runs, matchId: id };
          }
        }
      }
    }
    const six = leaders(stats).sixes[0];
    if (six) r.mostSixes = { playerId: six.playerId, name: six.name, teamId: six.teamId, sixes: six.sixes };
    return r;
  }

  async refreshStats(seasonId: string, roster: Roster): Promise<PlayerSeasonStats[]> {
    const rows = await this.prisma.leagueMatch.findMany({ where: { seasonId, status: "COMPLETED" }, select: { scorecard: true } });
    const stats = aggregateStats(rows.map((r) => r.scorecard as unknown as Scorecard).filter(Boolean), roster);
    await this.prisma.leagueSeason.update({ where: { id: seasonId }, data: { stats: json(stats) } });
    return stats;
  }

  async history(userId: string) {
    const seasons = await this.prisma.leagueSeason.findMany({
      where: { userId, status: "COMPLETED", kind: "SEASON" }, orderBy: { completedAt: "desc" },
      select: { id: true, teamId: true, datasetId: true, overs: true, length: true, difficulty: true, championTeamId: true, awards: true, createdAt: true, completedAt: true },
    });
    const abandoned = await this.prisma.leagueSeason.count({ where: { userId, status: "ABANDONED", kind: "SEASON" } });
    // Each record carries the datasetId of its season so the UI can show that season's team names.
    type Tagged<T> = (T & { datasetId: string }) | null;
    const all: { highestTotal: Tagged<NonNullable<Records["highestTotal"]>>; bestBatting: Tagged<NonNullable<Records["bestBatting"]>>; bestBowling: Tagged<NonNullable<Records["bestBowling"]>>; mostSixes: Tagged<NonNullable<Records["mostSixes"]>> } = { highestTotal: null, bestBatting: null, bestBowling: null, mostSixes: null };
    let titles = 0;
    for (const s of seasons) {
      if (s.championTeamId === s.teamId) titles++;
      const rec = (s.awards as { records?: Records } | null)?.records;
      if (!rec) continue;
      const d = s.datasetId;
      if (rec.highestTotal && (!all.highestTotal || rec.highestTotal.runs > all.highestTotal.runs)) all.highestTotal = { ...rec.highestTotal, datasetId: d };
      if (rec.bestBatting && (!all.bestBatting || rec.bestBatting.runs > all.bestBatting.runs)) all.bestBatting = { ...rec.bestBatting, datasetId: d };
      if (rec.bestBowling && (!all.bestBowling || rec.bestBowling.wickets > all.bestBowling.wickets || (rec.bestBowling.wickets === all.bestBowling.wickets && rec.bestBowling.runs < all.bestBowling.runs))) all.bestBowling = { ...rec.bestBowling, datasetId: d };
      if (rec.mostSixes && (!all.mostSixes || rec.mostSixes.sixes > all.mostSixes.sixes)) all.mostSixes = { ...rec.mostSixes, datasetId: d };
    }
    return { seasons, summary: { completed: seasons.length, abandoned, titles }, records: all };
  }

  /* ------------------------------ matches ------------------------------ */

  /** Match config from the season: its seed and its own dataset snapshot (never the currently published one). */
  private config(season: LeagueSeason, m: Pick<LeagueMatch, "id" | "homeTeamId" | "awayTeamId" | "stage">, user: boolean, roster: Roster): MatchConfig {
    const cfg: MatchConfig = {
      matchId: m.id, seed: season.seed, overs: season.overs as Overs, difficulty: season.difficulty as Difficulty, home: m.homeTeamId, away: m.awayTeamId,
      userTeam: user ? season.teamId : null, roster: subRoster(roster, [m.homeTeamId, m.awayTeamId]),
      // Each season keeps the outcome model it was created with, so stored seasons replay exactly.
      engine: season.engineVersion,
    };
    if (season.engineVersion >= 3) {
      const fixed = season.conditionsMode === "FIXED" && isConditions(season.conditions) ? (season.conditions as unknown as Conditions) : null;
      if (fixed) cfg.conditions = fixed;
      // Playoffs are always decided (Super Over); a shared tie only applies to league matches.
      cfg.tie = season.tieRule === "SHARED" && m.stage === "LEAGUE" ? "shared" : "super_over";
    }
    return cfg;
  }

  /** Conditions of a v3 match (shown on the toss screen before the match state exists). */
  private conditionsOf(season: LeagueSeason, matchId: string): Conditions | null {
    if (season.engineVersion < 3) return null;
    if (season.conditionsMode === "FIXED" && isConditions(season.conditions)) return season.conditions as unknown as Conditions;
    return conditionsFor(season.seed, matchId);
  }

  /** A stored match state with its roster (states saved before datasets existed have none) – always the season's own snapshot. */
  private withRoster(state: MatchState, roster: Roster): MatchState {
    return { ...state, config: { ...state.config, roster: subRoster(roster, [state.config.home, state.config.away]) } };
  }

  private async ownMatch(userId: string, id: string) {
    const m = await this.prisma.leagueMatch.findFirst({ where: { id, season: { userId } }, include: { season: true } });
    if (!m) throw new NotFoundException("Match not found");
    return m;
  }

  async getMatch(userId: string, id: string) {
    const m = await this.ownMatch(userId, id);
    const roster = await this.datasets.roster(m.season.datasetId);
    const stored = (m.state as unknown as MatchState | null) ?? null;
    let state: MatchState | null = stored ? this.withRoster(stored, roster) : null;
    // AI matches store only result + scorecard; the ball-by-ball replays exactly from the seed.
    if (!state && !m.isUserMatch && m.status === "COMPLETED" && SUPPORTED_ENGINE_VERSIONS.includes(m.season.engineVersion)) state = simulateMatch(this.config(m.season, m, false, roster));
    return this.view(m, state);
  }

  private view(m: LeagueMatch & { season: LeagueSeason }, state: MatchState | null) {
    const scorecard = (m.scorecard as unknown as Scorecard | null) ?? (state ? buildScorecard(state) : null);
    const tour = m.season.kind === "TOURNAMENT";
    return {
      id: m.id, seasonId: m.seasonId,
      competition: tour ? { kind: "TOURNAMENT" as const, name: m.season.name ?? "Tournament" } : { kind: "SEASON" as const, name: null },
      stageLabel: tour ? competitionStageLabel(m.season.structure as unknown as CompetitionStructure, m) : null, group: m.group, round: m.round, datasetId: m.season.datasetId, stage: m.stage, matchday: m.matchday, home: m.homeTeamId, away: m.awayTeamId, isUserMatch: m.isUserMatch,
      userTeamId: m.season.teamId, overs: m.season.overs, difficulty: m.season.difficulty, status: m.status, engineVersion: m.season.engineVersion,
      conditions: state?.config.conditions ?? this.conditionsOf(m.season, m.id), tieRule: m.stage === "LEAGUE" ? m.season.tieRule : "SUPER_OVER",
      seasonStatus: m.season.status, completedAt: m.completedAt, result: m.result ?? state?.result ?? null,
      state: state ? redactState(state) : null, scorecard,
      /** Sequence number of the match state (= actions applied); send it back as `seq` with the next action. */
      seq: m.version,
      minBallIntervalMs: MIN_BALL_INTERVAL_MS, nextBallAllowedAt: m.lastBallAt ? new Date(m.lastBallAt.getTime() + MIN_BALL_INTERVAL_MS) : null,
    };
  }

  /** Current state of a stored match (with its season's roster) – what getMatch serves. */
  private async stateOf(m: LeagueMatch & { season: LeagueSeason }, roster?: Roster): Promise<MatchState | null> {
    const stored = (m.state as unknown as MatchState | null) ?? null;
    return stored ? this.withRoster(stored, roster ?? (await this.datasets.roster(m.season.datasetId))) : null;
  }

  /** 409 for a request made against an older match state: carries the current match so the client can resync. */
  private async stale(m: LeagueMatch & { season: LeagueSeason }, message = "The match has moved on – synced to the latest ball") {
    return new StaleMatchException(message, this.view(m, await this.stateOf(m)));
  }

  /** The stored result of the last action when `key` is a retry of it (and nothing was applied since), else null. */
  private async replayed(m: LeagueMatch & { season: LeagueSeason }, key: string | undefined) {
    const last = m.lastAction as unknown as StoredAction | null;
    if (!key || !last || last.key !== key || last.seq + 1 !== m.version) return null;
    return { match: this.view(m, await this.stateOf(m)), events: last.events, ballsPlayed: last.ballsPlayed };
  }

  /**
   * Applies user actions to a user match (server-authoritative), exactly once:
   *  - serialised per match in this process, and atomically guarded by the row's `version` (optimistic concurrency)
   *    so two identical concurrent requests can never both apply;
   *  - `seq` (optional) = the `version` the client last saw: a request for an older state gets 409 + the current match;
   *  - `key` (optional) = idempotency key: retrying the last applied action returns its stored result, nothing is re-run.
   * Requests without seq/key (older clients) are still accepted and still atomic.
   */
  async act(userId: string, matchId: string, build: (st: MatchState) => MatchAction[] | { error: string }, meta: ActMeta = {}) {
    return this.withLock(`match:${matchId}`, () => this.actOnce(userId, matchId, build, meta));
  }

  private async actOnce(userId: string, matchId: string, build: (st: MatchState) => MatchAction[] | { error: string }, meta: ActMeta) {
    const m = await this.ownMatch(userId, matchId);
    if (!m.isUserMatch) throw new BadRequestException("This match is simulated");
    // Idempotency first: a retry of an already-applied action (even the one that ended the match, or within the
    // per-ball interval) gets the stored response.
    const again = await this.replayed(m, meta.key);
    if (again) return again;
    if (meta.seq !== undefined && meta.seq !== m.version) throw await this.stale(m);
    if (m.season.status !== "ACTIVE") throw new ConflictException("This season is not active");
    if (m.status === "COMPLETED") throw new ConflictException("The match is over");
    if (m.status === "SCHEDULED") {
      // Starting a match: everything scheduled before it must be played first.
      await this.withLock(m.seasonId, () => this.advanceInternal(m.season));
      const next = (await this.prisma.leagueMatch.findMany({ where: { seasonId: m.seasonId, isUserMatch: true, status: { not: "COMPLETED" } }, select: LIGHT }))
        .sort((a, b) => key(a) - key(b))[0];
      if (!next || next.id !== m.id) throw new ConflictException("Play your earlier fixtures first");
    }
    const roster = await this.datasets.roster(m.season.datasetId);
    const stored = (m.state as unknown as MatchState | null) ?? null;
    let state = stored ? this.withRoster(stored, roster) : createMatch(this.config(m.season, m, true, roster));
    const actions = build(state);
    if ("error" in actions) throw new BadRequestException(actions.error);
    const events: BallEvent[] = [];
    let balls = 0;
    const p0 = state.pending;
    const overKey = p0 && (p0.kind === "BAT" || p0.kind === "BOWL") ? `${p0.innings}:${p0.over}` : null;
    for (const a of actions) {
      const p = state.pending;
      // An /over submission never spills into the next over or innings; extra inputs are ignored.
      if (overKey && balls > 0 && (!p || (p.kind !== "BAT" && p.kind !== "BOWL") || `${p.innings}:${p.over}` !== overKey)) break;
      const r = applyAction(state, a);
      if (!r.ok) {
        if (events.length === 0) throw new BadRequestException(r.error);
        break;
      }
      state = r.state;
      events.push(...r.events);
      if (a.type === "BAT" || a.type === "BOWL") balls++;
    }
    const now = new Date();
    if (balls > 0 && m.lastBallAt && now.getTime() - m.lastBallAt.getTime() < balls * MIN_BALL_INTERVAL_MS) {
      throw new HttpException(`Too fast – allow at least ${MIN_BALL_INTERVAL_MS / 1000}s per ball`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const done = state.phase === "DONE";
    const scorecard = done ? buildScorecard(state) : null;
    const last: StoredAction | null = meta.key ? { key: meta.key, seq: m.version, events, ballsPlayed: balls } : null;
    // Atomic: applies only if nobody else changed the match since it was read (version = optimistic lock).
    const upd = await this.prisma.leagueMatch.updateMany({
      where: { id: m.id, version: m.version },
      data: {
        state: json(state), status: done ? "COMPLETED" : "IN_PROGRESS", version: { increment: 1 }, userBalls: userBallCount(state),
        lastAction: last ? json(last) : Prisma.DbNull,
        ...(balls > 0 ? { lastBallAt: now } : {}),
        ...(done ? { result: json(state.result), scorecard: json(scorecard), completedAt: now } : {}),
      },
    });
    if (!upd.count) {
      // Lost the race (e.g. another API instance): if the winner was this very request, answer with its result.
      const cur = await this.ownMatch(userId, matchId);
      const won = await this.replayed(cur, meta.key);
      if (won) return won;
      throw await this.stale(cur, "The match was updated elsewhere – synced to the latest ball");
    }
    if (done) {
      await this.refreshStats(m.seasonId, roster);
      if (userBallCount(state) >= MIN_BALLS_FOR_XP) {
        const won = state.result!.winner === m.season.teamId;
        await this.progression.awardXp(userId, XP_MATCH + (won ? XP_MATCH_WIN_BONUS : 0), "LEAGUE_MATCH", m.id).catch((e) => this.log.warn(`XP failed: ${e}`));
      }
    }
    const fresh = await this.prisma.leagueMatch.findUniqueOrThrow({ where: { id: m.id }, include: { season: true } });
    return { match: this.view(fresh, state), events, ballsPlayed: balls };
  }

  /** Builds BAT/BOWL actions from raw inputs according to what the match is waiting for, stopping at the end of the over. */
  static overActions(st: MatchState, inputs: unknown[]): MatchAction[] | { error: string } {
    const p = st.pending;
    if (!p || (p.kind !== "BAT" && p.kind !== "BOWL")) return { error: "Not expecting a ball now" };
    const out: MatchAction[] = [];
    for (const raw of inputs) {
      if (p.kind === "BAT") {
        const i = parseBatInput(raw);
        if (!i) return { error: "Invalid batting input" };
        out.push({ type: "BAT", input: i });
      } else {
        const i = parseBowlInput(raw);
        if (!i) return { error: "Invalid bowling input" };
        out.push({ type: "BOWL", input: i });
      }
    }
    return out;
  }

  /* ------------------------------ shaping ------------------------------ */

  private table(matches: LightMatch[], roster: Roster, season: Pick<LeagueSeason, "pointsRule">): TableRow[] {
    const results = matches.filter((m) => m.stage === "LEAGUE" && m.status === "COMPLETED" && m.result).map((m) => ({ home: m.homeTeamId, away: m.awayTeamId, result: m.result as unknown as MatchResult }));
    return computeTable(roster.teams.map((t) => t.id), results, LeagueService.pointsRule(season));
  }

  /** The season's points rule (older seasons: the defaults, which equal the old fixed 2 / 0 points). */
  static pointsRule(season: Pick<LeagueSeason, "pointsRule">): PointsRule {
    const r = season.pointsRule as unknown as PointsRule | null;
    return r && validatePointsRule(r) === null ? r : { ...DEFAULT_POINTS_RULE };
  }

  seasonSummary(s: LeagueSeason) {
    return {
      id: s.id, teamId: s.teamId, datasetId: s.datasetId, overs: s.overs, length: s.length, difficulty: s.difficulty, status: s.status, championTeamId: s.championTeamId, awards: s.awards,
      createdAt: s.createdAt, completedAt: s.completedAt, engineVersion: s.engineVersion, pointsRule: LeagueService.pointsRule(s), tieRule: s.tieRule,
      conditionsMode: s.conditionsMode, conditions: s.conditionsMode === "FIXED" ? s.conditions : null,
    };
  }

  fixtureSummary(m: LightMatch, st?: CompetitionStructure) {
    const r = m.result as unknown as MatchResult | null;
    return {
      id: m.id, stage: m.stage, matchday: m.matchday, group: m.group, round: m.round, slot: m.slot, ...(st ? { label: competitionStageLabel(st, m) } : {}), home: m.homeTeamId, away: m.awayTeamId, isUserMatch: m.isUserMatch, status: m.status, completedAt: m.completedAt,
      result: r ? { winner: r.winner, text: r.text, type: r.type, margin: r.margin, teams: r.teams, superOvers: r.superOvers } : null,
    };
  }
}
