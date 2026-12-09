/**
 * Small, allocation-free maths helpers shared by the broadcast cricket scene (pure – no DOM).
 * Vectors are plain mutable tuples so hot loops can reuse scratch objects.
 */
export type V3 = [number, number, number];
export type V2 = [number, number];

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smoothstep 0..1. */
export const smooth = (t: number) => { const k = clamp01(t); return k * k * (3 - 2 * k); };
export const easeOut = (t: number) => { const k = clamp01(t); return 1 - (1 - k) * (1 - k); };
export const easeIn = (t: number) => { const k = clamp01(t); return k * k; };
export const easeInOut = (t: number) => { const k = clamp01(t); return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; };
/** Progress 0..1 of `t` inside [a, b]. */
export const span = (t: number, a: number, b: number) => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)));

/** Shortest signed angle from a to b (radians). */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export const lerpAngle = (a: number, b: number, t: number) => a + angleDelta(a, b) * t;

/** Facing yaw (0 = +y, π/2 = +x) of the direction from (ax, ay) to (bx, by). */
export const yawTo = (ax: number, ay: number, bx: number, by: number) => Math.atan2(bx - ax, by - ay);

export const v3 = (x = 0, y = 0, z = 0): V3 => [x, y, z];
export function set3(o: V3, x: number, y: number, z: number): V3 { o[0] = x; o[1] = y; o[2] = z; return o; }
export function copy3(o: V3, a: V3): V3 { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; }
export function lerp3(o: V3, a: V3, b: V3, t: number): V3 { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; }
export const dist2 = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

/** FNV-1a 32-bit hash of a string (used to derive per-player looks and per-event seeds). */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Tiny seeded PRNG (mulberry32) – deterministic visuals (crowd layout, textures). */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ colour */

/** Parses #rgb / #rrggbb (anything else → mid grey). */
export function parseHex(hex: string): [number, number, number] {
  const h = hex.trim().replace(/^#/, "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = /^[0-9a-fA-F]{6}$/.test(full) ? parseInt(full, 16) : 0x808080;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const hex2 = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");
export const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
/** Mixes two colours (t = 0 → a). */
export function mix(a: string, b: string, t: number): string {
  const p = parseHex(a), q = parseHex(b);
  return toHex(lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t));
}
export const shade = (c: string, k: number) => (k >= 0 ? mix(c, "#ffffff", k) : mix(c, "#000000", -k));
/** Relative luminance 0..1 (sRGB approximation). */
export function luma(c: string): number {
  const [r, g, b] = parseHex(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
export function rgba(c: string, a: number): string {
  const [r, g, b] = parseHex(c);
  return `rgba(${r},${g},${b},${clamp01(a).toFixed(3)})`;
}
