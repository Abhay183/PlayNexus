/**
 * Engine v3 ball model (MIRRORED – see types.ts). Used only by matches with state.v >= 3; v1 / v2 matches keep
 * the model in model.ts so stored seasons replay exactly.
 *
 * Adds: bowling plans (length + line + pace band + spin variation), batting shot families (drive, cut, pull,
 * sweep), field-placement and condition effects, run outs on quick singles / twos, hit wicket, keeper-dependent
 * byes, and the BEGINNER / LEGEND difficulty levels.
 */
import type { ConditionEffect } from "./conditions";
import type { FieldEffect } from "./field";
import {
  isSpinType, tuningFor, LENGTH_LABELS, LINE_LABELS, timingQuality, type RawOutcome, type UserBatOutcome,
} from "./model";
import type { Rng } from "./rng";
import { batScore, bowlScore } from "./rules";
import type {
  BatInput, BowlLength, BowlPlan, BowlType, Delivery, DeliveryKind, Difficulty, Direction, InputLine, LegacyBowlInput, Length, Line, PaceBand,
  Phase, Ratings, Shot, Variation,
} from "./types";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sm = (x: number, a: number, b: number) => clamp((x - a) / (b - a), 0, 1);

export const LEGACY_SHOTS: readonly Shot[] = ["defend", "ground", "loft"];
export const SHOTS_V3: readonly Shot[] = ["defend", "ground", "loft", "drive", "cut", "pull", "sweep"];
export const BOWL_LENGTHS: readonly BowlLength[] = ["yorker", "full", "good", "short", "bouncer"];
export const PACE_BANDS: readonly PaceBand[] = ["slow", "stock", "quick"];
export const VARIATIONS: readonly Variation[] = ["none", "arm_ball", "wrong_un"];

export const SHOT_LABELS: Record<Shot, string> = { defend: "Defend", ground: "Push / work", loft: "Loft", drive: "Drive", cut: "Cut", pull: "Pull", sweep: "Sweep" };
/** Shots whose direction is fixed by the stroke itself (the direction input is ignored). */
export const FIXED_DIRECTION: Partial<Record<Shot, Direction>> = { cut: "off", pull: "leg", sweep: "leg" };
export const BOWL_LENGTH_LABELS: Record<BowlLength, string> = { yorker: "Yorker", full: "Full", good: "Good length", short: "Short", bouncer: "Bouncer" };
export const PACE_BAND_LABELS: { pace: Record<PaceBand, string>; spin: Record<PaceBand, string> } = {
  pace: { slow: "Slower ball", stock: "Stock pace", quick: "Effort ball" },
  spin: { slow: "Flighted", stock: "Stock", quick: "Flat & quick" },
};
export const VARIATION_LABELS: Record<Variation, string> = { none: "Stock turn", arm_ball: "Arm ball", wrong_un: "Wrong'un" };

/** What a bowler may choose in v3: spinners can't bowl bouncers; only wrist spinners have the wrong'un. */
export function bowlChoices(bowl: BowlType): { lengths: BowlLength[]; paces: PaceBand[]; variations: Variation[] } {
  if (bowl === "none") return { lengths: [], paces: [], variations: [] };
  if (!isSpinType(bowl)) return { lengths: [...BOWL_LENGTHS], paces: [...PACE_BANDS], variations: ["none"] };
  return { lengths: ["yorker", "full", "good", "short"], paces: [...PACE_BANDS], variations: bowl === "leg" || bowl === "wrist" ? [...VARIATIONS] : ["none", "arm_ball"] };
}

/** Rejects a plan the bowler can't bowl (server-side validation). */
export function validatePlan(plan: BowlPlan, bowl: BowlType): string | null {
  const c = bowlChoices(bowl);
  if (!c.lengths.includes(plan.length)) return plan.length === "bouncer" ? "Spinners can't bowl a bouncer" : "That length isn't available";
  if (!c.paces.includes(plan.pace)) return "That pace isn't available";
  if (!c.variations.includes(plan.variation)) return plan.variation === "wrong_un" ? "Only wrist spinners bowl the wrong'un" : "That variation isn't available to this bowler";
  return null;
}

/** The delivery kind (labels, deception) of a plan. */
export function planKind(plan: Pick<BowlPlan, "length" | "line" | "pace" | "variation">, bowl: BowlType): DeliveryKind {
  if (isSpinType(bowl)) {
    if (plan.variation === "wrong_un") return "wrong_un";
    if (plan.variation === "arm_ball") return "arm_ball";
    return plan.pace === "slow" ? "flighted" : plan.pace === "quick" ? "quicker" : "stock";
  }
  if (plan.pace === "slow") return "slower";
  if (plan.length === "yorker") return plan.line === "wide-off" ? "wide_yorker" : "yorker";
  if (plan.length === "bouncer") return "bouncer";
  return "good_length";
}

/** A v1/v2-style input (delivery kind) as a v3 plan. */
export function legacyToPlan(i: LegacyBowlInput, bowl: BowlType): BowlPlan {
  const base = { line: i.line, accuracy: i.accuracy };
  switch (i.delivery) {
    case "yorker": return { ...base, length: "yorker", pace: "stock", variation: "none" };
    case "wide_yorker": return { ...base, line: "wide-off", length: "yorker", pace: "stock", variation: "none" };
    case "bouncer": return { ...base, length: isSpinType(bowl) ? "short" : "bouncer", pace: "stock", variation: "none" };
    case "slower": return { ...base, length: "full", pace: "slow", variation: "none" };
    case "flighted": return { ...base, length: "full", pace: "slow", variation: "none" };
    case "quicker": return { ...base, length: "good", pace: "quick", variation: "none" };
    case "arm_ball": return { ...base, length: "good", pace: "stock", variation: isSpinType(bowl) ? "arm_ball" : "none" };
    case "wrong_un": return { ...base, length: "good", pace: "stock", variation: bowl === "leg" || bowl === "wrist" ? "wrong_un" : "none" };
    default: return { ...base, length: "good", pace: "stock", variation: "none" };
  }
}

function planLabel(plan: BowlPlan, bowl: BowlType, kind: DeliveryKind): string {
  if (isSpinType(bowl)) return { wrong_un: "Wrong'un", arm_ball: "Arm ball", flighted: "Flighted", quicker: "Quicker one" }[kind as string] ?? "Stock ball";
  if (plan.pace === "slow") return "Slower ball";
  if (kind === "wide_yorker") return "Wide yorker";
  if (kind === "yorker") return plan.pace === "quick" ? "Fast yorker" : "Yorker";
  if (kind === "bouncer") return plan.pace === "quick" ? "Fast bouncer" : "Bouncer";
  return plan.pace === "quick" ? "Effort ball" : plan.length === "short" ? "Short ball" : plan.length === "full" ? "Full, seaming" : "Seamer";
}

function missedLengthV3(len: BowlLength, spin: boolean, rng: Rng): Length {
  switch (len) {
    case "yorker": return rng.chance(0.6) ? "full_toss" : "full";
    case "full": return rng.chance(0.5) ? "full_toss" : "good";
    case "good": return rng.chance(0.5) ? "short" : "full";
    case "short": return rng.chance(0.5) || spin ? "good" : "bouncer";
    case "bouncer": return "short";
  }
}

const shiftLeg: Record<InputLine, Line> = { "wide-off": "off", off: "middle", middle: "leg", leg: "leg" };

/**
 * v3 execution of a plan. `accuracy` is the effective accuracy (control, difficulty and conditions applied).
 * Effort balls cost 0.06 accuracy and yorkers 0.04 (harder to land); wides / no-balls are decided at release.
 * Bouncer rule: one per over – a second bouncer in the same over is called no-ball (simplified T20 regulation).
 */
export function executeDeliveryV3(plan: BowlPlan, accuracy: number, bowl: BowlType, bouncersThisOver: number, rng: Rng): Delivery {
  const spin = isSpinType(bowl);
  const kind = planKind(plan, bowl);
  const acc = clamp(accuracy - (plan.pace === "quick" ? 0.06 : 0) - (plan.length === "yorker" ? 0.04 : 0), 0, 1);
  const m = 1 - acc;
  const target = plan.line;
  let length: Length = plan.length;
  let line: Line = target;
  let extra: "wd" | "nb" | null = null;
  let quality = acc;
  if (rng.chance(m * 0.8)) {
    length = missedLengthV3(plan.length, spin, rng);
    quality = Math.max(0, quality - 0.45);
  }
  const pWide = target === "wide-off" ? 0.035 + 0.5 * m * m : target === "leg" ? 0.025 + 0.35 * m * m : 0.016 + 0.15 * m * m;
  if (rng.chance(pWide)) {
    extra = "wd";
    line = target === "leg" || target === "middle" ? "down-leg" : "wide-off";
  } else if (length === "bouncer" && rng.chance(0.3 * m)) {
    extra = "wd";
  } else if (rng.chance(m * 0.35)) {
    line = shiftLeg[target];
    quality = Math.max(0, quality - 0.15);
  }
  if (!extra) {
    if (length === "bouncer" && bouncersThisOver >= 1) extra = "nb";
    else if (length === "full_toss" && rng.chance(0.2 * m)) extra = "nb";
    else if (rng.chance(0.004 + 0.025 * m * m)) extra = "nb";
  }
  let speed = spin ? 80 + rng.int(17) : bowl === "fast" ? 138 + rng.int(13) : 122 + rng.int(13);
  if (plan.pace === "slow") speed -= spin ? 6 : 18 + rng.int(8);
  if (plan.pace === "quick") speed += spin ? 6 : 5;
  const label = `${planLabel(plan, bowl, kind)} – ${LENGTH_LABELS[length]}, ${LINE_LABELS[line]}, ${speed} km/h`;
  return { kind, aim: target, line, length, speed, quality: Math.round(quality * 100) / 100, extra, label };
}

/* ------------------------------ AI bowling plan ------------------------------ */

/** The AI bowler's plan for one ball (lengths / pace bands weighted by phase; more full balls on a dry pitch for spin). */
export function aiBowlPlanV3(bowl: BowlType, r: Ratings, phase: Phase, freeHit: boolean, bouncersThisOver: number, pitch: string, rng: Rng): BowlPlan {
  const accuracy = clamp(0.6 + 0.36 * (r.control / 100) + 0.1 * rng.normal(), 0, 1);
  let lengths: [BowlLength, number][];
  let paces: [PaceBand, number][];
  let variation: Variation = "none";
  if (!isSpinType(bowl)) {
    const death = phase === "death";
    const noB = bouncersThisOver >= 1;
    lengths = death
      ? [["yorker", 32], ["full", 12], ["good", 26], ["short", 12], ["bouncer", noB ? 0 : 8]]
      : [["yorker", 5], ["full", phase === "powerplay" ? 22 : 16], ["good", 53], ["short", 12], ["bouncer", noB ? 0 : 8]];
    paces = death ? [["slow", 24], ["stock", 58], ["quick", 18]] : [["slow", 10], ["stock", 74], ["quick", 16]];
    if (freeHit) { lengths = [["yorker", 60], ["good", 25], ["short", 15]]; paces = [["slow", 30], ["stock", 70]]; }
  } else {
    lengths = [["yorker", phase === "death" ? 12 : 4], ["full", pitch === "dry" ? 30 : 24], ["good", 60], ["short", 6]];
    paces = [["slow", phase === "middle" ? 18 : 8], ["stock", 66], ["quick", phase === "death" ? 24 : 12]];
    const wrist = bowl === "leg" || bowl === "wrist";
    variation = rng.weighted<Variation>([["none", wrist ? 70 : 84], ["arm_ball", wrist ? 14 : 16], ["wrong_un", wrist ? 16 : 0]]);
    if (freeHit) { lengths = [["good", 60], ["yorker", 40]]; paces = [["quick", 70], ["stock", 30]]; variation = "none"; }
  }
  const length = rng.weighted(lengths);
  const pace = rng.weighted(paces);
  const line: InputLine = length === "yorker" && phase === "death" && rng.chance(0.35) ? "wide-off"
    : rng.weighted<InputLine>([["off", 55], ["middle", 30], ["leg", 7], ["wide-off", 8]]);
  return { length, line, pace, variation, accuracy };
}

/* ------------------------------ delivery difficulty ------------------------------ */

export interface DeliveryEffectV3 { dq: number; wMul: number; sixMul: number }

/** How hard a v3 delivery is to score from: length, variation, execution, bowler skill, conditions. */
export function deliveryEffectV3(d: Delivery, plan: Pick<BowlPlan, "pace">, bowlR: Ratings, phase: Phase, spin: boolean, cond: ConditionEffect): DeliveryEffectV3 {
  const lengthDq: Record<Length, number> = { yorker: 0.55, full: 0.0, good: 0.3, short: -0.2, bouncer: 0.15, full_toss: -0.8 };
  let dq = lengthDq[d.length];
  let wMul = 1, sixMul = 1;
  if (d.length === "bouncer") { wMul = 1.25; sixMul = 1.3; }
  if (d.length === "full_toss") { wMul = 0.6; sixMul = 1.6; }
  if (d.length === "short") sixMul = 1.25;
  const kindBonus: Partial<Record<DeliveryKind, number>> = { wrong_un: 0.15, arm_ball: 0.08, quicker: 0.05, slower: phase === "death" ? 0.12 : 0.04, wide_yorker: 0.12 };
  if (d.length !== "full_toss" && d.length !== "short") dq += kindBonus[d.kind] ?? 0;
  if (d.kind === "flighted" && d.length !== "full_toss") { dq -= 0.05; wMul *= 1.2; sixMul *= 1.25; }
  if (!spin && plan.pace === "quick" && d.length !== "full_toss") { dq += 0.05; sixMul *= 1.05; }
  if (d.line === "leg") dq -= 0.25;
  else if (d.line === "off") dq += 0.05;
  if (spin && phase === "powerplay") dq -= 0.08;
  if (!spin && phase === "death" && d.length === "yorker") dq += 0.1;
  dq += (d.quality - 0.75) * 0.5;
  dq += (bowlR.skill - 65) / 150;
  dq += cond.dq;
  return { dq: clamp(dq, -1, 1), wMul: wMul * cond.wMul, sixMul: sixMul * cond.sixMul };
}

/* ------------------------------ AI batting (v3) ------------------------------ */

export interface RawOutcomeV3 extends RawOutcome {
  /** Run out while going for a run: the runs completed before it. */
  completed?: number;
  /** Back-foot shot that clipped the stumps. */
  hitWicket?: boolean;
}

/**
 * AI batter vs bowler for one ball (v3). Same shape as v1/v2 with field multipliers on fours / sixes /
 * singles / dismissals, run-out risk on quick singles and twos (higher with aggression, lower when the
 * field is deep), byes depending on the keeper's glovework, and a rare hit wicket.
 */
export function aiOutcomeV3(bat: Ratings, bowl: Ratings, eff: DeliveryEffectV3, a: number, fx: FieldEffect, keeperGlove: number, d: Delivery, long: number, rng: Rng): RawOutcomeV3 {
  const dd = (batScore(bat) - bowlScore(bowl)) / 35 - eff.dq * 0.75;
  const a2 = a * a;
  // `long` (0 for ≤ 20 overs … 1 for 50 overs): batters in long formats play themselves in – lower risk at the same aggression.
  const pOut = 0.052 * Math.exp(-0.5 * dd) * (0.55 + 1.0 * a2) * eff.wMul * fx.out * (1 - 0.3 * long);
  const p6 = 0.046 * Math.exp(0.45 * dd) * Math.pow(bat.power / 65, 1.7) * (0.2 + 2.3 * a2) * eff.sixMul * fx.six * (1 - 0.3 * long);
  const p4 = 0.118 * Math.exp(0.35 * dd) * Math.pow(bat.tech / 65, 0.6) * (0.55 + 1.0 * a2) * fx.four;
  const p3 = 0.004;
  const p2 = 0.062 * (0.8 + 0.4 * a) * fx.single;
  const p1 = 0.385 * (1.1 - 0.3 * a) * fx.single * (1 + 0.08 * long);
  const p0 = Math.max(0.08, 1 - (pOut + p6 + p4 + p3 + p2 + p1));
  const r = rng.weighted<string>([["out", pOut], ["6", p6], ["4", p4], ["3", p3], ["2", p2], ["1", p1], ["0", p0]]);
  if (r === "out") {
    const hint = rng.weighted<"edge" | "miss" | "skied">([["edge", 0.33 * fx.edgeCatch], ["miss", 0.3], ["skied", 0.3 + 0.3 * a]]);
    const hitWicket = (d.length === "short" || d.length === "bouncer") && rng.chance(0.03);
    return { runs: 0, out: true, byes: null, hint, hitWicket };
  }
  const runs = Number(r);
  if ((runs === 1 || runs === 2) && rng.chance((0.006 + 0.01 * a) * (fx.single > 1 ? 0.75 : 1.1) * (1 - 0.3 * long))) {
    return { runs: 0, out: true, byes: null, hint: "run", completed: runs - 1 };
  }
  if (runs === 0) {
    // Byes: the ball beats bat and keeper (likelier with a weaker keeper); leg-byes: off the pad, on a stumps / leg line.
    const pad = d.line === "middle" || d.line === "leg" || d.line === "down-leg";
    if (pad && rng.chance(0.06)) return { runs: 0, out: false, byes: { kind: "lb", runs: rng.chance(0.06) ? 4 : 1 }, hint: null };
    if (rng.chance(0.012 * (1.6 - keeperGlove / 100))) return { runs: 0, out: false, byes: { kind: "b", runs: rng.chance(0.12) ? 4 : 1 }, hint: null };
  }
  return { runs, out: false, byes: null, hint: null };
}

/* ------------------------------ user batting (v3) ------------------------------ */

/** How well each shot suits each length (1 = the right shot). */
export const SHOT_LENGTH_FIT: Record<Shot, Record<Length, number>> = {
  defend: { yorker: 1, full: 0.9, good: 1, short: 0.85, bouncer: 0.75, full_toss: 0.85 },
  ground: { yorker: 0.45, full: 0.95, good: 0.78, short: 0.82, bouncer: 0.45, full_toss: 1 },
  loft: { yorker: 0.28, full: 1, good: 0.55, short: 0.78, bouncer: 0.6, full_toss: 1 },
  drive: { yorker: 0.5, full: 1, good: 0.72, short: 0.3, bouncer: 0.15, full_toss: 1 },
  cut: { yorker: 0.1, full: 0.3, good: 0.62, short: 1, bouncer: 0.85, full_toss: 0.5 },
  pull: { yorker: 0.1, full: 0.25, good: 0.55, short: 1, bouncer: 0.9, full_toss: 0.8 },
  sweep: { yorker: 0.45, full: 1, good: 0.8, short: 0.35, bouncer: 0.1, full_toss: 0.85 },
};
/** Line fit for directional shots (by chosen direction) – same table as v1/v2. */
const DIR_LINE: Record<Line, Record<Direction, number>> = {
  off: { off: 1, straight: 0.8, leg: 0.45 },
  middle: { off: 0.7, straight: 1, leg: 0.9 },
  leg: { off: 0.35, straight: 0.75, leg: 1 },
  "wide-off": { off: 1, straight: 0.5, leg: 0.2 },
  "down-leg": { off: 0.2, straight: 0.4, leg: 1 },
};
/** Line fit for strokes with a fixed direction. */
const FIXED_LINE: Partial<Record<Shot, Record<Line, number>>> = {
  cut: { "wide-off": 1, off: 1, middle: 0.45, leg: 0.2, "down-leg": 0.2 },
  pull: { "wide-off": 0.35, off: 0.7, middle: 1, leg: 1, "down-leg": 0.9 },
  sweep: { "wide-off": 0.4, off: 0.7, middle: 1, leg: 1, "down-leg": 0.9 },
};

/**
 * Shot fit 0..1 for a delivery: length fit × line fit, with sweeping a pace bowler heavily penalised (×0.45).
 * Exported so UIs / tests can explain the ideal shot.
 */
export function shotFit(shot: Shot, direction: Direction, d: Pick<Delivery, "length" | "line">, spin: boolean): { length: number; line: number; fit: number } {
  let L = SHOT_LENGTH_FIT[shot][d.length];
  if (shot === "sweep" && !spin) L *= 0.45;
  let line = FIXED_LINE[shot]?.[d.line] ?? DIR_LINE[d.line][direction];
  if ((shot === "ground" || shot === "loft" || shot === "defend") && (d.length === "short" || d.length === "bouncer") && direction === "leg") line = Math.max(line, 0.95);
  return { length: L, line, fit: L * (0.55 + 0.45 * line) };
}

interface ShotProfile { base: number; miss: number; miss2: number; wrong: number; cap: number }
/** Dismissal risk per shot: base + timing error terms + "wrong shot for the ball" term (× (1 − fit)). */
const PROFILE: Record<Shot, ShotProfile> = {
  defend: { base: 0.002, miss: 0.04, miss2: 0.1, wrong: 0.02, cap: 0.05 },
  ground: { base: 0.004, miss: 0.45, miss2: 0.7, wrong: 0.05, cap: 0.12 },
  drive: { base: 0.004, miss: 0.5, miss2: 0.8, wrong: 0.16, cap: 0.15 },
  cut: { base: 0.005, miss: 0.55, miss2: 0.8, wrong: 0.2, cap: 0.16 },
  pull: { base: 0.006, miss: 0.6, miss2: 0.95, wrong: 0.22, cap: 0.18 },
  sweep: { base: 0.006, miss: 0.6, miss2: 0.9, wrong: 0.22, cap: 0.18 },
  loft: { base: 0.006, miss: 1.0, miss2: 1.6, wrong: 0.12, cap: 0.24 },
};
const LOFT_LENGTH_RISK: Record<Length, number> = { yorker: 1, full: 0.12, good: 0.65, short: 0.35, bouncer: 0.5, full_toss: 0.05 };
const DECEPTION: Partial<Record<DeliveryKind, number>> = { wrong_un: 0.35, arm_ball: 0.2, slower: 0.25, quicker: 0.15, yorker: 0.2, wide_yorker: 0.15 };

export interface UserBatOutcomeV3 extends UserBatOutcome, RawOutcomeV3 {
  /** Shot fit 0..1 (feedback: was it the right shot for that ball?). */
  fit: number;
}

/**
 * v3 user batting. Contact = timing × shot fit × batter quality × (1 − deception); dismissal risk grows with the
 * timing error and with a wrong shot for the ball (cut at a full straight ball, pull at a yorker, sweeping pace…).
 * Field and conditions apply: deep fields cut boundaries, close catchers take more edges, seam / turn add deception.
 */
export function userBatOutcomeV3(
  d: Delivery, input: BatInput, bat: Ratings, bowl: Ratings, difficulty: Difficulty, spin: boolean, fx: FieldEffect, cond: ConditionEffect, rng: Rng, version = 3,
): UserBatOutcomeV3 {
  // v3 uses the v2 tuning table; v4 the monotonic one (model.ts DIFFICULTY_TUNING_V4). Same formula otherwise.
  const tv = version >= 4 ? 4 : 2;
  const tune = tuningFor(difficulty, tv);
  const shot = input.shot;
  const direction = FIXED_DIRECTION[shot] ?? input.direction;
  const tq = timingQuality(input.timing, bat.tech, difficulty, tv);
  const f = shotFit(shot, direction, d, spin);
  const deception = clamp(d.quality * (bowl.skill / 100) * (DECEPTION[d.kind] ?? 0.1) + Math.max(0, cond.dq) * 0.6, 0, 0.6);
  let c = tq * f.length * (0.55 + 0.45 * f.line) * (0.8 + 0.3 * (batScore(bat) / 100)) * (1 - deception * (1 - tq * 0.6)) * tune.contactMul;
  c = clamp(c * (1 - Math.max(0, cond.dq) * 0.25), 0, 1);
  const lateEdge = input.timing > 0 && tq < 0.7;
  const base = { tq: Math.round(tq * 100) / 100, contact: Math.round(c * 100) / 100, fit: Math.round(f.fit * 100) / 100 };
  const miss = 1 - tq;
  const wrong = 1 - f.fit;
  const P = PROFILE[shot];
  let pOut = P.base + P.miss * miss + P.miss2 * miss ** 2 + P.wrong * wrong ** 1.2 * (0.35 + miss) + 0.02 * deception;
  if (shot === "loft") pOut += LOFT_LENGTH_RISK[d.length] * (0.05 + 0.15 * miss);
  if (shot === "pull" && d.length === "bouncer") pOut += 0.02;
  if (shot === "sweep" && !spin) pOut += 0.03;
  if (tq >= 0.95 && f.fit >= 0.75) pOut *= difficulty === "HARD" || difficulty === "LEGEND" ? 0.85 : 0.7;
  pOut = Math.min(pOut, P.cap);
  pOut *= tune.riskMul * (1.15 - bat.tech / 250) * fx.out;
  if (rng.chance(pOut)) {
    let hint: RawOutcome["hint"];
    let hitWicket = false;
    if (shot === "loft") hint = rng.chance(0.8) ? "skied" : "miss";
    else if (shot === "pull") { hint = d.length === "full" || d.length === "yorker" || d.length === "full_toss" ? "miss" : rng.chance(0.75) ? "skied" : "edge"; hitWicket = rng.chance(0.06); }
    else if (shot === "cut") { hint = d.line === "middle" || d.line === "leg" ? (rng.chance(0.5) ? "miss" : "edge") : "edge"; hitWicket = rng.chance(0.05); }
    else if (shot === "sweep") hint = rng.chance(0.55) ? "miss" : "skied";
    else if (shot === "drive") hint = lateEdge || d.length === "short" || d.line === "wide-off" || rng.chance(0.5) ? "edge" : rng.chance(0.5) ? "miss" : "skied";
    else hint = lateEdge || rng.chance(0.35) ? "edge" : "miss";
    return { ...base, runs: 0, out: true, byes: null, hint, hitWicket };
  }
  let runs = 0;
  const tech = 0.7 + 0.4 * (bat.tech / 100);
  const pw = 0.55 + 0.55 * (bat.power / 100);
  let w: [string, number][];
  switch (shot) {
    case "defend":
      runs = rng.chance(0.3 * c * fx.single) ? 1 : 0;
      if (c > 0.9 && d.length === "full_toss" && rng.chance(0.1)) runs = 4;
      w = [];
      break;
    case "ground":
      w = [["4", 0.55 * sm(c, 0.5, 1) ** 1.2 * tech * fx.four], ["3", 0.012], ["2", 0.16 * c * fx.single], ["1", 0.48 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "drive":
      w = [["6", 0.07 * sm(c, 0.8, 1) * pw * fx.six], ["4", 0.48 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["3", 0.015], ["2", 0.14 * c * fx.single], ["1", 0.36 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "cut":
      w = [["6", 0.04 * sm(c, 0.85, 1) * pw * fx.six], ["4", 0.46 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["3", 0.012], ["2", 0.14 * c * fx.single], ["1", 0.34 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "pull":
      w = [["6", 0.24 * sm(c, 0.6, 1) ** 1.3 * pw * fx.six], ["4", 0.34 * sm(c, 0.45, 1) ** 1.2 * fx.four], ["2", 0.1 * fx.single], ["1", 0.26 * fx.single]];
      break;
    case "sweep":
      w = [["6", 0.08 * sm(c, 0.75, 1) * pw * fx.six], ["4", 0.4 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["2", 0.12 * fx.single], ["1", 0.3 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "loft":
    default:
      w = [["6", 0.6 * sm(c, 0.55, 1) ** 1.3 * pw * fx.six], ["4", (0.28 * sm(c, 0.35, 0.85) + 0.05 * sm(c, 0.2, 0.5) * (lateEdge ? 1 : 0)) * fx.four], ["2", 0.1 * fx.single], ["1", 0.24 * fx.single]];
  }
  if (w.length) {
    const sum = w.reduce((s, [, p]) => s + p, 0);
    w.push(["0", Math.max(0.05, 1 - sum)]);
    runs = Number(rng.weighted(w));
  }
  // Quick single / two gone wrong (fixed small risk – the user doesn't control running): about 1 in 120 runs taken.
  if ((runs === 1 || runs === 2) && rng.chance(0.008 * (fx.single > 1 ? 0.75 : 1.1))) return { ...base, runs: 0, out: true, byes: null, hint: "run", completed: runs - 1 };
  if (runs === 0 && c < 0.35) {
    // Leg-bye: a missed shot that hits the pad on a stumps / leg line. Bye: beats the keeper too (rare).
    if ((d.line === "leg" || d.line === "middle" || d.line === "down-leg") && rng.chance(0.08)) return { ...base, runs: 0, out: false, byes: { kind: "lb", runs: 1 }, hint: null };
    if (rng.chance(0.01)) return { ...base, runs: 0, out: false, byes: { kind: "b", runs: rng.chance(0.15) ? 4 : 1 }, hint: null };
  }
  return { ...base, runs, out: false, byes: null, hint: null };
}

/* ------------------------------ auto shot (batting intent → stroke) ------------------------------ */

/**
 * Batting intents for "auto shot" mode: the player chooses what they want to do and (optionally) where, and the stroke
 * that best fits the actual delivery is played. It's a UI helper – the server still receives a plain BatInput (shot +
 * direction + timing), so it needs no new trust: any shot could be sent anyway.
 */
export type BatIntent = "defend" | "rotate" | "attack" | "loft";
export const BAT_INTENTS: readonly BatIntent[] = ["defend", "rotate", "attack", "loft"];
export const INTENT_LABELS: Record<BatIntent, string> = { defend: "Defend", rotate: "Rotate", attack: "Attack", loft: "Loft" };
export const INTENT_NOTES: Record<BatIntent, string> = {
  defend: "Block it – safest, the odd single.",
  rotate: "Work it into a gap for one or two.",
  attack: "Drive, cut, pull or sweep along the ground – the right stroke for the ball.",
  loft: "Go aerial – loft or pull for six. Riskiest.",
};
/** Candidate strokes per intent, in tie-break order. */
export const INTENT_SHOTS: Record<BatIntent, readonly Shot[]> = {
  defend: ["defend"],
  rotate: ["ground", "sweep"],
  attack: ["drive", "cut", "pull", "sweep", "ground"],
  loft: ["loft", "pull"],
};
const DIRS: readonly Direction[] = ["off", "straight", "leg"];

/**
 * The stroke (and direction) that best fits a delivery for an intent, using the engine's own shotFit. `preferred` is the
 * player's chosen direction: other directions only win when they fit clearly better (a 0.12 penalty), and a stroke with a
 * fixed direction (cut → off, pull / sweep → leg) pays a smaller 0.06 penalty when it isn't the preferred side.
 */
export function autoShot(intent: BatIntent, preferred: Direction, d: Pick<Delivery, "length" | "line">, spin: boolean): { shot: Shot; direction: Direction; fit: number } {
  let best: { shot: Shot; direction: Direction; fit: number } | null = null;
  let bestScore = -Infinity;
  for (const shot of INTENT_SHOTS[intent]) {
    const fixed = FIXED_DIRECTION[shot];
    for (const dir of fixed ? [fixed] : DIRS) {
      const fit = shotFit(shot, dir, d, spin).fit;
      const score = fit - (dir === preferred ? 0 : fixed ? 0.06 : 0.12);
      if (score > bestScore + 1e-9) { bestScore = score; best = { shot, direction: fixed ? preferred : dir, fit: Math.round(fit * 100) / 100 }; }
    }
  }
  return best!;
}

const BALL_NOUN: Record<Length, string> = { yorker: "a yorker", full: "a full ball", good: "a good-length ball", short: "a short ball", bouncer: "a bouncer", full_toss: "a full toss" };
const BALL_WAS: Record<Length, string> = { yorker: "a yorker", full: "full", good: "a good length", short: "short", bouncer: "a bouncer", full_toss: "a full toss" };

/** One-line feedback on a shot choice (fit from shotFit), e.g. "Good pull for a short ball" / "Wrong shot – that was full". */
export function shotChoiceNote(shot: Shot, fit: number, d: Pick<Delivery, "length" | "line">): string {
  if (fit >= 0.8) return `Good ${SHOT_LABELS[shot].toLowerCase()} for ${BALL_NOUN[d.length]}`;
  if (fit >= 0.6) return `${SHOT_LABELS[shot]} was OK for ${BALL_NOUN[d.length]}`;
  return `Wrong shot – that was ${BALL_WAS[d.length]}`;
}
