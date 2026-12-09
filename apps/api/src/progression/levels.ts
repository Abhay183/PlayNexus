/**
 * Level curve: total XP needed to reach level L is 50·L·(L−1).
 * L2 = 100, L3 = 300, L4 = 600, L5 = 1000, L10 = 4500 …
 */
export const xpForLevel = (level: number) => 50 * level * (level - 1);
export const levelForXp = (xp: number) => Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, xp)) / 50)) / 2));

export function levelProgress(xp: number) {
  const level = levelForXp(xp);
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, xp, levelFloorXp: floor, nextLevelXp: next, progress: (xp - floor) / (next - floor) };
}

/** XP for a completed single-player run. Computed server-side only. */
export function xpForRun(durationSec: number, won: boolean | undefined) {
  const base = 10;
  const time = Math.min(40, Math.floor(durationSec / 30) * 5);
  return base + time + (won ? 15 : 0);
}

/** Cap on XP from game runs per UTC day, to blunt farming. Other rewards are separate. */
export const DAILY_GAME_XP_CAP = 1500;
