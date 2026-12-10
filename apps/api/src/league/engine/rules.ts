/**
 * NPL laws, XI validation and AI team selection (MIRRORED – see types.ts).
 */
import { indexRoster, playerOf } from "./roster";
import type { Difficulty, InningsState, Overs, Phase, Player, Ratings, Roster, XISelection } from "./types";

/**
 * Engine / outcome-model version stamped on new matches (state.v) and seasons (engineVersion).
 * v1: original model. v2: rebalanced user batting + wider Easy/Normal timing windows (model.ts).
 * Older matches keep their own version, so stored seasons and saved exhibitions replay exactly.
 * v3: bowling plans, shot families, fields, conditions. v4: monotonic difficulty (risk rises Beginner → Legend) and
 * the fielding layer (catches by style, drops, boundary saves, diving stops, misfields, run-out chances – fielding.ts).
 * v5: footwork + running calls, stump-line bowling (bowled / LBW follow the line), scoring tune, third umpire and DRS
 * (model5.ts, review.ts).
 */
export const ENGINE_VERSION = 5;
export const SUPPORTED_ENGINE_VERSIONS: readonly number[] = [1, 2, 3, 4, 5];
/** Overs allowed in engine v1–v2 (and the classic presets). */
export const OVERS_OPTIONS: readonly Overs[] = [2, 5, 10, 20];
/** Engine v3: presets shown in the UI; any whole number MIN_OVERS..MAX_OVERS is allowed. */
export const OVERS_PRESETS: readonly Overs[] = [2, 5, 10, 20, 50];
export const MIN_OVERS = 1;
export const MAX_OVERS = 50;
/** Difficulty levels per engine version (v3 adds BEGINNER and LEGEND). */
export const LEGACY_DIFFICULTIES: readonly Difficulty[] = ["EASY", "NORMAL", "HARD"];
export const DIFFICULTIES: readonly Difficulty[] = ["BEGINNER", "EASY", "NORMAL", "HARD", "LEGEND"];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { BEGINNER: "Beginner", EASY: "Easy", NORMAL: "Normal", HARD: "Hard", LEGEND: "Legend" };

/** Overs allowed for an engine version. */
export function validOvers(overs: unknown, version: number): boolean {
  if (typeof overs !== "number" || !Number.isInteger(overs)) return false;
  return version >= 3 ? overs >= MIN_OVERS && overs <= MAX_OVERS : OVERS_OPTIONS.includes(overs);
}
export const MAX_OVERSEAS = 4;
export const MIN_BOWLING_OPTIONS = 5;
export const XI_SIZE = 11;
export const MAX_SUPER_OVERS = 5;
export const SUPER_OVER_BATTERS = 3;
export const TIMING_CLAMP_MS = 400;

/** Max overs per bowler = ceil(overs / 5): 50→10, 20→4, 10→2, 5→1, 2→1. */
export function maxOversPerBowler(overs: number): number {
  return Math.ceil(overs / 5);
}

/**
 * Up to 20 overs: powerplay = first 30% of overs (min 1), death = last 20% (min 1), rest = middle.
 * Longer formats (v3 only): powerplay = first 20% (50 ov → 1–10), death = last 20% (41–50).
 */
export function phaseOf(over: number, overs: number): Phase {
  if (overs <= 1) return "death";
  const pp = Math.max(1, Math.round(overs * (overs > 20 ? 0.2 : 0.3)));
  const death = Math.max(1, Math.round(overs * 0.2));
  if (over >= overs - death) return "death";
  if (over < pp) return "powerplay";
  return "middle";
}

export const isSpin = (p: Player) => p.bowl === "off" || p.bowl === "leg" || p.bowl === "orthodox" || p.bowl === "wrist";
export const isPace = (p: Player) => p.bowl === "fast" || p.bowl === "medium";
export const canBowl = (p: Player) => p.bowl !== "none" && p.role !== "WK";
/** A genuine bowling option for XI balance: a frontline bowler or an all-rounder. */
export const isBowlingOption = (p: Player) => (p.role === "BOWL" || p.role === "AR") && p.bowl !== "none";

/**
 * Difficulty: AI players' ratings are shifted (Easy −7, Normal 0, Hard +5) in matches against the user.
 * User-side tuning lives in model.ts (timing windows, accuracy tolerance, risk multiplier).
 */
export const AI_RATING_DELTA: Record<Difficulty, number> = { BEGINNER: -12, EASY: -7, NORMAL: 0, HARD: 5, LEGEND: 9 };

export function adjustedRatings(p: Player, delta: number): Ratings {
  if (!delta) return p.r;
  const c = (v: number) => (v <= 0 ? v : Math.max(1, Math.min(99, v + delta)));
  return { tech: c(p.r.tech), power: c(p.r.power), skill: c(p.r.skill), control: c(p.r.control), field: c(p.r.field) };
}

export const batScore = (r: Ratings) => r.tech * 0.6 + r.power * 0.4;
export const bowlScore = (r: Ratings) => r.skill * 0.6 + r.control * 0.4;

/* ------------------------------ XI validation ------------------------------ */

export type XIError = string;

/** Validates a playing XI (ids in batting order). Returns null when valid, else a user-facing error. */
export function validateXI(roster: Roster, teamId: string, players: unknown, keeper?: unknown): XIError | null {
  const idx = indexRoster(roster);
  if (!Array.isArray(players) || players.length !== XI_SIZE) return `Pick exactly ${XI_SIZE} players`;
  if (!players.every((p) => typeof p === "string")) return "Invalid player id";
  const ids = players as string[];
  if (new Set(ids).size !== XI_SIZE) return "A player is listed twice";
  const ps: Player[] = [];
  for (const id of ids) {
    const p = idx.player(id);
    if (!p || p.teamId !== teamId) return "Player is not in this squad";
    ps.push(p);
  }
  if (ps.filter((p) => p.overseas).length > MAX_OVERSEAS) return `At most ${MAX_OVERSEAS} overseas players`;
  if (!ps.some((p) => p.role === "WK")) return "Pick at least one wicket-keeper";
  if (ps.filter(isBowlingOption).length < MIN_BOWLING_OPTIONS) return `Pick at least ${MIN_BOWLING_OPTIONS} bowling options (bowlers or all-rounders)`;
  if (keeper !== undefined && keeper !== null) {
    if (typeof keeper !== "string" || !ids.includes(keeper)) return "Keeper must be in the XI";
    if (idx.player(keeper)!.role !== "WK") return "Keeper must be a wicket-keeper";
  }
  return null;
}

/** Player value used to rank leaders: best of batting / bowling score, all-rounders get a share of both. */
export const playerValue = (p: Player) => Math.max(batScore(p.r), bowlScore(p.r)) + (p.role === "AR" ? (batScore(p.r) + bowlScore(p.r)) / 8 : 0);

/**
 * AI captaincy (v3): captain = highest-rated player in the XI (playerValue, ties → id), vice-captain = next.
 * Leadership is cosmetic plus AI field / bowling decisions – it never changes any rating.
 */
export function pickLeaders(roster: Roster, players: string[]): { captain: string; viceCaptain: string } {
  const ranked = players.map((id) => playerOf(roster, id)).sort((a, b) => playerValue(b) - playerValue(a) || (a.id < b.id ? -1 : 1));
  return { captain: ranked[0].id, viceCaptain: ranked[1].id };
}

/** Validates captain / vice-captain for an XI. */
export function validateLeaders(players: string[], captain: unknown, viceCaptain: unknown): string | null {
  if (captain === undefined && viceCaptain === undefined) return null;
  if (typeof captain !== "string" || !players.includes(captain)) return "The captain must be in the playing XI";
  if (typeof viceCaptain !== "string" || !players.includes(viceCaptain)) return "The vice-captain must be in the playing XI";
  if (captain === viceCaptain) return "Captain and vice-captain must be different players";
  return null;
}

/** Keeper for an XI: the given one, else the best-gloved WK. */
export function pickKeeper(roster: Roster, players: string[], keeper?: string): string {
  if (keeper) return keeper;
  const wks = players.map((id) => playerOf(roster, id)).filter((p) => p.role === "WK");
  wks.sort((a, b) => b.r.field - a.r.field);
  return wks[0].id;
}

/** AI batting order: openers by technique, then hitters, all-rounders, keeper, bowlers by batting. */
export function battingOrder(roster: Roster, ids: string[]): string[] {
  const ps = ids.map((id) => playerOf(roster, id));
  const top = ps.filter((p) => p.role === "BAT" || p.role === "WK").sort((a, b) => batScore(b.r) - batScore(a.r));
  const ar = ps.filter((p) => p.role === "AR").sort((a, b) => batScore(b.r) - batScore(a.r));
  const bowl = ps.filter((p) => p.role === "BOWL").sort((a, b) => batScore(b.r) - batScore(a.r));
  // Openers: the two best-technique specialist batters; then the rest by overall batting.
  const openers = [...top].sort((a, b) => b.r.tech - a.r.tech).slice(0, 2);
  const rest = top.filter((p) => !openers.includes(p));
  return [...openers, ...rest, ...ar, ...bowl].map((p) => p.id);
}

/** AI's best XI: ≥1 WK, ≥5 bowling options (mixing pace and spin), ≤4 overseas, best batters to fill. */
export function suggestXI(roster: Roster, teamId: string): XISelection {
  const squad = indexRoster(roster).squad(teamId);
  const chosen: Player[] = [];
  const overseas = () => chosen.filter((p) => p.overseas).length;
  const add = (p: Player | undefined) => {
    if (p && !chosen.includes(p) && (!p.overseas || overseas() < MAX_OVERSEAS)) chosen.push(p);
  };
  const value = (p: Player) => Math.max(batScore(p.r), bowlScore(p.r)) + (p.role === "AR" ? (batScore(p.r) + bowlScore(p.r)) / 8 : 0);
  // Keeper.
  add([...squad].filter((p) => p.role === "WK").sort((a, b) => batScore(b.r) + b.r.field / 4 - (batScore(a.r) + a.r.field / 4))[0]);
  // Bowling options: best two spinners, best three pacers, then best remaining option.
  const options = squad.filter(isBowlingOption).sort((a, b) => value(b) - value(a));
  for (const p of options.filter(isSpin).slice(0, 2)) add(p);
  for (const p of options.filter(isPace).slice(0, 3)) add(p);
  for (const p of options) if (chosen.filter(isBowlingOption).length < MIN_BOWLING_OPTIONS + 1) add(p);
  // Batters.
  const batters = squad.filter((p) => p.role === "BAT").sort((a, b) => batScore(b.r) - batScore(a.r));
  for (const p of batters) if (chosen.length < XI_SIZE) add(p);
  // Fill with best of anything left.
  const rest = squad.filter((p) => !chosen.includes(p)).sort((a, b) => value(b) - value(a));
  for (const p of rest) if (chosen.length < XI_SIZE) add(p);
  let players = battingOrder(roster, chosen.map((p) => p.id));
  // Unusual squads (e.g. admin-edited data) can defeat the greedy pick above; fall back to the
  // minimal-overseas construction, which finds a legal XI whenever one exists.
  if (validateXI(roster, teamId, players) !== null) {
    const legal = feasibleXI(squad);
    if (legal) players = battingOrder(roster, legal.map((p) => p.id));
  }
  return { players, keeper: pickKeeper(roster, players) };
}

/**
 * A legal XI (≥1 WK, ≥5 bowling options, ≤4 overseas) or null if the squad can't field one.
 * Greedy, preferring domestic players at every step and stronger players within each group;
 * because it uses as few overseas slots as possible it succeeds whenever any legal XI exists.
 */
export function feasibleXI(squad: readonly Player[]): Player[] | null {
  const chosen: Player[] = [];
  const os = () => chosen.filter((p) => p.overseas).length;
  const value = (p: Player) => Math.max(batScore(p.r), bowlScore(p.r));
  const ranked = (ps: readonly Player[]) => [...ps].sort((a, b) => Number(a.overseas) - Number(b.overseas) || value(b) - value(a));
  const take = (p: Player) => {
    if (chosen.includes(p) || (p.overseas && os() >= MAX_OVERSEAS) || chosen.length >= XI_SIZE) return false;
    chosen.push(p);
    return true;
  };
  const wk = ranked(squad.filter((p) => p.role === "WK"))[0];
  if (!wk || !take(wk)) return null;
  for (const p of ranked(squad.filter(isBowlingOption))) if (chosen.filter(isBowlingOption).length < MIN_BOWLING_OPTIONS) take(p);
  if (chosen.filter(isBowlingOption).length < MIN_BOWLING_OPTIONS) return null;
  for (const p of ranked(squad)) take(p);
  return chosen.length === XI_SIZE ? chosen : null;
}

/* ------------------------------ bowler legality ------------------------------ */

/**
 * Can the remaining `left` overs be bowled with no bowler bowling consecutive overs, given each
 * bowler's remaining quota and that the first of them cannot be `blocked`?
 */
function schedulable(quotas: Map<string, number>, left: number, blocked: string | null): boolean {
  if (left <= 0) return true;
  const half = Math.ceil(left / 2);
  let cap = 0;
  for (const [id, q] of quotas) {
    if (q <= 0) continue;
    const limit = id === blocked ? Math.floor(left / 2) : half;
    cap += Math.min(q, limit);
  }
  return cap >= left;
}

/**
 * Bowlers who may bowl the next over: in the XI, not the keeper / barred, quota left,
 * didn't bowl the previous over, and choosing them still leaves a legal way to finish the innings.
 */
export function eligibleBowlers(roster: Roster, inn: InningsState, xi: XISelection, overs: number): string[] {
  const perBowler = inn.superOver ? 1 : maxOversPerBowler(overs);
  const totalOvers = inn.maxOvers;
  const overIndex = Math.floor(inn.legal / 6);
  const candidates = xi.players.filter((id) => {
    const p = playerOf(roster, id);
    return canBowl(p) && id !== xi.keeper && !inn.barredBowlers.includes(id);
  });
  const quotas = new Map(candidates.map((id) => [id, perBowler - Math.floor((inn.bowlerBalls[id] ?? 0) / 6)]));
  const basic = candidates.filter((id) => (quotas.get(id) ?? 0) > 0 && id !== inn.lastOverBowler);
  const feasible = basic.filter((id) => {
    const q = new Map(quotas);
    q.set(id, (q.get(id) ?? 0) - 1);
    return schedulable(q, totalOvers - overIndex - 1, id);
  });
  if (feasible.length) return feasible;
  if (basic.length) return basic;
  // Safety net (should be unreachable with a valid XI): anyone who can bowl except the last bowler.
  const fallback = candidates.filter((id) => id !== inn.lastOverBowler);
  return fallback.length ? fallback : candidates;
}
