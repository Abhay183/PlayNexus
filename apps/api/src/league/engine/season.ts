/**
 * NPL season logic (MIRRORED – see types.ts): fixtures, points table + NRR, playoffs,
 * player season stats and awards. Pure functions over match results / scorecards.
 */
import { rngFromKey } from "./rng";
import { indexRoster } from "./roster";
import { matchMvpPoints, type Scorecard } from "./scorecard";
import type { MatchResult, Roster } from "./types";

export type SeasonLength = "QUICK" | "FULL";
/** KO = a custom-tournament knockout round before the final (see competition.ts). */
export type Stage = "LEAGUE" | "Q1" | "ELIM" | "Q2" | "FINAL" | "KO";
export const STAGES: readonly Stage[] = ["LEAGUE", "Q1", "ELIM", "Q2", "FINAL", "KO"];
export const POINTS_WIN = 2;
export const POINTS_LOSS = 0;

/**
 * Points rule (season config). Defaults: win 2, tie 1, no result 1, loss 0.
 *  - A tie decided by a Super Over is a win / loss for points (the Tied column still counts it).
 *  - `tie` points are given when the season's tie rule is "shared" (league matches that end level are not
 *    decided by a Super Over – playoffs always are).
 *  - `noResult` is stored for completeness, but NPL has no rain / abandonment, so a no-result can't happen
 *    and the table has no NR column.
 */
export interface PointsRule { win: number; tie: number; noResult: number; loss: number }
export const DEFAULT_POINTS_RULE: PointsRule = { win: 2, tie: 1, noResult: 1, loss: 0 };

/** Validates a points rule: whole numbers 0..10, win > loss, tie between loss and win. */
export function validatePointsRule(x: unknown): string | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return "Invalid points rule";
  const r = x as Record<string, unknown>;
  const keys = ["win", "tie", "noResult", "loss"];
  if (Object.keys(r).length !== 4 || !keys.every((k) => Number.isInteger(r[k]) && (r[k] as number) >= 0 && (r[k] as number) <= 10)) return "Points must be whole numbers from 0 to 10";
  const { win, tie, noResult, loss } = r as unknown as PointsRule;
  if (win <= loss) return "A win must be worth more than a loss";
  if (tie < loss || tie > win || noResult < loss || noResult > win) return "Tie / no-result points must be between loss and win points";
  return null;
}

export interface Fixture { stage: Stage; matchday: number; home: string; away: string }

/** Placeholder opponent used to give odd-sized leagues a bye each matchday (never stored). */
const BYE = "\u0000bye";

/** League games each team plays: n − 1 (QUICK) or 2(n − 1) (FULL) – also true for odd n (one bye per round). */
export function leagueGamesPerTeam(teams: number, length: SeasonLength): number {
  return (teams - 1) * (length === "FULL" ? 2 : 1);
}

/**
 * Round-robin fixtures (circle method). QUICK = each pair once, FULL = each pair twice with
 * home/away reversed. Even n: n−1 matchdays per round and every team plays every matchday.
 * Odd n (5, 7, 9, 11): a bye is added, so there are n matchdays per round and one team rests
 * each matchday. Home games are balanced (single round: ⌊(n−1)/2⌋ or ⌈(n−1)/2⌉ each).
 */
export function generateFixtures(teamIds: readonly string[], length: SeasonLength, seed: string): Fixture[] {
  if (teamIds.length < 2) throw new Error("Need at least two teams");
  if (new Set(teamIds).size !== teamIds.length || teamIds.includes(BYE)) throw new Error("Team ids must be unique");
  const arr = teamIds.length % 2 === 0 ? [...teamIds] : [...teamIds, BYE];
  const n = arr.length;
  const rng = rngFromKey(`${seed}|fixtures`);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  const rounds = n - 1;
  const first: Fixture[] = [];
  let rot = arr.slice(1);
  for (let r = 0; r < rounds; r++) {
    const line = [arr[0], ...rot];
    for (let i = 0; i < n / 2; i++) {
      const a = line[i], b = line[n - 1 - i];
      const aHome = i === 0 ? r % 2 === 0 : (r + i) % 2 === 1;
      first.push({ stage: "LEAGUE", matchday: r + 1, home: aHome ? a : b, away: aHome ? b : a });
    }
    rot = [rot[rot.length - 1], ...rot.slice(0, -1)];
  }
  if (n !== teamIds.length) {
    for (let i = first.length - 1; i >= 0; i--) if (first[i].home === BYE || first[i].away === BYE) first.splice(i, 1);
  }
  balanceHome(first, teamIds);
  if (length === "QUICK") return first;
  const second = first.map((f) => ({ stage: "LEAGUE" as const, matchday: f.matchday + rounds, home: f.away, away: f.home }));
  return [...first, ...second];
}

/** Flips fixtures until every team has ⌊g/2⌋..⌈g/2⌉ home games (g = games per team). */
function balanceHome(fx: Fixture[], teams: readonly string[]) {
  const g = teams.length - 1;
  const lo = Math.floor(g / 2), hi = Math.ceil(g / 2);
  const home = new Map(teams.map((t) => [t, 0]));
  for (const f of fx) home.set(f.home, home.get(f.home)! + 1);
  for (let guard = 0; guard < 500; guard++) {
    const f = fx.find((x) => home.get(x.home)! > hi && home.get(x.away)! < hi) ?? fx.find((x) => home.get(x.home)! > lo && home.get(x.away)! < lo);
    if (!f) break;
    home.set(f.home, home.get(f.home)! - 1);
    home.set(f.away, home.get(f.away)! + 1);
    [f.home, f.away] = [f.away, f.home];
  }
}

/* ------------------------------ points table / NRR ------------------------------ */

export interface ResultRecord { home: string; away: string; result: MatchResult }

export interface TableRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  /** Main-innings ties (decided by a Super Over, or shared under the "shared" tie rule). */
  tied: number;
  points: number;
  runsFor: number;
  /** Balls faced for NRR (full quota when bowled out). */
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  /** Net run rate, unrounded (display with 3 dp). */
  nrr: number;
  /** Most recent last ("T" = shared tie). */
  form: ("W" | "L" | "T")[];
  position: number;
}

/**
 * NRR = (runs scored ÷ overs faced) − (runs conceded ÷ overs bowled), overs = balls / 6.
 * A side bowled out counts as having faced its full quota of overs. Super overs are excluded.
 */
export function netRunRate(runsFor: number, ballsFaced: number, runsAgainst: number, ballsBowled: number): number {
  const f = ballsFaced > 0 ? runsFor / (ballsFaced / 6) : 0;
  const a = ballsBowled > 0 ? runsAgainst / (ballsBowled / 6) : 0;
  return f - a;
}

/** Sorted points table: points, then NRR, then head-to-head wins among the tied teams, then team id. */
export function computeTable(teamIds: readonly string[], results: readonly ResultRecord[], rule: PointsRule = DEFAULT_POINTS_RULE): TableRow[] {
  const rows = new Map<string, TableRow>(teamIds.map((t) => [t, { teamId: t, played: 0, won: 0, lost: 0, tied: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0, form: [], position: 0 }]));
  for (const { home, away, result } of results) {
    for (const [t, o] of [[home, away], [away, home]] as const) {
      const row = rows.get(t);
      if (!row) continue;
      const mine = result.teams[t], theirs = result.teams[o];
      row.played += 1;
      if (result.type === "tie") { row.tied += 1; row.points += rule.tie; row.form.push("T"); }
      else {
        if (result.superOvers > 0) row.tied += 1;
        if (result.winner === t) { row.won += 1; row.points += rule.win; row.form.push("W"); }
        else { row.lost += 1; row.points += rule.loss; row.form.push("L"); }
      }
      if (mine && theirs) {
        row.runsFor += mine.runs;
        row.ballsFaced += mine.nrrBalls;
        row.runsAgainst += theirs.runs;
        row.ballsBowled += theirs.nrrBalls;
      }
    }
  }
  for (const r of rows.values()) r.nrr = netRunRate(r.runsFor, r.ballsFaced, r.runsAgainst, r.ballsBowled);
  const h2h = (t: string, group: Set<string>) => results.filter((x) => x.result.winner === t && group.has(x.result.loser)).length;
  const sorted = [...rows.values()].sort((a, b) => b.points - a.points || b.nrr - a.nrr || 0);
  // Head-to-head among teams level on points and NRR (exactly), then id for determinism.
  const out: TableRow[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].points === sorted[i].points && sorted[j].nrr === sorted[i].nrr) j++;
    const group = sorted.slice(i, j);
    const ids = new Set(group.map((g) => g.teamId));
    group.sort((a, b) => h2h(b.teamId, ids) - h2h(a.teamId, ids) || (a.teamId < b.teamId ? -1 : 1));
    out.push(...group);
    i = j;
  }
  out.forEach((r, i) => (r.position = i + 1));
  for (const r of out) r.form = r.form.slice(-5);
  return out;
}

/* ------------------------------ playoffs ------------------------------ */

/** Qualifier 1 = 1st v 2nd, Eliminator = 3rd v 4th (higher seed at home). */
export function playoffStart(table: readonly TableRow[]): Fixture[] {
  const t = table.map((r) => r.teamId);
  return [
    { stage: "Q1", matchday: 0, home: t[0], away: t[1] },
    { stage: "ELIM", matchday: 0, home: t[2], away: t[3] },
  ];
}
/** Qualifier 2 = loser of Q1 (home) v winner of the Eliminator. */
export function qualifier2(q1: MatchResult, elim: MatchResult): Fixture {
  return { stage: "Q2", matchday: 0, home: q1.loser, away: elim.winner };
}
/** Final = winner of Q1 (home) v winner of Q2. */
export function finalFixture(q1: MatchResult, q2: MatchResult): Fixture {
  return { stage: "FINAL", matchday: 0, home: q1.winner, away: q2.winner };
}

/* ------------------------------ player stats ------------------------------ */

export interface PlayerSeasonStats {
  playerId: string;
  teamId: string;
  name: string;
  matches: number;
  // batting
  innings: number;
  runs: number;
  balls: number;
  notOuts: number;
  highScore: number;
  highScoreNotOut: boolean;
  /** null when never dismissed. */
  average: number | null;
  strikeRate: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  // bowling
  bowlBalls: number;
  overs: string;
  wickets: number;
  runsConceded: number;
  economy: number | null;
  bowlAverage: number | null;
  bowlStrikeRate: number | null;
  /** Best figures "4/21". */
  best: string | null;
  bestWickets: number;
  bestRuns: number;
  threeW: number;
  fiveW: number;
  dots: number;
  maidens: number;
  // fielding
  catches: number;
  stumpings: number;
  runOuts: number;
  /** Season MVP points (sum of per-match points – see scorecard.ts matchMvpPoints). */
  mvp: number;
  potm: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Aggregates season stats from completed scorecards (main innings only – super overs excluded). */
export function aggregateStats(cards: readonly Scorecard[], roster: Roster): PlayerSeasonStats[] {
  const idx = indexRoster(roster);
  const m = new Map<string, PlayerSeasonStats>();
  const get = (id: string): PlayerSeasonStats => {
    let s = m.get(id);
    if (!s) {
      const p = idx.player(id);
      s = {
        playerId: id, teamId: p?.teamId ?? "", name: p?.name ?? id, matches: 0, innings: 0, runs: 0, balls: 0, notOuts: 0, highScore: 0, highScoreNotOut: false,
        average: null, strikeRate: 0, fours: 0, sixes: 0, fifties: 0, hundreds: 0, bowlBalls: 0, overs: "0.0", wickets: 0, runsConceded: 0, economy: null,
        bowlAverage: null, bowlStrikeRate: null, best: null, bestWickets: -1, bestRuns: 0, threeW: 0, fiveW: 0, dots: 0, maidens: 0, catches: 0, stumpings: 0,
        runOuts: 0, mvp: 0, potm: 0,
      };
      m.set(id, s);
    }
    return s;
  };
  for (const card of cards) {
    for (const ids of Object.values(card.xi)) for (const id of ids) get(id).matches += 1;
    if (card.playerOfMatch) get(card.playerOfMatch).potm += 1;
    for (const [id, pts] of matchMvpPoints(card)) get(id).mvp += pts;
    for (const inn of card.innings) {
      for (const b of inn.batting) {
        const s = get(b.playerId);
        s.innings += 1;
        s.runs += b.runs;
        s.balls += b.balls;
        s.fours += b.fours;
        s.sixes += b.sixes;
        if (!b.out) s.notOuts += 1;
        if (b.runs > s.highScore || (b.runs === s.highScore && !b.out)) { s.highScore = b.runs; s.highScoreNotOut = !b.out; }
        if (b.runs >= 100) s.hundreds += 1;
        else if (b.runs >= 50) s.fifties += 1;
      }
      for (const w of inn.bowling) {
        const s = get(w.playerId);
        s.bowlBalls += w.balls;
        s.wickets += w.wickets;
        s.runsConceded += w.runs;
        s.dots += w.dots;
        s.maidens += w.maidens;
        if (w.wickets >= 5) s.fiveW += 1;
        else if (w.wickets >= 3) s.threeW += 1;
        if (w.wickets > s.bestWickets || (w.wickets === s.bestWickets && w.runs < s.bestRuns)) { s.bestWickets = w.wickets; s.bestRuns = w.runs; }
      }
      for (const [id, f] of Object.entries(inn.fielding)) {
        const s = get(id);
        s.catches += f.catches;
        s.stumpings += f.stumpings;
        s.runOuts += f.runOuts;
      }
    }
  }
  for (const s of m.values()) {
    const outs = s.innings - s.notOuts;
    s.average = outs > 0 ? r2(s.runs / outs) : null;
    s.strikeRate = s.balls ? r2((s.runs * 100) / s.balls) : 0;
    s.overs = `${Math.floor(s.bowlBalls / 6)}.${s.bowlBalls % 6}`;
    s.economy = s.bowlBalls ? r2((s.runsConceded * 6) / s.bowlBalls) : null;
    s.bowlAverage = s.wickets ? r2(s.runsConceded / s.wickets) : null;
    s.bowlStrikeRate = s.wickets ? r2(s.bowlBalls / s.wickets) : null;
    s.best = s.bestWickets >= 0 ? `${s.bestWickets}/${s.bestRuns}` : null;
  }
  return [...m.values()];
}

/* ------------------------------ awards ------------------------------ */

export interface AwardEntry { playerId: string; teamId: string; name: string; value: number; detail: string }
export interface SeasonAwards {
  /** Run leader (internal key kept for stored seasons; display name = dataset awards.runLeader.name). */
  goldBat: AwardEntry | null;
  /** Wicket leader (display name = dataset awards.wicketLeader.name). */
  goldBall: AwardEntry | null;
  mvp: AwardEntry | null;
  /** Best MVP points among players aged 23 or under. */
  emerging: AwardEntry | null;
}

export const EMERGING_MAX_AGE = 23;

export function leaders(stats: readonly PlayerSeasonStats[]) {
  const runs = [...stats].filter((s) => s.runs > 0).sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate || a.balls - b.balls || (a.playerId < b.playerId ? -1 : 1));
  const wickets = [...stats].filter((s) => s.wickets > 0).sort((a, b) => b.wickets - a.wickets || (a.economy ?? 99) - (b.economy ?? 99) || (a.playerId < b.playerId ? -1 : 1));
  const mvp = [...stats].filter((s) => s.mvp > 0).sort((a, b) => b.mvp - a.mvp || (a.playerId < b.playerId ? -1 : 1));
  const sixes = [...stats].filter((s) => s.sixes > 0).sort((a, b) => b.sixes - a.sixes || b.runs - a.runs || (a.playerId < b.playerId ? -1 : 1));
  return { runs, wickets, mvp, sixes };
}

/**
 * Internal keys (display names come from the dataset's `awards`, e.g. "Run Leader Cap"):
 * goldBat = run leader: most runs (tie: higher strike rate, then fewer balls).
 * goldBall = wicket leader: most wickets (tie: lower economy).
 * mvp = most season MVP points (see matchMvpPoints). emerging = best MVP aged ≤ 23.
 */
export function computeAwards(stats: readonly PlayerSeasonStats[], roster: Roster): SeasonAwards {
  const idx = indexRoster(roster);
  const l = leaders(stats);
  const entry = (s: PlayerSeasonStats | undefined, value: number, detail: string): AwardEntry | null => (s ? { playerId: s.playerId, teamId: s.teamId, name: s.name, value, detail } : null);
  const bat = l.runs[0], ball = l.wickets[0], mvp = l.mvp[0];
  const emerging = l.mvp.find((s) => (idx.player(s.playerId)?.age ?? 99) <= EMERGING_MAX_AGE);
  return {
    goldBat: bat ? entry(bat, bat.runs, `${bat.runs} runs, SR ${bat.strikeRate}`) : null,
    goldBall: ball ? entry(ball, ball.wickets, `${ball.wickets} wickets, econ ${ball.economy}`) : null,
    mvp: mvp ? entry(mvp, mvp.mvp, `${mvp.mvp} pts`) : null,
    emerging: emerging ? entry(emerging, emerging.mvp, `${emerging.mvp} pts`) : null,
  };
}
