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
 *
 * Custom fields ("custom" + nine named spots, set by the user): validated by `validateCustomField` (nine different
 * known spots, at most two behind square on the leg side, at most five outside the circle); their effect is worked
 * out from what is on the field (`customEffect`) and stays inside the range of the presets.
 */
import type { FieldPreset } from "./types";

/** Named presets in UI order ("custom" is not one – it carries its own spots). */
/** A named preset (every field setting except "custom"). */
export type NamedFieldPreset = Exclude<FieldPreset, "custom">;

export const FIELD_PRESETS: readonly NamedFieldPreset[] = ["attacking", "balanced", "defensive", "death", "spin_trap", "off_side", "leg_side", "saving_one"];

export const FIELD_LABELS: Record<FieldPreset, string> = {
  attacking: "Attacking", balanced: "Balanced", defensive: "Defensive", death: "Death", spin_trap: "Spin trap",
  off_side: "Off-side 7–2", leg_side: "Leg-side", saving_one: "Saving one", custom: "Custom",
};
export const FIELD_NOTES: Record<FieldPreset, string> = {
  attacking: "Two slips and a gully, ring saving the single – more edges carried, boundaries open.",
  balanced: "Standard ring with four out – a bit of everything.",
  defensive: "Five on the fence – boundaries cut, singles given away.",
  death: "Five deep for the last overs – long-on, long-off, cow corner, deep point, fine leg.",
  spin_trap: "Slip, short leg and silly point for the spinner, three out – catches around the bat.",
  off_side: "Seven on the off side for a line outside off stump – slip, a packed cover ring, deep cover and third man.",
  leg_side: "Leg-side plan for short or straight bowling – square leg in, deep square leg, deep midwicket and fine leg.",
  saving_one: "Everyone in the ring to stop the single – only fine leg and third man back, no slip.",
  custom: "Your own field – nine fielders placed by hand.",
};

/** Fielders outside the circle the preset wants (before restrictions). */
export const PRESET_OUT: Record<NamedFieldPreset, number> = {
  attacking: 2, balanced: 4, defensive: 5, death: 5, spin_trap: 3, off_side: 3, leg_side: 3, saving_one: 2,
};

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
const BASE: Record<NamedFieldPreset, Omit<FieldEffect, "four" | "six">> = {
  attacking: { single: 0.85, out: 1.1, edgeCatch: 1.25 },
  balanced: { single: 1, out: 1, edgeCatch: 1 },
  defensive: { single: 1.15, out: 0.93, edgeCatch: 0.8 },
  death: { single: 1.12, out: 0.95, edgeCatch: 0.8 },
  spin_trap: { single: 0.95, out: 1.08, edgeCatch: 1.1 },
  off_side: { single: 0.95, out: 1.03, edgeCatch: 1.05 },
  leg_side: { single: 1, out: 1.02, edgeCatch: 1 },
  saving_one: { single: 0.82, out: 1.01, edgeCatch: 0.85 },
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

/** Fielders a field wants outside the circle (custom: its deep spots; a custom field without spots = balanced). */
export function fieldOut(preset: FieldPreset, spots?: readonly string[] | null): number {
  if (preset === "custom") return spots && spots.length === 9 ? spots.filter(isDeepSpot).length : PRESET_OUT.balanced;
  return PRESET_OUT[preset];
}

/** Fielders out for a field under the restriction for this over. */
export function effectiveOut(preset: FieldPreset, over: number, overs: number, superOver = false, spots?: readonly string[] | null): number {
  return Math.min(fieldOut(preset, spots), maxOutfielders(over, overs, superOver));
}

/** Ball-model multipliers for a field with `out` deep fielders (after the clamp), against spin or pace. */
export function fieldEffect(preset: FieldPreset, out: number, spin: boolean, spots?: readonly string[] | null): FieldEffect {
  if (preset === "custom") {
    if (spots && spots.length === 9) return customEffect(spots, out, spin);
    preset = "balanced";
  }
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
  "Leg slip": [-0.12, 0.16], "Short midwicket": [-0.2, -0.22], "Backward square leg": [-0.78, 0.5], "Deep extra cover": [0.55, -0.8],
};

/**
 * Nine fielders per preset: `ring` (inside the circle) + `deep`. When a restriction allows fewer deep fielders,
 * the deep ones from the end of the list come up to the same-index `ringFallback` spot.
 */
const LAYOUT: Record<NamedFieldPreset, { ring: string[]; deep: string[]; ringFallback: string[] }> = {
  attacking: { ring: ["Slip", "2nd slip", "Gully", "Point", "Cover", "Mid-off", "Mid-on"], deep: ["Fine leg", "Third man"], ringFallback: ["Short fine leg", "Short third man"] },
  balanced: { ring: ["Slip", "Point", "Cover", "Mid-off", "Midwicket"], deep: ["Fine leg", "Deep square leg", "Long-on", "Third man"], ringFallback: ["Short fine leg", "Square leg", "Mid-on", "Short third man"] },
  defensive: { ring: ["Point", "Cover", "Mid-off", "Mid-on"], deep: ["Deep cover", "Deep midwicket", "Long-on", "Fine leg", "Third man"], ringFallback: ["Extra cover", "Midwicket", "Square leg", "Short fine leg", "Short third man"] },
  death: { ring: ["Point", "Cover", "Mid-off", "Short fine leg"], deep: ["Long-off", "Long-on", "Cow corner", "Deep point", "Fine leg"], ringFallback: ["Extra cover", "Mid-on", "Midwicket", "Short third man", "Square leg"] },
  spin_trap: { ring: ["Slip", "Short leg", "Silly point", "Cover", "Mid-off", "Midwicket"], deep: ["Long-on", "Deep midwicket", "Deep cover"], ringFallback: ["Mid-on", "Square leg", "Extra cover"] },
  off_side: { ring: ["Slip", "Point", "Cover", "Extra cover", "Mid-off", "Mid-on"], deep: ["Deep cover", "Third man", "Deep midwicket"], ringFallback: ["Gully", "Short third man", "Midwicket"] },
  leg_side: { ring: ["Slip", "Point", "Cover", "Mid-off", "Mid-on", "Square leg"], deep: ["Deep square leg", "Fine leg", "Deep midwicket"], ringFallback: ["Short leg", "Short fine leg", "Midwicket"] },
  saving_one: { ring: ["Point", "Cover", "Extra cover", "Mid-off", "Mid-on", "Midwicket", "Square leg"], deep: ["Fine leg", "Third man"], ringFallback: ["Short fine leg", "Short third man"] },
};

/* ------------------------------ custom fields ------------------------------ */

/** Every spot a custom field can use, in diagram order (close catchers, ring, deep). */
export const CUSTOM_SPOTS: readonly string[] = Object.keys(SPOT_XY);

/** Close catchers behind the bat / around the bat (used by placements and custom effects). */
export const CLOSE_SPOTS: ReadonlySet<string> = new Set(["Slip", "2nd slip", "Gully", "Leg slip", "Short leg", "Silly point"]);
const BEHIND_CATCHERS = new Set(["Slip", "2nd slip", "Gully", "Leg slip"]);
const BAT_PAD = new Set(["Short leg", "Silly point"]);

/** Outside the 30-yard circle (radius > 0.6 on the unit field). */
export function isDeepSpot(name: string): boolean {
  const p = SPOT_XY[name];
  return !!p && Math.hypot(p[0], p[1]) > 0.6;
}

/** Behind square on the leg side (right-hander coordinates): the Laws allow at most two fielders there. */
export function isBehindSquareLeg(name: string): boolean {
  const p = SPOT_XY[name];
  return !!p && p[0] < 0 && p[1] > 0.12;
}

/** Ring spot a deep fielder comes up to when the restriction allows fewer outside the circle. */
const BRING_UP: Readonly<Record<string, string>> = {
  "Third man": "Short third man", "Deep point": "Point", "Deep cover": "Cover", "Deep extra cover": "Extra cover", "Long-off": "Mid-off",
  "Long-on": "Mid-on", "Deep midwicket": "Midwicket", "Cow corner": "Short midwicket", "Deep square leg": "Square leg",
  "Backward square leg": "Square leg", "Fine leg": "Short fine leg",
};

export const MAX_DEEP = 5;
export const MAX_BEHIND_SQUARE_LEG = 2;

/**
 * Checks a custom field: exactly nine different known spots, at most two behind square on the leg side and at most
 * five outside the circle. Returns the spots (copied) or an error message for the player.
 */
export function validateCustomField(spots: unknown): { ok: true; spots: string[] } | { ok: false; error: string } {
  if (!Array.isArray(spots) || spots.length !== 9) return { ok: false, error: "Place all nine fielders." };
  if (!spots.every((s): s is string => typeof s === "string" && Object.prototype.hasOwnProperty.call(SPOT_XY, s))) return { ok: false, error: "Unknown fielding position." };
  if (new Set(spots).size !== 9) return { ok: false, error: "Two fielders can't stand in the same spot." };
  if (spots.filter(isBehindSquareLeg).length > MAX_BEHIND_SQUARE_LEG) return { ok: false, error: "Only two fielders are allowed behind square on the leg side." };
  if (spots.filter(isDeepSpot).length > MAX_DEEP) return { ok: false, error: "No more than five fielders outside the circle." };
  return { ok: true, spots: [...spots] };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Effect of a custom field, from what is on it (calibrated so the presets' own spots land near their BASE values):
 * catchers behind the bat raise edge catches and wickets, bat-pad catchers add wickets against spin, deep fielders cut
 * boundaries (same curve as the presets) and give singles away, a full ring saves the single. Bounded to the presets' range.
 */
export function customEffect(spots: readonly string[], out: number, spin: boolean): FieldEffect {
  const placed = fieldPositions("custom", out, false, spots);
  const behind = placed.filter((s) => BEHIND_CATCHERS.has(s.name)).length;
  const batPad = placed.filter((s) => BAT_PAD.has(s.name)).length;
  const deep = out - 4;
  const edgeCatch = behind === 0 ? 0.8 : behind === 1 ? 1 : behind === 2 ? 1.12 : 1.25;
  const o = clamp(1 + 0.035 * (behind - 1) + (spin ? 0.04 : 0.005) * batPad - 0.015 * deep, 0.92, 1.12);
  const ring = placed.filter((s) => !s.deep && !CLOSE_SPOTS.has(s.name)).length;
  const single = clamp(1 + (deep > 0 ? 0.11 : 0.075) * deep - (ring >= 7 ? 0.03 : 0), 0.82, 1.15);
  return { four: Math.pow(0.95, deep), six: Math.pow(0.97, deep), single, out: o, edgeCatch };
}

/**
 * The nine fielders' positions for a field with at most `maxOut` outside the circle. Custom fields pass their spots;
 * when they have more deep fielders than allowed, the last deep ones in the list come up to the ring.
 */
export function fieldPositions(preset: FieldPreset, maxOut: number, leftHanded = false, spots?: readonly string[] | null): FieldSpot[] {
  if (preset === "custom") {
    if (spots && spots.length === 9) return customPositions(spots, maxOut, leftHanded);
    preset = "balanced";
  }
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

function customPositions(spots: readonly string[], maxOut: number, leftHanded: boolean): FieldSpot[] {
  const deepIdx = spots.map((n, i) => (isDeepSpot(n) ? i : -1)).filter((i) => i >= 0);
  const comeUp = new Set(deepIdx.slice(Math.max(0, maxOut)));
  return spots.map((name, i) => {
    const [x0, y0] = SPOT_XY[name];
    if (!comeUp.has(i)) return { name, x: leftHanded ? -x0 : x0, y: y0, deep: isDeepSpot(name) };
    // Brought up: same line, just inside the circle (named after the ring spot on that line).
    const r = Math.hypot(x0, y0), k = 0.5 / r;
    const ring = BRING_UP[name] ?? name;
    return { name: ring, x: (leftHanded ? -x0 : x0) * k, y: y0 * k, deep: false };
  });
}
