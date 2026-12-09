/**
 * Wicket Hunter – pure game rules: delivery geometry, the CPU batter's decision
 * model and scoring. No DOM / canvas here so it can be reasoned about (and
 * simulated) in isolation.
 *
 * World units are metres. x is lateral (negative = off side for the right-handed
 * batter, which is screen-left from behind the bowler), y is height, z runs down
 * the pitch from the bowler's popping crease (z = 0) to the batter's stumps.
 */
import type { Difficulty } from "../types";

export const STUMPS_Z = 20.12;
export const BAT_Z = 18.7; // where bat meets ball
export const PAD_Z = 18.95;
export const KEEPER_Z = 22.6;
export const RELEASE = { x: -0.2, y: 2.2, z: 2.5 };
export const STUMP_H = 0.71;
export const STUMP_HALF = 0.115;
export const BALL_R = 0.036;
export const GRAV = 0.012; // per-metre² drop after the bounce (visual scale)

export const TOTAL_BALLS = 18;
export const TOTAL_WICKETS = 3;
export const MARKER_X = 1.1;
export const MARKER_L_MIN = 0;
export const MARKER_L_MAX = 12;

/* ---------------- scoring ---------------- */
export const PTS_WICKET = 150;
export const PTS_DOT = 20;
export const WIN_BASE = 400;
export const PTS_MARGIN_RUN = 10; // per run left unused in the target
export const MARGIN_CAP = 40;
export const PTS_BALL_LEFT = 20; // per legal ball left when the batting side is bowled out
/**
 * Max: 3 wickets (450) + dots and balls-left share the 18 legal balls (≤ 18 × 20 = 360)
 * + win base 400 + margin min(target − 1, 40) × 10 (≤ 400) = 1610.
 */
export const MAX_SCORE = TOTAL_WICKETS * PTS_WICKET + TOTAL_BALLS * PTS_DOT + WIN_BASE + MARGIN_CAP * PTS_MARGIN_RUN;

export function winBonus(target: number, runs: number, legalBalls: number): number {
  const margin = Math.min(MARGIN_CAP, Math.max(0, target - 1 - runs));
  return WIN_BASE + margin * PTS_MARGIN_RUN + Math.max(0, TOTAL_BALLS - legalBalls) * PTS_BALL_LEFT;
}

/* ---------------- difficulty ---------------- */
export interface Cfg {
  target: number;
  /** seconds for the release needle to cross the meter */
  sweep: number;
  /** half-width of the PERFECT zone (fraction of the meter) */
  perfect: number;
  /** 0..1: how well the batter reads the ball (leaves, repetition, settling in) */
  smart: number;
  wicketMult: number;
  looseMult: number;
  showPath: boolean;
}

export const CFG: Record<Difficulty, Cfg> = {
  EASY: { target: 30, sweep: 1.55, perfect: 0.075, smart: 0, wicketMult: 1.3, looseMult: 0.85, showPath: true },
  NORMAL: { target: 25, sweep: 1.2, perfect: 0.055, smart: 0.5, wicketMult: 1.0, looseMult: 1.0, showPath: true },
  HARD: { target: 21, sweep: 0.95, perfect: 0.04, smart: 1, wicketMult: 0.78, looseMult: 1.15, showPath: false },
};

/* ---------------- deliveries ---------------- */
export type DType = "pace" | "swing" | "spin" | "yorker" | "bouncer";
export const TYPES: DType[] = ["pace", "swing", "spin", "yorker", "bouncer"];

export interface TypeInfo {
  label: string;
  /** in-game horizontal speed (m/s of slowed-down replay time) */
  v: number;
  kmh: [number, number];
  /** bounce restitution */
  e: number;
  /** release error multiplier */
  scatter: number;
  blurb: string;
  color: string;
  /** suggested marker length (m from the stumps) when the type is picked */
  suggestL: number;
}

export const TYPE_INFO: Record<DType, TypeInfo> = {
  pace: { label: "PACE", v: 17, kmh: [136, 145], e: 0.6, scatter: 1, blurb: "Hits the deck hard. Straight, honest seam.", color: "#FF6B4A", suggestL: 5.5 },
  swing: { label: "SWING", v: 15.5, kmh: [126, 135], e: 0.58, scatter: 1.1, blurb: "Bends late in the air. Aim inside the line.", color: "#FFB547", suggestL: 4.5 },
  spin: { label: "SPIN", v: 11.5, kmh: [80, 90], e: 0.6, scatter: 0.8, blurb: "Slow, loopy, grips and turns off the pitch.", color: "#22C98A", suggestL: 5 },
  yorker: { label: "YORKER", v: 17, kmh: [138, 146], e: 0.56, scatter: 1.15, blurb: "Full at the toes. Miss it and it's a full toss.", color: "#00D4FF", suggestL: 1 },
  bouncer: { label: "BOUNCER", v: 18, kmh: [140, 149], e: 0.85, scatter: 1, blurb: "Dug in short at the body. Risky but hostile.", color: "#C77DFF", suggestL: 10 },
};

export interface Path {
  type: DType;
  dir: 1 | -1;
  px: number;
  pz: number;
  L: number;
  D: number;
  a: number;
  sw: number;
  slopePost: number;
  e: number;
  vyz: number;
  v: number;
}

/** Build the ball path from where it pitches. dir: swing +1 = in (to leg), spin +1 = off-spin (to leg). */
export function makePath(type: DType, dir: 1 | -1, px: number, L: number, seam: number): Path {
  const info = TYPE_INFO[type];
  const pz = STUMPS_Z - L;
  const D = pz - RELEASE.z;
  const a = Math.max(0, Math.min(1, (pz - 8) / 12));
  const sw = type === "swing" ? 0.3 * dir : 0;
  let slopePost = (px - RELEASE.x) / D;
  if (type === "swing") slopePost = ((px - RELEASE.x) + 2 * sw) / D;
  if (type === "spin") slopePost += 0.05 * dir;
  slopePost += seam;
  const vyz = (RELEASE.y * (1 + a)) / D;
  return { type, dir, px, pz, L, D, a, sw, slopePost, e: info.e, vyz, v: info.v };
}

export function ballAt(p: Path, z: number): { x: number; y: number } {
  if (z <= p.pz) {
    const u = (z - RELEASE.z) / p.D;
    return {
      x: RELEASE.x + (p.px - RELEASE.x) * u + p.sw * (u * u * u - u),
      y: Math.max(0, RELEASE.y * (1 - u) * (1 + p.a * u)),
    };
  }
  const dz = z - p.pz;
  return { x: p.px + p.slopePost * dz, y: Math.max(0, p.e * p.vyz * dz - GRAV * dz * dz) };
}

/* ---------------- batter model ---------------- */
export type LenClass = "fulltoss" | "yorker" | "full" | "good" | "back" | "short";
export type LineClass = "stumps" | "channel" | "wideOff" | "leg" | "wideLeg";

export function lengthClass(L: number): LenClass {
  if (L < 0.35) return "fulltoss";
  if (L < 1.8) return "yorker";
  if (L < 3.8) return "full";
  if (L < 7) return "good";
  if (L < 9) return "back";
  return "short";
}

export function lineClass(x: number): LineClass {
  if (Math.abs(x) < 0.15) return "stumps";
  if (x < 0) return x > -0.55 ? "channel" : "wideOff";
  return x < 0.55 ? "leg" : "wideLeg";
}

export type Shot = "leave" | "defend" | "beaten" | "duck" | "drive" | "cut" | "pull" | "glance" | "loft" | "edge" | "block";
export type Dismissal = "bowled" | "lbw" | "caughtBehind" | "caught";

export interface Outcome {
  kind: "wide" | "dot" | "runs" | "out";
  runs: number;
  shot: Shot;
  dismissal?: Dismissal;
  /** fielder index (visible fielders) or -1 for one behind the camera */
  fielder?: number;
  fielderName?: string;
  /** world-space hit direction (x, z) for runs / catches in front */
  dir?: { x: number; z: number };
  headline: string;
  sub: string;
  /** model numbers, handy for tuning */
  pW: number;
  loose: number;
}

export interface Facts {
  L: number;
  len: LenClass;
  line: LineClass;
  xB: number;
  hB: number;
  xS: number;
  hS: number;
  onStumps: boolean;
  pitchedOutsideLeg: boolean;
  wide: boolean;
}

export function facts(p: Path): Facts {
  const b = ballAt(p, BAT_Z);
  const st = ballAt(p, STUMPS_Z);
  const onStumps = Math.abs(st.x) < STUMP_HALF + BALL_R && st.y < STUMP_H + BALL_R;
  return {
    L: p.L,
    len: lengthClass(p.L),
    line: lineClass(b.x),
    xB: b.x,
    hB: b.y,
    xS: st.x,
    hS: st.y,
    onStumps,
    pitchedOutsideLeg: p.px > STUMP_HALF + BALL_R,
    wide: Math.abs(b.x) > 0.95 || b.y > 2.05,
  };
}

export interface BatContext {
  cfg: Cfg;
  history: DType[]; // previous legal deliveries' types, most recent last
  ballsFaced: number; // by the current batter
  need: number;
  ballsLeft: number;
  perfect: boolean;
}

const LEN_WKT: Record<LenClass, number> = { fulltoss: 0.015, yorker: 0.085, full: 0.035, good: 0.065, back: 0.035, short: 0.028 };
const LINE_WKT: Record<LineClass, number> = { stumps: 1.35, channel: 1.1, wideOff: 0.35, leg: 0.35, wideLeg: 0.08 };
const LEN_LOOSE: Record<LenClass, number> = { fulltoss: 0.95, yorker: 0.1, full: 0.55, good: 0.18, back: 0.4, short: 0.65 };
const LINE_LOOSE: Record<LineClass, number> = { stumps: 0, channel: 0.05, wideOff: 0.2, leg: 0.3, wideLeg: 0.25 };

/** Visible fielders (world positions) – index used by Outcome.fielder. */
export const FIELDERS: { name: string; x: number; z: number; keeper?: boolean }[] = [
  { name: "the keeper", x: -0.15, z: KEEPER_Z, keeper: true },
  { name: "first slip", x: -1.25, z: 23.6 },
  { name: "second slip", x: -2.1, z: 23.4 },
  { name: "gully", x: -4.6, z: 22.2 },
  { name: "point", x: -7.2, z: 19.6 },
  { name: "square leg", x: 7.2, z: 19.2 },
  { name: "fine leg", x: 9.5, z: 36 },
  { name: "third man", x: -10.5, z: 38 },
  { name: "deep square", x: 10, z: 30 },
];

function weightedPick<T>(items: [T, number][], r: number): T {
  const tot = items.reduce((s, [, w]) => s + w, 0);
  let acc = r * tot;
  for (const [it, w] of items) {
    acc -= w;
    if (acc <= 0) return it;
  }
  return items[items.length - 1][0];
}

/** Decide what the CPU batter does with the delivery. rnd: injectable RNG. */
export function decide(p: Path, f: Facts, c: BatContext, rnd: () => number = Math.random): Outcome {
  const smart = c.cfg.smart;
  const t = p.type;
  if (f.wide) {
    return { kind: "wide", runs: 1, shot: f.hB > 2.05 ? "duck" : "leave", headline: "WIDE", sub: f.hB > 2.05 ? "Over the head – extra run" : "Too wide – extra run", pW: 0, loose: 0 };
  }
  // Pressure: a steep required rate forces the batter to take risks.
  const rr = c.ballsLeft > 0 ? c.need / c.ballsLeft : 6;
  const agg = Math.max(0.85, Math.min(1.6, 1 + (rr - 1.6) * 0.3));

  const last = c.history[c.history.length - 1];
  const prev2 = c.history.slice(-2);
  const repeated = prev2.length === 2 && prev2.every((h) => h === t);

  // ---- wicket chance ----
  let w = LEN_WKT[f.len] * LINE_WKT[f.line];
  if (f.onStumps && f.line !== "stumps") w *= 1.2;
  if (t === "swing" && (f.len === "full" || f.len === "good")) w *= 1.3;
  if (t === "spin") w *= f.len === "good" || f.len === "back" ? 1.25 : f.len === "full" ? 1.1 : 0.9;
  if (t === "pace" && f.len === "good") w *= 1.1;
  if (t === "yorker") w *= f.len === "yorker" ? 1.45 : f.len === "fulltoss" ? 0.6 : 0.9;
  if (t === "bouncer") w *= f.len === "short" || f.len === "back" ? 1.6 : 0.8;
  if (last && last !== t) w *= 1.2;
  if (repeated) w *= 0.8 - 0.15 * smart;
  if (c.perfect) w *= 1.15;
  if (c.ballsFaced < 2) w *= 1.3 - 0.15 * smart;
  w *= c.cfg.wicketMult * (0.6 + 0.4 * agg);
  const pW = Math.min(0.55, w);

  // ---- looseness (how hittable) ----
  let lenLoose = LEN_LOOSE[f.len];
  if (f.len === "yorker" && !f.onStumps) lenLoose = 0.25;
  if (f.len === "short" && t === "bouncer" && f.hB > 1.25 && f.hB < 1.9) lenLoose = 0.45;
  let loose = lenLoose + LINE_LOOSE[f.line];
  if (t === "spin" && f.len !== "good") loose += 0.08;
  if (repeated) loose += 0.12 + 0.1 * smart;
  loose = Math.max(0, Math.min(1, loose * c.cfg.looseMult * agg));

  const out = (d: Dismissal, shot: Shot, fielder: number | undefined, headline: string, sub: string, dir?: { x: number; z: number }): Outcome => ({
    kind: "out", runs: 0, shot, dismissal: d, fielder, fielderName: fielder !== undefined && fielder >= 0 ? FIELDERS[fielder].name : undefined, dir, headline, sub, pW, loose,
  });

  // Smart batters shoulder arms outside off and sway out of bouncers.
  if (f.line === "wideOff" && !f.onStumps && f.len !== "fulltoss" && f.len !== "short" && rnd() < 0.25 + 0.5 * smart) {
    return { kind: "dot", runs: 0, shot: "leave", headline: "LEFT ALONE", sub: "Shoulders arms outside off", pW, loose };
  }
  if (f.len === "short" && f.hB > 1.55 && rnd() < 0.3 + 0.3 * smart) {
    return { kind: "dot", runs: 0, shot: "duck", headline: "DUCKS UNDER IT", sub: "Sways out of the line", pW, loose };
  }

  if (rnd() < pW) {
    const r = rnd();
    if (f.len === "short" || (t === "bouncer" && f.len === "back")) {
      const legSide = f.line === "leg" || f.line === "wideLeg" || (f.line === "stumps" && r < 0.6);
      const fl = legSide ? (r < 0.5 ? 6 : 8) : 7;
      return out("caught", f.hB > 1.2 ? "pull" : "cut", fl, "CAUGHT!", `Top-edged hook, taken at ${FIELDERS[fl].name}`);
    }
    if (f.len === "fulltoss") {
      return out("caught", "loft", -1, "CAUGHT!", "Mistimed full toss, held at long-on", { x: 0.35, z: -1 });
    }
    if (f.onStumps) {
      const lbwOk = !f.pitchedOutsideLeg && f.hS < STUMP_H;
      if (f.len === "yorker" || f.len === "full" || t === "spin") {
        if (r < 0.6 || !lbwOk) return out("bowled", "beaten", undefined, "BOWLED!", f.len === "yorker" ? "Crushed into the base of the stumps" : "Through the gate and into the timber");
        return out("lbw", "beaten", undefined, "OUT – LBW", "Trapped plumb in front");
      }
      if (r < 0.45 || (!lbwOk && r < 0.8)) return out("bowled", "beaten", undefined, "BOWLED!", "Seams back and knocks over off stump");
      if (r < 0.8 && lbwOk) return out("lbw", "beaten", undefined, "OUT – LBW", "Hit on the knee roll, dead plumb");
      return out("caughtBehind", "edge", 0, "CAUGHT BEHIND!", "Feathered through to the keeper");
    }
    if (f.line === "channel" || f.line === "wideOff") {
      if (f.len === "full" && r < 0.35) return out("caught", "drive", 4, "CAUGHT!", "Drives in the air, snapped up at point", undefined);
      const fl = r < 0.5 ? 0 : r < 0.8 ? 1 : r < 0.92 ? 2 : 3;
      return out(fl === 0 ? "caughtBehind" : "caught", "edge", fl, fl === 0 ? "CAUGHT BEHIND!" : "CAUGHT!", `Edged and taken by ${FIELDERS[fl].name}`);
    }
    // leg side
    if (r < 0.5) return out("caughtBehind", "glance", 0, "CAUGHT BEHIND!", "Gloved down the leg side");
    return out("caught", "glance", r < 0.8 ? 5 : 6, "CAUGHT!", `Flicked straight to ${FIELDERS[r < 0.8 ? 5 : 6].name}`);
  }

  // ---- runs ----
  const L = loose;
  const runs = weightedPick<number>(
    [
      [0, 0.55 * (1 - L) + 0.05],
      [1, 0.3],
      [2, 0.12 * (0.5 + L)],
      [3, 0.03],
      [4, 0.45 * Math.pow(L, 1.2)],
      [6, 0.28 * Math.pow(L, 1.8)],
    ],
    rnd(),
  );
  const side = f.line === "leg" || f.line === "wideLeg" ? 1 : f.line === "stumps" ? (rnd() < 0.5 ? 1 : -1) * 0.4 : -1;
  if (runs === 0) {
    if (f.line === "wideOff" || (f.line === "channel" && rnd() < 0.35 && !f.onStumps)) {
      const beaten = f.line === "channel";
      return { kind: "dot", runs: 0, shot: beaten ? "beaten" : "leave", headline: beaten ? "BEATEN!" : "DOT BALL", sub: beaten ? "Plays and misses outside off" : "Lets it go through", pW, loose };
    }
    if (f.len === "short" && f.hB > 1.3) return { kind: "dot", runs: 0, shot: "duck", headline: "DOT BALL", sub: "Ducks under the bouncer", pW, loose };
    return { kind: "dot", runs: 0, shot: "block", headline: "DOT BALL", sub: f.len === "yorker" ? "Dug out at the last moment" : "Solid forward defence", pW, loose };
  }
  let shot: Shot;
  let dir: { x: number; z: number };
  if (f.len === "short" || f.len === "back") {
    shot = side > 0 || f.line === "stumps" ? "pull" : "cut";
    dir = shot === "pull" ? { x: 1, z: -0.25 + rnd() * 0.5 } : { x: -1, z: -0.2 + rnd() * 0.4 };
  } else if (f.line === "leg" || f.line === "wideLeg") {
    shot = runs >= 4 && rnd() < 0.5 ? "pull" : "glance";
    dir = shot === "glance" ? { x: 0.7, z: 0.7 } : { x: 1, z: -0.4 };
  } else if (f.len === "yorker" || (f.len === "good" && runs <= 2)) {
    shot = "drive";
    dir = { x: side * (0.3 + rnd() * 0.5), z: -1 };
  } else {
    shot = runs === 6 ? "loft" : "drive";
    dir = { x: side * (0.15 + rnd() * 0.7), z: -1 };
  }
  if (runs <= 2 && shot !== "glance" && rnd() < 0.3) {
    shot = "edge";
    dir = { x: -0.45, z: 1 };
  }
  const n = Math.hypot(dir.x, dir.z);
  dir = { x: dir.x / n, z: dir.z / n };
  const where = dirName(dir);
  const headline = runs === 6 ? "SIX!" : runs === 4 ? "FOUR!" : `${runs} RUN${runs > 1 ? "S" : ""}`;
  const sub = runs === 6 ? `Launched over ${where}` : runs === 4 ? `Raced away through ${where}` : shot === "edge" ? "Thick edge, runs to third man" : `Worked into ${where}`;
  return { kind: "runs", runs, shot, dir, headline, sub, pW, loose };
}

function dirName(d: { x: number; z: number }): string {
  const ang = Math.atan2(d.x, -d.z) * (180 / Math.PI); // 0 = straight back past the bowler, +90 = square leg
  if (ang < -120) return "third man";
  if (ang < -70) return "point";
  if (ang < -35) return "the covers";
  if (ang < -10) return "mid-off";
  if (ang < 10) return "long-on";
  if (ang < 40) return "mid-on";
  if (ang < 75) return "midwicket";
  if (ang < 120) return "square leg";
  return "fine leg";
}

/** Release meter: needle position 0..1 → accuracy 0..1 and a timing label. */
export const METER_SWEET = 0.7;
export function releaseAccuracy(pos: number, perfectHalf: number): { acc: number; label: string } {
  const d = Math.abs(pos - METER_SWEET);
  if (d <= perfectHalf) return { acc: 1, label: "PERFECT" };
  const acc = Math.max(0, 1 - (d - perfectHalf) / 0.35);
  if (acc > 0.72) return { acc, label: "GOOD" };
  return { acc, label: pos < METER_SWEET ? "EARLY" : "LATE" };
}

/** Where the ball actually pitches given the marker, accuracy and type. Early = fuller, late = drags it short. */
export function applyError(mx: number, mL: number, acc: number, pos: number, type: DType, rnd: () => number = Math.random) {
  const sc = TYPE_INFO[type].scatter;
  const e = Math.pow(1 - acc, 1.2) * sc;
  const sign = pos < METER_SWEET ? -1 : 1;
  const dL = sign * e * 4 * (0.6 + 0.4 * rnd()) + (rnd() - 0.5) * 0.3 * sc;
  const dx = (rnd() * 2 - 1) * e * 0.8 + (rnd() - 0.5) * 0.06 * sc;
  return { x: mx + dx, L: Math.max(-0.8, Math.min(13, mL + dL)) };
}
