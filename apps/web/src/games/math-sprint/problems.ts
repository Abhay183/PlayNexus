import type { Difficulty } from "../types";

/**
 * Math Sprint – procedural problem generator (pure, no DOM; unit-tested in node).
 *
 * Every problem is built from operands chosen so the answer is a non-negative
 * integer, and the answer is always computed by code (never typed by hand).
 * Division is only produced as (divisor × quotient) ÷ divisor, so it is always exact.
 * Percentages are only produced for bases that are multiples of 100 / gcd(p, 100).
 */
export type Tier = 1 | 2 | 3;

export interface Problem {
  /** Display text, using the typographic operators × ÷ − . */
  text: string;
  answer: number;
  tier: Tier;
  /** Machine-checkable form used by the tests: a JS expression with * / - + and %-of. */
  expr: string;
}

export type Rng = () => number;

const ri = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const MINUS = "−";
const TIMES = "×";
const DIVIDE = "÷";

function add(a: number, b: number, tier: Tier): Problem {
  return { text: `${a} + ${b}`, answer: a + b, tier, expr: `${a}+${b}` };
}
function sub(a: number, b: number, tier: Tier): Problem {
  return { text: `${a} ${MINUS} ${b}`, answer: a - b, tier, expr: `${a}-${b}` };
}
function mul(a: number, b: number, tier: Tier): Problem {
  return { text: `${a} ${TIMES} ${b}`, answer: a * b, tier, expr: `${a}*${b}` };
}
/** Exact division: dividend is built as divisor × quotient. */
function div(divisor: number, quotient: number, tier: Tier): Problem {
  const n = divisor * quotient;
  return { text: `${n} ${DIVIDE} ${divisor}`, answer: quotient, tier, expr: `${n}/${divisor}` };
}
function square(n: number, tier: Tier): Problem {
  return { text: `${n}²`, answer: n * n, tier, expr: `${n}*${n}` };
}
/** p% of a round base for which the result is an integer. */
function percent(rng: Rng, pcts: readonly number[], maxBase: number, tier: Tier): Problem {
  const p = pick(rng, pcts);
  const unit = 100 / gcd(p, 100); // smallest base giving an integer result
  const step = (unit * 10) / gcd(unit, 10); // lcm(unit, 10): keep bases "round"
  const k = ri(rng, 1, Math.max(1, Math.floor(maxBase / step)));
  const base = step * k;
  return { text: `${p}% of ${base}`, answer: (p * base) / 100, tier, expr: `${p}*${base}/100` };
}

/* ---------------- per-difficulty generators ---------------- */

function easy(rng: Rng, tier: Tier): Problem {
  const op = rng();
  if (tier === 1) {
    if (op < 0.55) { const a = ri(rng, 1, 9); return add(a, ri(rng, 1, 10 - a), 1); }
    const a = ri(rng, 2, 10); return sub(a, ri(rng, 1, a), 1);
  }
  if (tier === 2) {
    if (op < 0.4) { const a = ri(rng, 2, 15); return add(a, ri(rng, 1, 20 - a), 2); }
    if (op < 0.75) { const a = ri(rng, 11, 20); return sub(a, ri(rng, 1, a - 10), 2); }
    return mul(ri(rng, 1, 5), ri(rng, 1, 2), 2);
  }
  // tier 3: carry / borrow within 20, times tables to 5×5
  if (op < 0.35) { const a = ri(rng, 3, 9); return add(a, ri(rng, 11 - a, 9), 3); }
  if (op < 0.7) { const a = ri(rng, 11, 18); return sub(a, ri(rng, (a % 10) + 1, 9), 3); }
  return mul(ri(rng, 2, 5), ri(rng, 2, 5), 3);
}

function normal(rng: Rng, tier: Tier): Problem {
  const op = rng();
  if (tier === 1) {
    if (op < 0.35) return add(ri(rng, 10, 89), ri(rng, 2, 9), 1);
    if (op < 0.65) { const a = ri(rng, 12, 99); return sub(a, ri(rng, 2, 9), 1); }
    return mul(ri(rng, 2, 5), ri(rng, 2, 10), 1);
  }
  if (tier === 2) {
    if (op < 0.25) { const a = ri(rng, 11, 79); return add(a, ri(rng, 10, 100 - a), 2); }
    if (op < 0.5) { const a = ri(rng, 30, 99); return sub(a, ri(rng, 10, a - 10), 2); }
    if (op < 0.8) return mul(ri(rng, 2, 10), ri(rng, 3, 10), 2);
    return div(ri(rng, 2, 10), ri(rng, 2, 10), 2);
  }
  // tier 3: carry/borrow two-digit, tables to 12, division by up to 12
  if (op < 0.22) {
    // two-digit + two-digit with a carry in the ones column, total <= 98
    const tens = ri(rng, 1, 6), ao = ri(rng, 2, 9);
    const bo = ri(rng, 10 - ao, 9), bt = ri(rng, 1, 8 - tens);
    return add(tens * 10 + ao, bt * 10 + bo, 3);
  }
  if (op < 0.44) {
    // two-digit − two-digit with a borrow in the ones column, result >= 1
    const at = ri(rng, 3, 9), ao = ri(rng, 0, 8);
    const bt = ri(rng, 1, at - 1), bo = ri(rng, ao + 1, 9);
    return sub(at * 10 + ao, bt * 10 + bo, 3);
  }
  if (op < 0.75) return mul(ri(rng, 6, 12), ri(rng, 3, 12), 3);
  return div(ri(rng, 6, 12), ri(rng, 3, 12), 3);
}

function hard(rng: Rng, tier: Tier): Problem {
  const op = rng();
  if (tier === 1) {
    if (op < 0.3) return mul(ri(rng, 3, 12), ri(rng, 4, 12), 1);
    if (op < 0.5) return div(ri(rng, 3, 12), ri(rng, 3, 15), 1);
    if (op < 0.75) return add(ri(rng, 100, 499), ri(rng, 11, 99), 1);
    const a = ri(rng, 120, 499); return sub(a, ri(rng, 11, 99), 1);
  }
  if (tier === 2) {
    if (op < 0.2) return square(ri(rng, 4, 15), 2);
    if (op < 0.4) return percent(rng, [10, 20, 25, 50], 200, 2);
    if (op < 0.7) {
      const a = ri(rng, 2, 9), b = ri(rng, 3, 9), c = ri(rng, 2, 30);
      return { text: `${a} ${TIMES} ${b} + ${c}`, answer: a * b + c, tier: 2, expr: `${a}*${b}+${c}` };
    }
    if (op < 0.85) {
      const a = ri(rng, 3, 9), b = ri(rng, 3, 9), c = ri(rng, 2, Math.min(30, a * b));
      return { text: `${a} ${TIMES} ${b} ${MINUS} ${c}`, answer: a * b - c, tier: 2, expr: `${a}*${b}-${c}` };
    }
    return mul(ri(rng, 11, 19), ri(rng, 3, 9), 2);
  }
  // tier 3
  if (op < 0.15) return square(ri(rng, 13, 20), 3);
  if (op < 0.3) return percent(rng, [5, 15, 30, 40, 60, 75], 400, 3);
  if (op < 0.5) {
    const a = ri(rng, 4, 12), b = ri(rng, 6, 12), c = ri(rng, 11, 60);
    if (rng() < 0.5) return { text: `${a} ${TIMES} ${b} + ${c}`, answer: a * b + c, tier: 3, expr: `${a}*${b}+${c}` };
    const cc = Math.min(c, a * b);
    return { text: `${a} ${TIMES} ${b} ${MINUS} ${cc}`, answer: a * b - cc, tier: 3, expr: `${a}*${b}-${cc}` };
  }
  if (op < 0.65) {
    const a = ri(rng, 2, 15), b = ri(rng, 2, 15), c = ri(rng, 3, 9);
    return { text: `(${a} + ${b}) ${TIMES} ${c}`, answer: (a + b) * c, tier: 3, expr: `(${a}+${b})*${c}` };
  }
  if (op < 0.8) {
    const a = ri(rng, 2, 9), b = ri(rng, 3, 9), c = ri(rng, 2, 9), d = ri(rng, 3, 9);
    return { text: `${a} ${TIMES} ${b} + ${c} ${TIMES} ${d}`, answer: a * b + c * d, tier: 3, expr: `${a}*${b}+${c}*${d}` };
  }
  if (op < 0.9) return add(ri(rng, 120, 699), ri(rng, 105, 299), 3);
  const a = ri(rng, 300, 999); return sub(a, ri(rng, 105, a - 50), 3);
}

/**
 * Ramp inside a run: the first few problems are tier 1, then tier 2 and 3 gradually
 * take over. `index` is the 0-based number of problems already shown this run.
 */
export function pickTier(index: number, rng: Rng): Tier {
  const r = rng();
  if (index < 4) return 1;
  if (index < 10) return r < 0.45 ? 1 : 2;
  if (index < 18) return r < 0.15 ? 1 : r < 0.75 ? 2 : 3;
  if (index < 28) return r < 0.45 ? 2 : 3;
  return r < 0.25 ? 2 : 3;
}

export function makeProblem(difficulty: Difficulty, tier: Tier, rng: Rng = Math.random): Problem {
  if (difficulty === "EASY") return easy(rng, tier);
  if (difficulty === "HARD") return hard(rng, tier);
  return normal(rng, tier);
}

/** Next problem for a run, avoiding any of the `recent` texts. */
export function nextProblem(difficulty: Difficulty, index: number, recent: readonly string[], rng: Rng = Math.random): Problem {
  const tier = pickTier(index, rng);
  let p = makeProblem(difficulty, tier, rng);
  for (let i = 0; i < 12 && recent.includes(p.text); i++) p = makeProblem(difficulty, tier, rng);
  return p;
}

/* ---------------- scoring (shared with the tests / simulation) ---------------- */

export const RUN_SECONDS = 60;
export const WRONG_PENALTY_SEC = 1;
export const COMBO_STEP = 2;
export const COMBO_CAP = 20;
/** Win targets, tuned with the simulation in the scratchpad test (see index.ts header). */
export const TARGETS: Record<Difficulty, number> = { EASY: 700, NORMAL: 550, HARD: 350 };

/** Points for a correct answer; `streak` is the streak length INCLUDING this answer (>= 1). */
export function pointsFor(tier: Tier, streak: number): number {
  return 10 * tier + Math.min(COMBO_CAP, COMBO_STEP * (streak - 1));
}
