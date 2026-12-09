/**
 * Custom tournaments (MIRRORED – see types.ts). Pure and deterministic.
 *
 * Formats (3–12 teams from a dataset, the user controls exactly one):
 *  - KNOCKOUT: single elimination. The bracket has P = next power of two slots in the standard seeded order
 *    (1 v P, 2 v P−1 … with 1 and 2 in opposite halves); the P − n missing seeds are byes, so the top seeds
 *    skip round 1. Seeding by squad strength or random (from the tournament seed).
 *  - ROUND_ROBIN: single or double round robin (season fixture generator), then nothing (top of the table wins),
 *    a final (1st v 2nd) or IPL-style playoffs (Q1 1v2, Eliminator 3v4, Q2, Final – the season playoff code).
 *  - GROUPS: two groups (≥ 6 teams, snake-seeded: 1→A, 2→B, 3→B, 4→A …), single or double round robin in each,
 *    then semi-finals A1 v B2 and B1 v A2, then the final.
 * Group / league tables use the season table: points, net run rate, head-to-head, then team id.
 * Knockout and playoff ties are always decided by a Super Over (the service sets MatchConfig.tie).
 */
import { rngFromKey } from "./rng";
import { indexRoster } from "./roster";
import { batScore, bowlScore, suggestXI } from "./rules";
import {
  computeTable, finalFixture, generateFixtures, playoffStart, qualifier2, DEFAULT_POINTS_RULE,
  type Fixture, type PointsRule, type ResultRecord, type Stage, type TableRow,
} from "./season";
import type { MatchResult, Player, Roster } from "./types";

export const FORMATS = ["KNOCKOUT", "ROUND_ROBIN", "GROUPS"] as const;
export type CompetitionFormat = (typeof FORMATS)[number];
export const SEEDINGS = ["STRENGTH", "RANDOM"] as const;
export type Seeding = (typeof SEEDINGS)[number];
/** What follows a round robin: nothing (table winner), a final (top 2) or playoffs (top 4). */
export const RR_FINISHES = ["NONE", "FINAL", "PLAYOFFS"] as const;
export type RoundRobinFinish = (typeof RR_FINISHES)[number];

export const COMPETITION_LIMITS = { minTeams: 3, maxTeams: 12, groupsMinTeams: 6, playoffsMinTeams: 4, nameMin: 3, nameMax: 40 } as const;
export const GROUP_IDS = ["A", "B"] as const;

export interface CompetitionOptions {
  format: CompetitionFormat;
  teamIds: readonly string[];
  seeding: Seeding;
  /** Round-robin legs (ROUND_ROBIN / GROUPS); KNOCKOUT is always 1. */
  rounds: 1 | 2;
  /** ROUND_ROBIN only; "NONE" for the other formats. */
  finish: RoundRobinFinish;
}

/** Stored on the tournament (LeagueSeason.structure). Immutable after creation. */
export interface CompetitionStructure {
  v: 1;
  format: CompetitionFormat;
  seeding: Seeding;
  rounds: 1 | 2;
  finish: RoundRobinFinish;
  /** All teams in seed order (index 0 = top seed). */
  seeds: string[];
  /** GROUPS: the two groups, each in seed order. Empty otherwise. */
  groups: { id: string; teams: string[] }[];
  /** KNOCKOUT: bracket slots (length = power of two), null = bye. Empty otherwise (group semis are built from the tables). */
  bracket: (string | null)[];
}

export function validateCompetitionOptions(o: CompetitionOptions, knownTeams: readonly string[]): string | null {
  if (!FORMATS.includes(o.format)) return "Unknown format";
  if (!SEEDINGS.includes(o.seeding)) return "Unknown seeding";
  if (o.rounds !== 1 && o.rounds !== 2) return "Rounds must be 1 or 2";
  if (!RR_FINISHES.includes(o.finish)) return "Unknown finish";
  const ids = o.teamIds;
  const { minTeams, maxTeams, groupsMinTeams, playoffsMinTeams } = COMPETITION_LIMITS;
  if (!Array.isArray(ids) || ids.length < minTeams || ids.length > maxTeams) return `Pick ${minTeams} to ${maxTeams} teams`;
  if (new Set(ids).size !== ids.length) return "Each team can only be picked once";
  const known = new Set(knownTeams);
  if (ids.some((t) => !known.has(t))) return "Unknown team";
  if (o.format === "KNOCKOUT" && o.rounds !== 1) return "A knockout has a single round";
  if (o.format !== "ROUND_ROBIN" && o.finish !== "NONE") return "Only a round robin has a final / playoffs option";
  if (o.format === "GROUPS" && ids.length < groupsMinTeams) return `Groups need at least ${groupsMinTeams} teams`;
  if (o.format === "ROUND_ROBIN" && o.finish === "PLAYOFFS" && ids.length < playoffsMinTeams) return `Playoffs need at least ${playoffsMinTeams} teams`;
  return null;
}

/**
 * Squad strength used for seeding: mean batting score of the suggested XI's top 7 batters plus mean bowling
 * score of its top 5 bowling options (the same numbers the UI's strength bars show).
 */
export function teamStrength(roster: Roster, teamId: string): number {
  const idx = indexRoster(roster);
  const xi = suggestXI(roster, teamId).players.map((id) => idx.player(id)).filter((p): p is Player => !!p);
  const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const bat = xi.map((p) => batScore(p.r)).sort((a, b) => b - a).slice(0, 7);
  const bowl = xi.filter((p) => p.bowl !== "none" && p.role !== "WK").map((p) => bowlScore(p.r)).sort((a, b) => b - a).slice(0, 5);
  return avg(bat) + avg(bowl);
}

/** Teams in seed order: by strength (ties: id) or a seeded shuffle (independent of the input order). */
export function seedTeams(teamIds: readonly string[], seeding: Seeding, roster: Roster, seed: string): string[] {
  const ids = [...teamIds].sort();
  if (seeding === "STRENGTH") {
    const s = new Map(ids.map((t) => [t, teamStrength(roster, t)]));
    return ids.sort((a, b) => s.get(b)! - s.get(a)! || (a < b ? -1 : 1));
  }
  const rng = rngFromKey(`${seed}|seeding`);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Standard seeded bracket order (1-based seeds by slot): 2 → [1,2]; 4 → [1,4,2,3]; 8 → [1,8,4,5,2,7,3,6]. */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Bracket slots for seeded teams: seeds beyond the team count are byes (null), so the top seeds get them. */
export function knockoutSlots(seeds: readonly string[]): (string | null)[] {
  const size = Math.max(2, nextPowerOfTwo(seeds.length));
  return bracketOrder(size).map((s) => (s <= seeds.length ? seeds[s - 1] : null));
}

/** Snake seeding into two groups: 1→A, 2→B, 3→B, 4→A, 5→A, 6→B … */
export function assignGroups(seeds: readonly string[]): { id: string; teams: string[] }[] {
  const groups = GROUP_IDS.map((id) => ({ id: id as string, teams: [] as string[] }));
  seeds.forEach((t, i) => {
    const lap = Math.floor(i / 2);
    const g = lap % 2 === 0 ? i % 2 : 1 - (i % 2);
    groups[g].teams.push(t);
  });
  return groups;
}

export function buildCompetition(o: CompetitionOptions, roster: Roster, seed: string): CompetitionStructure {
  const seeds = seedTeams(o.teamIds, o.seeding, roster, seed);
  return {
    v: 1, format: o.format, seeding: o.seeding, rounds: o.format === "KNOCKOUT" ? 1 : o.rounds, finish: o.format === "ROUND_ROBIN" ? o.finish : "NONE",
    seeds,
    groups: o.format === "GROUPS" ? assignGroups(seeds) : [],
    bracket: o.format === "KNOCKOUT" ? knockoutSlots(seeds) : [],
  };
}

/**
 * Tournament names are plain text: Unicode-normalised, control characters removed, whitespace collapsed,
 * 3–40 characters of letters, digits, spaces and . , ' ’ & ( ) ! ? : # + - only (so never any HTML).
 */
export function sanitizeCompetitionName(raw: unknown): { name: string } | { error: string } {
  if (typeof raw !== "string") return { error: "Give the tournament a name" };
  const name = raw.normalize("NFKC").replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim();
  const { nameMin, nameMax } = COMPETITION_LIMITS;
  if (name.length < nameMin || name.length > nameMax) return { error: `The name must be ${nameMin}–${nameMax} characters` };
  if (!/^[\p{L}\p{M}\p{N} .,'’&()!?:#+-]+$/u.test(name)) return { error: "Use letters, numbers, spaces and simple punctuation only" };
  return { name };
}

/* ------------------------------ knockout brackets ------------------------------ */

/** "Final", "Semi-final", "Quarter-final", "Round of 16" by the number of teams in the round. */
export function knockoutRoundName(teamsInRound: number): string {
  if (teamsInRound <= 2) return "Final";
  if (teamsInRound === 4) return "Semi-final";
  if (teamsInRound === 8) return "Quarter-final";
  return `Round of ${teamsInRound}`;
}

export interface BracketMatch {
  round: number;
  slot: number;
  /** Upper / lower side of the bracket (null = still to be decided, or a bye in round 1). */
  a: string | null;
  b: string | null;
  bye: boolean;
  /** Higher seed hosts. Both null until both sides are known. */
  home: string | null;
  away: string | null;
  winner: string | null;
}
export interface BracketRound { round: number; name: string; teams: number; matches: BracketMatch[] }

/**
 * The whole bracket from its slots and the winners so far (key `${round}:${slot}`).
 * `rank(team)` – lower is the better seed (hosts the match). Unknown or invalid winners are ignored.
 */
export function resolveBracket(slots: readonly (string | null)[], winners: Readonly<Record<string, string>>, rank: (team: string) => number): BracketRound[] {
  const size = slots.length;
  if (size < 2 || nextPowerOfTwo(size) !== size) throw new Error("Bracket size must be a power of two");
  const rounds: BracketRound[] = [];
  let prev: BracketMatch[] | null = null;
  for (let r = 1, teams = size; teams >= 2; r++, teams /= 2) {
    const matches: BracketMatch[] = [];
    for (let k = 0; k < teams / 2; k++) {
      const a: string | null = prev ? prev[2 * k].winner : slots[2 * k];
      const b: string | null = prev ? prev[2 * k + 1].winner : slots[2 * k + 1];
      const bye = !prev && (!a || !b);
      let winner: string | null = null;
      if (bye) winner = a ?? b;
      else if (a && b) {
        const w = winners[`${r}:${k}`];
        if (w === a || w === b) winner = w;
      }
      const both = !bye && !!a && !!b;
      const aHome = both && rank(a!) <= rank(b!);
      matches.push({ round: r, slot: k, a, b, bye, home: both ? (aHome ? a : b) : null, away: both ? (aHome ? b : a) : null, winner });
    }
    rounds.push({ round: r, name: knockoutRoundName(teams), teams, matches });
    prev = matches;
  }
  return rounds;
}

/* ------------------------------ fixtures & progression ------------------------------ */

export interface CompetitionFixture extends Fixture { group?: string | null; round?: number | null; slot?: number | null }
/** A stored fixture: `result` is null until it is completed. */
export interface PlayedFixture extends CompetitionFixture { result: MatchResult | null }

const legs = (rounds: 1 | 2) => (rounds === 2 ? "FULL" : "QUICK");

/** Fixtures created with the tournament: the league / group stage, or the first knockout round(s). */
export function initialCompetitionFixtures(st: CompetitionStructure, seed: string): CompetitionFixture[] {
  if (st.format === "ROUND_ROBIN") return generateFixtures(st.seeds, legs(st.rounds), seed).map((f) => ({ ...f, group: null }));
  if (st.format === "GROUPS") {
    return st.groups.flatMap((g) => generateFixtures(g.teams, legs(st.rounds), `${seed}|group-${g.id}`).map((f) => ({ ...f, group: g.id })));
  }
  return progressCompetition(st, []).create;
}

const results = (fx: readonly PlayedFixture[]): ResultRecord[] => fx.filter((f) => f.result).map((f) => ({ home: f.home, away: f.away, result: f.result! }));

/** Group tables (GROUPS), in group order. */
export function groupTables(st: CompetitionStructure, fixtures: readonly PlayedFixture[], rule: PointsRule = DEFAULT_POINTS_RULE): { id: string; table: TableRow[] }[] {
  return st.groups.map((g) => ({ id: g.id, table: computeTable(g.teams, results(fixtures.filter((f) => f.stage === "LEAGUE" && f.group === g.id)), rule) }));
}

/** The league table of a ROUND_ROBIN tournament (all teams). */
export function competitionTable(st: CompetitionStructure, fixtures: readonly PlayedFixture[], rule: PointsRule = DEFAULT_POINTS_RULE): TableRow[] {
  return computeTable(st.seeds, results(fixtures.filter((f) => f.stage === "LEAGUE")), rule);
}

/** Group semi-final slots: [A1, B2, B1, A2] (winners host). Null until the group stage is complete. */
export function groupKnockoutSlots(st: CompetitionStructure, fixtures: readonly PlayedFixture[], rule: PointsRule = DEFAULT_POINTS_RULE): string[] | null {
  const league = fixtures.filter((f) => f.stage === "LEAGUE");
  if (!league.length || league.some((f) => !f.result)) return null;
  const [A, B] = groupTables(st, fixtures, rule).map((g) => g.table.map((r) => r.teamId));
  return [A[0], B[1], B[0], A[1]];
}

/** The knockout bracket of a KNOCKOUT or GROUPS tournament (null for a round robin, or before the groups finish). */
export function competitionBracket(st: CompetitionStructure, fixtures: readonly PlayedFixture[], rule: PointsRule = DEFAULT_POINTS_RULE): BracketRound[] | null {
  const slots = st.format === "KNOCKOUT" ? st.bracket : st.format === "GROUPS" ? groupKnockoutSlots(st, fixtures, rule) : null;
  if (!slots) return null;
  const winners: Record<string, string> = {};
  for (const f of fixtures) if ((f.stage === "KO" || f.stage === "FINAL") && f.result && f.round && f.slot != null) winners[`${f.round}:${f.slot}`] = f.result.winner;
  return resolveBracket(slots, winners, bracketRank(st, slots));
}

/** Seed rank for hosting: KNOCKOUT = seed order; GROUPS = group winners first (A1, B1, then A2, B2). */
function bracketRank(st: CompetitionStructure, slots: readonly (string | null)[]): (t: string) => number {
  if (st.format === "GROUPS") {
    const order = [slots[0], slots[2], slots[3], slots[1]];
    return (t) => order.indexOf(t);
  }
  return (t) => st.seeds.indexOf(t);
}

export interface CompetitionProgress {
  /** Fixtures that can be scheduled now (not yet stored). */
  create: CompetitionFixture[];
  /** Set once the competition is decided. */
  champion: string | null;
}

/**
 * Given every stored fixture (with results so far), what to schedule next and whether there is a champion.
 * Idempotent: fixtures already stored (same stage, or same round + slot) are never returned again.
 */
export function progressCompetition(st: CompetitionStructure, fixtures: readonly PlayedFixture[], rule: PointsRule = DEFAULT_POINTS_RULE): CompetitionProgress {
  const none: CompetitionProgress = { create: [], champion: null };
  const league = fixtures.filter((f) => f.stage === "LEAGUE");
  const leagueDone = league.every((f) => !!f.result);
  const lastDay = league.length ? Math.max(...league.map((f) => f.matchday)) : 0;
  if (st.format === "KNOCKOUT" || st.format === "GROUPS") {
    if (st.format === "GROUPS" && (!league.length || !leagueDone)) return none;
    const bracket = competitionBracket(st, fixtures, rule);
    if (!bracket) return none;
    const total = bracket.length;
    const stored = new Set(fixtures.filter((f) => f.stage === "KO" || f.stage === "FINAL").map((f) => `${f.round}:${f.slot}`));
    const create: CompetitionFixture[] = [];
    for (const r of bracket) {
      for (const m of r.matches) {
        if (m.bye || !m.home || !m.away || stored.has(`${m.round}:${m.slot}`)) continue;
        create.push({ stage: m.round === total ? "FINAL" : "KO", matchday: lastDay + m.round, home: m.home, away: m.away, group: null, round: m.round, slot: m.slot });
      }
    }
    return { create, champion: bracket[total - 1].matches[0].winner };
  }
  // ROUND_ROBIN
  if (!league.length || !leagueDone) return none;
  const table = competitionTable(st, fixtures, rule);
  if (st.finish === "NONE") return { create: [], champion: table[0].teamId };
  const get = (s: Stage) => fixtures.find((f) => f.stage === s);
  const fx = (list: Fixture[], day: number): CompetitionFixture[] => list.map((f) => ({ ...f, matchday: day, group: null }));
  if (st.finish === "FINAL") {
    const fin = get("FINAL");
    if (!fin) return { create: fx([{ stage: "FINAL", matchday: 0, home: table[0].teamId, away: table[1].teamId }], lastDay + 1), champion: null };
    return { create: [], champion: fin.result?.winner ?? null };
  }
  const q1 = get("Q1"), elim = get("ELIM"), q2 = get("Q2"), fin = get("FINAL");
  if (!q1 || !elim) return { create: fx(playoffStart(table), lastDay + 1).filter((f) => !get(f.stage)), champion: null };
  if (!q2) return q1.result && elim.result ? { create: fx([qualifier2(q1.result, elim.result)], lastDay + 2), champion: null } : none;
  if (!fin) return q2.result ? { create: fx([finalFixture(q1.result!, q2.result)], lastDay + 3), champion: null } : none;
  return { create: [], champion: fin.result?.winner ?? null };
}

/* ------------------------------ labels & counts ------------------------------ */

const PLAYOFF_LABEL: Partial<Record<Stage, string>> = { Q1: "Qualifier 1", ELIM: "Eliminator", Q2: "Qualifier 2", FINAL: "Final" };

/** Display label of a tournament fixture: "Group A", "League", "Quarter-final", "Qualifier 1", "Final" … */
export function competitionStageLabel(st: CompetitionStructure, f: Pick<CompetitionFixture, "stage" | "group" | "round">): string {
  if (f.stage === "LEAGUE") return f.group ? `Group ${f.group}` : "League";
  if (f.stage === "KO" || (f.stage === "FINAL" && f.round)) {
    const size = st.format === "KNOCKOUT" ? st.bracket.length : 4;
    return knockoutRoundName(size / 2 ** ((f.round ?? 1) - 1));
  }
  return PLAYOFF_LABEL[f.stage] ?? f.stage;
}

/** Matches in the whole tournament and the most the user's team can play. */
export function competitionMatchCount(format: CompetitionFormat, teams: number, rounds: 1 | 2, finish: RoundRobinFinish): { total: number; maxUser: number } {
  const rr = (n: number) => (n * (n - 1)) / 2 * rounds;
  if (format === "KNOCKOUT") return { total: teams - 1, maxUser: Math.log2(nextPowerOfTwo(teams)) };
  if (format === "GROUPS") {
    const a = Math.ceil(teams / 2), b = Math.floor(teams / 2);
    return { total: rr(a) + rr(b) + 3, maxUser: (a - 1) * rounds + 2 };
  }
  const extra = finish === "FINAL" ? 1 : finish === "PLAYOFFS" ? 4 : 0;
  return { total: rr(teams) + extra, maxUser: (teams - 1) * rounds + (finish === "FINAL" ? 1 : finish === "PLAYOFFS" ? 2 : 0) };
}

/**
 * How far a team got: "Champions", "Runner-up", the knockout / playoff round it went out in, or the
 * group / league stage – plus its final league or group position.
 */
export function competitionFinish(st: CompetitionStructure, fixtures: readonly PlayedFixture[], team: string, champion: string | null, rule: PointsRule = DEFAULT_POINTS_RULE): { reached: string; position: number | null; group: string | null } {
  let position: number | null = null, group: string | null = null;
  if (st.format === "ROUND_ROBIN") position = competitionTable(st, fixtures, rule).find((r) => r.teamId === team)?.position ?? null;
  if (st.format === "GROUPS") {
    for (const g of groupTables(st, fixtures, rule)) {
      const row = g.table.find((r) => r.teamId === team);
      if (row) { position = row.position; group = g.id; }
    }
  }
  if (champion === team) return { reached: "Champions", position, group };
  const ko = fixtures.filter((f) => f.stage !== "LEAGUE" && (f.home === team || f.away === team)).sort((a, b) => b.matchday - a.matchday);
  if (!ko.length) return { reached: st.format === "GROUPS" ? "Group stage" : st.format === "KNOCKOUT" ? knockoutRoundName(st.bracket.length) : "League stage", position, group };
  const last = ko[0];
  return { reached: last.stage === "FINAL" ? "Runner-up" : competitionStageLabel(st, last), position, group };
}
