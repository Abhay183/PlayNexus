/**
 * Pattern Mind – procedural puzzle generation and verification (pure logic, no DOM).
 *
 * Every question is checked by code before it is used:
 *  - Number sequences: an independent solver tries a library of simple rule families
 *    (arithmetic, geometric, polynomial, Fibonacci-like, alternating, interleaved, x·r + c …).
 *    The correct option must be predicted by the generating rule, and NO distractor may be
 *    predicted by any family that fits the shown terms.
 *  - Shape matrices: a relation checker accepts a candidate for the missing cell if, for every
 *    attribute, some row- or column-wise relation (constant, even step, same set per row …) holds
 *    over the full 3x3 grid. Exactly one option (the answer) must be accepted.
 *  - Odd one out: every property in a library (multiples, squares, primes, digits, sides, colour,
 *    size, dots, mirror image …) is tested; any property that singles out exactly one item must
 *    single out the intended answer.
 * A candidate that fails is discarded and regenerated.
 */
export type Level = "EASY" | "NORMAL" | "HARD";
export type Rng = () => number;

const ri = (rng: Rng, a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
const pick = <T>(rng: Rng, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
export function shuffle<T>(rng: Rng, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const mod = (n: number, m: number) => ((n % m) + m) % m;
const fmt = (n: number) => (n < 0 ? `−${-n}` : String(n));

/* ------------------------------------------------------------------ */
/* Shared figure model                                                 */
/* ------------------------------------------------------------------ */

/** Colours used by figures (index -> name shown in explanations). */
export const FIG_COLORS = ["#8B6BFF", "#00D4FF", "#22C98A", "#FFB547", "#FF6FB5"] as const;
export const FIG_COLOR_NAMES = ["violet", "cyan", "green", "amber", "pink"] as const;
/** Directional glyphs: none has rotational symmetry, so every 45° turn looks different. */
export const GLYPH_NAMES = ["arrow", "pac", "drop", "kite", "chevron", "half-square"] as const;
export const SIZE_NAMES = ["small", "medium", "large"] as const;

/** One cell of a shape matrix. rot is in 45° steps (0..7, clockwise); count = dots (0 = none). */
export interface Figure { shape: number; color: number; size: number; rot: number; count: number }
const FIG_KEYS = ["shape", "color", "size", "rot", "count"] as const;
type FigKey = (typeof FIG_KEYS)[number];
const FIG_KIND: Record<FigKey, "cat" | "num" | "mod8"> = { shape: "cat", color: "cat", size: "num", rot: "mod8", count: "num" };

/** Item of a shape odd-one-out round: a regular polygon (sides >= 3) or the chiral "L" glyph (sides 0). */
export interface OddShape { sides: number; color: number; size: number; dots: number; rot: number; mirrored: boolean }

/* ------------------------------------------------------------------ */
/* Question types                                                      */
/* ------------------------------------------------------------------ */

export interface SequenceQ {
  type: "sequence"; terms: number[]; options: number[]; answer: number; explanation: string;
  /** Generator spec, used by tests to recompute the answer independently. */
  spec: { family: string; next: number };
}
export interface MatrixQ {
  type: "matrix"; grid: Figure[]; /** grid[8] is the hidden answer cell. */
  options: Figure[]; answer: number; explanation: string;
  spec: { rules: MatrixRule[] };
}
export interface OddNumQ { type: "odd-numbers"; options: number[]; answer: number; explanation: string; spec: { rule: string } }
export interface OddShapeQ { type: "odd-shapes"; options: OddShape[]; answer: number; explanation: string; spec: { rule: string } }
export type Question = SequenceQ | MatrixQ | OddNumQ | OddShapeQ;
export type RoundKind = "sequence" | "matrix" | "odd";

/* ------------------------------------------------------------------ */
/* 1. Number sequences                                                 */
/* ------------------------------------------------------------------ */

interface SeqDraft { terms: number[]; next: number; family: string; explanation: string; traps: number[] }

function seqArith(rng: Rng, lv: Level): SeqDraft {
  const d = lv === "EASY" ? ri(rng, 2, 9) : (rng() < 0.3 ? -1 : 1) * (lv === "NORMAL" ? ri(rng, 3, 15) : ri(rng, 7, 29));
  const a0 = lv === "EASY" ? ri(rng, 1, 20) : lv === "NORMAL" ? ri(rng, d < 0 ? 60 : -10, d < 0 ? 120 : 50) : ri(rng, -60, 150);
  const L = 5;
  const terms = Array.from({ length: L }, (_, i) => a0 + i * d);
  return {
    terms, next: a0 + L * d, family: "arithmetic",
    explanation: d > 0 ? `Add ${d} each time` : `Subtract ${-d} each time`,
    traps: [a0 + L * d + d, a0 + L * d - 1, a0 + L * d + 1, a0 + (L - 1) * d + 2 * d + (d > 0 ? 2 : -2), a0 + L * d + 10],
  };
}

function seqGeom(rng: Rng, lv: Level): SeqDraft {
  const L = 5;
  if (lv !== "EASY" && rng() < 0.3) {
    // halving / thirding down to a whole number
    const r = lv === "HARD" && rng() < 0.5 ? 3 : 2;
    const last = ri(rng, 1, lv === "HARD" ? 9 : 5);
    const next = last; const terms: number[] = [];
    for (let i = L; i >= 1; i--) terms.push(last * r ** i);
    return {
      terms, next, family: "geometric",
      explanation: r === 2 ? "Each term is halved" : "Each term is divided by 3",
      traps: [next + 1, next * 2, terms[L - 1] - (terms[L - 2] - terms[L - 1]), next - 1, next + r],
    };
  }
  const r = lv === "EASY" ? 2 : lv === "NORMAL" ? pick(rng, [2, 2, 3]) : pick(rng, [2, 3, 3, 4, -2, -3]);
  const a0 = lv === "EASY" ? ri(rng, 1, 6) : ri(rng, 1, Math.abs(r) >= 3 ? 4 : 9);
  const terms = Array.from({ length: L }, (_, i) => a0 * r ** i);
  const next = a0 * r ** L;
  const word = r === 2 ? "Each term doubles" : r === 3 ? "Each term triples" : `Each term is multiplied by ${fmt(r)}`;
  return {
    terms, next, family: "geometric", explanation: word,
    traps: [terms[L - 1] + (terms[L - 1] - terms[L - 2]), next + a0, next - a0, -next, next + 2, terms[L - 1] * (Math.abs(r) + 1)],
  };
}

function seqPower(rng: Rng, lv: Level): SeqDraft {
  const cube = lv === "HARD" && rng() < 0.45;
  const L = cube ? 6 : 5;
  const n0 = cube ? ri(rng, 1, 4) : ri(rng, 1, lv === "EASY" ? 5 : 9);
  const c = lv === "EASY" ? 0 : rng() < 0.5 ? 0 : pick(rng, [-3, -2, -1, 1, 2, 3, 5]);
  const p = cube ? 3 : 2;
  const f = (n: number) => n ** p + c;
  const terms = Array.from({ length: L }, (_, i) => f(n0 + i));
  const next = f(n0 + L);
  const base = cube ? "Cube numbers" : "Square numbers";
  const sup = cube ? "³" : "²";
  const ex = `${base}: ${n0 + L - 2}${sup}, ${n0 + L - 1}${sup}, ${n0 + L}${sup}`;
  return {
    terms, next, family: cube ? "cubic" : "quadratic",
    explanation: c === 0 ? ex : `${ex} … then ${c > 0 ? "add" : "subtract"} ${Math.abs(c)}`,
    traps: [next + 1, next - 1, terms[L - 1] + (terms[L - 1] - terms[L - 2]), next + 2, next - 2, next + (n0 + L), next - (n0 + L)],
  };
}

function seqFib(rng: Rng, lv: Level): SeqDraft {
  const L = 6;
  const a = lv === "EASY" ? ri(rng, 1, 4) : ri(rng, 1, lv === "NORMAL" ? 8 : 15);
  const b = lv === "EASY" ? ri(rng, a, a + 3) : ri(rng, 1, lv === "NORMAL" ? 10 : 20);
  const terms = [a, b];
  while (terms.length < L) terms.push(terms[terms.length - 1] + terms[terms.length - 2]);
  const next = terms[L - 1] + terms[L - 2];
  return {
    terms, next, family: "fibonacci",
    explanation: "Each term is the sum of the two before it",
    traps: [next + 1, next - 1, terms[L - 1] * 2, terms[L - 1] + (terms[L - 1] - terms[L - 2]), next + terms[L - 3], next - 2],
  };
}

function seqIncDiff(rng: Rng, lv: Level): SeqDraft {
  const L = 5;
  if (lv === "HARD" && rng() < 0.4) {
    // gaps double: d, 2d, 4d …
    const d = ri(rng, 1, 4);
    const a0 = ri(rng, -10, 20);
    const terms = [a0];
    for (let i = 0; i < L - 1; i++) terms.push(terms[i] + d * 2 ** i);
    const next = terms[L - 1] + d * 2 ** (L - 1);
    return {
      terms, next, family: "mul-add",
      explanation: `The gap doubles each time (+${d}, +${2 * d}, +${4 * d} …)`,
      traps: [terms[L - 1] + d * 2 ** (L - 2) + d * 2 ** (L - 3), next + d, next - d, terms[L - 1] + d * 2 ** (L - 2) * 3, next + 2],
    };
  }
  const k = lv === "EASY" ? 1 : lv === "NORMAL" ? ri(rng, 1, 3) : ri(rng, 2, 5);
  const d0 = lv === "EASY" ? ri(rng, 1, 3) : ri(rng, 1, 6);
  const a0 = lv === "EASY" ? ri(rng, 1, 10) : ri(rng, -5, 30);
  const terms = [a0];
  for (let i = 0; i < L - 1; i++) terms.push(terms[i] + d0 + i * k);
  const lastGap = d0 + (L - 2) * k;
  const next = terms[L - 1] + lastGap + k;
  const g = (i: number) => `+${d0 + i * k}`;
  return {
    terms, next, family: "quadratic",
    explanation: `The gap grows by ${k} each time (${g(0)}, ${g(1)}, ${g(2)} …)`,
    traps: [terms[L - 1] + lastGap, next + k, next + 1, next - 1, terms[L - 1] + lastGap + 2 * k],
  };
}

function seqAlt(rng: Rng, lv: Level): SeqDraft {
  const L = 6;
  type Op = { kind: "+" | "x"; k: number };
  let A: Op, B: Op;
  if (lv === "HARD" && rng() < 0.6) {
    A = { kind: "x", k: pick(rng, [2, 3]) };
    B = { kind: "+", k: pick(rng, [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]) };
    if (rng() < 0.5) [A, B] = [B, A];
  } else {
    const a = ri(rng, 3, lv === "HARD" ? 15 : 9);
    let b = ri(rng, 1, a - 1);
    if (b === a - b) b = Math.max(1, b - 1);
    A = { kind: "+", k: a };
    B = { kind: "+", k: -b };
    if (rng() < 0.35) [A, B] = [B, A];
  }
  const apply = (o: Op, v: number) => (o.kind === "+" ? v + o.k : v * o.k);
  const a0 = ri(rng, 1, A.kind === "x" || B.kind === "x" ? 6 : 20);
  const terms = [a0];
  for (let i = 0; i < L - 1; i++) terms.push(apply(i % 2 === 0 ? A : B, terms[i]));
  const nextOp = (L - 1) % 2 === 0 ? A : B;
  const otherOp = nextOp === A ? B : A;
  const next = apply(nextOp, terms[L - 1]);
  const words = (o: Op) => (o.kind === "x" ? (o.k === 2 ? "double" : `multiply by ${o.k}`) : o.k > 0 ? `add ${o.k}` : `subtract ${-o.k}`);
  return {
    terms, next, family: "alternating",
    explanation: `Two steps take turns: ${words(A)}, then ${words(B)}`,
    traps: [apply(otherOp, terms[L - 1]), next + 1, next - 1, apply(nextOp, next), next + 2, terms[L - 1] + (terms[L - 1] - terms[L - 2])],
  };
}

function seqMulAdd(rng: Rng): SeqDraft {
  const L = 5;
  const r = pick(rng, [2, 2, 3]);
  const c = pick(rng, [-3, -2, -1, 1, 2, 3]);
  const a0 = ri(rng, 1, r === 3 ? 3 : 6);
  const terms = [a0];
  for (let i = 0; i < L - 1; i++) terms.push(terms[i] * r + c);
  const next = terms[L - 1] * r + c;
  const mul = r === 2 ? "Double" : "Triple";
  return {
    terms, next, family: "mul-add",
    explanation: `${mul} the term, then ${c > 0 ? "add" : "subtract"} ${Math.abs(c)}`,
    traps: [terms[L - 1] * r, terms[L - 1] * r - c, next + 1, next - 1, terms[L - 1] + (terms[L - 1] - terms[L - 2])],
  };
}

const SEQ_GENS: Record<Level, ((rng: Rng, lv: Level) => SeqDraft)[]> = {
  EASY: [seqArith, seqArith, seqGeom, seqPower, seqFib, seqIncDiff],
  NORMAL: [seqArith, seqGeom, seqPower, seqFib, seqIncDiff, seqAlt, seqAlt],
  HARD: [seqArith, seqGeom, seqPower, seqPower, seqFib, seqIncDiff, seqAlt, seqAlt, (r) => seqMulAdd(r)],
};

/**
 * Independent solver: every simple rule family that fits ALL shown terms (with at least one
 * confirming equation beyond what is needed to fix its parameters) and its prediction.
 */
export function sequencePredictions(t: number[]): Map<string, number> {
  const out = new Map<string, number>();
  const L = t.length;
  const last = t[L - 1];
  const diffs = (a: number[]) => a.slice(1).map((v, i) => v - a[i]);
  const allEq = (a: number[]) => a.every((v) => v === a[0]);
  const isInt = (v: number) => Number.isInteger(v) && Number.isFinite(v);
  // polynomial families: constant k-th differences
  let d = t.slice();
  const names = ["arithmetic", "quadratic", "cubic"];
  for (let order = 1; order <= 3; order++) {
    d = diffs(d);
    if (d.length >= 2 && allEq(d)) {
      // rebuild prediction by summing back the difference table
      const tbl: number[][] = [t];
      for (let k = 0; k < order; k++) tbl.push(diffs(tbl[k]));
      const lastVals = tbl.map((row) => row[row.length - 1]);
      let add = lastVals[order];
      for (let k = order - 1; k >= 0; k--) { add = lastVals[k] + add; lastVals[k] = add; }
      out.set(names[order - 1], lastVals[0]);
      break;
    }
  }
  // geometric (rational ratio): t[i]*t0 == t[i-1]*t1 for all i, t0 != 0
  if (L >= 3 && t[0] !== 0) {
    let ok = true;
    for (let i = 2; i < L; i++) if (t[i] * t[0] !== t[i - 1] * t[1]) ok = false;
    const p = (last * t[1]) / t[0];
    if (ok && isInt(p) && !(t[1] === t[0])) out.set("geometric", p);
  }
  // Fibonacci-like: t[i] = t[i-1] + t[i-2]  (+ c)
  if (L >= 3) {
    let ok = true;
    for (let i = 2; i < L; i++) if (t[i] !== t[i - 1] + t[i - 2]) ok = false;
    if (ok) out.set("fibonacci", last + t[L - 2]);
  }
  if (L >= 4) {
    const c = t[2] - t[1] - t[0];
    let ok = true;
    for (let i = 3; i < L; i++) if (t[i] !== t[i - 1] + t[i - 2] + c) ok = false;
    if (ok) out.set("fibonacci+c", last + t[L - 2] + c);
    let ok3 = L >= 5;
    for (let i = 3; i < L; i++) if (t[i] !== t[i - 1] + t[i - 2] + t[i - 3]) ok3 = false;
    if (ok3) out.set("tribonacci", last + t[L - 2] + t[L - 3]);
  }
  // x·r + c (equivalently: gaps form a geometric sequence)
  if (L >= 4) {
    const g = diffs(t);
    if (g[0] !== 0) {
      let ok = true;
      for (let i = 2; i < g.length; i++) if (g[i] * g[0] !== g[i - 1] * g[1]) ok = false;
      const ng = (g[g.length - 1] * g[1]) / g[0];
      if (ok && isInt(ng)) out.set("mul-add", last + ng);
    }
  }
  // alternating operations: even steps share one op, odd steps another (each op: +k or ×k)
  if (L >= 5) {
    const classPreds = (parity: number): ((v: number) => number)[] => {
      const pairs: [number, number][] = [];
      for (let i = parity; i + 1 < L; i += 2) pairs.push([t[i], t[i + 1]]);
      if (pairs.length < 2) return [];
      const fns: ((v: number) => number)[] = [];
      const k = pairs[0][1] - pairs[0][0];
      if (pairs.every(([a, b]) => b - a === k)) fns.push((v) => v + k);
      if (pairs[0][0] !== 0) {
        const num = pairs[0][1], den = pairs[0][0];
        if (pairs.every(([a, b]) => b * den === a * num)) fns.push((v) => (v * num) / den);
      }
      return fns;
    };
    const nextParity = (L - 1) % 2;
    const other = 1 - nextParity;
    if (classPreds(other).length > 0) {
      classPreds(nextParity).forEach((fn, i) => { const p = fn(last); if (isInt(p)) out.set(`alternating-${i}`, p); });
    }
  }
  // interleaved: even-index and odd-index terms each arithmetic
  if (L >= 6) {
    const ev = t.filter((_, i) => i % 2 === 0), od = t.filter((_, i) => i % 2 === 1);
    const ar = (a: number[]) => a.length >= 3 && allEq(diffs(a));
    if (ar(ev) && ar(od)) {
      const cls = L % 2 === 0 ? ev : od;
      out.set("interleaved", cls[cls.length - 1] + (cls[1] - cls[0]));
    }
  }
  return out;
}

/** True when exactly one option is predicted by a fitting family and it is the intended answer. */
export function verifySequence(q: SequenceQ): boolean {
  const preds = new Set(sequencePredictions(q.terms).values());
  if (new Set(q.options).size !== q.options.length) return false;
  const hits = q.options.filter((o) => preds.has(o));
  return hits.length === 1 && q.options[q.answer] === q.spec.next && preds.has(q.spec.next);
}

function genSequence(rng: Rng, lv: Level): SequenceQ {
  for (let attempt = 0; attempt < 500; attempt++) {
    const g = pick(rng, SEQ_GENS[lv])(rng, lv);
    if (Math.abs(g.next) > 99999 || g.terms.some((v) => Math.abs(v) > 99999)) continue;
    // degenerate runs (repeated neighbours, zeros under multiplication) make several rules look alike
    const seq = [...g.terms, g.next];
    if (seq.some((v, i) => i > 0 && v === seq[i - 1])) continue;
    if (g.family !== "arithmetic" && g.family !== "quadratic" && seq.includes(0)) continue;
    const preds = new Set(sequencePredictions(g.terms).values());
    if (!preds.has(g.next)) continue;
    const pool = [...new Set(g.traps)].filter((v) => v !== g.next && !preds.has(v) && Number.isInteger(v));
    shuffle(rng, pool);
    const step = Math.max(1, Math.abs(g.terms[g.terms.length - 1] - g.terms[g.terms.length - 2]));
    for (let k = 1; pool.length < 3 && k < 40; k++) {
      const v = g.next + (rng() < 0.5 ? -1 : 1) * ri(rng, 1, Math.min(step, 12));
      if (v !== g.next && !preds.has(v) && !pool.includes(v)) pool.push(v);
    }
    if (pool.length < 3) continue;
    const options = shuffle(rng, [g.next, ...pool.slice(0, 3)]);
    const q: SequenceQ = {
      type: "sequence", terms: g.terms, options, answer: options.indexOf(g.next), explanation: g.explanation,
      spec: { family: g.family, next: g.next },
    };
    if (verifySequence(q)) return q;
  }
  throw new Error("sequence generation failed");
}

/* ------------------------------------------------------------------ */
/* 2. Shape matrices                                                   */
/* ------------------------------------------------------------------ */

export type MatrixRule =
  | { attr: "rot"; step: number; rowShift: number }
  | { attr: "count"; step: number; rowShift: number }
  | { attr: "color"; set: number[]; k: number }
  | { attr: "shape"; set: number[]; k: number }
  | { attr: "size"; dir: 1 | -1 };

/** Value of a rule's attribute at row r, column c. */
export function ruleValue(rule: MatrixRule, base: number, r: number, c: number): number {
  switch (rule.attr) {
    case "rot": return mod(base + r * rule.rowShift + c * rule.step, 8);
    case "count": return base + r * rule.rowShift + c * rule.step;
    case "color": case "shape": return rule.set[mod(r * rule.k + c, 3)];
    case "size": return rule.dir > 0 ? c : 2 - c;
  }
}

/** Does some simple row- or column-wise relation hold for this attribute over all 9 cells? */
function attrHolds(v: number[], kind: "cat" | "num" | "mod8"): boolean {
  const at = (r: number, c: number) => v[r * 3 + c];
  const line = (i: number, byRow: boolean) => [0, 1, 2].map((j) => (byRow ? at(i, j) : at(j, i)));
  const sub = (a: number, b: number) => (kind === "mod8" ? mod(a - b, 8) : a - b);
  const key = (a: number[]) => a.slice().sort((x, y) => x - y).join(",");
  for (const byRow of [true, false]) {
    const L = [0, 1, 2].map((i) => line(i, byRow));
    // constant along each line (covers constant everywhere)
    if (L.every((l) => l[0] === l[1] && l[1] === l[2])) return true;
    // each line holds the same set of values
    if (L.every((l) => key(l) === key(L[0]))) return true;
    if (kind !== "cat") {
      // each line moves by an even step (same step for every line, or its own step per line)
      const steps = L.map((l) => (sub(l[1], l[0]) === sub(l[2], l[1]) ? sub(l[1], l[0]) : null));
      if (steps.every((s) => s !== null)) return true;
    }
  }
  return false;
}

/** A candidate completes the grid if every attribute obeys some relation. */
export function matrixAccepts(grid8: Figure[], cand: Figure): boolean {
  const cells = [...grid8.slice(0, 8), cand];
  return FIG_KEYS.every((k) => attrHolds(cells.map((f) => f[k]), FIG_KIND[k]));
}

const sameFig = (a: Figure, b: Figure) => FIG_KEYS.every((k) => a[k] === b[k]);

export function verifyMatrix(q: MatrixQ): boolean {
  const n = q.options.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (sameFig(q.options[i], q.options[j])) return false;
  if (!sameFig(q.options[q.answer], q.grid[8])) return false;
  const acc = q.options.map((o) => matrixAccepts(q.grid, o));
  return acc.filter(Boolean).length === 1 && acc[q.answer];
}

function describeRule(rule: MatrixRule): string {
  switch (rule.attr) {
    case "rot": {
      const deg = Math.abs(rule.step) * 45;
      return `Turns ${deg}° ${rule.step > 0 ? "clockwise" : "anticlockwise"} each step along a row`;
    }
    case "count": return rule.step > 0 ? "One more dot each step along a row" : "One fewer dot each step along a row";
    case "color": return "Each row uses each of the three colours once";
    case "shape": return "Each row contains each of the three shapes once";
    case "size": return rule.dir > 0 ? "Grows from small to large along each row" : "Shrinks from large to small along each row";
  }
}

function genMatrix(rng: Rng, lv: Level): MatrixQ {
  const nRules = lv === "EASY" ? 1 : lv === "NORMAL" ? 2 : rng() < 0.6 ? 3 : 2;
  const nOpts = lv === "EASY" ? 4 : lv === "NORMAL" ? 5 : 6;
  for (let attempt = 0; attempt < 500; attempt++) {
    const attrs = shuffle(rng, ["rot", "count", "color", "shape", "size"] as FigKey[]).slice(0, nRules);
    const rules: MatrixRule[] = [];
    const bases: Partial<Record<FigKey, number>> = {};
    for (const a of attrs) {
      if (a === "rot") {
        const step = lv === "HARD" ? pick(rng, [2, -2, 1, -1, 3]) : pick(rng, [2, 2, -2]);
        rules.push({ attr: "rot", step, rowShift: ri(rng, 0, 7) });
        bases.rot = ri(rng, 0, 7);
      } else if (a === "count") {
        const step = rng() < 0.75 ? 1 : -1;
        const rowShift = lv === "EASY" ? 0 : ri(rng, 0, 1);
        // cell value = base + r*rowShift + c*step must stay within 1..5
        const base = step > 0 ? ri(rng, 1, 3 - 2 * rowShift) : ri(rng, 3, 5 - 2 * rowShift);
        rules.push({ attr: "count", step, rowShift });
        bases.count = base;
      } else if (a === "color" || a === "shape") {
        const all = a === "color" ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5];
        rules.push({ attr: a, set: shuffle(rng, all).slice(0, 3), k: pick(rng, [1, 2]) });
      } else {
        rules.push({ attr: "size", dir: rng() < 0.75 ? 1 : -1 });
      }
    }
    const constant: Figure = {
      shape: ri(rng, 0, 5), color: ri(rng, 0, 4), size: pick(rng, [1, 2]),
      rot: rules.some((r) => r.attr === "shape") ? 0 : pick(rng, [0, 2, 4, 6, 1, 3]), count: 0,
    };
    const grid: Figure[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const f = { ...constant };
      for (const rule of rules) f[rule.attr] = ruleValue(rule, bases[rule.attr] ?? 0, r, c);
      grid.push(f);
    }
    if (grid.some((f) => f.count < 0 || f.count > 5 || (bases.count !== undefined && f.count < 1))) continue;
    const answer = grid[8];
    if (!matrixAccepts(grid, answer)) continue;

    // distractors: tweak rule attributes first (plausible near-misses), then other attributes
    const ruleKeys = rules.map((r) => r.attr);
    const domain: Record<FigKey, number[]> = { shape: [0, 1, 2, 3, 4, 5], color: [0, 1, 2, 3, 4], size: [0, 1, 2], rot: [0, 1, 2, 3, 4, 5, 6, 7], count: [0, 1, 2, 3, 4, 5] };
    const seen = (k: FigKey) => [...new Set(grid.map((f) => f[k]))];
    const near: Figure[] = [], far: Figure[] = [];
    for (const k of ruleKeys) for (const v of seen(k)) if (v !== answer[k]) near.push({ ...answer, [k]: v });
    for (const k of ruleKeys) {
      if (FIG_KIND[k] === "mod8") for (const dv of [1, 2, 4, 6]) near.push({ ...answer, rot: mod(answer.rot + dv, 8) });
      if (k === "count") for (const dv of [-1, 1, 2]) near.push({ ...answer, count: answer.count + dv });
    }
    for (let i = 0; i < ruleKeys.length; i++) for (let j = i + 1; j < ruleKeys.length; j++) {
      const a = ruleKeys[i], b = ruleKeys[j];
      for (const va of seen(a)) for (const vb of seen(b)) if (va !== answer[a] && vb !== answer[b]) near.push({ ...answer, [a]: va, [b]: vb });
    }
    for (const k of FIG_KEYS) if (!ruleKeys.includes(k)) {
      const vals = domain[k].filter((v) => v !== answer[k] && !(k === "count" && v > 2));
      if (vals.length) far.push({ ...answer, [k]: pick(rng, vals) });
    }
    const valid = (f: Figure) => f.count >= 0 && f.count <= 5 && f.size >= 0 && f.size <= 2 && !matrixAccepts(grid, f);
    const chosen: Figure[] = [];
    const take = (list: Figure[], max: number) => {
      for (const f of shuffle(rng, list)) {
        if (chosen.length >= max) break;
        if (valid(f) && !sameFig(f, answer) && !chosen.some((c) => sameFig(c, f))) chosen.push(f);
      }
    };
    const nearQuota = nOpts - 1 - (lv === "EASY" ? 1 : 0);
    take(near, nearQuota);
    take(far, nOpts - 1);
    take(near, nOpts - 1);
    if (chosen.length < nOpts - 1) continue;
    const options = shuffle(rng, [answer, ...chosen]);
    const q: MatrixQ = {
      type: "matrix", grid, options, answer: options.indexOf(answer),
      explanation: rules.map((r, i) => { const t = describeRule(r); return i ? t[0].toLowerCase() + t.slice(1) : t; }).join("; "),
      spec: { rules },
    };
    if (verifyMatrix(q)) return q;
  }
  throw new Error("matrix generation failed");
}

/* ------------------------------------------------------------------ */
/* 3. Odd one out – numbers                                            */
/* ------------------------------------------------------------------ */

const isPrime = (n: number) => { if (n < 2) return false; for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return true; };
const isSquare = (n: number) => n >= 0 && Math.round(Math.sqrt(n)) ** 2 === n;
const isCube = (n: number) => n >= 0 && Math.round(Math.cbrt(n)) ** 3 === n;
const digitSum = (n: number) => String(Math.abs(n)).split("").reduce((s, d) => s + Number(d), 0);
const isPal = (n: number) => n >= 10 && String(n) === String(n).split("").reverse().join("");

/** Properties a player might use to single an item out (boolean or categorical). */
const NUM_PROPS: { id: string; f: (n: number) => number | boolean }[] = [
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 25].map((k) => ({ id: `mult${k}`, f: (n: number) => n % k === 0 })),
  { id: "odd", f: (n) => n % 2 === 1 }, { id: "square", f: isSquare }, { id: "cube", f: isCube }, { id: "prime", f: isPrime }, { id: "pal", f: isPal },
  { id: "last", f: (n) => n % 10 }, { id: "digits", f: (n) => String(n).length }, { id: "dsum", f: digitSum },
  { id: "first", f: (n) => Number(String(n)[0]) },
];

/** Index singled out by a property (n-1 share a value, one differs), or -1. */
function singled(vals: (number | boolean)[]): number {
  const n = vals.length;
  for (let i = 0; i < n; i++) {
    const rest = vals.filter((_, j) => j !== i);
    if (rest.every((v) => v === rest[0]) && vals[i] !== rest[0]) return i;
  }
  return -1;
}

export function verifyOddNumbers(q: OddNumQ): boolean {
  if (new Set(q.options).size !== q.options.length) return false;
  let hit = false;
  for (const p of NUM_PROPS) {
    const s = singled(q.options.map(p.f));
    if (s === -1) continue;
    if (s !== q.answer) return false;
    if (p.id === q.spec.rule) hit = true;
  }
  return hit;
}

interface NumRule { id: string; test: (n: number) => boolean; text: string }
const NUM_RULES: Record<Level, NumRule[]> = {
  EASY: [
    { id: "mult2", test: (n) => n % 2 === 0, text: "even" },
    { id: "odd", test: (n) => n % 2 === 1, text: "odd" },
    { id: "mult5", test: (n) => n % 5 === 0, text: "multiples of 5" },
    { id: "mult3", test: (n) => n % 3 === 0, text: "multiples of 3" },
    { id: "mult4", test: (n) => n % 4 === 0, text: "multiples of 4" },
  ],
  NORMAL: [
    { id: "mult3", test: (n) => n % 3 === 0, text: "multiples of 3" },
    { id: "mult4", test: (n) => n % 4 === 0, text: "multiples of 4" },
    { id: "mult6", test: (n) => n % 6 === 0, text: "multiples of 6" },
    { id: "mult7", test: (n) => n % 7 === 0, text: "multiples of 7" },
    { id: "mult9", test: (n) => n % 9 === 0, text: "multiples of 9" },
    { id: "square", test: isSquare, text: "square numbers" },
  ],
  HARD: [
    { id: "prime", test: isPrime, text: "prime numbers" },
    { id: "mult7", test: (n) => n % 7 === 0, text: "multiples of 7" },
    { id: "mult8", test: (n) => n % 8 === 0, text: "multiples of 8" },
    { id: "mult11", test: (n) => n % 11 === 0, text: "multiples of 11" },
    { id: "mult12", test: (n) => n % 12 === 0, text: "multiples of 12" },
    { id: "mult13", test: (n) => n % 13 === 0, text: "multiples of 13" },
    { id: "square", test: isSquare, text: "square numbers" },
    { id: "cube", test: isCube, text: "cube numbers" },
  ],
};

function genOddNumbers(rng: Rng, lv: Level): OddNumQ {
  const n = lv === "EASY" ? 4 : 5;
  const max = lv === "EASY" ? 60 : lv === "NORMAL" ? 120 : 220;
  let rule = pick(rng, NUM_RULES[lv]);
  for (let attempt = 0; attempt < 4000; attempt++) {
    if (attempt % 400 === 399) rule = pick(rng, NUM_RULES[lv]);
    const lo = rule.id === "cube" ? 1 : lv === "EASY" ? 2 : 10;
    const hi = rule.id === "cube" ? 1000 : max;
    const pass: number[] = [], fail: number[] = [];
    for (let v = lo; v <= hi; v++) (rule.test(v) ? pass : fail).push(v);
    if (pass.length < n - 1) continue;
    const good = shuffle(rng, pass.slice()).slice(0, n - 1);
    // the odd one sits near a valid value so it is not trivially out of range
    const anchor = pick(rng, good);
    const near = fail.filter((v) => Math.abs(v - anchor) <= Math.max(6, anchor * 0.25) && !good.includes(v));
    if (!near.length) continue;
    // for prime rules, avoid even numbers (too easy) and multiples of 5
    const bad = pick(rng, rule.id === "prime" ? near.filter((v) => v % 2 && v % 5) : near);
    if (bad === undefined) continue;
    const options = shuffle(rng, [...good, bad]);
    const q: OddNumQ = {
      type: "odd-numbers", options, answer: options.indexOf(bad),
      explanation: rule.id === "mult2" ? `All the others are even — ${bad} is odd` : `All the others are ${rule.text} — ${bad} is not`,
      spec: { rule: rule.id },
    };
    if (verifyOddNumbers(q)) return q;
  }
  throw new Error("odd numbers generation failed");
}

/* ------------------------------------------------------------------ */
/* 3b. Odd one out – shapes                                            */
/* ------------------------------------------------------------------ */

export const POLY_NAMES: Record<number, string> = { 3: "triangle", 4: "square", 5: "pentagon", 6: "hexagon", 7: "heptagon", 8: "octagon" };

const SHAPE_PROPS: { id: string; f: (s: OddShape) => number | boolean }[] = [
  { id: "sides", f: (s) => s.sides }, { id: "parity", f: (s) => s.sides % 2 }, { id: "color", f: (s) => s.color },
  { id: "size", f: (s) => s.size }, { id: "dots", f: (s) => s.dots }, { id: "dotsEq", f: (s) => s.dots === s.sides },
  { id: "mirror", f: (s) => s.mirrored }, { id: "rot", f: (s) => s.rot }, { id: "kind", f: (s) => s.sides === 0 },
  { id: "dotParity", f: (s) => s.dots % 2 },
];

export function verifyOddShapes(q: OddShapeQ): boolean {
  const key = (s: OddShape) => `${s.sides}|${s.color}|${s.size}|${s.dots}|${s.rot}|${s.mirrored}`;
  if (new Set(q.options.map(key)).size !== q.options.length) return false;
  let hit = false;
  for (const p of SHAPE_PROPS) {
    const s = singled(q.options.map(p.f));
    if (s === -1) continue;
    if (s !== q.answer) return false;
    if (p.id === q.spec.rule) hit = true;
  }
  return hit;
}

function genOddShapes(rng: Rng, lv: Level): OddShapeQ {
  const n = lv === "EASY" ? 4 : 5;
  const rules = lv === "EASY" ? ["sides", "sides", "parity"] : lv === "NORMAL" ? ["parity", "dotsEq", "sides"] : ["parity", "dotsEq", "mirror", "mirror"];
  let rule = pick(rng, rules);
  for (let attempt = 0; attempt < 4000; attempt++) {
    if (attempt % 400 === 399) rule = pick(rng, rules);
    const color = () => ri(rng, 0, 4);
    const size = () => (lv === "EASY" ? 2 : pick(rng, [1, 2]));
    const items: OddShape[] = [];
    let odd: OddShape;
    let explanation: string;
    if (rule === "sides") {
      const s = ri(rng, 3, 6);
      for (let i = 0; i < n - 1; i++) items.push({ sides: s, color: color(), size: size(), dots: 0, rot: 0, mirrored: false });
      const o = pick(rng, [3, 4, 5, 6].filter((v) => v !== s));
      odd = { sides: o, color: color(), size: size(), dots: 0, rot: 0, mirrored: false };
      explanation = `All the others are ${POLY_NAMES[s]}s — this one is a ${POLY_NAMES[o]}`;
    } else if (rule === "parity") {
      const maxS = lv === "HARD" ? 8 : 6;
      for (let i = 0; i < n - 1; i++) items.push({ sides: pick(rng, [4, 6, 8].filter((v) => v <= maxS)), color: color(), size: size(), dots: 0, rot: 0, mirrored: false });
      const o = pick(rng, [3, 5, 7].filter((v) => v <= maxS + 1 && (lv === "HARD" || v < 7)));
      odd = { sides: o, color: color(), size: size(), dots: 0, rot: 0, mirrored: false };
      explanation = `All the others have an even number of sides — the ${POLY_NAMES[o]} has ${o}`;
    } else if (rule === "dotsEq") {
      const maxS = lv === "HARD" ? 7 : 6;
      for (let i = 0; i < n - 1; i++) { const s = ri(rng, 3, maxS); items.push({ sides: s, color: color(), size: 2, dots: s, rot: 0, mirrored: false }); }
      const s = ri(rng, 4, maxS);
      const dots = s + (rng() < 0.5 ? -1 : 1);
      odd = { sides: s, color: color(), size: 2, dots, rot: 0, mirrored: false };
      explanation = `Each of the others holds one dot per side — this ${POLY_NAMES[s]} has ${dots} dots`;
    } else {
      for (let i = 0; i < n - 1; i++) items.push({ sides: 0, color: color(), size: 2, dots: 0, rot: ri(rng, 0, 3) * 2, mirrored: false });
      odd = { sides: 0, color: color(), size: 2, dots: 0, rot: ri(rng, 0, 3) * 2, mirrored: true };
      explanation = "The others are the same shape turned around — this one is a mirror image";
    }
    const options = shuffle(rng, [...items, odd]);
    const q: OddShapeQ = { type: "odd-shapes", options, answer: options.indexOf(odd), explanation, spec: { rule } };
    if (verifyOddShapes(q)) return q;
  }
  throw new Error("odd shapes generation failed");
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function generateQuestion(kind: RoundKind, lv: Level, rng: Rng = Math.random): Question {
  if (kind === "sequence") return genSequence(rng, lv);
  if (kind === "matrix") return genMatrix(rng, lv);
  // odd one out: numbers or shapes
  return rng() < 0.5 ? genOddNumbers(rng, lv) : genOddShapes(rng, lv);
}

export function verifyQuestion(q: Question): boolean {
  switch (q.type) {
    case "sequence": return verifySequence(q);
    case "matrix": return verifyMatrix(q);
    case "odd-numbers": return verifyOddNumbers(q);
    case "odd-shapes": return verifyOddShapes(q);
  }
}

/** 12 round kinds: four of each, shuffled so no kind appears three times in a row. */
export function planRun(rng: Rng = Math.random, rounds = 12): RoundKind[] {
  const kinds: RoundKind[] = ["sequence", "matrix", "odd"];
  for (;;) {
    const plan = shuffle(rng, Array.from({ length: rounds }, (_, i) => kinds[i % 3]));
    if (plan.every((k, i) => i < 2 || !(plan[i - 1] === k && plan[i - 2] === k))) return plan;
  }
}

export { fmt as formatNumber };
