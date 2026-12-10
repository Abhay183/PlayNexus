/**
 * Field placements (engine v3, MIRRORED – see types.ts).
 *
 * Presets set by the fielding side (the user picks when bowling; the AI captain picks by match situation).
 * Each preset has a number of fielders outside the 30-yard circle ("out"); fielding restrictions cap that
 * number and the preset is clamped (its deepest fielders come up into the ring – see fieldPositions):
 *
 *  - Formats up to 39 overs: powerplay = the first 30% of the overs (min 1; 20 ov → overs 1–6) → max 2 out,
 *    afterwards max 5 out. (Shorter formats scale the same way: 10 ov → 3 powerplay overs, 5 ov → 2, 2 ov → 1.)
 *  - 40+ overs (ODI-style): P1 = first 20% (50 ov → 1–10) max 2 out, P2 = middle max 4 out,
 *    P3 = last 20% (41–50) max 5 out.
 *
 * Effects (FIELD_EFFECTS, multipliers on the ball model – tested in league-engine-v3.test.ts):
 *  - boundaries: fewer deep fielders → more fours / sixes (per fielder out: fours ×0.95, sixes ×0.97, from 4 out).
 *  - singles: a ring set to save the single (attacking) cuts singles; a deep field (defensive / death) gives them away.
 *  - wickets: catchers in close (attacking slips, spin-trap close catchers vs spin) → more catches; deep fields fewer.
 */
import type { FieldPreset } from "./types";

export const FIELD_PRESETS: readonly FieldPreset[] = ["attacking", "balanced", "defensive", "death", "spin_trap"];

export const FIELD_LABELS: Record<FieldPreset, string> = {
  attacking: "Attacking", balanced: "Balanced", defensive: "Defensive", death: "Death", spin_trap: "Spin trap",
};
export const FIELD_NOTES: Record<FieldPreset, string> = {
  attacking: "Two slips and a gully, ring saving the single – more edges carried, boundaries open.",
  balanced: "Standard ring with four out – a bit of everything.",
  defensive: "Five on the fence – boundaries cut, singles given away.",
  death: "Five deep for the last overs – long-on, long-off, cow corner, deep point, fine leg.",
  spin_trap: "Slip, short leg and silly point for the spinner, three out – catches around the bat.",
};

/** Fielders outside the circle the preset wants (before restrictions). */
export const PRESET_OUT: Record<FieldPreset, number> = { attacking: 2, balanced: 4, defensive: 5, death: 5, spin_trap: 3 };

export interface FieldEffect {
  /** Four probability multiplier. */
  four: number;
  /** Six probability multiplier. */
  six: number;
  /** Single / two probability multiplier. */
  single: number;
  /** Dismissal probability multiplier. */
  out: number;
  /** Share of edges taken behind the wicket (keeper / slips) – multiplier. */
  edgeCatch: number;
}

/** Base effect per preset (spin trap vs pace is less effective than vs spin). */
const BASE: Record<FieldPreset, Omit<FieldEffect, "four" | "six">> = {
  attacking: { single: 0.85, out: 1.1, edgeCatch: 1.25 },
  balanced: { single: 1, out: 1, edgeCatch: 1 },
  defensive: { single: 1.15, out: 0.93, edgeCatch: 0.8 },
  death: { single: 1.12, out: 0.95, edgeCatch: 0.8 },
  spin_trap: { single: 0.95, out: 1.08, edgeCatch: 1.1 },
};

/** Max fielders outside the circle for over `over` (0-based) of an `overs`-over innings. Super overs: 5. */
export function maxOutfielders(over: number, overs: number, superOver = false): number {
  if (superOver) return 5;
  if (overs >= 40) {
    const p1 = Math.max(1, Math.round(overs * 0.2));
    const p3 = Math.max(1, Math.round(overs * 0.2));
    if (over < p1) return 2;
    if (over >= overs - p3) return 5;
    return 4;
  }
  const pp = Math.max(1, Math.round(overs * 0.3));
  return over < pp ? 2 : 5;
}

/** Fielders out for a preset under the restriction for this over. */
export function effectiveOut(preset: FieldPreset, over: number, overs: number, superOver = false): number {
  return Math.min(PRESET_OUT[preset], maxOutfielders(over, overs, superOver));
}

/** Ball-model multipliers for a preset with `out` deep fielders, against spin or pace. */
export function fieldEffect(preset: FieldPreset, out: number, spin: boolean): FieldEffect {
  const b = BASE[preset];
  const deep = out - 4; // 4 out = neutral
  let o = b.out, edge = b.edgeCatch;
  if (preset === "spin_trap" && !spin) { o = 0.98; edge = 1; }
  return { four: Math.pow(0.95, deep), six: Math.pow(0.97, deep), single: b.single, out: o, edgeCatch: edge };
}

/**
 * AI captain's field: deterministic rules by match situation (no randomness, so it's predictable and documented):
 *  - restricted to 2 out (powerplay): attacking with a new-ball pacer / when wickets fell recently, else balanced;
 *  - spinner bowling in the middle overs: spin trap if the batting side is ≥ 3 down or the chase is comfortable for the
 *    bowling side, else balanced;
 *  - death overs (last 20%): death;
 *  - defending a big target late or the batting side scoring > 10 an over: defensive;
 *  - otherwise balanced.
 */
export function aiField(o: { over: number; overs: number; superOver: boolean; spin: boolean; wickets: number; runs: number; legal: number; target: number | null; phase: "powerplay" | "middle" | "death" }): FieldPreset {
  if (o.superOver) return "death";
  const maxOut = maxOutfielders(o.over, o.overs, false);
  const rr = o.legal ? (o.runs * 6) / o.legal : 0;
  if (maxOut <= 2) return !o.spin || o.wickets >= 2 ? "attacking" : "balanced";
  if (o.phase === "death") return "death";
  if (o.target !== null) {
    const ballsLeft = o.overs * 6 - o.legal;
    const rrr = ((o.target - o.runs) * 6) / Math.max(1, ballsLeft);
    if (o.spin && (o.wickets >= 3 || rrr > 9)) return "spin_trap";
    if (rrr < 6.5 && o.wickets < 5) return "defensive";
    return o.wickets >= 5 ? "attacking" : "balanced";
  }
  if (o.spin && o.wickets >= 3) return "spin_trap";
  if (rr > 10) return "defensive";
  return "balanced";
}

export interface FieldSpot {
  name: string;
  /** Position on a unit field: (0, 0) = batter's stumps at the centre, radius 1 = boundary; +x = off side, −y = towards the bowler. */
  x: number;
  y: number;
  deep: boolean;
}

/** Positions (for a right-hander; mirror x for a left-hander) – keeper and bowler are added by the UI. */
export const SPOT_XY: Readonly<Record<string, readonly [number, number]>> = {
  "Slip": [0.12, 0.16], "2nd slip": [0.2, 0.15], "Gully": [0.3, 0.1], "Short leg": [-0.12, 0.02], "Silly point": [0.12, -0.03],
  "Point": [0.42, 0.0], "Cover": [0.38, -0.25], "Extra cover": [0.26, -0.38], "Mid-off": [0.12, -0.45], "Mid-on": [-0.12, -0.45],
  "Midwicket": [-0.38, -0.2], "Square leg": [-0.42, 0.05], "Short fine leg": [-0.25, 0.3], "Short third man": [0.28, 0.3],
  "Third man": [0.55, 0.78], "Deep point": [0.93, 0.08], "Deep cover": [0.8, -0.5], "Long-off": [0.3, -0.92], "Long-on": [-0.3, -0.92],
  "Deep midwicket": [-0.82, -0.45], "Cow corner": [-0.62, -0.75], "Deep square leg": [-0.95, 0.12], "Fine leg": [-0.5, 0.82],
};

/**
 * Nine fielders per preset: `ring` (inside the circle) + `deep`. When a restriction allows fewer deep fielders,
 * the deep ones from the end of the list come up to the same-index `ringFallback` spot.
 */
const LAYOUT: Record<FieldPreset, { ring: string[]; deep: string[]; ringFallback: string[] }> = {
  attacking: { ring: ["Slip", "2nd slip", "Gully", "Point", "Cover", "Mid-off", "Mid-on"], deep: ["Fine leg", "Third man"], ringFallback: ["Short fine leg", "Short third man"] },
  balanced: { ring: ["Slip", "Point", "Cover", "Mid-off", "Midwicket"], deep: ["Fine leg", "Deep square leg", "Long-on", "Third man"], ringFallback: ["Short fine leg", "Square leg", "Mid-on", "Short third man"] },
  defensive: { ring: ["Point", "Cover", "Mid-off", "Mid-on"], deep: ["Deep cover", "Deep midwicket", "Long-on", "Fine leg", "Third man"], ringFallback: ["Extra cover", "Midwicket", "Square leg", "Short fine leg", "Short third man"] },
  death: { ring: ["Point", "Cover", "Mid-off", "Short fine leg"], deep: ["Long-off", "Long-on", "Cow corner", "Deep point", "Fine leg"], ringFallback: ["Extra cover", "Mid-on", "Midwicket", "Short third man", "Square leg"] },
  spin_trap: { ring: ["Slip", "Short leg", "Silly point", "Cover", "Mid-off", "Midwicket"], deep: ["Long-on", "Deep midwicket", "Deep cover"], ringFallback: ["Mid-on", "Square leg", "Extra cover"] },
};

/** The nine fielders' positions for a preset with at most `maxOut` outside the circle. */
export function fieldPositions(preset: FieldPreset, maxOut: number, leftHanded = false): FieldSpot[] {
  const L = LAYOUT[preset];
  const keep = Math.max(0, Math.min(L.deep.length, maxOut));
  const names: [string, boolean][] = [
    ...L.ring.map((n): [string, boolean] => [n, false]),
    ...L.deep.map((n, i): [string, boolean] => (i < keep ? [n, true] : [L.ringFallback[i], false])),
  ];
  return names.map(([name, deep]) => {
    const [x, y] = SPOT_XY[name];
    return { name, x: leftHanded ? -x : x, y, deep };
  });
}
