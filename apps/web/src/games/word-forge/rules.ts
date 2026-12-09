import type { Difficulty } from "../types";
import { WORDS, type WordEntry } from "./words";

/** Pure game rules for Word Forge (no DOM), shared by the game and the scratchpad tests. */

export const RUN_WORDS = 10;
export const WIN_SOLVED = 7;
export const POINTS_PER_LETTER = 50;
export const TIME_BONUS_PER_SEC = 5;
export const HINT_COST = 40;
export const MAX_HINTS = 2;
/** Max words from one category in a single run, so a run feels varied. */
const MAX_PER_CATEGORY = 2;

export interface DifficultyConfig {
  minLen: number;
  maxLen: number;
  seconds: number;
  /** Highest commonness tier allowed (1 = everyday words only). */
  maxTier: 1 | 2;
  /** Easy reveals (and locks) the first letter for free. */
  revealFirst: boolean;
}

export const CONFIG: Record<Difficulty, DifficultyConfig> = {
  EASY: { minLen: 4, maxLen: 5, seconds: 45, maxTier: 1, revealFirst: true },
  NORMAL: { minLen: 5, maxLen: 7, seconds: 35, maxTier: 1, revealFirst: false },
  HARD: { minLen: 6, maxLen: 9, seconds: 25, maxTier: 2, revealFirst: false },
};

export type Rng = () => number;

export function wordPool(d: Difficulty): WordEntry[] {
  const c = CONFIG[d];
  return WORDS.filter((w) => w.word.length >= c.minLen && w.word.length <= c.maxLen && w.tier <= c.maxTier);
}

function shuffleInPlace<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pick the words for one run: distinct, at most MAX_PER_CATEGORY per category, avoiding
 * `recent` words where possible, ordered from shortest to longest so a run ramps up.
 */
export function pickRun(d: Difficulty, rng: Rng, recent: ReadonlySet<string> = new Set()): WordEntry[] {
  const pool = shuffleInPlace(wordPool(d).slice(), rng);
  const fresh = pool.filter((w) => !recent.has(w.word));
  const ordered = fresh.length >= RUN_WORDS * 2 ? fresh.concat(pool.filter((w) => recent.has(w.word))) : pool;
  const picked: WordEntry[] = [];
  const perCat = new Map<string, number>();
  for (const w of ordered) {
    if (picked.length >= RUN_WORDS) break;
    if (picked.some((p) => p.word === w.word)) continue;
    const n = perCat.get(w.category) ?? 0;
    if (n >= MAX_PER_CATEGORY) continue;
    perCat.set(w.category, n + 1);
    picked.push(w);
  }
  // Stable sort by length keeps the random order within each length.
  return picked.map((w, i) => ({ w, i })).sort((a, b) => a.w.word.length - b.w.word.length || a.i - b.i).map((x) => x.w);
}

export const signature = (w: string) => [...w].sort().join("");
const BY_SIGNATURE = new Map<string, string[]>();
for (const { word } of WORDS) {
  const s = signature(word);
  const list = BY_SIGNATURE.get(s);
  if (list) list.push(word);
  else BY_SIGNATURE.set(s, [word]);
}

/** The target word, or any other list word made of exactly the same letters, is accepted. */
export function isAccepted(target: string, attempt: string): boolean {
  if (attempt === target) return true;
  if (signature(attempt) !== signature(target)) return false;
  return BY_SIGNATURE.get(signature(target))?.includes(attempt) ?? false;
}

/** Points for a solved word. Skipped / timed-out words score 0 (not routed through here). */
export function scoreWord(length: number, secondsLeft: number, hints: number): number {
  return Math.max(0, POINTS_PER_LETTER * length + Math.max(0, Math.floor(secondsLeft)) * TIME_BONUS_PER_SEC - HINT_COST * hints);
}

/** Highest possible score for one word on a difficulty (longest word, full clock, no hints). */
export function maxWordScore(d: Difficulty): number {
  const c = CONFIG[d];
  return POINTS_PER_LETTER * c.maxLen + c.seconds * TIME_BONUS_PER_SEC;
}

// Letter runs a random shuffle must never show on screen. Stored reversed so the source stays clean.
const BLOCKED = ["ssa", "xes", "kcuf", "kuf", "tihs", "tnuc", "kcoc", "kcid", "ssip", "tit", "tuls", "erohw", "gaf", "ggin", "epar", "nrop", "muc", "izan", "kkk", "ttub", "traf"]
  .map((s) => [...s].reverse().join("").toUpperCase());
export const hasBlocked = (s: string) => BLOCKED.some((b) => s.includes(b));

/**
 * Scramble the letters that go into the tile pool. `prefix` is the part of the word already
 * locked in place (Easy's free first letter). The result never spells an accepted answer, never
 * shows a blocked letter run, and keeps few letters in their original positions.
 */
export function scramble(word: string, prefix: number, rng: Rng): string[] {
  const letters = [...word.slice(prefix)];
  if (new Set(letters).size <= 1) return letters;
  const maxInPlace = Math.floor(word.length / 3);
  let best: string[] = letters.slice();
  let bestCost = Infinity;
  for (let attempt = 0; attempt < 120; attempt++) {
    const s = shuffleInPlace(letters.slice(), rng);
    const full = word.slice(0, prefix) + s.join("");
    const inPlace = s.filter((ch, i) => ch === word[prefix + i]).length;
    let cost = Math.max(0, inPlace - maxInPlace);
    if (isAccepted(word, full)) cost += 100;
    if (hasBlocked(s.join(""))) cost += 50;
    if (cost < bestCost) { best = s; bestCost = cost; }
    if (cost === 0) break;
  }
  return best;
}
