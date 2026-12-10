import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { TtlCache } from "../common/cache";
import { PrismaService } from "../prisma/prisma.service";
import { ballsToOvers, resultText } from "./parse";
import { CRICSHEET } from "./source";
import { computeTable, type StandingMatch } from "./standings";
import { tossByVenue, tossForTeam } from "./toss";

/**
 * Read side of the historical data center. Everything is computed from the imported Cricsheet rows;
 * nothing is invented. Responses carry `source` (attribution + which import they came from) and are
 * cached in-process per import id, so a new import naturally invalidates them.
 */
export interface SourceMeta { name: string; url: string; licence: string; licenceUrl: string; attribution: string; importedAt: string | null; dataVersion: string | null; archiveSha256: string | null }

type Row = Record<string, unknown>;
const n = (v: unknown): number => (typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : v == null ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v == null ? null : n(v));
const r2 = (x: number) => Math.round(x * 100) / 100;
const avg = (runs: number, outs: number) => (outs > 0 ? r2(runs / outs) : null);
const sr = (runs: number, balls: number) => (balls > 0 ? r2((runs * 100) / balls) : null);
const econ = (runs: number, balls: number) => (balls > 0 ? r2(runs / (balls / 6)) : null);

/** PlayNexus grouping (NOT from Cricsheet): franchises that appear under more than one name in the data. Used only for "also appears as" notes. */
export const RENAMED_SIDES: string[][] = [
  ["Delhi Daredevils", "Delhi Capitals"],
  ["Kings XI Punjab", "Punjab Kings"],
  ["Royal Challengers Bangalore", "Royal Challengers Bengaluru"],
  ["Rising Pune Supergiants", "Rising Pune Supergiant"],
];

const BAT_AGG = Prisma.sql`count(*)::int AS inns, sum(b.runs)::int AS runs, sum(b.balls)::int AS balls, sum(CASE WHEN b.out THEN 1 ELSE 0 END)::int AS outs,
  max(b.runs)::int AS hs, (array_agg(b.runs::text || CASE WHEN b.out THEN '' ELSE '*' END ORDER BY b.runs DESC, b.out ASC))[1] AS "hsText",
  sum(b.fours)::int AS fours, sum(b.sixes)::int AS sixes,
  sum(CASE WHEN b.runs >= 50 AND b.runs < 100 THEN 1 ELSE 0 END)::int AS fifties, sum(CASE WHEN b.runs >= 100 THEN 1 ELSE 0 END)::int AS hundreds`;
const BOWL_AGG = Prisma.sql`count(*)::int AS inns, sum(w.balls)::int AS balls, sum(w.runs)::int AS runs, sum(w.wickets)::int AS wickets, sum(w.maidens)::int AS maidens,
  sum(w.dots)::int AS dots, (array_agg(w.wickets::text || '/' || w.runs::text ORDER BY w.wickets DESC, w.runs ASC))[1] AS best,
  sum(CASE WHEN w.wickets = 4 THEN 1 ELSE 0 END)::int AS "fourW", sum(CASE WHEN w.wickets >= 5 THEN 1 ELSE 0 END)::int AS "fiveW"`;

function batLine(r: Row) {
  const runs = n(r.runs), balls = n(r.balls), outs = n(r.outs);
  return { innings: n(r.inns), runs, balls, outs, notOuts: n(r.inns) - outs, highest: (r.hsText as string) ?? null, average: avg(runs, outs), strikeRate: sr(runs, balls), fours: n(r.fours), sixes: n(r.sixes), fifties: n(r.fifties), hundreds: n(r.hundreds) };
}
function bowlLine(r: Row) {
  const runs = n(r.runs), balls = n(r.balls), wickets = n(r.wickets);
  return { innings: n(r.inns), balls, overs: ballsToOvers(balls), runs, wickets, maidens: n(r.maidens), dots: n(r.dots), best: (r.best as string) ?? null, average: wickets ? r2(runs / wickets) : null, economy: econ(runs, balls), strikeRate: wickets ? r2(balls / wickets) : null, fourW: n(r.fourW), fiveW: n(r.fiveW) };
}

@Injectable()
export class HistoryService {
  private cache = new TtlCache(400);
  private metaCache: { at: number; value: { id: string; finishedAt: Date | null; dataVersion: string | null; sha256: string | null } | null } | null = null;

  constructor(private prisma: PrismaService) {}

  /** Latest successful import (5 s memo so every request doesn't query it). */
  private async latest() {
    if (this.metaCache && Date.now() - this.metaCache.at < 5_000) return this.metaCache.value;
    const imp = await this.prisma.histImport.findFirst({ where: { status: "SUCCEEDED" }, orderBy: { finishedAt: "desc" }, select: { id: true, finishedAt: true, dataVersion: true, sha256: true } });
    this.metaCache = { at: Date.now(), value: imp };
    return imp;
  }

  async source(): Promise<SourceMeta> {
    const imp = await this.latest();
    return {
      name: CRICSHEET.name, url: CRICSHEET.url, licence: CRICSHEET.licence, licenceUrl: CRICSHEET.licenceUrl, attribution: CRICSHEET.attribution,
      importedAt: imp?.finishedAt?.toISOString() ?? null, dataVersion: imp?.dataVersion ?? null, archiveSha256: imp?.sha256 ?? null,
    };
  }

  /** Wraps a computation with the source block and a per-import cache. */
  private async respond<T extends object>(key: string, fn: () => Promise<T>): Promise<T & { source: SourceMeta; imported: boolean }> {
    const imp = await this.latest();
    const source = await this.source();
    const body = await this.cache.wrap(`${imp?.id ?? "none"}:${key}`, 10 * 60_000, fn);
    return { source, imported: !!imp, ...body };
  }

  /* ------------------------------------------------------------ overview */

  overview() {
    return this.respond("overview", async () => {
      const seasons = await this.prisma.$queryRaw<Row[]>`
        SELECT season, min("seasonLabel") AS label, count(*)::int AS matches, sum(CASE WHEN stage IS NULL THEN 1 ELSE 0 END)::int AS league,
          min("startDate") AS first, max("startDate") AS last,
          (SELECT count(DISTINCT t)::int FROM (SELECT team1 AS t FROM "HistMatch" x WHERE x.season = m.season UNION SELECT team2 FROM "HistMatch" x WHERE x.season = m.season) s) AS teams
        FROM "HistMatch" m GROUP BY season ORDER BY season`;
      const finals = await this.finals();
      const runs = await this.topBatters(Prisma.empty, "runs", 5);
      const wickets = await this.topBowlers(Prisma.empty, 5);
      const [players, matches] = await Promise.all([this.prisma.histPlayer.count(), this.prisma.histMatch.count()]);
      return {
        totals: { matches, players, seasons: seasons.length },
        seasons: seasons.map((s) => {
          const season = n(s.season);
          return { season, label: s.label as string, matches: n(s.matches), leagueMatches: n(s.league), playoffMatches: n(s.matches) - n(s.league), teams: n(s.teams), firstDate: s.first, lastDate: s.last, ...this.finalSummary(finals.get(season)) };
        }),
        leaders: { runs, wickets },
      };
    });
  }

  private async finals() {
    const rows = await this.prisma.histMatch.findMany({ where: { stage: "Final" }, select: { id: true, season: true, team1: true, team2: true, resultType: true, winner: true, marginRuns: true, marginWickets: true, method: true, eliminator: true, venue: true, startDate: true } });
    return new Map(rows.map((r) => [r.season, r]));
  }

  /** Champion = winner of the season's "Final" match in the data; never guessed. */
  private finalSummary(f: { id: number; team1: string; team2: string; resultType: string; winner: string | null; marginRuns: number | null; marginWickets: number | null; method: string | null; eliminator: string | null; venue: string; startDate: Date } | undefined) {
    if (!f) return { champion: null, runnerUp: null, final: null, championNote: "The final is not in the source data – champion not shown." };
    const champion = f.winner ?? (f.resultType === "tie" ? f.eliminator : null);
    const runnerUp = champion ? (champion === f.team1 ? f.team2 : f.team1) : null;
    return {
      champion, runnerUp,
      final: { matchId: f.id, teams: [f.team1, f.team2], result: resultText(f), venue: f.venue, date: f.startDate },
      championNote: champion ? null : `The final in the data ended with "${resultText(f)}" – no winner is recorded.`,
    };
  }

  /* ------------------------------------------------------------- leaders */

  private async topBatters(where: Prisma.Sql, order: "runs" | "sixes" | "fours", limit: number) {
    const orderBy = order === "runs" ? Prisma.sql`runs DESC, balls ASC` : order === "sixes" ? Prisma.sql`sixes DESC, runs DESC` : Prisma.sql`fours DESC, runs DESC`;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT b."playerId", p.name, ${BAT_AGG}
      FROM "HistBatting" b JOIN "HistPlayer" p ON p.id = b."playerId"
      WHERE b."superOver" = false ${where}
      GROUP BY b."playerId", p.name ORDER BY ${orderBy} LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, ...batLine(r) }));
  }

  private async topBowlers(where: Prisma.Sql, limit: number) {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT w."playerId", p.name, ${BOWL_AGG}
      FROM "HistBowling" w JOIN "HistPlayer" p ON p.id = w."playerId"
      WHERE w."superOver" = false ${where}
      GROUP BY w."playerId", p.name ORDER BY wickets DESC, sum(w.runs)::float / NULLIF(sum(w.balls), 0) ASC LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, ...bowlLine(r) }));
  }

  private async bestFigures(where: Prisma.Sql, limit: number) {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT w."playerId", p.name, w.team, w.wickets, w.runs, w.balls, w."matchId", m.season, m."startDate" AS date, CASE WHEN m.team1 = w.team THEN m.team2 ELSE m.team1 END AS opponent
      FROM "HistBowling" w JOIN "HistPlayer" p ON p.id = w."playerId" JOIN "HistMatch" m ON m.id = w."matchId"
      WHERE w."superOver" = false ${where} ORDER BY w.wickets DESC, w.runs ASC, m."startDate" ASC LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, team: r.team as string, opponent: r.opponent as string, wickets: n(r.wickets), runs: n(r.runs), overs: ballsToOvers(n(r.balls)), matchId: n(r.matchId), season: n(r.season), date: r.date }));
  }

  private async topScores(where: Prisma.Sql, limit: number) {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT b."playerId", p.name, b.team, b.runs, b.balls, b.out, b.fours, b.sixes, b."matchId", m.season, m."startDate" AS date, CASE WHEN m.team1 = b.team THEN m.team2 ELSE m.team1 END AS opponent
      FROM "HistBatting" b JOIN "HistPlayer" p ON p.id = b."playerId" JOIN "HistMatch" m ON m.id = b."matchId"
      WHERE b."superOver" = false ${where} ORDER BY b.runs DESC, b.balls ASC, m."startDate" ASC LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, team: r.team as string, opponent: r.opponent as string, runs: n(r.runs), balls: n(r.balls), notOut: !r.out, fours: n(r.fours), sixes: n(r.sixes), matchId: n(r.matchId), season: n(r.season), date: r.date }));
  }

  private async teamTotals(where: Prisma.Sql, dir: "high" | "low", limit: number) {
    const order = dir === "high" ? Prisma.sql`i.runs DESC, i."legalBalls" ASC` : Prisma.sql`i.runs ASC, i."legalBalls" ASC`;
    // Lowest totals: completed innings only (bowled out) – a chase that ended early or a reduced innings is not a "low total".
    const extra = dir === "low" ? Prisma.sql`AND i."allOut" = true` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT i.team, i."bowlingTeam" AS opponent, i.runs, i.wickets, i."legalBalls", i.number, i."matchId", m.season, m."startDate" AS date, m.venue
      FROM "HistInnings" i JOIN "HistMatch" m ON m.id = i."matchId"
      WHERE i."superOver" = false ${extra} ${where} ORDER BY ${order} LIMIT ${limit}`;
    return rows.map((r) => ({ team: r.team as string, opponent: r.opponent as string, runs: n(r.runs), wickets: n(r.wickets), overs: ballsToOvers(n(r.legalBalls)), innings: n(r.number), matchId: n(r.matchId), season: n(r.season), date: r.date, venue: r.venue as string }));
  }

  /* -------------------------------------------------------------- season */

  season(season: number) {
    return this.respond(`season:${season}`, async () => {
      const matches = await this.prisma.histMatch.findMany({
        where: { season }, orderBy: [{ startDate: "asc" }, { id: "asc" }],
        select: {
          id: true, seasonLabel: true, startDate: true, venue: true, city: true, team1: true, team2: true, resultType: true, winner: true, marginRuns: true, marginWickets: true,
          method: true, eliminator: true, stage: true, matchNumber: true, playerOfMatch: true, playerOfMatchIds: true, oversLimit: true, ballsPerOver: true, tossWinner: true, tossDecision: true,
          innings: { orderBy: { number: "asc" }, select: { number: true, team: true, runs: true, wickets: true, legalBalls: true, allOut: true, targetRuns: true, targetBalls: true, superOver: true } },
        },
      });
      if (!matches.length) throw new NotFoundException("No matches for this season in the imported data");
      const league = matches.filter((m) => m.stage === null);
      const table = computeTable(league as unknown as StandingMatch[]);
      const finals = matches.filter((m) => m.stage === "Final");
      const where = Prisma.sql`AND b.season = ${season}`;
      const whereW = Prisma.sql`AND w.season = ${season}`;
      const whereI = Prisma.sql`AND m.season = ${season}`;
      const [runs, wickets, sixes, figures, scores, highTotals] = await Promise.all([
        this.topBatters(where, "runs", 10), this.topBowlers(whereW, 10), this.topBatters(where, "sixes", 10),
        this.bestFigures(whereW, 10), this.topScores(where, 10), this.teamTotals(whereI, "high", 10),
      ]);
      const teams = [...new Set(matches.flatMap((m) => [m.team1, m.team2]))].sort();
      return {
        season, label: matches[0].seasonLabel, teams,
        coverage: {
          matchesInData: matches.length, leagueMatchesInData: league.length, playoffMatchesInData: matches.length - league.length,
          firstDate: matches[0].startDate, lastDate: matches[matches.length - 1].startDate, finalInData: finals.length > 0,
        },
        ...this.finalSummary(finals[0]),
        table,
        fixtures: matches.map((m) => ({
          id: m.id, date: m.startDate, venue: m.venue, city: m.city, stage: m.stage, matchNumber: m.matchNumber, teams: [m.team1, m.team2],
          result: resultText(m), resultType: m.resultType, winner: m.winner ?? (m.resultType === "tie" ? m.eliminator : null), method: m.method,
          playerOfMatch: m.playerOfMatch.map((name, i) => ({ name, playerId: m.playerOfMatchIds[i] ?? null })),
          innings: m.innings.filter((i) => !i.superOver).map((i) => ({ team: i.team, runs: i.runs, wickets: i.wickets, overs: ballsToOvers(i.legalBalls, m.ballsPerOver) })),
          superOver: m.innings.some((i) => i.superOver),
        })),
        leaders: { runs, wickets, sixes, bestFigures: figures, highestScores: scores, highestTotals: highTotals },
      };
    });
  }

  /* --------------------------------------------------------------- match */

  match(id: number) {
    return this.respond(`match:${id}`, async () => {
      const m = await this.prisma.histMatch.findUnique({
        where: { id },
        include: {
          innings: { orderBy: { number: "asc" }, omit: { balls: true, id: true, matchId: true } },
          batting: { orderBy: [{ inningsNo: "asc" }, { position: "asc" }], omit: { id: true, matchId: true, season: true } },
          bowling: { orderBy: [{ inningsNo: "asc" }, { order: "asc" }], omit: { id: true, matchId: true, season: true } },
          appearances: { select: { playerId: true, team: true } },
        },
        omit: { contentHash: true, importId: true },
      });
      if (!m) throw new NotFoundException("Match not found in the imported data");
      const ids = [...new Set([...m.batting.map((b) => b.playerId), ...m.bowling.map((b) => b.playerId), ...m.appearances.map((a) => a.playerId)])];
      const names = new Map((await this.prisma.histPlayer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
      const [prev, next] = await Promise.all([
        this.prisma.histMatch.findFirst({ where: { season: m.season, OR: [{ startDate: { lt: m.startDate } }, { startDate: m.startDate, id: { lt: m.id } }] }, orderBy: [{ startDate: "desc" }, { id: "desc" }], select: { id: true, team1: true, team2: true } }),
        this.prisma.histMatch.findFirst({ where: { season: m.season, OR: [{ startDate: { gt: m.startDate } }, { startDate: m.startDate, id: { gt: m.id } }] }, orderBy: [{ startDate: "asc" }, { id: "asc" }], select: { id: true, team1: true, team2: true } }),
      ]);
      const { batting, bowling, appearances, innings, ...info } = m;
      return {
        match: { ...info, result: resultText(m), playerOfMatch: m.playerOfMatch.map((name, i) => ({ name, playerId: m.playerOfMatchIds[i] ?? null })) },
        squads: [m.team1, m.team2].map((team) => ({ team, players: appearances.filter((a) => a.team === team).map((a) => ({ playerId: a.playerId, name: names.get(a.playerId) ?? a.playerId })) })),
        innings: innings.map((i) => ({
          ...i, overs: i.overs, oversText: ballsToOvers(i.legalBalls, m.ballsPerOver), runRate: i.legalBalls ? r2(i.runs / (i.legalBalls / m.ballsPerOver)) : null,
          batting: batting.filter((b) => b.inningsNo === i.number).map(({ inningsNo: _, superOver: __, ...b }) => ({ ...b, name: names.get(b.playerId) ?? b.playerId, strikeRate: sr(b.runs, b.balls) })),
          bowling: bowling.filter((b) => b.inningsNo === i.number).map(({ inningsNo: _, superOver: __, ...b }) => ({ ...b, name: names.get(b.playerId) ?? b.playerId, overs: ballsToOvers(b.balls, m.ballsPerOver), economy: econ(b.runs, b.balls) })),
        })),
        prev, next,
      };
    });
  }

  /* ------------------------------------------------------------- players */

  players(q: string | undefined, page = 1, pageSize = 25, sort: "runs" | "wickets" | "matches" | "name" = "runs") {
    const term = (q ?? "").trim();
    return this.respond(`players:${term.toLowerCase()}:${page}:${pageSize}:${sort}`, async () => {
      const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const filter = term ? Prisma.sql`WHERE p.name ILIKE ${like}` : Prisma.empty;
      const order = { runs: Prisma.sql`runs DESC NULLS LAST, p.name`, wickets: Prisma.sql`wickets DESC NULLS LAST, p.name`, matches: Prisma.sql`matches DESC, p.name`, name: Prisma.sql`p.name ASC` }[sort];
      const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM "HistPlayer" p ${filter}`;
      const rows = await this.prisma.$queryRaw<Row[]>`
        SELECT p.id, p.name, COALESCE(a.matches, 0) AS matches, a.first, a.last, a.teams, COALESCE(b.runs, 0) AS runs, COALESCE(w.wickets, 0) AS wickets
        FROM "HistPlayer" p
        LEFT JOIN (SELECT "playerId", count(*)::int AS matches, min(season) AS first, max(season) AS last, array_agg(DISTINCT team) AS teams FROM "HistAppearance" GROUP BY "playerId") a ON a."playerId" = p.id
        LEFT JOIN (SELECT "playerId", sum(runs)::int AS runs FROM "HistBatting" WHERE "superOver" = false GROUP BY "playerId") b ON b."playerId" = p.id
        LEFT JOIN (SELECT "playerId", sum(wickets)::int AS wickets FROM "HistBowling" WHERE "superOver" = false GROUP BY "playerId") w ON w."playerId" = p.id
        ${filter} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
      return {
        items: rows.map((r) => ({ playerId: r.id as string, name: r.name as string, matches: n(r.matches), runs: n(r.runs), wickets: n(r.wickets), firstSeason: nOrNull(r.first), lastSeason: nOrNull(r.last), teams: (r.teams as string[] | null) ?? [] })),
        total: n(total), page, pageSize, totalPages: Math.max(1, Math.ceil(n(total) / pageSize)), query: term, sort,
      };
    });
  }

  private async playerCore(id: string) {
    const p = await this.prisma.histPlayer.findUnique({ where: { id } });
    if (!p) throw new NotFoundException("Player not found in the imported data");
    const [bat, bowl, field, apps, pom] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`SELECT ${BAT_AGG} FROM "HistBatting" b WHERE b."playerId" = ${id} AND b."superOver" = false`,
      this.prisma.$queryRaw<Row[]>`SELECT ${BOWL_AGG} FROM "HistBowling" w WHERE w."playerId" = ${id} AND w."superOver" = false`,
      this.prisma.$queryRaw<Row[]>`SELECT coalesce(sum(catches),0)::int AS catches, coalesce(sum(stumpings),0)::int AS stumpings, coalesce(sum("runOuts"),0)::int AS "runOuts" FROM "HistFielding" WHERE "playerId" = ${id}`,
      this.prisma.$queryRaw<Row[]>`SELECT team, count(*)::int AS matches, array_agg(DISTINCT season ORDER BY season) AS seasons FROM "HistAppearance" WHERE "playerId" = ${id} GROUP BY team ORDER BY min(season)`,
      this.prisma.histMatch.count({ where: { playerOfMatchIds: { has: id } } }),
    ]);
    const matches = apps.reduce((s, a) => s + n(a.matches), 0);
    return {
      player: { id: p.id, name: p.name },
      career: {
        matches, playerOfMatch: pom,
        batting: n(bat[0]?.inns) ? batLine(bat[0]) : null,
        bowling: n(bowl[0]?.inns) ? bowlLine(bowl[0]) : null,
        fielding: { catches: n(field[0]?.catches), stumpings: n(field[0]?.stumpings), runOuts: n(field[0]?.runOuts) },
      },
      teams: apps.map((a) => ({ team: a.team as string, matches: n(a.matches), seasons: (a.seasons as number[]).map(n) })),
    };
  }

  player(id: string) {
    return this.respond(`player:${id}`, async () => {
      const core = await this.playerCore(id);
      const [bat, bowl, field, apps, scores, figures, recent] = await Promise.all([
        this.prisma.$queryRaw<Row[]>`SELECT b.season, ${BAT_AGG} FROM "HistBatting" b WHERE b."playerId" = ${id} AND b."superOver" = false GROUP BY b.season`,
        this.prisma.$queryRaw<Row[]>`SELECT w.season, ${BOWL_AGG} FROM "HistBowling" w WHERE w."playerId" = ${id} AND w."superOver" = false GROUP BY w.season`,
        this.prisma.$queryRaw<Row[]>`SELECT season, sum(catches)::int AS catches, sum(stumpings)::int AS stumpings, sum("runOuts")::int AS "runOuts" FROM "HistFielding" WHERE "playerId" = ${id} GROUP BY season`,
        this.prisma.$queryRaw<Row[]>`SELECT season, count(*)::int AS matches, array_agg(DISTINCT team) AS teams FROM "HistAppearance" WHERE "playerId" = ${id} GROUP BY season ORDER BY season`,
        this.topScores(Prisma.sql`AND b."playerId" = ${id}`, 5),
        this.bestFigures(Prisma.sql`AND w."playerId" = ${id}`, 5),
        this.prisma.$queryRaw<Row[]>`
          SELECT m.id, m."startDate" AS date, m.season, a.team, CASE WHEN m.team1 = a.team THEN m.team2 ELSE m.team1 END AS opponent, m."resultType", m.winner, m."marginRuns", m."marginWickets", m.method, m.eliminator,
            (SELECT string_agg(b.runs::text || CASE WHEN b.out THEN '' ELSE '*' END || ' (' || b.balls || ')', ', ' ORDER BY b."inningsNo") FROM "HistBatting" b WHERE b."matchId" = m.id AND b."playerId" = a."playerId" AND b."superOver" = false) AS bat,
            (SELECT string_agg(w.wickets::text || '/' || w.runs::text, ', ' ORDER BY w."inningsNo") FROM "HistBowling" w WHERE w."matchId" = m.id AND w."playerId" = a."playerId" AND w."superOver" = false) AS bowl
          FROM "HistAppearance" a JOIN "HistMatch" m ON m.id = a."matchId" WHERE a."playerId" = ${id} ORDER BY m."startDate" DESC, m.id DESC LIMIT 10`,
      ]);
      const by = <T>(rows: Row[], f: (r: Row) => T) => new Map(rows.map((r) => [n(r.season), f(r)]));
      const bm = by(bat, batLine), wm = by(bowl, bowlLine), fm = by(field, (r) => ({ catches: n(r.catches), stumpings: n(r.stumpings), runOuts: n(r.runOuts) }));
      return {
        ...core,
        seasons: apps.map((a) => {
          const s = n(a.season);
          return { season: s, matches: n(a.matches), teams: a.teams as string[], batting: bm.get(s) ?? null, bowling: wm.get(s) ?? null, fielding: fm.get(s) ?? { catches: 0, stumpings: 0, runOuts: 0 } };
        }),
        best: { scores, figures },
        recent: recent.map((r) => ({ matchId: n(r.id), date: r.date, season: n(r.season), team: r.team as string, opponent: r.opponent as string, result: resultText(r as never), batting: (r.bat as string) ?? null, bowling: (r.bowl as string) ?? null })),
      };
    });
  }

  compare(a: string, b: string) {
    return this.respond(`compare:${a}:${b}`, async () => {
      const [pa, pb] = await Promise.all([this.playerCore(a), this.playerCore(b)]);
      const together = await this.prisma.$queryRaw<Row[]>`
        SELECT count(*) FILTER (WHERE x.team = y.team)::int AS same, count(*) FILTER (WHERE x.team <> y.team)::int AS opposed
        FROM "HistAppearance" x JOIN "HistAppearance" y ON y."matchId" = x."matchId" AND y."playerId" = ${b} WHERE x."playerId" = ${a}`;
      return { players: [pa, pb], sharedMatches: { sameTeam: n(together[0]?.same), opposingTeams: n(together[0]?.opposed) } };
    });
  }

  /* --------------------------------------------------------------- teams */

  private teamRows(name?: string) {
    const filter = name ? Prisma.sql`WHERE team = ${name}` : Prisma.empty;
    return this.prisma.$queryRaw<Row[]>`
      SELECT team, count(*)::int AS played,
        sum(CASE WHEN winner = team THEN 1 ELSE 0 END)::int AS won,
        sum(CASE WHEN "resultType" = 'win' AND winner <> team THEN 1 ELSE 0 END)::int AS lost,
        sum(CASE WHEN "resultType" = 'tie' THEN 1 ELSE 0 END)::int AS tied,
        sum(CASE WHEN "resultType" = 'tie' AND eliminator = team THEN 1 ELSE 0 END)::int AS "superOverWins",
        sum(CASE WHEN "resultType" NOT IN ('win', 'tie') THEN 1 ELSE 0 END)::int AS "noResult",
        min(season) AS first, max(season) AS last, count(DISTINCT season)::int AS seasons,
        sum(CASE WHEN stage = 'Final' AND (winner = team OR ("resultType" = 'tie' AND eliminator = team)) THEN 1 ELSE 0 END)::int AS titles,
        sum(CASE WHEN stage = 'Final' THEN 1 ELSE 0 END)::int AS finals
      FROM (SELECT team1 AS team, * FROM "HistMatch" UNION ALL SELECT team2 AS team, * FROM "HistMatch") t
      ${filter} GROUP BY team ORDER BY team`;
  }

  private teamLine(r: Row) {
    const team = r.team as string;
    return {
      team, played: n(r.played), won: n(r.won), lost: n(r.lost), tied: n(r.tied), superOverWins: n(r.superOverWins), noResult: n(r.noResult),
      firstSeason: n(r.first), lastSeason: n(r.last), seasons: n(r.seasons), titles: n(r.titles), finals: n(r.finals),
      alsoAppearsAs: RENAMED_SIDES.find((g) => g.includes(team))?.filter((x) => x !== team) ?? [],
    };
  }

  teams() {
    return this.respond("teams", async () => ({ teams: (await this.teamRows()).map((r) => this.teamLine(r)), groupingNote: "“Also appears as” links are a PlayNexus grouping of renamed franchises, not part of the Cricsheet data. Statistics are never merged across names." }));
  }

  team(name: string, vs?: string) {
    return this.respond(`team:${name}:${vs ?? ""}`, async () => {
      const [row] = await this.teamRows(name);
      if (!row) throw new NotFoundException("Team not found in the imported data");
      const tossRows = this.prisma.histMatch.findMany({ where: { OR: [{ team1: name }, { team2: name }] }, select: { venue: true, team1: true, team2: true, tossWinner: true, tossDecision: true, winner: true } });
      const [h2h, seasons, bats, bowls, highest, tossMatches] = await Promise.all([
        this.prisma.$queryRaw<Row[]>`
          SELECT CASE WHEN team1 = ${name} THEN team2 ELSE team1 END AS opponent, count(*)::int AS played,
            sum(CASE WHEN winner = ${name} OR ("resultType" = 'tie' AND eliminator = ${name}) THEN 1 ELSE 0 END)::int AS won,
            sum(CASE WHEN (winner IS NOT NULL AND winner <> ${name}) OR ("resultType" = 'tie' AND eliminator IS NOT NULL AND eliminator <> ${name}) THEN 1 ELSE 0 END)::int AS lost,
            sum(CASE WHEN "resultType" = 'tie' THEN 1 ELSE 0 END)::int AS tied,
            sum(CASE WHEN "resultType" NOT IN ('win', 'tie') THEN 1 ELSE 0 END)::int AS "noResult"
          FROM "HistMatch" WHERE team1 = ${name} OR team2 = ${name} GROUP BY 1 ORDER BY played DESC, opponent`,
        this.prisma.$queryRaw<Row[]>`
          SELECT season, count(*)::int AS played, sum(CASE WHEN winner = ${name} THEN 1 ELSE 0 END)::int AS won,
            sum(CASE WHEN "resultType" = 'win' AND winner <> ${name} THEN 1 ELSE 0 END)::int AS lost,
            string_agg(DISTINCT stage, ', ') AS stages,
            bool_or(stage = 'Final' AND (winner = ${name} OR ("resultType" = 'tie' AND eliminator = ${name}))) AS champion
          FROM "HistMatch" WHERE team1 = ${name} OR team2 = ${name} GROUP BY season ORDER BY season`,
        this.topBatters(Prisma.sql`AND b.team = ${name}`, "runs", 5),
        this.topBowlers(Prisma.sql`AND w.team = ${name}`, 5),
        this.teamTotals(Prisma.sql`AND i.team = ${name}`, "high", 5),
        tossRows,
      ]);
      let matches: unknown[] = [];
      if (vs) {
        const list = await this.prisma.histMatch.findMany({
          where: { OR: [{ team1: name, team2: vs }, { team1: vs, team2: name }] }, orderBy: { startDate: "desc" },
          select: { id: true, season: true, startDate: true, venue: true, stage: true, resultType: true, winner: true, marginRuns: true, marginWickets: true, method: true, eliminator: true, team1: true, team2: true },
        });
        matches = list.map((m) => ({ id: m.id, season: m.season, date: m.startDate, venue: m.venue, stage: m.stage, teams: [m.team1, m.team2], result: resultText(m) }));
      }
      return {
        team: this.teamLine(row),
        headToHead: h2h.map((h) => ({ opponent: h.opponent as string, played: n(h.played), won: n(h.won), lost: n(h.lost), tied: n(h.tied), noResult: n(h.noResult) })),
        seasons: seasons.map((s) => ({ season: n(s.season), played: n(s.played), won: n(s.won), lost: n(s.lost), playoffStages: (s.stages as string | null) ?? null, champion: !!s.champion })),
        topRunScorers: bats, topWicketTakers: bowls, highestTotals: highest,
        toss: tossForTeam(tossMatches, name),
        vs: vs ?? null, vsMatches: matches,
      };
    });
  }

  /* -------------------------------------------------------------- venues */

  venues() {
    return this.respond("venues", async () => {
      const rows = await this.prisma.$queryRaw<Row[]>`
        SELECT m.venue, min(m.city) AS city, count(*)::int AS matches, min(m.season) AS first, max(m.season) AS last,
          avg(i1.runs) FILTER (WHERE m."resultType" <> 'no result' AND m.method IS NULL) AS "avgFirst",
          max(i1.runs) AS "highestFirst",
          sum(CASE WHEN m.winner IS NOT NULL AND m.winner = i1.team THEN 1 ELSE 0 END)::int AS "battingFirstWins",
          sum(CASE WHEN m.winner IS NOT NULL AND m.winner <> i1.team THEN 1 ELSE 0 END)::int AS "chasingWins"
        FROM "HistMatch" m LEFT JOIN "HistInnings" i1 ON i1."matchId" = m.id AND i1.number = 1
        GROUP BY m.venue ORDER BY matches DESC, m.venue`;
      const toss = tossByVenue(await this.prisma.histMatch.findMany({ select: { venue: true, team1: true, team2: true, tossWinner: true, tossDecision: true, winner: true } }));
      return {
        venues: rows.map((r) => ({ venue: r.venue as string, city: (r.city as string) ?? null, matches: n(r.matches), firstSeason: n(r.first), lastSeason: n(r.last), averageFirstInnings: r.avgFirst == null ? null : Math.round(n(r.avgFirst)), highestFirstInnings: nOrNull(r.highestFirst), battingFirstWins: n(r.battingFirstWins), chasingWins: n(r.chasingWins), toss: toss.get(r.venue as string) ?? null })),
        note: "Venue names are shown exactly as recorded in the data; the same ground can appear under more than one name.",
      };
    });
  }

  /* ------------------------------------------------------------- records */

  records() {
    return this.respond("records", async () => {
      const [mostRuns, mostWickets, mostSixes, highestScores, bestFigures, highestTotals, lowestTotals, fifties, hundreds, sixesInnings, catches, economy, strikeRate] = await Promise.all([
        this.topBatters(Prisma.empty, "runs", 10),
        this.topBowlers(Prisma.empty, 10),
        this.topBatters(Prisma.empty, "sixes", 10),
        this.topScores(Prisma.empty, 10),
        this.bestFigures(Prisma.empty, 10),
        this.teamTotals(Prisma.empty, "high", 10),
        this.teamTotals(Prisma.empty, "low", 10),
        this.fastest("ballsTo50", 10),
        this.fastest("ballsTo100", 10),
        this.topScoresBy("sixes", 10),
        this.prisma.$queryRaw<Row[]>`SELECT f."playerId", p.name, sum(f.catches)::int AS catches, sum(f.stumpings)::int AS stumpings FROM "HistFielding" f JOIN "HistPlayer" p ON p.id = f."playerId" GROUP BY f."playerId", p.name ORDER BY catches DESC, stumpings DESC LIMIT 10`,
        this.prisma.$queryRaw<Row[]>`SELECT w."playerId", p.name, sum(w.balls)::int AS balls, sum(w.runs)::int AS runs, sum(w.wickets)::int AS wickets FROM "HistBowling" w JOIN "HistPlayer" p ON p.id = w."playerId" WHERE w."superOver" = false GROUP BY w."playerId", p.name HAVING sum(w.balls) >= 1200 ORDER BY sum(w.runs)::float / sum(w.balls) ASC LIMIT 10`,
        this.prisma.$queryRaw<Row[]>`SELECT b."playerId", p.name, sum(b.balls)::int AS balls, sum(b.runs)::int AS runs FROM "HistBatting" b JOIN "HistPlayer" p ON p.id = b."playerId" WHERE b."superOver" = false GROUP BY b."playerId", p.name HAVING sum(b.balls) >= 1000 ORDER BY sum(b.runs)::float / sum(b.balls) DESC LIMIT 10`,
      ]);
      return {
        mostRuns, mostWickets, mostSixes, highestScores, bestFigures, highestTotals, lowestTotals,
        fastestFifties: fifties, fastestHundreds: hundreds, mostSixesInnings: sixesInnings,
        mostCatches: catches.map((r) => ({ playerId: r.playerId as string, name: r.name as string, catches: n(r.catches), stumpings: n(r.stumpings) })),
        bestEconomy: economy.map((r) => ({ playerId: r.playerId as string, name: r.name as string, balls: n(r.balls), overs: ballsToOvers(n(r.balls)), runs: n(r.runs), wickets: n(r.wickets), economy: econ(n(r.runs), n(r.balls)) })),
        bestStrikeRate: strikeRate.map((r) => ({ playerId: r.playerId as string, name: r.name as string, balls: n(r.balls), runs: n(r.runs), strikeRate: sr(n(r.runs), n(r.balls)) })),
        qualifications: { bestEconomy: "minimum 200 overs (1200 legal balls)", bestStrikeRate: "minimum 1000 balls faced", lowestTotals: "completed (bowled-out) innings only", fastest: "balls faced when the milestone was reached, from ball-by-ball data" },
      };
    });
  }

  private async fastest(col: "ballsTo50" | "ballsTo100", limit: number) {
    const c = Prisma.raw(`b."${col}"`);
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT b."playerId", p.name, b.team, ${c} AS balls, b.runs, b."matchId", m.season, m."startDate" AS date, CASE WHEN m.team1 = b.team THEN m.team2 ELSE m.team1 END AS opponent
      FROM "HistBatting" b JOIN "HistPlayer" p ON p.id = b."playerId" JOIN "HistMatch" m ON m.id = b."matchId"
      WHERE b."superOver" = false AND ${c} IS NOT NULL ORDER BY ${c} ASC, m."startDate" ASC LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, team: r.team as string, opponent: r.opponent as string, balls: n(r.balls), finalScore: n(r.runs), matchId: n(r.matchId), season: n(r.season), date: r.date }));
  }

  private async topScoresBy(col: "sixes", limit: number) {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT b."playerId", p.name, b.team, b.sixes, b.runs, b.balls, b.out, b."matchId", m.season, m."startDate" AS date, CASE WHEN m.team1 = b.team THEN m.team2 ELSE m.team1 END AS opponent
      FROM "HistBatting" b JOIN "HistPlayer" p ON p.id = b."playerId" JOIN "HistMatch" m ON m.id = b."matchId"
      WHERE b."superOver" = false ORDER BY b.${Prisma.raw(`"${col}"`)} DESC, b.runs DESC LIMIT ${limit}`;
    return rows.map((r) => ({ playerId: r.playerId as string, name: r.name as string, team: r.team as string, opponent: r.opponent as string, sixes: n(r.sixes), runs: n(r.runs), balls: n(r.balls), notOut: !r.out, matchId: n(r.matchId), season: n(r.season), date: r.date }));
  }

  /* --------------------------------------------------------------- admin */

  async adminImports() {
    const [imports, coverage, latest] = await Promise.all([
      this.prisma.histImport.findMany({ orderBy: { startedAt: "desc" }, take: 30, omit: { licence: true, failures: true } }),
      this.prisma.$queryRaw<Row[]>`SELECT season, count(*)::int AS matches, sum(CASE WHEN stage IS NULL THEN 1 ELSE 0 END)::int AS league, bool_or(stage = 'Final') AS final FROM "HistMatch" GROUP BY season ORDER BY season`,
      this.prisma.histImport.findFirst({ where: { status: { in: ["SUCCEEDED", "FAILED"] } }, orderBy: { startedAt: "desc" }, select: { id: true, status: true, failures: true } }),
    ]);
    const [players, matches] = await Promise.all([this.prisma.histPlayer.count(), this.prisma.histMatch.count()]);
    return {
      source: await this.source(),
      imports,
      totals: { matches, players },
      coverage: coverage.map((c) => ({ season: n(c.season), matches: n(c.matches), leagueMatches: n(c.league), finalInData: !!c.final })),
      latestFailures: latest ? { importId: latest.id, status: latest.status, items: ((latest.failures as unknown[]) ?? []).slice(0, 100) } : null,
    };
  }
}
