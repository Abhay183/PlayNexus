import type { Difficulty } from "../types";
import type { Question, Tier, Topic } from "./questions";

/** Pure rules for Mind Quest: question selection and scoring (no DOM, unit-testable). */

export const RUN_LENGTH = 15;
export const WIN_CORRECT = 10;
export const BASE_POINTS: Record<Tier, number> = { 1: 100, 2: 150, 3: 200 };
export const MAX_TIME_BONUS = 100;
export const EXTRA_TIME_SEC = 10;

export interface DifficultySpec {
  /** Seconds per question. */
  time: number;
  /** How many questions of tier 1, 2 and 3 a run contains (sums to RUN_LENGTH). */
  tiers: readonly [number, number, number];
}

export const DIFFICULTY: Record<Difficulty, DifficultySpec> = {
  EASY: { time: 20, tiers: [11, 4, 0] },
  NORMAL: { time: 15, tiers: [5, 6, 4] },
  HARD: { time: 10, tiers: [2, 6, 7] },
};

/** Streak multiplier, where `streak` counts consecutive correct answers including this one. */
export function multiplierFor(streak: number): number {
  if (streak >= 8) return 2;
  if (streak >= 5) return 1.5;
  if (streak >= 3) return 1.2;
  return 1;
}

export interface Award { base: number; bonus: number; mult: number; points: number }

/** Points for a correct answer. Time bonus is proportional to the time left, capped at the base limit. */
export function scoreCorrect(tier: Tier, timeLeft: number, limit: number, streak: number): Award {
  const base = BASE_POINTS[tier];
  const frac = Math.max(0, Math.min(1, timeLeft / limit));
  const bonus = Math.round(MAX_TIME_BONUS * frac);
  const mult = multiplierFor(streak);
  return { base, bonus, mult, points: Math.round((base + bonus) * mult) };
}

/** Theoretical maximum run score: every answer tier 3, full time bonus, perfect streak. */
export function theoreticalMaxScore(): number {
  let total = 0;
  for (let s = 1; s <= RUN_LENGTH; s++) total += Math.round((BASE_POINTS[3] + MAX_TIME_BONUS) * multiplierFor(s));
  return total;
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Pick a run: the tier mix for the difficulty, ordered easy -> hard, spreading topics evenly,
 * never repeating a question and avoiding the same topic twice in a row.
 * `recent` holds questions shown in earlier runs; they are only reused once fresh ones run out.
 */
export function pickRun(bank: readonly Question[], difficulty: Difficulty, recent: ReadonlySet<Question> = new Set(), rng: () => number = Math.random): Question[] {
  const spec = DIFFICULTY[difficulty];
  const slots: Tier[] = [];
  spec.tiers.forEach((n, i) => { for (let k = 0; k < n; k++) slots.push((i + 1) as Tier); });

  const used = new Set<Question>();
  const topicUse = new Map<Topic, number>();
  const run: Question[] = [];
  for (const tier of slots) {
    const prevTopic = run.length ? run[run.length - 1].topic : null;
    const ofTier = bank.filter((q) => q.tier === tier && !used.has(q));
    const fresh = ofTier.filter((q) => !recent.has(q));
    let pool = fresh.length ? fresh : ofTier;
    const notSame = pool.filter((q) => q.topic !== prevTopic);
    if (notSame.length) pool = notSame;
    const minUse = Math.min(...pool.map((q) => topicUse.get(q.topic) ?? 0));
    const best = pool.filter((q) => (topicUse.get(q.topic) ?? 0) === minUse);
    const q = best[Math.floor(rng() * best.length)];
    used.add(q);
    topicUse.set(q.topic, (topicUse.get(q.topic) ?? 0) + 1);
    run.push(q);
  }
  return run;
}
