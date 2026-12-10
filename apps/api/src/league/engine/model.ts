/**
 * NPL ball model (MIRRORED – see types.ts): delivery execution, AI-vs-AI outcomes,
 * user batting and user bowling resolution. All randomness comes from the Rng passed in.
 */
import type { Rng } from "./rng";
import { batScore, bowlScore } from "./rules";
import type {
  BatInput, BowlType, LegacyBowlInput, Delivery, DeliveryKind, Difficulty, DismissalKind, InputLine, Length, Line, Phase, Ratings,
} from "./types";

export const PACE_DELIVERIES: readonly DeliveryKind[] = ["good_length", "yorker", "bouncer", "slower", "wide_yorker"];
export const SPIN_DELIVERIES: readonly DeliveryKind[] = ["stock", "arm_ball", "flighted", "quicker", "wrong_un"];
export const INPUT_LINES: readonly InputLine[] = ["off", "middle", "leg", "wide-off"];

export const DELIVERY_LABELS: Record<DeliveryKind, string> = {
  good_length: "Good length", yorker: "Yorker", bouncer: "Bouncer", slower: "Slower ball", wide_yorker: "Wide yorker",
  stock: "Stock ball", arm_ball: "Arm ball", flighted: "Flighted", quicker: "Quicker one", wrong_un: "Wrong'un",
};
export const LENGTH_LABELS: Record<Length, string> = { yorker: "yorker length", full: "full", good: "good length", short: "short", bouncer: "bouncer", full_toss: "full toss" };
export const LINE_LABELS: Record<Line, string> = { off: "outside off", middle: "on the stumps", leg: "on the pads", "wide-off": "wide outside off", "down-leg": "down the leg side" };

export const isSpinType = (b: BowlType) => b === "off" || b === "leg" || b === "orthodox" || b === "wrist";

/** Deliveries a bowler may choose. Wrist spinners (leg / left-arm wrist) also get the wrong'un. */
export function deliveryOptions(bowl: BowlType): DeliveryKind[] {
  if (bowl === "none") return [];
  if (!isSpinType(bowl)) return [...PACE_DELIVERIES];
  return bowl === "leg" || bowl === "wrist" ? [...SPIN_DELIVERIES] : SPIN_DELIVERIES.filter((k) => k !== "wrong_un");
}

/* ------------------------------ difficulty (user side) ------------------------------ */

/**
 * User-side difficulty tuning:
 *  - perfect / good: half-width of the timing windows in ms (|timing| ≤ perfect → timing quality 1).
 *  - zero: beyond good + zero ms the timing quality reaches 0.
 *  - accuracyBonus: added to the bowling meter accuracy (after the bowler's control is applied).
 *  - riskMul: multiplies the user batter's dismissal probability.
 *  - contactMul: multiplies the user batter's contact quality.
 */
export interface DifficultyTuning { perfect: number; good: number; zero: number; accuracyBonus: number; riskMul: number; contactMul: number }

/**
 * Engine v1 tuning – kept so matches created with model v1 (older seasons / saved exhibitions) replay exactly.
 * BEGINNER / LEGEND can't be used before engine v3 (validateConfig); their v1 rows only complete the table.
 */
export const DIFFICULTY_TUNING_V1: Record<Difficulty, DifficultyTuning> = {
  BEGINNER: { perfect: 70, good: 160, zero: 260, accuracyBonus: 0.1, riskMul: 0.75, contactMul: 1.06 },
  LEGEND: { perfect: 32, good: 85, zero: 180, accuracyBonus: -0.03, riskMul: 1.2, contactMul: 0.95 },
  EASY: { perfect: 70, good: 160, zero: 260, accuracyBonus: 0.1, riskMul: 0.75, contactMul: 1.06 },
  NORMAL: { perfect: 50, good: 120, zero: 220, accuracyBonus: 0.03, riskMul: 1, contactMul: 1 },
  HARD: { perfect: 32, good: 85, zero: 180, accuracyBonus: -0.03, riskMul: 1.2, contactMul: 0.95 },
};

/**
 * Current tuning (engine v2, unchanged in v3 for Easy / Normal / Hard): wider timing windows on Easy / Normal
 * (and slightly on Hard). The bowling accuracy bonus is unchanged, so user bowling and AI-vs-AI calibration are
 * identical to v1. Engine v3 adds BEGINNER (very forgiving) and LEGEND (tight windows, more risk).
 */
export const DIFFICULTY_TUNING: Record<Difficulty, DifficultyTuning> = {
  BEGINNER: { perfect: 130, good: 260, zero: 300, accuracyBonus: 0.16, riskMul: 0.6, contactMul: 1.1 },
  LEGEND: { perfect: 32, good: 80, zero: 170, accuracyBonus: -0.07, riskMul: 1.3, contactMul: 0.92 },
  EASY: { perfect: 95, good: 200, zero: 260, accuracyBonus: 0.1, riskMul: 0.85, contactMul: 1.06 },
  NORMAL: { perfect: 70, good: 150, zero: 230, accuracyBonus: 0.03, riskMul: 1.35, contactMul: 1 },
  HARD: { perfect: 42, good: 100, zero: 190, accuracyBonus: -0.03, riskMul: 1.15, contactMul: 0.95 },
};

/**
 * Engine v4 tuning: v2/v3 had Normal (riskMul 1.35) harsher than Hard (1.15). From v4 every knob is monotonic –
 * wider timing windows, more contact and less dismissal risk the easier the level. Bowling accuracy is unchanged.
 */
export const DIFFICULTY_TUNING_V4: Record<Difficulty, DifficultyTuning> = {
  BEGINNER: { perfect: 130, good: 260, zero: 300, accuracyBonus: 0.16, riskMul: 0.6, contactMul: 1.1 },
  EASY: { perfect: 95, good: 200, zero: 260, accuracyBonus: 0.1, riskMul: 0.8, contactMul: 1.06 },
  NORMAL: { perfect: 70, good: 150, zero: 230, accuracyBonus: 0.03, riskMul: 1, contactMul: 1 },
  HARD: { perfect: 42, good: 100, zero: 190, accuracyBonus: -0.03, riskMul: 1.2, contactMul: 0.95 },
  LEGEND: { perfect: 32, good: 80, zero: 170, accuracyBonus: -0.07, riskMul: 1.38, contactMul: 0.92 },
};

/** Tuning for a match's engine version (state.v). */
export const tuningFor = (difficulty: Difficulty, version: number): DifficultyTuning =>
  (version <= 1 ? DIFFICULTY_TUNING_V1 : version >= 4 ? DIFFICULTY_TUNING_V4 : DIFFICULTY_TUNING)[difficulty];

/* ------------------------------ delivery execution ------------------------------ */

const INTENDED: Record<DeliveryKind, Length> = {
  good_length: "good", yorker: "yorker", bouncer: "bouncer", slower: "full", wide_yorker: "yorker",
  stock: "good", arm_ball: "good", flighted: "full", quicker: "good", wrong_un: "good",
};

function missedLength(kind: DeliveryKind, rng: Rng): Length {
  switch (kind) {
    case "yorker": case "wide_yorker": return rng.chance(0.6) ? "full_toss" : "full";
    case "good_length": case "stock": return rng.chance(0.5) ? "short" : "full";
    case "bouncer": return "short";
    case "slower": case "flighted": return "full_toss";
    case "quicker": case "wrong_un": return "short";
    case "arm_ball": return "full";
  }
}

const shiftLeg: Record<InputLine, Line> = { "wide-off": "off", off: "middle", middle: "leg", leg: "leg" };

function baseSpeed(bowl: BowlType, rng: Rng): number {
  if (bowl === "fast") return 138 + rng.int(13);
  if (bowl === "medium") return 122 + rng.int(13);
  return 80 + rng.int(17);
}

/**
 * Turns an intention (kind + line + accuracy 0..1) into the ball actually bowled.
 * Wides and no-balls are decided here, at release. Accuracy is the EFFECTIVE accuracy
 * (bowler control and difficulty already applied).
 */
export function executeDelivery(kind: DeliveryKind, aim: InputLine, accuracy: number, bowl: BowlType, bouncersThisOver: number, rng: Rng): Delivery {
  const acc = Math.max(0, Math.min(1, accuracy));
  const m = 1 - acc;
  const target: InputLine = kind === "wide_yorker" ? "wide-off" : aim;
  let length = INTENDED[kind];
  let line: Line = target;
  let extra: "wd" | "nb" | null = null;
  let quality = acc;

  if (rng.chance(m * 0.8)) {
    length = missedLength(kind, rng);
    quality = Math.max(0, quality - 0.45);
  }
  // Line: wides, or drifting onto the pads.
  const pWide = target === "wide-off" ? 0.035 + 0.5 * m * m : target === "leg" ? 0.025 + 0.35 * m * m : 0.016 + 0.15 * m * m;
  if (rng.chance(pWide)) {
    extra = "wd";
    line = target === "leg" || target === "middle" ? "down-leg" : "wide-off";
  } else if (length === "bouncer" && rng.chance(0.3 * m)) {
    extra = "wd"; // sailed over the batter's head
  } else if (rng.chance(m * 0.35)) {
    line = shiftLeg[target];
    quality = Math.max(0, quality - 0.15);
  }
  // No-balls: overstepping, a beamer, or a second bouncer in the over (T20 limit: one per over).
  if (!extra) {
    if (length === "bouncer" && bouncersThisOver >= 1) extra = "nb";
    else if (length === "full_toss" && rng.chance(0.2 * m)) extra = "nb";
    else if (rng.chance(0.004 + 0.025 * m * m)) extra = "nb";
  }
  let speed = baseSpeed(bowl, rng);
  if (kind === "slower") speed -= 18 + rng.int(8);
  if (kind === "quicker") speed += 6;
  if (kind === "flighted") speed -= 6;
  if (kind === "bouncer" && isSpinType(bowl)) length = "short";
  const label = `${DELIVERY_LABELS[kind]} – ${LENGTH_LABELS[length]}, ${LINE_LABELS[line]}, ${speed} km/h`;
  return { kind, aim, line, length, speed, quality: Math.round(quality * 100) / 100, extra, label };
}

/* ------------------------------ AI bowling choices ------------------------------ */

/** The AI bowler's plan for one ball (kind + line + effective accuracy). */
export function aiBowlPlan(bowl: BowlType, r: Ratings, phase: Phase, lastKind: DeliveryKind | null, freeHit: boolean, bouncersThisOver: number, rng: Rng): LegacyBowlInput {
  let kinds: [DeliveryKind, number][];
  if (!isSpinType(bowl)) {
    const death = phase === "death";
    kinds = [
      ["good_length", death ? 22 : 55],
      ["yorker", death ? 34 : 8],
      ["bouncer", bouncersThisOver >= 1 ? 0 : death ? 8 : 12],
      ["slower", death ? 22 : 12],
      ["wide_yorker", death ? 14 : 4],
    ];
    if (freeHit) kinds = [["yorker", 50], ["wide_yorker", 30], ["slower", 20]];
  } else {
    kinds = [["stock", 50], ["arm_ball", 14], ["flighted", phase === "middle" ? 14 : 6], ["quicker", phase === "death" ? 20 : 10]];
    if (bowl === "leg" || bowl === "wrist") kinds.push(["wrong_un", 14]);
    if (freeHit) kinds = [["quicker", 60], ["arm_ball", 40]];
  }
  if (lastKind) kinds = kinds.map(([k, w]) => [k, k === lastKind && k !== "good_length" && k !== "stock" ? w * 0.4 : w]);
  const delivery = rng.weighted(kinds);
  const line = delivery === "wide_yorker" ? "wide-off" : rng.weighted<InputLine>([["off", 55], ["middle", 30], ["leg", 7], ["wide-off", 8]]);
  const accuracy = Math.max(0, Math.min(1, 0.6 + 0.36 * (r.control / 100) + 0.1 * rng.normal()));
  return { delivery, line, accuracy };
}

/** Effective accuracy of a user's bowling meter value for this bowler and difficulty. */
export function userAccuracy(meter: number, r: Ratings, difficulty: Difficulty): number {
  const a = meter * (0.82 + 0.18 * (r.control / 100)) + DIFFICULTY_TUNING[difficulty].accuracyBonus;
  return Math.max(0, Math.min(1, a));
}

/* ------------------------------ delivery quality ------------------------------ */

interface DeliveryEffect { dq: number; wMul: number; sixMul: number }

/** How hard a delivery is to score from (dq −1..1) plus risk multipliers for wickets and sixes. */
export function deliveryEffect(d: Delivery, bowlR: Ratings, phase: Phase, spin: boolean, repeated: boolean): DeliveryEffect {
  const lengthDq: Record<Length, number> = { yorker: 0.55, full: 0.0, good: 0.3, short: -0.2, bouncer: 0.15, full_toss: -0.8 };
  let dq = lengthDq[d.length];
  let wMul = 1, sixMul = 1;
  if (d.length === "bouncer") { wMul = 1.25; sixMul = 1.3; }
  if (d.length === "full_toss") { wMul = 0.6; sixMul = 1.6; }
  if (d.length === "short") { sixMul = 1.25; }
  const kindBonus: Partial<Record<DeliveryKind, number>> = { wrong_un: 0.15, arm_ball: 0.08, quicker: 0.05, slower: phase === "death" ? 0.12 : 0.04, wide_yorker: 0.12 };
  if (d.length !== "full_toss" && d.length !== "short") dq += kindBonus[d.kind] ?? 0;
  if (d.kind === "flighted" && d.length !== "full_toss") { dq -= 0.05; wMul *= 1.2; sixMul *= 1.25; }
  if (d.line === "leg") dq -= 0.25;
  else if (d.line === "off") dq += 0.05;
  if (spin && phase === "powerplay") dq -= 0.08;
  if (!spin && phase === "death" && d.length === "yorker") dq += 0.1;
  if (repeated) dq -= 0.12;
  dq += (d.quality - 0.75) * 0.5; // execution: a well-hit spot is harder to score from
  dq += (bowlR.skill - 65) / 150;
  return { dq: Math.max(-1, Math.min(1, dq)), wMul, sixMul };
}

/* ------------------------------ AI batting outcome ------------------------------ */

export interface RawOutcome {
  runs: number;
  out: boolean;
  /** Byes / leg-byes instead of bat runs. */
  byes: { kind: "b" | "lb"; runs: number } | null;
  /** Preferred dismissal mode hints. */
  hint: "edge" | "miss" | "skied" | "run" | null;
}

/** AI batter vs bowler for one legal(-ish) ball. `a` = aggression 0..1. */
export function aiOutcome(bat: Ratings, bowl: Ratings, eff: DeliveryEffect, a: number, rng: Rng): RawOutcome {
  const d = (batScore(bat) - bowlScore(bowl)) / 35 - eff.dq * 0.75;
  const a2 = a * a;
  const pOut = 0.056 * Math.exp(-0.5 * d) * (0.55 + 1.0 * a2) * eff.wMul;
  const p6 = 0.046 * Math.exp(0.45 * d) * Math.pow(bat.power / 65, 1.7) * (0.2 + 2.3 * a2) * eff.sixMul;
  const p4 = 0.118 * Math.exp(0.35 * d) * Math.pow(bat.tech / 65, 0.6) * (0.55 + 1.0 * a2);
  const p3 = 0.004;
  const p2 = 0.062 * (0.8 + 0.4 * a);
  const p1 = 0.385 * (1.1 - 0.3 * a);
  const p0 = Math.max(0.08, 1 - (pOut + p6 + p4 + p3 + p2 + p1));
  const r = rng.weighted<string>([["out", pOut], ["6", p6], ["4", p4], ["3", p3], ["2", p2], ["1", p1], ["0", p0]]);
  if (r === "out") {
    const hint = rng.weighted<"edge" | "miss" | "skied" | "run">([["edge", 0.32], ["miss", 0.28], ["skied", 0.3 + 0.3 * a], ["run", 0.06]]);
    return { runs: 0, out: true, byes: null, hint };
  }
  const runs = Number(r);
  if (runs === 0 && rng.chance(0.045)) return { runs: 0, out: false, byes: { kind: rng.chance(0.78) ? "lb" : "b", runs: rng.chance(0.06) ? 4 : 1 }, hint: null };
  return { runs, out: false, byes: null, hint: null };
}

/* ------------------------------ user batting ------------------------------ */

type LegacyShot = "defend" | "ground" | "loft";
const SHOT_LENGTH: Record<LegacyShot, Record<Length, number>> = {
  defend: { yorker: 1, full: 0.9, good: 1, short: 0.85, bouncer: 0.75, full_toss: 0.85 },
  ground: { yorker: 0.45, full: 0.95, good: 0.78, short: 0.82, bouncer: 0.45, full_toss: 1 },
  loft: { yorker: 0.28, full: 1, good: 0.55, short: 0.78, bouncer: 0.6, full_toss: 1 },
};
const DIR_LINE: Record<Line, Record<BatInput["direction"], number>> = {
  off: { off: 1, straight: 0.8, leg: 0.45 },
  middle: { off: 0.7, straight: 1, leg: 0.9 },
  leg: { off: 0.35, straight: 0.75, leg: 1 },
  "wide-off": { off: 1, straight: 0.5, leg: 0.2 },
  "down-leg": { off: 0.2, straight: 0.4, leg: 1 },
};
const DECEPTION: Partial<Record<DeliveryKind, number>> = { wrong_un: 0.35, arm_ball: 0.2, slower: 0.25, quicker: 0.15, yorker: 0.2, wide_yorker: 0.15 };

export function timingQuality(timing: number, tech: number, difficulty: Difficulty, version = 2): number {
  const t = tuningFor(difficulty, version);
  const e = Math.abs(Math.max(-400, Math.min(400, timing)));
  const f = 0.85 + 0.3 * (tech / 100);
  const P = t.perfect * f, G = t.good * f;
  if (e <= P) return 1;
  if (e <= G) return 1 - 0.35 * ((e - P) / (G - P));
  return Math.max(0, 0.65 * (1 - (e - G) / t.zero));
}

const sm = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));

export interface UserBatOutcome extends RawOutcome { tq: number; contact: number }

/** Resolves the user's shot against a known delivery (`version` = the match's engine version, state.v). */
export function userBatOutcome(d: Delivery, input: BatInput, bat: Ratings, bowl: Ratings, difficulty: Difficulty, rng: Rng, version = 2): UserBatOutcome {
  if (version >= 2) return userBatOutcomeV2(d, input, bat, bowl, difficulty, rng);
  const tune = DIFFICULTY_TUNING_V1[difficulty];
  const tq = timingQuality(input.timing, bat.tech, difficulty, 1);
  const suitL = SHOT_LENGTH[input.shot as LegacyShot][d.length];
  let suitD = DIR_LINE[d.line][input.direction];
  if ((d.length === "short" || d.length === "bouncer") && input.direction === "leg") suitD = Math.max(suitD, 0.95);
  const deception = d.quality * (bowl.skill / 100) * (DECEPTION[d.kind] ?? 0.1);
  let c = tq * suitL * (0.55 + 0.45 * suitD) * (0.8 + 0.3 * (batScore(bat) / 100)) * (1 - deception * (1 - tq * 0.6)) * tune.contactMul;
  c = Math.max(0, Math.min(1, c));
  const lateEdge = input.timing > 0 && tq < 0.7;
  const base = { tq: Math.round(tq * 100) / 100, contact: Math.round(c * 100) / 100 };

  let pOut: number;
  if (input.shot === "defend") pOut = 0.006 + 0.09 * (1 - c) ** 2;
  else if (input.shot === "ground") pOut = 0.02 + 0.14 * (1 - c) ** 2 + (d.length === "bouncer" ? 0.03 : d.length === "yorker" ? 0.02 : 0);
  else pOut = 0.036 + 0.26 * (1 - c) ** 1.6 + ({ yorker: 0.07, full: 0, good: 0.06, short: 0.035, bouncer: 0.05, full_toss: 0 } as Record<Length, number>)[d.length];
  pOut *= tune.riskMul * (1.15 - bat.tech / 250);
  if (rng.chance(pOut)) {
    const hint = input.shot === "loft" ? (rng.chance(0.85) ? "skied" : "miss") : lateEdge || rng.chance(0.35) ? "edge" : input.shot === "ground" && rng.chance(0.2) ? "run" : "miss";
    return { ...base, runs: 0, out: true, byes: null, hint };
  }
  let runs = 0;
  if (input.shot === "defend") {
    runs = rng.chance(0.28 * c) ? 1 : 0;
    if (c > 0.9 && d.length === "full_toss" && rng.chance(0.1)) runs = 4;
  } else if (input.shot === "ground") {
    const p4 = 0.55 * sm(c, 0.5, 1) ** 1.2 * (0.7 + 0.4 * bat.tech / 100);
    const p2 = 0.16 * c, p3 = 0.012, p1 = 0.48 * (0.4 + 0.6 * c);
    runs = Number(rng.weighted<string>([["4", p4], ["3", p3], ["2", p2], ["1", p1], ["0", Math.max(0.05, 1 - p4 - p3 - p2 - p1)]]));
  } else {
    const pw = 0.55 + 0.55 * (bat.power / 100);
    const p6 = 0.72 * sm(c, 0.55, 1) ** 1.3 * pw;
    const p4 = 0.28 * sm(c, 0.35, 0.85);
    const p2 = 0.1, p1 = 0.22;
    runs = Number(rng.weighted<string>([["6", p6], ["4", p4], ["2", p2], ["1", p1], ["0", Math.max(0.05, 1 - p6 - p4 - p2 - p1)]]));
  }
  if (runs === 0 && c < 0.35 && (d.line === "leg" || d.line === "middle") && rng.chance(0.08)) return { ...base, runs: 0, out: false, byes: { kind: "lb", runs: 1 }, hint: null };
  return { ...base, runs, out: false, byes: null, hint: null };
}

/**
 * Engine v2 user batting (rebalanced after play-testing: v1 dismissed humans far too often, e.g.
 * well-timed lofts got out ~1 ball in 6). Principles:
 *  - Risk = shot risk × how badly the shot fits the ball (length / line) × how badly it was timed.
 *    A well-timed shot is almost never out; the residual risk is a loft at a yorker / good length
 *    outside the line, and Hard keeps more of it.
 *  - Mistimed lofts mostly become dots, edges past the keeper or mishits that fall safe; only a
 *    share of them are caught.
 *  - Defend and ground with reasonable timing are very safe.
 * Contact quality (and therefore scoring) uses the same formula as v1.
 * Targets (simulated human-like inputs, see test/league-batting.test.ts): Normal, mixed timing
 * (σ ≈ 90 ms) ≈ 1 wicket / 12–20 balls; good timing (σ ≈ 35 ms) ≥ 25 balls per wicket.
 */
const LOFT_LENGTH_RISK: Record<Length, number> = { yorker: 1, full: 0.12, good: 0.65, short: 0.35, bouncer: 0.5, full_toss: 0.05 };
const GROUND_LENGTH_RISK: Record<Length, number> = { yorker: 0.35, full: 0.05, good: 0.2, short: 0.2, bouncer: 0.45, full_toss: 0.02 };

function userBatOutcomeV2(d: Delivery, input: BatInput, bat: Ratings, bowl: Ratings, difficulty: Difficulty, rng: Rng): UserBatOutcome {
  const tune = DIFFICULTY_TUNING[difficulty];
  const tq = timingQuality(input.timing, bat.tech, difficulty, 2);
  const suitL = SHOT_LENGTH[input.shot as LegacyShot][d.length];
  let suitD = DIR_LINE[d.line][input.direction];
  if ((d.length === "short" || d.length === "bouncer") && input.direction === "leg") suitD = Math.max(suitD, 0.95);
  const deception = d.quality * (bowl.skill / 100) * (DECEPTION[d.kind] ?? 0.1);
  let c = tq * suitL * (0.55 + 0.45 * suitD) * (0.8 + 0.3 * (batScore(bat) / 100)) * (1 - deception * (1 - tq * 0.6)) * tune.contactMul;
  c = Math.max(0, Math.min(1, c));
  const lateEdge = input.timing > 0 && tq < 0.7;
  const base = { tq: Math.round(tq * 100) / 100, contact: Math.round(c * 100) / 100 };
  const miss = 1 - tq; // 0 = perfectly timed
  const offLine = 1 - suitD; // 0 = shot played along the line
  const techF = 1.15 - bat.tech / 250;

  let pOut: number;
  if (input.shot === "defend") {
    pOut = 0.002 + 0.04 * miss + 0.1 * miss ** 2 + 0.01 * deception;
  } else if (input.shot === "ground") {
    pOut = 0.004 + 0.45 * miss + 0.7 * miss ** 2 + GROUND_LENGTH_RISK[d.length] * (0.01 + 0.1 * miss) + 0.02 * offLine * (0.3 + miss);
  } else {
    const lr = LOFT_LENGTH_RISK[d.length];
    pOut = 0.006 + 1.0 * miss + 1.6 * miss ** 2 + lr * (0.05 + 0.15 * miss) + 0.03 * offLine * (0.35 + miss) + 0.03 * deception;
  }
  // Hard keeps more of the residual risk of a well-timed but badly chosen shot.
  if (tq >= 0.95) pOut *= difficulty === "HARD" ? 0.85 : 0.7;
  // Even a badly mistimed shot is usually a dot / mishit that falls safe rather than a wicket.
  pOut = Math.min(pOut, input.shot === "loft" ? 0.24 : input.shot === "ground" ? 0.12 : 0.05);
  pOut *= tune.riskMul * techF;
  if (rng.chance(pOut)) {
    const hint = input.shot === "loft" ? (rng.chance(0.8) ? "skied" : "miss") : lateEdge || rng.chance(0.35) ? "edge" : input.shot === "ground" && rng.chance(0.15) ? "run" : "miss";
    return { ...base, runs: 0, out: true, byes: null, hint };
  }
  let runs = 0;
  if (input.shot === "defend") {
    runs = rng.chance(0.3 * c) ? 1 : 0;
    if (c > 0.9 && d.length === "full_toss" && rng.chance(0.1)) runs = 4;
  } else if (input.shot === "ground") {
    const p4 = 0.55 * sm(c, 0.5, 1) ** 1.2 * (0.7 + 0.4 * bat.tech / 100);
    const p2 = 0.16 * c, p3 = 0.012, p1 = 0.48 * (0.4 + 0.6 * c);
    runs = Number(rng.weighted<string>([["4", p4], ["3", p3], ["2", p2], ["1", p1], ["0", Math.max(0.05, 1 - p4 - p3 - p2 - p1)]]));
  } else {
    // Mishits that fall safe: a poorly struck loft mostly yields a dot or a scrambled single / two.
    const pw = 0.55 + 0.55 * (bat.power / 100);
    const p6 = 0.72 * sm(c, 0.55, 1) ** 1.3 * pw;
    const p4 = 0.28 * sm(c, 0.35, 0.85) + 0.05 * sm(c, 0.2, 0.5) * (lateEdge ? 1 : 0);
    const p2 = 0.1, p1 = 0.24;
    runs = Number(rng.weighted<string>([["6", p6], ["4", p4], ["2", p2], ["1", p1], ["0", Math.max(0.05, 1 - p6 - p4 - p2 - p1)]]));
  }
  if (runs === 0 && c < 0.35 && (d.line === "leg" || d.line === "middle") && rng.chance(0.08)) return { ...base, runs: 0, out: false, byes: { kind: "lb", runs: 1 }, hint: null };
  return { ...base, runs, out: false, byes: null, hint: null };
}

/* ------------------------------ dismissal mode ------------------------------ */

/** Picks a dismissal type consistent with the delivery, the bowler type and the hint. */
export function dismissalKind(hint: RawOutcome["hint"], d: Delivery, spin: boolean, rng: Rng): DismissalKind {
  const straight = d.line === "middle" || d.line === "leg" || d.line === "off";
  const onStumps = d.line === "middle" || d.line === "leg";
  const w: [DismissalKind, number][] = [];
  switch (hint) {
    case "run": return "run_out";
    case "edge": w.push(["caught", 1]); break;
    case "skied": w.push(["caught", 0.9], ["stumped", spin ? 0.12 : 0], ["bowled", d.length === "yorker" ? 0.15 : 0.03]); break;
    default:
      w.push(["bowled", straight ? (d.length === "yorker" || d.length === "full" ? 0.45 : 0.3) : 0.05], ["lbw", onStumps ? 0.35 : 0.05], ["caught", 0.2], ["stumped", spin ? 0.18 : 0]);
  }
  return rng.weighted(w);
}

/** Shot region name for a scoring stroke (used by commentary and wagon wheels). */
export function regionFor(runs: number, direction: "off" | "straight" | "leg", lofted: boolean, rng: Rng): string {
  const deep = runs >= 4 || lofted;
  const R: Record<string, string[]> = {
    "off-deep": ["deep cover", "deep point", "third man", "deep extra cover", "long-off"],
    "off-in": ["cover", "point", "extra cover", "backward point"],
    "straight-deep": ["long-off", "long-on", "the sightscreen"],
    "straight-in": ["mid-off", "mid-on"],
    "leg-deep": ["deep midwicket", "cow corner", "deep square leg", "fine leg", "backward square leg"],
    "leg-in": ["midwicket", "square leg", "short fine leg", "mid-on"],
  };
  return rng.pick(R[`${direction}-${deep ? "deep" : "in"}`]);
}
