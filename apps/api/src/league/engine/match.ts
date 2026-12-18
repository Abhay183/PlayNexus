/**
 * NPL match state machine (MIRRORED – see types.ts).
 *
 *   createMatch(config) → [TOSS] → [DECIDE] → [XI] → PLAY (per over: BOWLER, then BAT/BOWL per ball) → DONE
 *
 * The state is plain JSON. `applyAction` never mutates its input; it returns a new state plus the
 * balls bowled as a result (the AI plays every step that doesn't need the user). Every random draw
 * is keyed by (seed, matchId, innings, deliveryIndex, purpose) so `replayMatch(config, actions)`
 * reproduces a match exactly.
 */
import { commentaryLine } from "./commentary";
import { conditionEffect, conditionsFor, isConditions } from "./conditions";
import { aiField, effectiveOut, FIELD_PRESETS, fieldEffect, validateCustomField } from "./field";
import { applyFielding, nearestFielder, placeFielders, type FieldingCtx, type FielderSpot } from "./fielding";
import {
  aiBowlPlan, aiOutcome, deliveryEffect, deliveryOptions, dismissalKind, executeDelivery, INPUT_LINES, PACE_DELIVERIES,
  regionFor, SPIN_DELIVERIES, userAccuracy, userBatOutcome, type RawOutcome,
} from "./model";
import {
  aiBowlPlanV3, aiOutcomeV3, BOWL_LENGTHS, type DeliveryEffectV3, bowlChoices, deliveryEffectV3, executeDeliveryV3, FIXED_DIRECTION, LEGACY_SHOTS, legacyToPlan, PACE_BANDS,
  userBatOutcomeV3, validatePlan, VARIATIONS, type RawOutcomeV3,
} from "./model3";
import { aiOutcomeV5, deliveryEffectV5, dismissalKindV5, FOOTWORKS, RUN_CALLS, USER_STUMP_BONUS, userBatOutcomeV5, type UserBatOutcomeV5 } from "./model5";
import { aiReviews, appealOn, caughtTruth, lbwTruth, reviewResult, reviewsLeftIn, thirdUmpireNotOut, thirdUmpireOut } from "./review";
import { matchRng, type Rng } from "./rng";
import { indexRoster, playerOf, subRoster } from "./roster";
import {
  adjustedRatings, AI_RATING_DELTA, batScore, bowlScore, DIFFICULTIES, eligibleBowlers, ENGINE_VERSION, SUPPORTED_ENGINE_VERSIONS, isSpin, LEGACY_DIFFICULTIES,
  MAX_SUPER_OVERS, feasibleXI, phaseOf, pickKeeper, pickLeaders, suggestXI, SUPER_OVER_BATTERS, TIMING_CLAMP_MS, validateLeaders, validateXI, validOvers,
} from "./rules";
import type {
  ActionResult, BallDraft, BallEvent, BallMode, BatInput, BowlInput, BowlPlan, Delivery, DeliveryKind, Difficulty, FieldChange, FieldingPlay, FieldPreset, Footwork, InningsState, LegacyBowlInput,
  MatchAction, MatchConfig, MatchResult, MatchState, Player, Ratings, ReviewTruth, RunCall, TeamResultLine, TossCall, Wicket,
} from "./types";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Player lookup in the match's own roster snapshot. */
const P = (st: MatchState, id: string): Player => playerOf(st.config.roster, id);

/* ------------------------------ input parsing (strict) ------------------------------ */

const SHOTS = ["defend", "ground", "loft", "drive", "cut", "pull", "sweep"] as const;
const DIRECTIONS = ["off", "straight", "leg"] as const;
const ALL_KINDS: readonly DeliveryKind[] = [...PACE_DELIVERIES, ...SPIN_DELIVERIES];

function exactKeys(o: unknown, keys: string[]): o is Record<string, unknown> {
  if (!o || typeof o !== "object" || Array.isArray(o)) return false;
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => k.includes(x));
}

/**
 * Strictly parses a batting input; returns null if invalid. Timing is rounded and clamped to ±400 ms.
 * `foot` / `run` (engine v5) are optional – applyAction rejects them for engines < 5; any other key is rejected.
 */
export function parseBatInput(x: unknown): BatInput | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const opt = (["foot", "run"] as const).filter((k) => k in o);
  if (!exactKeys(x, ["shot", "direction", "timing", ...opt])) return null;
  const { shot, direction, timing } = o;
  if (!SHOTS.includes(shot as BatInput["shot"]) || !DIRECTIONS.includes(direction as BatInput["direction"])) return null;
  if (typeof timing !== "number" || !Number.isFinite(timing)) return null;
  if ("foot" in o && !FOOTWORKS.includes(o.foot as Footwork)) return null;
  if ("run" in o && !RUN_CALLS.includes(o.run as RunCall)) return null;
  const i: BatInput = { shot: shot as BatInput["shot"], direction: direction as BatInput["direction"], timing: clamp(Math.round(timing), -TIMING_CLAMP_MS, TIMING_CLAMP_MS) };
  if ("foot" in o) i.foot = o.foot as Footwork;
  if ("run" in o) i.run = o.run as RunCall;
  return i;
}

const okAccuracy = (a: unknown): a is number => typeof a === "number" && Number.isFinite(a) && a >= 0 && a <= 1;

/**
 * Strictly parses a bowling input; returns null if invalid. Accuracy must be within 0..1.
 * Two shapes: the v1/v2 `{ delivery, line, accuracy }` and the v3 plan `{ length, line, pace, variation, accuracy }`.
 */
export function parseBowlInput(x: unknown): BowlInput | null {
  if (exactKeys(x, ["length", "line", "pace", "variation", "accuracy"])) {
    const { length, line, pace, variation, accuracy } = x;
    if (!BOWL_LENGTHS.includes(length as BowlPlan["length"]) || !INPUT_LINES.includes(line as BowlPlan["line"])) return null;
    if (!PACE_BANDS.includes(pace as BowlPlan["pace"]) || !VARIATIONS.includes(variation as BowlPlan["variation"]) || !okAccuracy(accuracy)) return null;
    return { length: length as BowlPlan["length"], line: line as BowlPlan["line"], pace: pace as BowlPlan["pace"], variation: variation as BowlPlan["variation"], accuracy: Math.round(accuracy * 1000) / 1000 };
  }
  if (!exactKeys(x, ["delivery", "line", "accuracy"])) return null;
  const { delivery, line, accuracy } = x;
  if (!ALL_KINDS.includes(delivery as DeliveryKind) || !INPUT_LINES.includes(line as BowlInput["line"])) return null;
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1) return null;
  return { delivery: delivery as DeliveryKind, line: line as BowlInput["line"], accuracy: Math.round(accuracy * 1000) / 1000 };
}

export const isPlan = (i: BowlInput): i is BowlPlan => "length" in i;

/* ------------------------------ helpers ------------------------------ */

const userControls = (st: MatchState) => st.config.userTeam !== null && !st.autoMatch;
const other = (st: MatchState, team: string) => (team === st.config.home ? st.config.away : st.config.home);
const current = (st: MatchState) => st.innings[st.innings.length - 1];
const rngOf = (st: MatchState, innings: number, n: number, purpose: string): Rng => matchRng(st.config.seed, st.config.matchId, innings, n, purpose);

/** Ratings with the difficulty delta applied to the user's opponents. */
function ratingsFor(st: MatchState, p: Player): Ratings {
  const u = st.config.userTeam;
  return adjustedRatings(p, u && p.teamId !== u ? AI_RATING_DELTA[st.config.difficulty] : 0);
}

export const oversString = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;

/* ------------------------------ create / replay ------------------------------ */

export function validateConfig(c: MatchConfig): string | null {
  if (!c || typeof c.matchId !== "string" || !c.matchId || typeof c.seed !== "string") return "Invalid match id / seed";
  if (c.engine !== undefined && !SUPPORTED_ENGINE_VERSIONS.includes(c.engine)) return "Unsupported engine version";
  const v = c.engine ?? ENGINE_VERSION;
  if (!validOvers(c.overs, v)) return v >= 3 ? "Overs must be a whole number from 1 to 50" : "Overs must be 2, 5, 10 or 20";
  if (!(v >= 3 ? DIFFICULTIES : LEGACY_DIFFICULTIES).includes(c.difficulty)) return "Invalid difficulty";
  if (c.conditions !== undefined && (v < 3 || !isConditions(c.conditions))) return "Invalid conditions";
  if (c.tie !== undefined && (v < 3 || (c.tie !== "super_over" && c.tie !== "shared"))) return "Invalid tie rule";
  if (!c.roster || !Array.isArray(c.roster.teams) || !Array.isArray(c.roster.players)) return "Missing roster";
  const idx = indexRoster(c.roster);
  if (!idx.team(c.home) || !idx.team(c.away) || c.home === c.away) return "Invalid teams";
  for (const t of [c.home, c.away]) if (!feasibleXI(idx.squad(t))) return `${idx.team(t)!.name} can't field a legal XI`;
  if (c.userTeam !== null && c.userTeam !== c.home && c.userTeam !== c.away) return "User team must be home or away";
  return null;
}

/** Creates a match and runs it until the first user decision (or to the end for AI vs AI). */
export function createMatch(config: MatchConfig): MatchState {
  const err = validateConfig(config);
  if (err) throw new Error(err);
  const v = config.engine ?? ENGINE_VERSION;
  const cfg: MatchConfig = {
    matchId: config.matchId, seed: config.seed, overs: config.overs, difficulty: config.difficulty, home: config.home, away: config.away, userTeam: config.userTeam,
    roster: subRoster(config.roster, [config.home, config.away]),
  };
  // v3 only (older versions keep their exact config shape): conditions fixed or drawn from the seed, tie rule.
  if (v >= 3) {
    cfg.conditions = config.conditions ? { ...config.conditions } : conditionsFor(config.seed, config.matchId);
    cfg.tie = config.tie ?? "super_over";
  }
  const st: MatchState = {
    v,
    config: cfg,
    phase: "TOSS", toss: null, xi: {}, innings: [], pending: null, result: null, actions: [], autoMatch: false,
  };
  advance(st, []);
  return st;
}

/** Simulates a complete AI-vs-AI match. */
export function simulateMatch(config: Omit<MatchConfig, "userTeam">): MatchState {
  return createMatch({ ...config, userTeam: null });
}

/** Rebuilds a match from its config and action log; throws if any action is rejected. */
export function replayMatch(config: MatchConfig, actions: MatchAction[]): MatchState {
  let st = createMatch(config);
  for (const a of actions) {
    const r = applyAction(st, a);
    if (!r.ok) throw new Error(`Replay failed: ${r.error}`);
    st = r.state;
  }
  return st;
}

/** The state with the secret seed and (v5) the hidden truth of a pending REVIEW removed (what a server sends to clients). */
export function redactState(st: MatchState): MatchState {
  const rest = { ...st };
  delete rest.drs;
  return { ...rest, config: { ...st.config, seed: "" } };
}

/* ------------------------------ actions ------------------------------ */

/** Validates a raw action object (e.g. from an HTTP body). */
export function parseAction(raw: unknown): MatchAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case "TOSS": return a.call === "heads" || a.call === "tails" ? { type: "TOSS", call: a.call } : null;
    case "DECIDE": return a.choice === "bat" || a.choice === "bowl" ? { type: "DECIDE", choice: a.choice } : null;
    case "XI":
      if (!Array.isArray(a.players) || a.players.length > 11 || !a.players.every((p) => typeof p === "string" && p.length < 64)) return null;
      if (a.keeper !== undefined && typeof a.keeper !== "string") return null;
      if ((a.captain !== undefined && (typeof a.captain !== "string" || a.captain.length >= 64)) || (a.viceCaptain !== undefined && (typeof a.viceCaptain !== "string" || a.viceCaptain.length >= 64))) return null;
      {
        const xi: MatchAction = { type: "XI", players: [...(a.players as string[])] };
        if (a.keeper !== undefined) xi.keeper = a.keeper as string;
        if (a.captain !== undefined) xi.captain = a.captain as string;
        if (a.viceCaptain !== undefined) xi.viceCaptain = a.viceCaptain as string;
        return xi;
      }
    case "FIELD": {
      if (a.preset === "custom") { const v = validateCustomField(a.spots); return v.ok ? { type: "FIELD", preset: "custom", spots: v.spots } : null; }
      return (FIELD_PRESETS as readonly string[]).includes(a.preset as string) ? { type: "FIELD", preset: a.preset as FieldPreset } : null;
    }
    case "BOWLER": return typeof a.playerId === "string" && a.playerId.length < 64 ? { type: "BOWLER", playerId: a.playerId } : null;
    case "BAT": { const i = parseBatInput(a.input); return i ? { type: "BAT", input: i } : null; }
    case "BOWL": { const i = parseBowlInput(a.input); return i ? { type: "BOWL", input: i } : null; }
    case "REVIEW": return typeof a.take === "boolean" ? { type: "REVIEW", take: a.take } : null;
    case "SIM_INNINGS": return { type: "SIM_INNINGS" };
    case "SIM_MATCH": return { type: "SIM_MATCH" };
    default: return null;
  }
}

/** Applies one user action. Never mutates `state`. */
export function applyAction(state: MatchState, rawAction: MatchAction): ActionResult {
  if (state.phase === "DONE") return { ok: false, error: "The match is over" };
  const action = parseAction(rawAction);
  if (!action) return { ok: false, error: "Invalid action" };
  if (state.config.userTeam === null) return { ok: false, error: "This is an AI-only match" };
  const st = clone(state);
  const events: BallEvent[] = [];
  const pend = st.pending;
  const user = st.config.userTeam as string;
  const need = (kind: string) => (pend?.kind === kind ? null : `Not expecting ${action.type.toLowerCase()} now`);

  switch (action.type) {
    case "TOSS": {
      const e = need("TOSS");
      if (e) return { ok: false, error: e };
      doToss(st, action.call, user);
      break;
    }
    case "DECIDE": {
      const e = need("DECIDE");
      if (e) return { ok: false, error: e };
      st.toss!.decision = action.choice;
      st.phase = "XI";
      break;
    }
    case "XI": {
      const e = need("XI");
      if (e) return { ok: false, error: e };
      const bad = validateXI(st.config.roster, user, action.players, action.keeper);
      if (bad) return { ok: false, error: bad };
      st.xi[user] = { players: [...action.players], keeper: pickKeeper(st.config.roster, action.players, action.keeper) };
      if (st.v >= 3) {
        const lead = validateLeaders(action.players, action.captain, action.viceCaptain);
        if (lead) return { ok: false, error: lead };
        const auto = pickLeaders(st.config.roster, action.players);
        st.xi[user].captain = action.captain ?? auto.captain;
        st.xi[user].viceCaptain = action.viceCaptain ?? auto.viceCaptain;
      } else if (action.captain !== undefined || action.viceCaptain !== undefined) return { ok: false, error: "Captains need a newer match engine" };
      break;
    }
    case "FIELD": {
      if (st.v < 3) return { ok: false, error: "Field settings need a newer match engine" };
      const inn = st.innings[st.innings.length - 1];
      if (!inn || st.phase !== "PLAY" || !pend || (pend.kind !== "BOWLER" && pend.kind !== "BOWL") || inn.bowlingTeam !== user) return { ok: false, error: "You can only set the field while your side is bowling" };
      if (action.preset === "custom") {
        const v = validateCustomField(action.spots);
        if (!v.ok) return { ok: false, error: v.error };
        setField(st, inn, "custom", "USER", v.spots);
      } else if (!(FIELD_PRESETS as readonly string[]).includes(action.preset)) return { ok: false, error: "Unknown field setting" };
      else setField(st, inn, action.preset, "USER");
      break;
    }
    case "BOWLER": {
      if (pend?.kind !== "BOWLER") return { ok: false, error: "Not expecting a bowler now" };
      if (!pend.eligible.includes(action.playerId)) return { ok: false, error: "That bowler can't bowl this over" };
      setBowler(current(st), action.playerId);
      break;
    }
    case "BAT": {
      if (pend?.kind !== "BAT") return { ok: false, error: "Not expecting a batting input now" };
      if (st.v < 3 && !LEGACY_SHOTS.includes(action.input.shot)) return { ok: false, error: "That shot needs a newer match engine" };
      if (st.v < 5 && (action.input.foot !== undefined || action.input.run !== undefined)) return { ok: false, error: "Footwork and running calls need a newer match engine" };
      const ev = playBall(st, current(st), "USER_BAT", action.input);
      if (ev) events.push(ev);
      break;
    }
    case "BOWL": {
      if (pend?.kind !== "BOWL") return { ok: false, error: "Not expecting a bowling input now" };
      if (isPlan(action.input)) {
        if (st.v < 3) return { ok: false, error: "Bowling plans need a newer match engine" };
        const bad = validatePlan(action.input, P(st, pend.bowler).bowl);
        if (bad) return { ok: false, error: bad };
      } else if (!pend.options.includes(action.input.delivery)) return { ok: false, error: "That delivery isn't available to this bowler" };
      const ev = playBall(st, current(st), "USER_BOWL", action.input);
      if (ev) events.push(ev);
      break;
    }
    case "REVIEW": {
      if (pend?.kind !== "REVIEW" || !st.drs) return { ok: false, error: "There is no decision to review" };
      events.push(finishReview(st, action.take));
      break;
    }
    case "SIM_INNINGS": {
      if (st.phase !== "PLAY" || !pend || !["BOWLER", "BAT", "BOWL", "REVIEW"].includes(pend.kind)) return { ok: false, error: "Nothing to simulate yet" };
      const inn = current(st);
      // v5: a pending review is answered "accept the on-field decision" before the AI takes over.
      if (pend.kind === "REVIEW" && st.drs) events.push(finishReview(st, false));
      inn.auto = true;
      break;
    }
    case "SIM_MATCH":
      if (pend?.kind === "REVIEW" && st.drs) events.push(finishReview(st, false));
      st.autoMatch = true;
      break;
  }
  st.actions.push(action);
  advance(st, events);
  return { ok: true, state: st, events };
}

/* ------------------------------ toss & innings setup ------------------------------ */

function doToss(st: MatchState, call: TossCall, caller: string) {
  const coin: TossCall = rngOf(st, -1, 0, "toss").chance(0.5) ? "heads" : "tails";
  const winner = coin === call ? caller : other(st, caller);
  st.toss = { call, coin, winner, decision: "bowl" };
  if (winner === st.config.userTeam && userControls(st)) {
    st.phase = "DECIDE";
    return;
  }
  st.toss.decision = aiTossDecision(st, winner);
  st.phase = "XI";
}

/** AI usually chases in T20s; a bowling-strong side is a little keener to bowl first. */
function aiTossDecision(st: MatchState, team: string): "bat" | "bowl" {
  const xi = suggestXI(st.config.roster, team).players.map((id) => P(st, id));
  const bat = xi.slice(0, 7).reduce((s, p) => s + batScore(p.r), 0) / 7;
  const bowlers = xi.filter((p) => p.bowl !== "none").map((p) => bowlScore(p.r)).sort((a, b) => b - a).slice(0, 5);
  const bowl = bowlers.reduce((s, v) => s + v, 0) / Math.max(1, bowlers.length);
  const pBowl = clamp(0.62 + (bowl - bat) / 60, 0.35, 0.85);
  return rngOf(st, -1, 1, "toss-decision").chance(pBowl) ? "bowl" : "bat";
}

function setBowler(inn: InningsState, id: string) {
  inn.bowler = id;
  inn.bouncersThisOver = 0;
  inn.lastKind = null;
}

function superOverBatters(st: MatchState, team: string, so: number): string[] {
  const xi = st.xi[team].players;
  const dismissed = new Set<string>();
  const prev = st.innings.find((i) => i.superOver === so - 1 && so > 1 && i.battingTeam === team);
  if (prev) for (const b of prev.balls) if (b.wicket) dismissed.add(b.wicket.batter);
  const ranked = [...xi].sort((a, b) => {
    const ra = P(st, a).r, rb = P(st, b).r;
    return rb.power * 0.6 + rb.tech * 0.4 - (ra.power * 0.6 + ra.tech * 0.4);
  });
  const avail = ranked.filter((id) => !dismissed.has(id));
  return (avail.length >= SUPER_OVER_BATTERS ? avail : ranked).slice(0, SUPER_OVER_BATTERS);
}

function startInnings(st: MatchState, battingTeam: string, target: number | null, superOver: number) {
  const bowlingTeam = other(st, battingTeam);
  const order = superOver ? superOverBatters(st, battingTeam, superOver) : [...st.xi[battingTeam].players];
  const barred = [st.xi[bowlingTeam].keeper];
  if (superOver > 1) {
    const prev = st.innings.find((i) => i.superOver === superOver - 1 && i.bowlingTeam === bowlingTeam);
    if (prev) for (const id of Object.keys(prev.bowlerBalls)) barred.push(id);
  }
  st.innings.push({
    index: st.innings.length, superOver, battingTeam, bowlingTeam,
    maxOvers: superOver ? 1 : st.config.overs,
    maxWickets: superOver ? 2 : Math.min(10, order.length - 1),
    target, order, runs: 0, wickets: 0, legal: 0, deliveries: 0,
    striker: order[0], nonStriker: order[1], next: 2,
    bowler: null, lastOverBowler: null, bowlerBalls: {}, barredBowlers: barred,
    freeHit: false, bouncersThisOver: 0, lastKind: null, auto: false, balls: [], done: false,
  });
  if (st.v >= 3) {
    const inn = current(st);
    inn.fieldLog = [];
    setField(st, inn, aiFieldFor(st, inn), "AI");
  }
}

/* ------------------------------ main loop ------------------------------ */

function advance(st: MatchState, events: BallEvent[]) {
  const user = st.config.userTeam;
  for (let guard = 0; guard < 10000; guard++) {
    st.pending = null;
    if (st.phase === "DONE") return;
    if (st.phase === "TOSS") {
      if (userControls(st)) { st.pending = { kind: "TOSS" }; return; }
      const caller = user ?? st.config.away;
      doToss(st, rngOf(st, -1, 2, "toss-call").chance(0.5) ? "heads" : "tails", caller);
      continue;
    }
    if (st.phase === "DECIDE") {
      if (userControls(st)) { st.pending = { kind: "DECIDE" }; return; }
      st.toss!.decision = aiTossDecision(st, st.toss!.winner);
      st.phase = "XI";
      continue;
    }
    if (st.phase === "XI") {
      for (const team of [st.config.home, st.config.away]) {
        if (st.xi[team] || (team === user && userControls(st))) continue;
        st.xi[team] = suggestXI(st.config.roster, team);
        if (st.v >= 3) Object.assign(st.xi[team], pickLeaders(st.config.roster, st.xi[team].players));
      }
      if (user && !st.xi[user]) { st.pending = { kind: "XI" }; return; }
      const t = st.toss!;
      startInnings(st, t.decision === "bat" ? t.winner : other(st, t.winner), null, 0);
      st.phase = "PLAY";
      continue;
    }
    // PLAY
    const inn = current(st);
    if (st.drs) {
      // v5: the ball just bowled waits for the user's review decision (never answered by the AI).
      const t = st.drs;
      st.pending = {
        kind: "REVIEW", innings: inn.index, side: t.side, decision: t.decision, onField: t.onField, batter: t.outWicket.batter,
        reviewsLeft: reviewsLeftIn(inn.balls, t.side, inn.superOver > 0), event: t.event,
      };
      return;
    }
    if (inn.done) {
      nextInningsOrResult(st);
      continue;
    }
    const ctl = userControls(st) && !inn.auto;
    const userBatting = ctl && inn.battingTeam === user;
    const userFielding = ctl && inn.bowlingTeam === user;
    const over = Math.floor(inn.legal / 6);
    if (!inn.bowler) {
      const eligible = eligibleBowlers(st.config.roster, inn, st.xi[inn.bowlingTeam], st.config.overs);
      if (userFielding) { st.pending = { kind: "BOWLER", innings: inn.index, over, eligible }; return; }
      setBowler(inn, aiChooseBowler(st, inn, eligible));
      // v3: the AI captain resets the field at the start of every over it bowls (also for the user's side when simulated).
      if (st.v >= 3) setField(st, inn, aiFieldFor(st, inn), "AI");
      continue;
    }
    const base = { innings: inn.index, over, ball: (inn.legal % 6) + 1, striker: inn.striker, nonStriker: inn.nonStriker, bowler: inn.bowler, freeHit: inn.freeHit };
    if (userBatting) { st.pending = { kind: "BAT", ...base, delivery: aiDelivery(st, inn) }; return; }
    if (userFielding) {
      const bowl = P(st, inn.bowler).bowl;
      st.pending = { kind: "BOWL", ...base, options: deliveryOptions(bowl), bouncerUsed: inn.bouncersThisOver > 0 };
      if (st.v >= 3) Object.assign(st.pending, bowlChoices(bowl));
      return;
    }
    const ev = playBall(st, inn, "AI", null);
    if (ev) events.push(ev);
  }
  throw new Error("Match loop guard tripped");
}

/* ------------------------------ v3: field + conditions ------------------------------ */

function aiFieldFor(st: MatchState, inn: InningsState): FieldPreset {
  const over = Math.floor(inn.legal / 6);
  const bowler = inn.bowler ? P(st, inn.bowler) : null;
  return aiField({
    over, overs: inn.maxOvers, superOver: inn.superOver > 0, spin: bowler ? isSpin(bowler) : false, wickets: inn.wickets, runs: inn.runs, legal: inn.legal,
    target: inn.target, phase: inn.superOver ? "death" : phaseOf(over, inn.maxOvers),
  });
}

/** Sets the field (v3) and logs the change; a no-op when the field is unchanged. Custom fields carry their spots. */
function setField(st: MatchState, inn: InningsState, preset: FieldPreset, by: "USER" | "AI", spots?: string[]) {
  const custom = preset === "custom" && spots ? spots : undefined;
  if (inn.field === preset && (inn.fieldSpots ?? []).join("|") === (custom ?? []).join("|")) return;
  inn.field = preset;
  if (custom) inn.fieldSpots = [...custom];
  else delete inn.fieldSpots;
  const over = Math.floor(inn.legal / 6);
  const change: FieldChange = { n: inn.deliveries, from: inn.legal, preset, out: effectiveOut(preset, over, inn.maxOvers, inn.superOver > 0, custom), by };
  if (custom) change.spots = [...custom];
  (inn.fieldLog ??= []).push(change);
}

/** Conditions of a v3 match (always present from createMatch). */
const condOf = (st: MatchState) => st.config.conditions ?? conditionsFor(st.config.seed, st.config.matchId);

/** v3: AI batting aggression shift by difficulty when the AI bats against the user (Beginner calmer, Legend bolder). */
export const AI_AGGRESSION_DELTA: Record<Difficulty, number> = { BEGINNER: -0.08, EASY: -0.04, NORMAL: 0, HARD: 0.03, LEGEND: 0.06 };

function aiChooseBowler(st: MatchState, inn: InningsState, eligible: string[]): string {
  const over = Math.floor(inn.legal / 6);
  const phase = inn.superOver ? "death" : phaseOf(over, inn.maxOvers);
  const rng = rngOf(st, inn.index, over, "bowler");
  const deathLeft = inn.superOver ? 0 : Math.max(0, inn.maxOvers - over - 1);
  let best = eligible[0], bestScore = -Infinity;
  for (const id of eligible) {
    const p = P(st, id);
    const r = ratingsFor(st, p);
    let s = bowlScore(r);
    const spin = isSpin(p);
    if (phase === "powerplay") s += spin ? -3 : 4;
    if (phase === "middle") s += spin ? 6 : 0;
    if (phase === "death") s += spin ? -5 : p.bowl === "fast" ? 6 : 4;
    // Keep a strong pacer's last over for the death when possible.
    const left = Math.ceil(inn.maxOvers / 5) - Math.floor((inn.bowlerBalls[id] ?? 0) / 6);
    if (phase !== "death" && !spin && left === 1 && deathLeft > 0 && bowlScore(r) > 68) s -= 5;
    if (st.v >= 3) {
      // Captain reads the conditions: spin on a dry pitch, seam on a green one / under cloud, avoid spin with dew.
      const c = condOf(st);
      if (spin && c.pitch === "dry") s += 4;
      if (!spin && (c.pitch === "green" || c.weather === "overcast")) s += 3;
      if (spin && c.weather === "humid" && c.night && inn.index === 1) s -= 3;
    }
    s += rng.next() * 4;
    if (s > bestScore) { bestScore = s; best = id; }
  }
  return best;
}

/** The AI bowler's next delivery (deterministic for this innings + delivery index). */
function aiDelivery(st: MatchState, inn: InningsState): Delivery {
  return st.v >= 3 ? aiDeliveryV3(st, inn).d : aiDeliveryLegacy(st, inn);
}

/** v3: the AI's plan + the ball it produced (same RNG stream, so recomputing gives the same ball). */
function aiDeliveryV3(st: MatchState, inn: InningsState): { plan: BowlPlan; d: Delivery } {
  const bowler = P(st, inn.bowler!);
  const r = ratingsFor(st, bowler);
  const rng = rngOf(st, inn.index, inn.deliveries, "delivery");
  const phase = inn.superOver ? "death" : phaseOf(Math.floor(inn.legal / 6), inn.maxOvers);
  const c = condOf(st);
  const plan = aiBowlPlanV3(bowler.bowl, r, phase, inn.freeHit, inn.bouncersThisOver, c.pitch, rng);
  const ce = conditionEffect(c, isSpin(bowler), "good_length", inn.superOver ? 0 : inn.index, inn.legal, inn.maxOvers);
  return { plan, d: executeDeliveryV3(plan, Math.max(0, Math.min(1, plan.accuracy + ce.accuracy)), bowler.bowl, inn.bouncersThisOver, rng) };
}

function aiDeliveryLegacy(st: MatchState, inn: InningsState): Delivery {
  const bowler = P(st, inn.bowler!);
  const r = ratingsFor(st, bowler);
  const rng = rngOf(st, inn.index, inn.deliveries, "delivery");
  const phase = inn.superOver ? "death" : phaseOf(Math.floor(inn.legal / 6), inn.maxOvers);
  const plan = aiBowlPlan(bowler.bowl, r, phase, inn.lastKind, inn.freeHit, inn.bouncersThisOver, rng);
  return executeDelivery(plan.delivery, plan.line, plan.accuracy, bowler.bowl, inn.bouncersThisOver, rng);
}

/** v3 aggression: longer formats have a lower par rate (50 ov ≈ 5.6 rpo) and calmer middle overs. */
function aggressionV3(inn: InningsState): number {
  if (inn.superOver) return 0.95;
  if (inn.maxOvers <= 20) return aggression(inn);
  const ballsLeft = inn.maxOvers * 6 - inn.legal;
  const wl = inn.maxWickets - inn.wickets;
  const phase = phaseOf(Math.floor(inn.legal / 6), inn.maxOvers);
  const long = clamp((inn.maxOvers - 20) / 30, 0, 1);
  let a = phase === "powerplay" ? 0.44 - 0.04 * long : phase === "death" ? 0.85 - 0.07 * long : 0.36 - 0.04 * long;
  const wpo = wl / Math.max(0.5, ballsLeft / 6);
  const ref = 0.55 - 0.3 * long; // wickets in hand per over left that counts as "normal"
  a += clamp(0.16 * Math.log2(Math.max(0.01, wpo) / ref), -0.22, 0.22 - 0.1 * long);
  if (inn.target !== null) {
    const rrr = ((inn.target - inn.runs) * 6) / Math.max(1, ballsLeft);
    const par = 8.3 - 2.7 * long;
    a += clamp((rrr - par) * 0.08, -0.12, 0.5);
  } else a += 0.04;
  return clamp(a, 0.05, 1);
}

/** Batting aggression 0..1 from phase, wickets in hand vs balls left, and the required rate. */
export function aggression(inn: InningsState): number {
  if (inn.superOver) return 0.95;
  const ballsLeft = inn.maxOvers * 6 - inn.legal;
  const wl = inn.maxWickets - inn.wickets;
  const phase = phaseOf(Math.floor(inn.legal / 6), inn.maxOvers);
  let a = phase === "powerplay" ? 0.5 : phase === "death" ? 0.85 : 0.38;
  const wpo = wl / Math.max(0.5, ballsLeft / 6);
  a += clamp(0.2 * Math.log2(Math.max(0.01, wpo) / 0.55), -0.3, 0.35);
  if (inn.target !== null) {
    const need = inn.target - inn.runs;
    const rrr = (need * 6) / Math.max(1, ballsLeft);
    // Par scoring rate rises in shorter formats (20 ov ≈ 8.3 rpo … 2 ov ≈ 12 rpo).
    const par = 8.3 + 3.7 * clamp((20 - inn.maxOvers) / 18, 0, 1);
    a += clamp((rrr - par) * 0.07, -0.12, 0.5);
  } else a += 0.04;
  return clamp(a, 0.05, 1);
}

/* ------------------------------ one delivery ------------------------------ */

function pickFielder(st: MatchState, inn: InningsState, rng: Rng, exclude: string[]): string {
  const xi = st.xi[inn.bowlingTeam];
  const pool = xi.players.filter((id) => !exclude.includes(id) && id !== xi.keeper);
  return rng.weighted(pool.map((id) => [id, P(st, id).r.field] as const));
}

/**
 * Plays one delivery: resolves it (computeBall), then – engine v5 – the third umpire / appeals / DRS (decideV5), then
 * applies it to the innings (applyBall). Returns null when the ball is held for the user's REVIEW decision (v5).
 */
function playBall(st: MatchState, inn: InningsState, mode: BallMode, input: BatInput | BowlInput | null): BallEvent | null {
  const draft = computeBall(st, inn, mode, input);
  if (st.v >= 5 && decideV5(st, inn, draft)) return null;
  return applyBall(st, inn, draft);
}

/** Resolves one delivery without touching the innings (the RNG draws are those of engines v1–v4, in the same order). */
function computeBall(st: MatchState, inn: InningsState, mode: BallMode, input: BatInput | BowlInput | null): BallDraft {
  const cfg = st.config;
  const n = inn.deliveries;
  const bowler = P(st, inn.bowler!);
  const striker = P(st, inn.striker);
  const bowlR = ratingsFor(st, bowler);
  const batR = ratingsFor(st, striker);
  const spin = isSpin(bowler);
  const over = Math.floor(inn.legal / 6);
  const phase = inn.superOver ? "death" : phaseOf(over, inn.maxOvers);
  const rO = rngOf(st, inn.index, n, "outcome");
  const rF = rngOf(st, inn.index, n, "field");
  const keeper = st.xi[inn.bowlingTeam].keeper;

  let d: Delivery;
  const freeHit = inn.freeHit;
  let runs = 0;
  let extras: BallEvent["extras"] = null;
  let wicket: Wicket | null = null;
  let freeHitSaved = false;
  let region: string | null = null;
  let tq: number | null = null, contact: number | null = null;
  let shotPlayed: BatInput["shot"] | null = null;
  let fielding: FieldingPlay | null = null;
  let pushed = false, declined = 0;

  if (st.v >= 3) {
    const o = outcomeV3(st, inn, mode, input, { bowler, bowlR, batR, spin, phase, keeper, rO, rF, freeHit });
    ({ d, runs, extras, wicket, freeHitSaved, region, tq, contact, fielding, pushed, declined } = o);
    shotPlayed = o.shot;
  } else if (mode === "USER_BOWL") {
    const bi = input as LegacyBowlInput;
    d = executeDelivery(bi.delivery, bi.line, userAccuracy(bi.accuracy, bowlR, cfg.difficulty), bowler.bowl, inn.bouncersThisOver, rngOf(st, inn.index, n, "delivery"));
  } else d = aiDelivery(st, inn);

  if (st.v >= 3) {
    // outcome already resolved above
  } else if (d.extra === "wd") {
    extras = { kind: "wd", runs: rO.chance(0.06 * (1 - bowlR.control / 100)) ? 5 : 1 };
  } else {
    let raw: RawOutcome;
    let direction: "off" | "straight" | "leg";
    let lofted = false;
    if (mode === "USER_BAT") {
      const bi = input as BatInput;
      const u = userBatOutcome(d, bi, batR, bowlR, cfg.difficulty, rO, st.v);
      raw = u; tq = u.tq; contact = u.contact;
      direction = bi.direction;
      lofted = bi.shot === "loft";
    } else {
      const eff = deliveryEffect(d, bowlR, phase, spin, mode === "USER_BOWL" && inn.lastKind === d.kind);
      raw = aiOutcome(batR, bowlR, eff, clamp(aggression(inn) + (freeHit || d.extra === "nb" ? 0.35 : 0), 0, 1), rO);
      direction = rF.weighted<"off" | "straight" | "leg">([["off", d.line === "off" || d.line === "wide-off" ? 5 : 3], ["straight", 2], ["leg", d.line === "leg" || d.line === "middle" ? 5 : 3]]);
      lofted = raw.runs === 6;
    }
    if (raw.out) {
      let kind = dismissalKind(raw.hint, d, spin, rO);
      if (kind === "stumped" && d.extra === "nb") kind = "run_out";
      if ((freeHit || d.extra === "nb") && kind !== "run_out") {
        freeHitSaved = true;
      } else if (kind === "run_out") {
        runs = rO.chance(0.35) ? 1 : 0;
        const victim = rO.chance(0.7) ? inn.striker : inn.nonStriker;
        wicket = { kind, batter: victim, bowler: null, fielder: pickFielder(st, inn, rF, []) };
        if (runs) region = regionFor(1, direction, false, rF);
      } else {
        let fielder: string | null = null;
        if (kind === "caught") {
          if (raw.hint === "edge" && rF.chance(spin ? 0.45 : 0.6)) fielder = keeper;
          else if (rF.chance(0.07)) fielder = bowler.id;
          else fielder = pickFielder(st, inn, rF, [bowler.id]);
        } else if (kind === "stumped") fielder = keeper;
        wicket = { kind, batter: inn.striker, bowler: bowler.id, fielder };
      }
    } else if (raw.byes) {
      if (d.extra !== "nb") extras = { kind: raw.byes.kind, runs: raw.byes.runs };
    } else {
      runs = raw.runs;
      if (runs > 0) region = regionFor(runs, direction, lofted, rF);
    }
    if (d.extra === "nb") extras = { kind: "nb", runs: 1 };
  }
  const bi = mode === "USER_BAT" ? (input as BatInput) : null;
  return {
    mode, input, delivery: d, runs, extras, wicket, freeHit, freeHitSaved, region, timingQuality: tq, contact, shot: shotPlayed,
    field: inn.field ?? null, ...(inn.field === "custom" && inn.fieldSpots ? { fieldSpots: [...inn.fieldSpots] } : {}), fielding, review: null, appeal: null, foot: bi ? bi.foot ?? "stay" : null, run: bi ? bi.run ?? "normal" : null, pushed, declined,
  };
}

/** Applies a resolved delivery to the innings (score, strike, over / innings end) and builds its BallEvent. */
function applyBall(st: MatchState, inn: InningsState, b: BallDraft): BallEvent {
  const n = inn.deliveries;
  const bowler = P(st, inn.bowler!);
  const striker = P(st, inn.striker);
  const over = Math.floor(inn.legal / 6);
  const label = `${over}.${(inn.legal % 6) + 1}`;
  const rC = rngOf(st, inn.index, n, "comm");
  const keeper = st.xi[inn.bowlingTeam].keeper;
  const { delivery: d, runs, extras, wicket, freeHit, freeHitSaved, region, fielding } = b;

  const boundary: 4 | 6 | null = !wicket && (runs === 4 || runs === 6) ? (runs as 4 | 6) : null;
  const total = runs + (extras ? extras.runs : 0);
  const legal = !d.extra;
  const strikerBefore = inn.striker, nonStrikerBefore = inn.nonStriker;

  // Apply.
  inn.runs += total;
  inn.deliveries += 1;
  if (legal) {
    inn.legal += 1;
    inn.bowlerBalls[bowler.id] = (inn.bowlerBalls[bowler.id] ?? 0) + 1;
  }
  if (d.length === "bouncer") inn.bouncersThisOver += 1;
  inn.lastKind = d.kind;
  inn.freeHit = d.extra === "nb" ? true : d.extra === "wd" ? freeHit : false;

  const crossed = extras?.kind === "wd" ? 0 : extras?.kind === "b" || extras?.kind === "lb" ? extras.runs : runs;
  if (crossed % 2 === 1 && crossed !== 5) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  if (wicket) {
    inn.wickets += 1;
    const incoming = inn.wickets < inn.maxWickets && inn.next < inn.order.length ? inn.order[inn.next++] : null;
    if (wicket.kind === "run_out") {
      if (inn.striker === wicket.batter) inn.striker = incoming ?? "";
      else inn.nonStriker = incoming ?? "";
    } else {
      // Law 18.11 (2022): the incoming batter takes strike.
      if (inn.nonStriker === wicket.batter) inn.nonStriker = inn.striker;
      inn.striker = incoming ?? "";
    }
  }
  const overDone = legal && inn.legal % 6 === 0;
  const done = inn.wickets >= inn.maxWickets || inn.legal >= inn.maxOvers * 6 || (inn.target !== null && inn.runs >= inn.target);
  if (overDone) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    inn.lastOverBowler = bowler.id;
    inn.bowler = null;
  }
  if (done) {
    inn.done = true;
    inn.bowler = null;
  }

  // Milestone (batter reaching 50 / 100 with this ball).
  let milestone: string | null = null;
  if (runs > 0) {
    let before = 0;
    for (const x of inn.balls) if (x.striker === strikerBefore) before += x.runs;
    const after = before + runs;
    if (before < 100 && after >= 100) milestone = `Hundred for ${striker.short}!`;
    else if (before < 50 && after >= 50) milestone = `Fifty up for ${striker.short}.`;
  }
  if (inn.target !== null && inn.runs >= inn.target) milestone = (milestone ? milestone + " " : "") + "That's the winning runs!";

  const fielder = wicket?.fielder ? P(st, wicket.fielder).short : null;
  const v5 = st.v >= 5
    ? { review: b.review, appeal: b.appeal, foot: b.foot, pushed: b.pushed, declined: b.declined, reviewBatter: b.review ? P(st, b.review.batter).short : null }
    : null;
  const commentary = commentaryLine({
    bowler: bowler.short, batter: striker.short, delivery: d, runs, extras, boundary,
    wicket: wicket ? { kind: wicket.kind, batter: P(st, wicket.batter).short, fielder, bowlerCaught: wicket.fielder === bowler.id, keeperCaught: wicket.fielder === keeper } : null,
    region, freeHit, freeHitSaved, milestone, ...(b.shot ? { shot: b.shot } : {}),
    ...(fielding ? { fielding: { play: fielding, fielder: P(st, fielding.fielder).short } } : {}),
    ...(v5 ? { v5 } : {}),
  }, rC);

  const ev: BallEvent = {
    n, over, label, bowler: bowler.id, striker: strikerBefore, nonStriker: nonStrikerBefore, mode: b.mode, delivery: d, input: b.input,
    timingQuality: b.timingQuality, contact: b.contact, runs, extras, total, legal, freeHit, freeHitSaved, boundary, wicket, region, commentary,
    score: [inn.runs, inn.wickets],
  };
  if (st.v >= 3 && b.field) ev.field = b.field;
  if (st.v >= 3 && b.fieldSpots) ev.fieldSpots = b.fieldSpots;
  if (st.v >= 4) ev.fielding = fielding;
  if (st.v >= 5) {
    ev.review = b.review;
    ev.appeal = b.appeal;
    if (b.mode === "USER_BAT") { ev.foot = b.foot ?? "stay"; ev.run = b.run ?? "normal"; }
  }
  inn.balls.push(ev);
  return ev;
}

/* ------------------------------ v5: third umpire, appeals, DRS ------------------------------ */

/** Close catches a bat-pad / caught-behind review can be about (plus the keeper). */
const CLOSE_CATCH = new Set(["slip", "2nd slip", "gully", "short leg", "silly point", "the keeper"]);

/** The end (0 = keeper's / striker's end, 1 = bowler's end) a batter was running to on run number `attempt` (1-based). */
const runEnd = (isStriker: boolean, attempt: number): 0 | 1 => ((attempt % 2 === 1) === isStriker ? 1 : 0);

/**
 * v5 decisions on a resolved ball (mutates the draft): third-umpire referrals, appeals and DRS. When the decision
 * affects the user's side and it has reviews left, the ball is held: MatchState.drs gets the hidden truth and this
 * returns true (advance() then asks for { type: "REVIEW" }). AI sides decide at once.
 */
function decideV5(st: MatchState, inn: InningsState, b: BallDraft): boolean {
  const rv = rngOf(st, inn.index, inn.deliveries, "review");
  const d = b.delivery;
  const spin = isSpin(P(st, inn.bowler!));
  const keeper = st.xi[inn.bowlingTeam].keeper;
  if (d.extra === "wd") return false;
  const w = b.wicket;
  // Third umpire: run outs and stumpings given out (when close), plus "not out" referrals on tight calls.
  if (w?.kind === "run_out") {
    const isStriker = w.batter === inn.striker;
    b.review = thirdUmpireOut("run_out", w.batter, runEnd(isStriker, b.runs + 1), rv);
    return false;
  }
  if (w?.kind === "stumped") {
    b.review = thirdUmpireOut("stumped", w.batter, 0, rv);
    return false;
  }
  if (!w && !b.extras && (b.runs === 1 || b.runs === 2) && (!b.fielding || b.pushed) && rv.chance(b.pushed ? 0.15 : 0.0035)) {
    const isStriker = rv.chance(0.5);
    b.review = thirdUmpireNotOut("run_out", isStriker ? inn.striker : inn.nonStriker, runEnd(isStriker, b.runs), rv);
    return false;
  }
  if (!w && !b.extras && b.runs === 0 && !b.fielding && spin && !b.freeHit) {
    const beaten = b.mode === "USER_BAT" ? (b.foot === "advance" && (b.contact ?? 1) < 0.45 ? 4 : (b.contact ?? 1) < 0.3 ? 0.6 : 0) : 1;
    if (beaten > 0 && rv.chance(0.022 * beaten)) {
      b.review = thirdUmpireNotOut("stumped", inn.striker, 0, rv);
      return false;
    }
  }
  // DRS: LBW and caught behind / bat-pad decisions, and turned-down appeals. None on a free hit or a no-ball.
  if (b.freeHit || d.extra === "nb") return false;
  let decision: "lbw" | "caught" | null = null;
  let onField: "out" | "not_out" = "out";
  if (w?.kind === "lbw") decision = "lbw";
  else if (w?.kind === "caught" && b.fielding?.kind === "catch" && (b.fielding.style === "keeper" || CLOSE_CATCH.has(b.region ?? ""))) decision = "caught";
  else if (!w && b.runs === 0 && !b.extras && !b.fielding) {
    const beaten = b.mode === "USER_BAT" ? ((b.contact ?? 1) < 0.4 ? 1.4 : 0.25) : 1;
    decision = appealOn(d, beaten, rv);
    onField = "not_out";
  }
  if (!decision) return false;
  const truth = decision === "lbw" ? { ...lbwTruth(onField, d, rv), edge: null } : { ...caughtTruth(onField, rv), tracking: null };
  const side: "batting" | "fielding" = onField === "out" ? "batting" : "fielding";
  const outWicket: Wicket = w ?? { kind: decision, batter: inn.striker, bowler: inn.bowler!, fielder: decision === "caught" ? keeper : null };
  const team = side === "batting" ? inn.battingTeam : inn.bowlingTeam;
  const left = reviewsLeftIn(inn.balls, side, inn.superOver > 0);
  const user = userControls(st) && !inn.auto && team === st.config.userTeam;
  if (onField === "not_out") b.appeal = decision;
  if (left > 0 && user) {
    // Held for the user: the provisional event shows the on-field decision only.
    const tmp = clone(st);
    const event = applyBall(tmp, tmp.innings[inn.index], clone(b));
    st.drs = { side, decision, onField, verdict: truth.verdict, tracking: truth.tracking, edge: truth.edge, ball: b, outWicket, event };
    return true;
  }
  if (left > 0 && aiReviews(side, truth.verdict, left, rv)) {
    applyReview(st, b, { side, decision, onField, verdict: truth.verdict, tracking: truth.tracking, edge: truth.edge, outWicket }, left, false);
  }
  return false;
}

/** Applies a review that was taken to the draft (decision, wicket, fielding play, review record). */
function applyReview(st: MatchState, b: BallDraft, t: Omit<ReviewTruth, "ball" | "event">, left: number, byUser: boolean) {
  const keeper = st.xi[current(st).bowlingTeam].keeper;
  const { result, out } = reviewResult(t.onField, t.verdict);
  b.review = {
    kind: "drs", by: t.side, byUser, decision: t.decision, onField: t.onField, result, tracking: t.tracking, edge: t.edge, batter: t.outWicket.batter,
    reviewsLeft: left - (result === "upheld" ? 1 : 0),
  };
  b.appeal = null;
  if (out && !b.wicket) {
    b.wicket = { ...t.outWicket };
    if (t.decision === "caught") {
      b.fielding = { kind: "catch", fielder: t.outWicket.fielder ?? keeper, style: (t.outWicket.fielder ?? keeper) === keeper ? "keeper" : "regulation" };
      b.region = "the keeper";
    }
  } else if (!out && b.wicket) {
    b.wicket = null;
    b.fielding = null;
    b.runs = 0;
    b.region = null;
  }
}

/** Resolves the pending REVIEW (user's answer, or "accept" from a SIM action) and applies the ball. */
function finishReview(st: MatchState, take: boolean): BallEvent {
  const t = st.drs!;
  delete st.drs;
  const inn = current(st);
  const b = t.ball;
  if (take) applyReview(st, b, t, reviewsLeftIn(inn.balls, t.side, inn.superOver > 0), true);
  return applyBall(st, inn, b);
}

interface BallCtx { bowler: Player; bowlR: Ratings; batR: Ratings; spin: boolean; phase: ReturnType<typeof phaseOf>; keeper: string; rO: Rng; rF: Rng; freeHit: boolean }

/**
 * v3 outcome of one delivery: plan → ball (conditions alter accuracy), then the AI or user batting model with the
 * field + condition effects, then dismissal details (caught behind vs in the field, hit wicket, run outs with the
 * runs completed, stumpings off spin by the keeper). Byes / leg-byes go to extras (never to the bowler's figures).
 */
function outcomeV3(st: MatchState, inn: InningsState, mode: BallMode, input: BatInput | BowlInput | null, x: BallCtx) {
  const n = inn.deliveries;
  const over = Math.floor(inn.legal / 6);
  const c = condOf(st);
  const condIdx = inn.superOver ? 0 : inn.index;
  let d: Delivery;
  let plan: BowlPlan;
  if (mode === "USER_BOWL") {
    const bi = input as BowlInput;
    plan = isPlan(bi) ? bi : legacyToPlan(bi, x.bowler.bowl);
    const ce0 = conditionEffect(c, x.spin, "good_length", condIdx, inn.legal, inn.maxOvers);
    const acc = Math.max(0, Math.min(1, userAccuracy(plan.accuracy, x.bowlR, st.config.difficulty) + ce0.accuracy));
    d = executeDeliveryV3(plan, acc, x.bowler.bowl, inn.bouncersThisOver, rngOf(st, inn.index, n, "delivery"));
  } else ({ plan, d } = aiDeliveryV3(st, inn));
  const ce = conditionEffect(c, x.spin, d.kind, condIdx, inn.legal, inn.maxOvers);
  const preset = inn.field ?? "balanced";
  const fx = fieldEffect(preset, effectiveOut(preset, over, inn.maxOvers, inn.superOver > 0, inn.fieldSpots), x.spin, inn.fieldSpots);

  let runs = 0;
  let extras: BallEvent["extras"] = null;
  let wicket: Wicket | null = null;
  let freeHitSaved = false;
  let region: string | null = null;
  let tq: number | null = null, contact: number | null = null;
  let shot: BatInput["shot"] | null = null;
  let fielding: FieldingPlay | null = null;
  let pushed = false, declined = 0;

  if (d.extra === "wd") {
    extras = { kind: "wd", runs: x.rO.chance(0.06 * (1 - x.bowlR.control / 100)) ? 5 : 1 };
    return { d, runs, extras, wicket, freeHitSaved, region, tq, contact, shot, fielding, pushed, declined };
  }
  let raw: RawOutcomeV3;
  let direction: "off" | "straight" | "leg";
  let lofted = false;
  let aggr = 0;
  let kindV5: Wicket["kind"] | undefined;
  if (mode === "USER_BAT") {
    const bi = input as BatInput;
    const u: UserBatOutcomeV5 = st.v >= 5
      ? userBatOutcomeV5(d, bi, x.batR, x.bowlR, st.config.difficulty, x.spin, fx, ce, x.rO, rngOf(st, inn.index, n, "foot"))
      : userBatOutcomeV3(d, bi, x.batR, x.bowlR, st.config.difficulty, x.spin, fx, ce, x.rO, st.v);
    raw = u; tq = u.tq; contact = u.contact;
    kindV5 = u.kind;
    shot = bi.shot;
    direction = FIXED_DIRECTION[bi.shot] ?? bi.direction;
    lofted = bi.shot === "loft" || (bi.shot === "pull" && u.runs === 6);
  } else {
    const eff: DeliveryEffectV3 & { stump?: number } = st.v >= 5 ? deliveryEffectV5(d, plan, x.bowlR, x.phase, x.spin, ce) : deliveryEffectV3(d, plan, x.bowlR, x.phase, x.spin, ce);
    if (mode === "USER_BOWL" && inn.lastKind === d.kind && d.kind !== "good_length" && d.kind !== "stock") eff.dq = Math.max(-1, eff.dq - 0.12);
    if (mode === "USER_BOWL" && eff.stump) eff.wMul *= 1 + USER_STUMP_BONUS * eff.stump;
    let a = aggressionV3(inn) + (x.freeHit || d.extra === "nb" ? 0.35 : 0);
    if (st.config.userTeam && inn.battingTeam !== st.config.userTeam) a += AI_AGGRESSION_DELTA[st.config.difficulty];
    const glove = P(st, x.keeper).r.field;
    aggr = clamp(a, 0, 1);
    const long = clamp((inn.maxOvers - 20) / 30, 0, 1);
    raw = st.v >= 5 ? aiOutcomeV5(x.batR, x.bowlR, { ...eff, stump: eff.stump ?? 0 }, aggr, fx, glove, d, long, x.rO) : aiOutcomeV3(x.batR, x.bowlR, eff, aggr, fx, glove, d, long, x.rO);
    direction = x.rF.weighted<"off" | "straight" | "leg">([["off", d.line === "off" || d.line === "wide-off" ? 5 : 3], ["straight", 2], ["leg", d.line === "leg" || d.line === "middle" ? 5 : 3]]);
    lofted = raw.runs === 6;
  }
  if (raw.out) {
    const foot = mode === "USER_BAT" ? (input as BatInput).foot ?? "stay" : "stay";
    let kind: Wicket["kind"] = raw.hitWicket ? "hit_wicket" : st.v >= 5 ? kindV5 ?? dismissalKindV5(raw.hint, d, x.spin, x.rO, foot) : dismissalKind(raw.hint, d, x.spin, x.rO);
    if (kind === "stumped" && d.extra === "nb") kind = "run_out";
    if ((x.freeHit || d.extra === "nb") && kind !== "run_out") {
      freeHitSaved = true;
    } else if (kind === "run_out") {
      runs = raw.completed ?? (x.rO.chance(0.35) ? 1 : 0);
      // Going for a quick run: the striker is usually the one short at the danger end on a single, the non-striker on a second run.
      const victim = x.rO.chance(runs ? 0.45 : 0.65) ? inn.striker : inn.nonStriker;
      wicket = { kind, batter: victim, bowler: null, fielder: pickFielder(st, inn, x.rF, []) };
      if (runs) region = regionFor(1, direction, false, x.rF);
    } else {
      let fielder: string | null = null;
      if (kind === "caught") {
        // Edges carry to the keeper ("caught behind") more often off pace; the rest go to slip / the field.
        if (raw.hint === "edge" && x.rF.chance(Math.min(0.85, (x.spin ? 0.45 : 0.6) * fx.edgeCatch))) fielder = x.keeper;
        else if (x.rF.chance(0.07)) fielder = x.bowler.id;
        else fielder = pickFielder(st, inn, x.rF, [x.bowler.id]);
      } else if (kind === "stumped") fielder = x.keeper;
      wicket = { kind, batter: inn.striker, bowler: x.bowler.id, fielder };
    }
  } else if (raw.byes) {
    if (d.extra !== "nb") extras = { kind: raw.byes.kind, runs: raw.byes.runs };
  } else {
    runs = raw.runs;
    if (runs > 0) region = regionFor(runs, direction, lofted, x.rF);
  }
  if (d.extra === "nb") extras = { kind: "nb", runs: 1 };
  if (st.v >= 4) {
    // v4 fielding layer (own RNG stream, so the v3 draws above are untouched).
    const userShot = mode === "USER_BAT" ? (input as BatInput).shot : null;
    const fo = applyFielding({
      runs, wicket, hint: raw.out ? raw.hint : null, noCatch: x.freeHit || d.extra === "nb", byes: !!raw.byes && !raw.out, freeHitSaved, region, direction, lofted,
      chanceRate: userShot ? USER_CHANCE * (USER_CHANCE_SHOT[userShot] ?? 0.5) * (0.15 + (1 - (tq ?? 1))) : AI_CHANCE * (0.35 + aggr),
      runOutMissRate: userShot ? 0.008 * (fx.single > 1 ? 0.75 : 1.1) : (0.005 + 0.008 * aggr) * (fx.single > 1 ? 0.75 : 1.1),
      striker: inn.striker,
    }, fieldingCtx(st, inn, x.bowler.id), rngOf(st, inn.index, n, "fielding"));
    ({ runs, wicket, region, fielding } = fo);
  }
  if (st.v >= 5 && mode === "USER_BAT") {
    // v5 running call (own "run" stream).
    const rc = runCall(st, inn, (input as BatInput).run ?? "normal", { runs, wicket, region, fielding, extras, freeHitSaved }, x.bowler.id, rngOf(st, inn.index, n, "run"));
    ({ runs, wicket, region, fielding, extras, pushed, declined } = rc);
  }
  return { d, runs, extras, wicket, freeHitSaved, region, tq, contact, shot, fielding, pushed, declined };
}

/** v5: chance that a pushed single / two is turned into one more run (the rest of the time it isn't on). */
export const PUSH_ATTEMPT = 0.4;
/** v5: run-out risk of a pushed extra run (× the nearest fielder's rating / 70, clamped 0.75–1.3 → ≈ 8–12%). */
export const PUSH_RISK = 0.1;

interface RunState { runs: number; wicket: Wicket | null; region: string | null; fielding: FieldingPlay | null; extras: BallEvent["extras"]; freeHitSaved: boolean }

/**
 * v5 running call of the user batter, applied after the fielding layer:
 *  - none: no running – 1–3 runs (and byes / leg-byes short of the rope) become 0, run outs can't happen; boundaries stay;
 *  - normal: as v4;
 *  - push: on a 1 or 2 without a fumble, PUSH_ATTEMPT of the time they go for one more; each extra run attempted risks
 *    a run out (PUSH_RISK scaled by the nearest fielder) – a real wicket, sent to the third umpire when close.
 */
function runCall(st: MatchState, inn: InningsState, call: RunCall, s: RunState, bowlerId: string, r: Rng): RunState & { pushed: boolean; declined: number } {
  let { runs, wicket, fielding, extras } = s;
  const region = s.region;
  let pushed = false, declined = 0;
  if (call === "none") {
    if (wicket?.kind === "run_out") { wicket = null; declined = Math.max(1, runs); runs = 0; fielding = null; }
    else if (!wicket && runs >= 1 && runs <= 3) {
      declined = runs;
      runs = 0;
      if (fielding && (fielding.kind === "misfield" || fielding.kind === "run_out_chance" || fielding.kind === "diving_stop")) fielding = null;
    }
    if (extras && (extras.kind === "b" || extras.kind === "lb") && extras.runs < 4) { declined = extras.runs; extras = null; }
    return { runs, wicket, region, fielding, extras, freeHitSaved: s.freeHitSaved, pushed, declined };
  }
  if (call === "push" && !wicket && (runs === 1 || runs === 2) && (!fielding || fielding.kind === "diving_stop" || fielding.kind === "dropped") && r.chance(PUSH_ATTEMPT)) {
    const ctx = fieldingCtx(st, inn, bowlerId);
    const near = nearestFielder(ctx, region, runs === 2, 60) ?? nearestFielder(ctx, region, runs !== 2, 90);
    const fielder = near?.playerId ?? ctx.keeper;
    const risk = PUSH_RISK * clamp(ctx.rating(fielder) / 70, 0.75, 1.3);
    if (r.chance(risk)) {
      // Short going for the extra run: the batter running to the danger end (either of them).
      const victim = r.chance(0.5) ? inn.striker : inn.nonStriker;
      wicket = { kind: "run_out", batter: victim, bowler: null, fielder };
      fielding = { kind: "run_out_chance", fielder, direct: r.chance(0.4), hit: true };
    } else {
      runs += 1;
      pushed = true;
    }
  }
  return { runs, wicket, region, fielding, extras, freeHitSaved: s.freeHitSaved, pushed, declined };
}

/**
 * v4 extra catching chances per ball on 0–2 run balls (they replace the dropped chances so catches taken stay at the v3
 * level – calibrated in the balance study): AI batters by aggression, the user by stroke and timing error.
 */
const AI_CHANCE = 0.0115;
const USER_CHANCE = 0.022;
const USER_CHANCE_SHOT: Partial<Record<BatInput["shot"], number>> = { defend: 0.08, ground: 0.35, drive: 0.6, cut: 0.7, sweep: 0.8, pull: 1, loft: 1.3 };

/** Fielding context (v4) for the ball about to be bowled by `bowlerId` in `inn`. */
function fieldingCtx(st: MatchState, inn: InningsState, bowlerId: string): FieldingCtx {
  const xi = st.xi[inn.bowlingTeam];
  const rating = (id: string) => ratingsFor(st, P(st, id)).field;
  const preset = inn.field ?? "balanced";
  const out = effectiveOut(preset, Math.floor(inn.legal / 6), inn.maxOvers, inn.superOver > 0, inn.fieldSpots);
  const fielders = xi.players.filter((id) => id !== xi.keeper && id !== bowlerId).map((id) => ({ id, field: rating(id) }));
  return { spots: placeFielders(fielders, preset, out, inn.fieldSpots), keeper: xi.keeper, bowler: bowlerId, rating };
}

/**
 * Where the fielding side stood for a ball (v3+ matches; v1/v2 have no field settings → balanced): the nine outfielders
 * on their spots in right-hander coordinates (mirror x for a left-handed striker). Keeper and bowler are not included.
 * Same placement the v4 fielding layer used, so `ev.fielding.fielder` is always one of these (or the keeper / bowler).
 */
export function ballFielders(st: MatchState, inningsIndex: number, ev: Pick<BallEvent, "bowler" | "over" | "field" | "fieldSpots">): FielderSpot[] {
  const inn = st.innings[inningsIndex];
  const xi = st.xi[inn.bowlingTeam];
  const preset = ev.field ?? "balanced";
  const out = effectiveOut(preset, ev.over, inn.maxOvers, inn.superOver > 0, ev.fieldSpots);
  const fielders = xi.players.filter((id) => id !== xi.keeper && id !== ev.bowler).map((id) => ({ id, field: ratingsFor(st, P(st, id)).field }));
  return placeFielders(fielders, preset, out, ev.fieldSpots);
}

/* ------------------------------ innings transitions & result ------------------------------ */

function teamLine(st: MatchState, team: string): TeamResultLine {
  const inn = st.innings.find((i) => i.superOver === 0 && i.battingTeam === team)!;
  const allOut = inn.wickets >= inn.maxWickets;
  let boundaries = 0;
  for (const b of inn.balls) if (b.boundary) boundaries++;
  return { runs: inn.runs, wickets: inn.wickets, balls: inn.legal, nrrBalls: allOut ? inn.maxOvers * 6 : inn.legal, allOut, boundaries };
}

function finish(st: MatchState, winner: string, type: MatchResult["type"], margin: number, ballsLeft: number, superOvers: number) {
  const loser = other(st, winner);
  const teamName = (id: string) => indexRoster(st.config.roster).team(id)?.name ?? id;
  let text: string;
  if (type === "runs") text = `${teamName(winner)} won by ${margin} run${margin === 1 ? "" : "s"}`;
  else if (type === "wickets") text = `${teamName(winner)} won by ${margin} wicket${margin === 1 ? "" : "s"} (${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} left)`;
  else if (type === "super_over") text = `Match tied – ${teamName(winner)} won the Super Over${superOvers > 1 ? ` (after ${superOvers} Super Overs)` : ""}`;
  else text = `Match tied – ${teamName(winner)} won on boundary count after ${superOvers} tied Super Overs`;
  st.result = {
    winner, loser, type, margin, ballsLeft, superOvers, text,
    teams: { [st.config.home]: teamLine(st, st.config.home), [st.config.away]: teamLine(st, st.config.away) },
  };
  st.phase = "DONE";
  st.pending = null;
}

/** v3 "shared" tie rule: the match ends tied (no Super Over); both sides get the tie points. */
function finishTie(st: MatchState) {
  st.result = {
    winner: "", loser: "", type: "tie", margin: 0, ballsLeft: 0, superOvers: 0, text: "Match tied – points shared",
    teams: { [st.config.home]: teamLine(st, st.config.home), [st.config.away]: teamLine(st, st.config.away) },
  };
  st.phase = "DONE";
  st.pending = null;
}

function nextInningsOrResult(st: MatchState) {
  const last = current(st);
  if (last.index === 0) {
    startInnings(st, last.bowlingTeam, last.runs + 1, 0);
    return;
  }
  if (last.index === 1) {
    const first = st.innings[0];
    if (last.runs >= last.target!) finish(st, last.battingTeam, "wickets", last.maxWickets - last.wickets, last.maxOvers * 6 - last.legal, 0);
    else if (last.runs < first.runs) finish(st, first.battingTeam, "runs", first.runs - last.runs, 0, 0);
    else if (st.config.tie === "shared") finishTie(st);
    else startInnings(st, last.battingTeam, null, 1); // tie → Super Over; the side that batted second bats first
    return;
  }
  const so = last.superOver;
  if (last.target === null) {
    startInnings(st, last.bowlingTeam, last.runs + 1, so);
    return;
  }
  const first = st.innings.find((i) => i.superOver === so && i.target === null)!;
  if (last.runs > first.runs) return finish(st, last.battingTeam, "super_over", 0, 0, so);
  if (first.runs > last.runs) return finish(st, first.battingTeam, "super_over", 0, 0, so);
  if (so < MAX_SUPER_OVERS) {
    startInnings(st, last.battingTeam, null, so + 1);
    return;
  }
  // Still tied after the cap: most boundaries (4s + 6s, whole match incl. super overs), then most sixes,
  // then the side that batted second in the main match.
  const count = (team: string, six: boolean) => st.innings.filter((i) => i.battingTeam === team).reduce((s, i) => s + i.balls.filter((b) => (six ? b.boundary === 6 : !!b.boundary)).length, 0);
  const [a, b] = [st.config.home, st.config.away];
  let winner = st.innings[1].battingTeam;
  if (count(a, false) !== count(b, false)) winner = count(a, false) > count(b, false) ? a : b;
  else if (count(a, true) !== count(b, true)) winner = count(a, true) > count(b, true) ? a : b;
  finish(st, winner, "boundary_count", 0, 0, so);
}

/* ------------------------------ convenience for UIs ------------------------------ */

/** Number of user-input balls (BAT / BOWL actions) in a match. */
export function userBallCount(st: MatchState): number {
  return st.actions.filter((a) => a.type === "BAT" || a.type === "BOWL").length;
}

/** All balls of the match in order (main innings then super overs). */
export function allBalls(st: MatchState): BallEvent[] {
  return st.innings.flatMap((i) => i.balls);
}
