/**
 * Pure rules for the daily challenges: which games are picked, how hard each target is and how the challenge streak
 * moves. Kept free of Prisma so it can be unit-tested; ProgressionService does the reads and writes.
 */
import { addDays } from "../common/dates";

export type ChallengeTier = "EASY" | "MEDIUM" | "HARD";

/**
 * One challenge per tier each day. `percentile` is taken over the last 30 days of real scores on that game, so the
 * target tracks how people actually play it. `fallback` is a share of a one-minute run at the anti-cheat ceiling,
 * used while a game has too few recorded scores to measure.
 */
export const TIERS: readonly { tier: ChallengeTier; xp: number; percentile: number; fallback: number }[] = [
  { tier: "EASY", xp: 50, percentile: 0.35, fallback: 0.05 },
  { tier: "MEDIUM", xp: 100, percentile: 0.6, fallback: 0.1 },
  { tier: "HARD", xp: 200, percentile: 0.85, fallback: 0.15 },
];
export const TIER_ORDER: Record<ChallengeTier, number> = { EASY: 0, MEDIUM: 1, HARD: 2 };
export const tierInfo = (tier: ChallengeTier) => TIERS.find((t) => t.tier === tier) ?? TIERS[1];

/** Bonus for finishing all of the day's challenges. Granted once per day. */
export const SWEEP_BONUS_XP = 150;
/** Fewest recorded scores before a percentile is trusted over the fallback. */
export const MIN_SAMPLES = 10;

/** mulberry32: small, fast, well-distributed 32-bit PRNG. Same seed → same sequence on every server. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "2026-12-17" → 20261217. */
export const seedForDay = (dayKey: string) => Number(dayKey.replace(/-/g, ""));

export interface PickableGame { id: string; category: string | null }

/**
 * Picks `n` games for the day: a seeded shuffle, skipping yesterday's games and preferring one game per genre.
 * Each rule only applies while there are enough games to honour it, so a small catalogue still gets `n` picks.
 */
export function pickDailyGames<T extends PickableGame>(games: T[], seed: number, n: number, exclude: ReadonlySet<string> = new Set()): T[] {
  const rand = rng(seed);
  const order = [...games].sort((a, b) => (a.id < b.id ? -1 : 1)); // stable input order regardless of query order
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const fresh = order.filter((g) => !exclude.has(g.id));
  const pool = fresh.length >= n ? fresh : order;
  const picked: T[] = [];
  const genres = new Set<string>();
  for (const g of pool) {
    if (picked.length >= n) break;
    if (g.category && genres.has(g.category)) continue;
    picked.push(g);
    if (g.category) genres.add(g.category);
  }
  for (const g of pool) {
    if (picked.length >= n) break;
    if (!picked.includes(g)) picked.push(g);
  }
  return picked;
}

/** Score target for a tier: the tier's percentile of recent scores (sorted ascending), else the fallback. */
export function targetFor(tier: ChallengeTier, sortedScores: number[], maxScorePerSecond: number | null, maxScore: number | null): number {
  const t = tierInfo(tier);
  let target: number;
  if (sortedScores.length >= MIN_SAMPLES) {
    target = sortedScores[Math.min(sortedScores.length - 1, Math.floor(sortedScores.length * t.percentile))];
  } else {
    target = Math.floor(((maxScorePerSecond ?? 10) * 60 * t.fallback) / 10) * 10;
  }
  if (maxScore != null && maxScore > 0) target = Math.min(target, Math.floor(maxScore * 0.9));
  return Math.max(10, Math.round(target));
}

/**
 * Challenge streak after a completion on `today`: unchanged if one already counted today, +1 if the last one was
 * yesterday, otherwise a fresh streak of 1.
 */
export function nextStreak(last: Date | null, today: Date, current: number): { current: number; extended: boolean } {
  if (last && +last === +today) return { current, extended: false };
  if (last && +last === +addDays(today, -1)) return { current: current + 1, extended: true };
  return { current: 1, extended: true };
}

/** The streak as a player should see it right now: it is already broken if neither today nor yesterday counted. */
export function liveStreak(last: Date | null, today: Date, current: number): number {
  if (!last) return 0;
  return +last === +today || +last === +addDays(today, -1) ? current : 0;
}
