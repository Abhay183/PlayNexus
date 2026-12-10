/**
 * Engine v5 ball model (MIRRORED – see types.ts). Used only by matches with state.v >= 5; v3 / v4 keep model3.ts
 * untouched so stored seasons replay exactly.
 *
 * Adds on top of the v3/v4 model:
 *  - footwork (BatInput.foot): the batter changes the length / line he plays the ball at (down the track = fuller,
 *    back in the crease = shorter, across = the off line plays as middle) with matching risks – stumped after
 *    advancing and missing (spin), bowled / LBW going back to full balls, LBW moving across;
 *  - stump-line bowling: accurate full / good-length balls on middle or off are more dangerous (more misses that hit
 *    the stumps or pad) and the dismissal kind follows the line (straight + full → bowled / LBW; leg → LBW; wide-off
 *    → never bowled or LBW);
 *  - the v5 scoring tune for the user batter (good timing + the right stroke is rewarded) and the AI batter.
 */
import type { ConditionEffect } from "./conditions";
import type { FieldEffect } from "./field";
import { tuningFor, timingQuality, type RawOutcome } from "./model";
import { deliveryEffectV3, FIXED_DIRECTION, shotFit, type DeliveryEffectV3, type RawOutcomeV3, type UserBatOutcomeV3 } from "./model3";
import type { Rng } from "./rng";
import { batScore, bowlScore } from "./rules";
import type { BatInput, BowlPlan, Delivery, DeliveryKind, Difficulty, DismissalKind, Footwork, Length, Line, Phase, Ratings, RunCall, Shot } from "./types";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sm = (x: number, a: number, b: number) => clamp((x - a) / (b - a), 0, 1);

export const FOOTWORKS: readonly Footwork[] = ["stay", "advance", "back", "across"];
export const RUN_CALLS: readonly RunCall[] = ["none", "normal", "push"];
export const FOOTWORK_LABELS: Record<Footwork, string> = { stay: "Stay", advance: "Down the track", back: "Back in the crease", across: "Across" };
export const RUN_CALL_LABELS: Record<RunCall, string> = { none: "No run", normal: "Run", push: "Push for extra" };

const ADVANCE: Record<Length, Length> = { bouncer: "short", short: "good", good: "full", full: "full_toss", yorker: "full", full_toss: "full_toss" };
const BACK: Record<Length, Length> = { full_toss: "full", full: "good", good: "short", short: "short", bouncer: "bouncer", yorker: "yorker" };
const ACROSS: Record<Line, Line> = { off: "middle", middle: "leg", leg: "leg", "wide-off": "wide-off", "down-leg": "down-leg" };

/** The length / line the batter effectively plays the ball at after his footwork (v5; "stay" = the ball as bowled). */
export function footworkDelivery<D extends Pick<Delivery, "length" | "line">>(d: D, foot: Footwork = "stay"): { length: Length; line: Line } {
  if (foot === "advance") return { length: ADVANCE[d.length], line: d.line };
  if (foot === "back") return { length: BACK[d.length], line: d.line };
  if (foot === "across") return { length: d.length, line: ACROSS[d.line] };
  return { length: d.length, line: d.line };
}

/** Shot fit (v5) with footwork: shotFit against the effective length / line. */
export function shotFitV5(shot: Shot, direction: BatInput["direction"], d: Pick<Delivery, "length" | "line">, spin: boolean, foot: Footwork = "stay") {
  return shotFit(shot, direction, footworkDelivery(d, foot), spin);
}

/** A stump-line delivery: middle or off, yorker / full / good length (or a low full toss). */
export const onStumps = (d: Pick<Delivery, "line" | "length">) => (d.line === "middle" || d.line === "off") && (d.length === "yorker" || d.length === "full" || d.length === "good");

/* ------------------------------ delivery difficulty (v5) ------------------------------ */

/** v3 effect plus the v5 stump-line danger: accurate full / good balls on middle or off take more wickets; wide-off a little fewer. */
export function deliveryEffectV5(d: Delivery, plan: Pick<BowlPlan, "pace">, bowlR: Ratings, phase: Phase, spin: boolean, cond: ConditionEffect): DeliveryEffectV3 & { stump: number } {
  const e = deliveryEffectV3(d, plan, bowlR, phase, spin, cond);
  let stump = 0;
  if (onStumps(d)) {
    // 0..1: how well it was landed (quality ≥ 0.85 counts fully).
    stump = sm(d.quality, 0.35, 0.85) * (d.line === "middle" ? 1 : 0.85);
    e.wMul *= 1 + 0.3 * stump;
    if (d.line === "middle") e.dq = clamp(e.dq + 0.04 * stump, -1, 1);
  } else if (d.line === "wide-off") e.wMul *= 0.92;
  return { ...e, stump };
}

/**
 * Extra stump-line danger when the USER bowls (the skill meter lands the ball where he aimed): wMul × (1 + this × stump).
 * Calibrated so straight, accurate user bowling takes ≈ 15–25% more wickets per ball than in v4.
 */
export const USER_STUMP_BONUS = 0.2;

/* ------------------------------ dismissal mode (v5) ------------------------------ */

/**
 * v5 dismissal kind: follows the line. A miss on middle / off at full / yorker length → bowled ≈ 55% / LBW ≈ 45% (off
 * stump: a few edges too); good length → bowled / LBW / the odd edge; leg line → LBW mostly; wide-off → never bowled
 * or LBW (edges, stumpings off spin). Footwork: moving across makes a full straight miss LBW more often; going back to a
 * full ball raises bowled / LBW.
 */
export function dismissalKindV5(hint: RawOutcome["hint"], d: Pick<Delivery, "line" | "length">, spin: boolean, rng: Rng, foot: Footwork = "stay"): DismissalKind {
  const w: [DismissalKind, number][] = [];
  const full = d.length === "yorker" || d.length === "full" || d.length === "full_toss";
  switch (hint) {
    case "run": return "run_out";
    case "edge": return "caught";
    case "skied": w.push(["caught", 0.9], ["stumped", spin ? 0.12 : 0], ["bowled", d.line !== "wide-off" && d.line !== "down-leg" && d.length === "yorker" ? 0.15 : 0]); break;
    default: {
      if (d.line === "wide-off" || d.line === "down-leg") { w.push(["caught", 0.75], ["stumped", spin ? 0.3 : 0]); break; }
      const across = foot === "across" ? 1.6 : 1;
      const back = foot === "back" && full ? 1.3 : 1;
      if (d.line === "leg") { w.push(["lbw", 0.7 * across], ["bowled", 0.1], ["caught", 0.2], ["stumped", spin ? 0.08 : 0]); break; }
      if (full) w.push(["bowled", 0.55 * back], ["lbw", (d.line === "middle" ? 0.45 : 0.36) * across * back], ["caught", d.line === "off" ? 0.08 : 0.02], ["stumped", spin ? 0.05 : 0]);
      else if (d.length === "good") w.push(["bowled", 0.42 * back], ["lbw", (d.line === "middle" ? 0.33 : 0.25) * across], ["caught", 0.2], ["stumped", spin ? 0.12 : 0]);
      else w.push(["bowled", 0.22], ["lbw", 0.06], ["caught", 0.72]);
    }
  }
  return rng.weighted(w);
}

/* ------------------------------ AI batting (v5) ------------------------------ */

/** v5 AI batting knobs (calibrated in the balance study: AI vs AI ≈ 1.35–1.45 runs / ball). */
export const AI_V5 = { out: 0.045, six: 1.1, four: 1.12, one: 1.05, missStump: 0.4 };

/**
 * AI batter vs bowler for one ball (v5): the v3 model with the v5 scoring tune and the stump-line danger (`eff.stump`):
 * more of the dismissals on an accurate straight ball are misses (bowled / LBW).
 */
export function aiOutcomeV5(bat: Ratings, bowl: Ratings, eff: DeliveryEffectV3 & { stump: number }, a: number, fx: FieldEffect, keeperGlove: number, d: Delivery, long: number, rng: Rng): RawOutcomeV3 {
  const dd = (batScore(bat) - bowlScore(bowl)) / 35 - eff.dq * 0.75;
  const a2 = a * a;
  const pOut = AI_V5.out * Math.exp(-0.5 * dd) * (0.55 + 1.0 * a2) * eff.wMul * fx.out * (1 - 0.3 * long);
  const p6 = 0.046 * AI_V5.six * Math.exp(0.45 * dd) * Math.pow(bat.power / 65, 1.7) * (0.2 + 2.3 * a2) * eff.sixMul * fx.six * (1 - 0.3 * long);
  const p4 = 0.118 * AI_V5.four * Math.exp(0.35 * dd) * Math.pow(bat.tech / 65, 0.6) * (0.55 + 1.0 * a2) * fx.four;
  const p3 = 0.004;
  const p2 = 0.062 * (0.8 + 0.4 * a) * fx.single;
  const p1 = 0.385 * AI_V5.one * (1.1 - 0.3 * a) * fx.single * (1 + 0.08 * long);
  const p0 = Math.max(0.08, 1 - (pOut + p6 + p4 + p3 + p2 + p1));
  const r = rng.weighted<string>([["out", pOut], ["6", p6], ["4", p4], ["3", p3], ["2", p2], ["1", p1], ["0", p0]]);
  if (r === "out") {
    const hint = rng.weighted<"edge" | "miss" | "skied">([["edge", 0.33 * fx.edgeCatch], ["miss", 0.3 + AI_V5.missStump * eff.stump], ["skied", 0.3 + 0.3 * a]]);
    const hitWicket = (d.length === "short" || d.length === "bouncer") && rng.chance(0.03);
    return { runs: 0, out: true, byes: null, hint, hitWicket };
  }
  const runs = Number(r);
  if ((runs === 1 || runs === 2) && rng.chance((0.006 + 0.01 * a) * (fx.single > 1 ? 0.75 : 1.1) * (1 - 0.3 * long))) {
    return { runs: 0, out: true, byes: null, hint: "run", completed: runs - 1 };
  }
  if (runs === 0) {
    const pad = d.line === "middle" || d.line === "leg" || d.line === "down-leg";
    if (pad && rng.chance(0.06)) return { runs: 0, out: false, byes: { kind: "lb", runs: rng.chance(0.06) ? 4 : 1 }, hint: null };
    if (rng.chance(0.012 * (1.6 - keeperGlove / 100))) return { runs: 0, out: false, byes: { kind: "b", runs: rng.chance(0.12) ? 4 : 1 }, hint: null };
  }
  return { runs, out: false, byes: null, hint: null };
}

/* ------------------------------ user batting (v5) ------------------------------ */

interface ShotProfile { base: number; miss: number; miss2: number; wrong: number; cap: number }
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

/**
 * v5 user scoring tune (balance study: Normal, auto-shot, σ ≈ 100 ms → ≈ 1.45–1.6 runs / ball, out ≈ 5–6%, dots ≤ 33%).
 * `boundary` scales the four / six weights, `rotate` the singles / twos, `risk` the dismissal probability.
 */
export const USER_V5 = { boundary: 1.3, rotate: 1.3, risk: 1.05, contact: 1.05 };

export interface UserBatOutcomeV5 extends UserBatOutcomeV3 {
  /** v5: dismissal kind decided by the footwork model (stumped after advancing etc.); match.ts falls back to dismissalKindV5. */
  kind?: DismissalKind;
}

/**
 * v5 user batting: the v3 formula against the footwork-adjusted delivery, the v5 scoring tune, footwork risks, and the
 * running call ("none" never risks a run out on a quick single). `foot` / `run` come from the BatInput (defaults stay / normal).
 */
export function userBatOutcomeV5(
  d: Delivery, input: BatInput, bat: Ratings, bowl: Ratings, difficulty: Difficulty, spin: boolean, fx: FieldEffect, cond: ConditionEffect, rng: Rng, rFoot: Rng,
): UserBatOutcomeV5 {
  const tune = tuningFor(difficulty, 5);
  const foot = input.foot ?? "stay";
  const run = input.run ?? "normal";
  const shot = input.shot;
  const direction = FIXED_DIRECTION[shot] ?? input.direction;
  const tq = timingQuality(input.timing, bat.tech, difficulty, 5);
  const eff = footworkDelivery(d, foot);
  const f = shotFit(shot, direction, eff, spin);
  const deception = clamp(d.quality * (bowl.skill / 100) * (DECEPTION[d.kind] ?? 0.1) + Math.max(0, cond.dq) * 0.6, 0, 0.6);
  let footMul = 1;
  if (foot === "advance" && (shot === "loft" || shot === "drive")) footMul = spin ? 1.1 : 1.04;
  if (foot === "back" && (shot === "cut" || shot === "pull")) footMul = 1.05;
  if (foot === "across" && (shot === "pull" || shot === "sweep" || direction === "leg")) footMul = 1.04;
  let c = tq * f.length * (0.55 + 0.45 * f.line) * (0.8 + 0.3 * (batScore(bat) / 100)) * (1 - deception * (1 - tq * 0.6)) * tune.contactMul * USER_V5.contact * footMul;
  c = clamp(c * (1 - Math.max(0, cond.dq) * 0.25), 0, 1);
  const lateEdge = input.timing > 0 && tq < 0.7;
  const base = { tq: Math.round(tq * 100) / 100, contact: Math.round(c * 100) / 100, fit: Math.round(f.fit * 100) / 100 };
  const miss = 1 - tq;
  const wrong = 1 - f.fit;
  const P = PROFILE[shot];
  let pOut = P.base + P.miss * miss + P.miss2 * miss ** 2 + P.wrong * wrong ** 1.2 * (0.35 + miss) + 0.02 * deception;
  if (shot === "loft") pOut += LOFT_LENGTH_RISK[eff.length] * (0.05 + 0.15 * miss);
  if (shot === "pull" && eff.length === "bouncer") pOut += 0.02;
  if (shot === "sweep" && !spin) pOut += 0.03;
  if (tq >= 0.95 && f.fit >= 0.75) pOut *= difficulty === "HARD" || difficulty === "LEGEND" ? 0.85 : 0.7;
  pOut = Math.min(pOut, P.cap);
  // Footwork risks (on top of the stroke's own risk).
  const full = d.length === "yorker" || d.length === "full";
  const straight = d.line === "middle" || d.line === "off";
  let footRisk = 0;
  if (foot === "advance") footRisk = (spin ? 0.045 : 0.015) * miss + (!spin && (d.length === "short" || d.length === "bouncer") ? 0.03 : 0) + 0.004;
  else if (foot === "back") footRisk = full ? 0.02 + 0.06 * miss : 0.002;
  else if (foot === "across") footRisk = 0.006 + (full && straight ? 0.04 * miss : 0);
  pOut += footRisk;
  pOut *= tune.riskMul * USER_V5.risk * (1.15 - bat.tech / 250) * fx.out;
  if (rng.chance(pOut)) {
    let hint: RawOutcome["hint"];
    let hitWicket = false;
    if (shot === "loft") hint = rng.chance(0.8) ? "skied" : "miss";
    else if (shot === "pull") { hint = eff.length === "full" || eff.length === "yorker" || eff.length === "full_toss" ? "miss" : rng.chance(0.75) ? "skied" : "edge"; hitWicket = rng.chance(0.06); }
    else if (shot === "cut") { hint = d.line === "middle" || d.line === "leg" ? (rng.chance(0.5) ? "miss" : "edge") : "edge"; hitWicket = rng.chance(0.05); }
    else if (shot === "sweep") hint = rng.chance(0.55) ? "miss" : "skied";
    else if (shot === "drive") hint = lateEdge || eff.length === "short" || d.line === "wide-off" || rng.chance(0.5) ? "edge" : rng.chance(0.5) ? "miss" : "skied";
    else hint = lateEdge || rng.chance(0.35) ? "edge" : "miss";
    // Footwork decides some dismissals: the share of the out that came from the footwork risk.
    let kind: DismissalKind | undefined;
    const fromFoot = footRisk > 0 && rFoot.chance(clamp(footRisk * tune.riskMul * USER_V5.risk * (1.15 - bat.tech / 250) * fx.out / Math.max(1e-6, pOut), 0, 1));
    if (fromFoot) {
      if (foot === "advance") kind = rFoot.chance(spin ? 0.75 : bowlIsMedium(d) ? 0.3 : 0.08) ? "stumped" : d.length === "short" || d.length === "bouncer" ? "caught" : rFoot.chance(0.5) ? "bowled" : "caught";
      else if (foot === "back") kind = full && d.line !== "wide-off" ? (rFoot.chance(0.55) ? "bowled" : d.line === "middle" || d.line === "leg" ? "lbw" : "bowled") : "caught";
      else kind = d.line !== "wide-off" && d.line !== "down-leg" && (full || d.length === "good") ? (rFoot.chance(0.7) ? "lbw" : "bowled") : "caught";
      if (kind !== "caught") hitWicket = false;
      hint = kind === "caught" ? "edge" : "miss";
    } else if (hint === "miss" && foot === "advance" && rFoot.chance(spin ? 0.6 : 0.1)) kind = "stumped";
    return { ...base, runs: 0, out: true, byes: null, hint, hitWicket, ...(kind ? { kind } : {}) };
  }
  let runs = 0;
  const tech = 0.7 + 0.4 * (bat.tech / 100);
  const pw = 0.55 + 0.55 * (bat.power / 100);
  const B = USER_V5.boundary, R = USER_V5.rotate;
  let w: [string, number][];
  switch (shot) {
    case "defend":
      runs = rng.chance(0.3 * R * c * fx.single) ? 1 : 0;
      if (c > 0.9 && eff.length === "full_toss" && rng.chance(0.1)) runs = 4;
      w = [];
      break;
    case "ground":
      w = [["4", B * 0.55 * sm(c, 0.5, 1) ** 1.2 * tech * fx.four], ["3", 0.012], ["2", R * 0.16 * c * fx.single], ["1", R * 0.48 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "drive":
      w = [["6", B * 0.07 * sm(c, 0.8, 1) * pw * fx.six], ["4", B * 0.48 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["3", 0.015], ["2", R * 0.14 * c * fx.single], ["1", R * 0.36 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "cut":
      w = [["6", B * 0.04 * sm(c, 0.85, 1) * pw * fx.six], ["4", B * 0.46 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["3", 0.012], ["2", R * 0.14 * c * fx.single], ["1", R * 0.34 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "pull":
      w = [["6", B * 0.24 * sm(c, 0.6, 1) ** 1.3 * pw * fx.six], ["4", B * 0.34 * sm(c, 0.45, 1) ** 1.2 * fx.four], ["2", R * 0.1 * fx.single], ["1", R * 0.26 * fx.single]];
      break;
    case "sweep":
      w = [["6", B * 0.08 * sm(c, 0.75, 1) * pw * fx.six], ["4", B * 0.4 * sm(c, 0.45, 1) ** 1.2 * tech * fx.four], ["2", R * 0.12 * fx.single], ["1", R * 0.3 * (0.4 + 0.6 * c) * fx.single]];
      break;
    case "loft":
    default:
      w = [["6", B * 0.6 * sm(c, 0.55, 1) ** 1.3 * pw * fx.six], ["4", B * (0.28 * sm(c, 0.35, 0.85) + 0.05 * sm(c, 0.2, 0.5) * (lateEdge ? 1 : 0)) * fx.four], ["2", R * 0.1 * fx.single], ["1", R * 0.24 * fx.single]];
  }
  if (w.length) {
    const sum = w.reduce((s, [, p]) => s + p, 0);
    w.push(["0", Math.max(0.05, 1 - sum)]);
    runs = Number(rng.weighted(w));
  }
  // Quick single / two gone wrong – only when the batter is running ("none" never risks it; "push" is in match.ts).
  if (run !== "none" && (runs === 1 || runs === 2) && rng.chance(0.008 * (fx.single > 1 ? 0.75 : 1.1))) return { ...base, runs: 0, out: true, byes: null, hint: "run", completed: runs - 1 };
  if (runs === 0 && c < 0.35) {
    if ((d.line === "leg" || d.line === "middle" || d.line === "down-leg") && rng.chance(0.08)) return { ...base, runs: 0, out: false, byes: { kind: "lb", runs: 1 }, hint: null };
    if (rng.chance(0.01)) return { ...base, runs: 0, out: false, byes: { kind: "b", runs: rng.chance(0.15) ? 4 : 1 }, hint: null };
  }
  return { ...base, runs, out: false, byes: null, hint: null };
}

/** Medium pace: the keeper often stands up (stumpings possible). */
const bowlIsMedium = (d: Pick<Delivery, "speed">) => d.speed < 136 && d.speed >= 100;
