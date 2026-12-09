/**
 * Deterministic PRNG for the NPL engine (MIRRORED – see types.ts).
 * Every random draw comes from a stream keyed by (seed, matchId, innings, ballIndex, purpose),
 * so a match replays exactly from its seed + the user's inputs, on any machine.
 */

/** cyrb128 string hash → four 32-bit words. */
function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export interface Rng {
  /** Uniform [0, 1). */
  next(): number;
  /** Integer in [0, n). */
  int(n: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** Weighted pick; weights need not sum to 1 (non-positive weights are skipped). */
  weighted<T>(items: readonly (readonly [T, number])[]): T;
  /** Approximately standard normal (sum of uniforms). */
  normal(): number;
}

/** sfc32 generator seeded from a string key. */
export function rngFromKey(key: string): Rng {
  let [a, b, c, d] = cyrb128(key);
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next(); // warm up
  const rng: Rng = {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)],
    weighted: (items) => {
      let total = 0;
      for (const [, w] of items) if (w > 0) total += w;
      let r = next() * total;
      for (const [v, w] of items) {
        if (w <= 0) continue;
        r -= w;
        if (r < 0) return v;
      }
      for (let i = items.length - 1; i >= 0; i--) if (items[i][1] > 0) return items[i][0];
      return items[items.length - 1][0];
    },
    normal: () => (next() + next() + next() + next() + next() + next() - 3) / 0.7071,
  };
  return rng;
}

/** The canonical stream for one purpose at one point of a match. */
export function matchRng(seed: string, matchId: string, innings: number, ballIndex: number, purpose: string): Rng {
  return rngFromKey(`${seed}|${matchId}|${innings}|${ballIndex}|${purpose}`);
}

/** Random seed for local (guest) matches – not cryptographic, only needs to vary. */
export function randomSeed(): string {
  let s = "";
  for (let i = 0; i < 4; i++) s += Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
  return s;
}
