/**
 * Boundary Blitz – pure cricket rules: deliveries, ball trajectories, shot
 * resolution and a simple fielding simulation. No DOM / canvas here so the
 * maths can be unit-simulated (see the calibration notes in index.ts).
 *
 * World units are metres. The striker's stumps are at the origin, the pitch
 * runs along +y towards the bowler, +x is the OFF side of the right-handed
 * batter (screen right in the behind-the-batter camera), z is height.
 */
import type { Difficulty } from "../types";

export type Rng = () => number;
const rr = (rng: Rng, a: number, b: number) => a + rng() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ geometry */
export const REL_Y = 18.4; // release point (bowler's popping crease)
export const REL_Z = 2.15;
export const CONTACT_Y = 0.95; // ideal contact plane, just in front of the batting crease
export const STUMP_HALF = 0.115 + 0.036; // stumps half-width + ball radius
export const STUMP_TOP = 0.71 + 0.036;
export const GROUND_CX = 0;
export const GROUND_CY = 9; // ground centre (middle of the pitch)
export const BOUND_A = 60; // boundary semi-axis across the ground (x)
export const BOUND_B = 62; // boundary semi-axis along the pitch (y)
/** Time (s) between pressing swing and the bat reaching the hitting zone. */
export const SWING_LAG = 0.08;

export type Length = "yorker" | "full" | "good" | "short" | "bouncer";
export type Line = "leg" | "stumps" | "off" | "outside" | "wideOff" | "wideLeg";

export interface Delivery {
  length: Length;
  line: Line;
  /** bounce point y */
  yb: number;
  /** slope of the ball's rise after pitching */
  rise: number;
  xr: number;
  xc: number;
  swing: number;
  /** release → contact-plane travel time (s) */
  T: number;
  slower: boolean;
  wide: boolean;
  kmh: number;
  label: string;
}

const LENGTHS: Record<Length, { yb: [number, number]; hc: [number, number] }> = {
  yorker: { yb: [1.05, 1.35], hc: [0.04, 0.09] },
  full: { yb: [2.8, 3.9], hc: [0.3, 0.42] },
  good: { yb: [5.2, 6.6], hc: [0.5, 0.62] },
  short: { yb: [8.4, 9.6], hc: [1.0, 1.15] },
  bouncer: { yb: [10.6, 11.8], hc: [1.55, 1.75] },
};
const LINES: Record<Line, number> = { leg: -0.2, stumps: 0, off: 0.14, outside: 0.42, wideOff: 1.02, wideLeg: -0.78 };

/* --------------------------------------------------------------- difficulty */
export interface Cfg {
  target: number;
  T: number;
  tVar: number;
  /** timing half-windows (s): perfect / clean hit / edge */
  P: number;
  G: number;
  E: number;
  swing: number;
  lengths: Record<Length, number>;
  wideP: number;
  slowerP: number;
  catchSkill: number;
  edgeCatch: number;
  adapt: number;
  /** pitch-map hint: show bounce marker from this fraction of the flight (>1 = never) */
  marker: number;
  deep: number;
}

export const CFG: Record<Difficulty, Cfg> = {
  EASY: {
    target: 30, T: 0.95, tVar: 0.05, P: 0.06, G: 0.13, E: 0.19, swing: 0.12,
    lengths: { yorker: 0.07, full: 0.3, good: 0.36, short: 0.19, bouncer: 0.08 },
    wideP: 0.06, slowerP: 0, catchSkill: 0.62, edgeCatch: 0.3, adapt: 0, marker: 0, deep: 2,
  },
  NORMAL: {
    target: 36, T: 0.8, tVar: 0.06, P: 0.045, G: 0.105, E: 0.16, swing: 0.22,
    lengths: { yorker: 0.13, full: 0.25, good: 0.31, short: 0.19, bouncer: 0.12 },
    wideP: 0.05, slowerP: 0.12, catchSkill: 0.78, edgeCatch: 0.42, adapt: 0.5, marker: 0.45, deep: 2,
  },
  HARD: {
    target: 40, T: 0.68, tVar: 0.06, P: 0.036, G: 0.095, E: 0.14, swing: 0.32,
    lengths: { yorker: 0.19, full: 0.19, good: 0.29, short: 0.17, bouncer: 0.16 },
    wideP: 0.035, slowerP: 0.18, catchSkill: 0.88, edgeCatch: 0.5, adapt: 1, marker: 2, deep: 3,
  },
};

/* ---------------------------------------------------------------- bowling */
function weighted<K extends string>(w: Record<K, number>, rng: Rng): K {
  const keys = Object.keys(w) as K[];
  let total = 0;
  for (const k of keys) total += w[k];
  let r = rng() * total;
  for (const k of keys) { r -= w[k]; if (r <= 0) return k; }
  return keys[keys.length - 1];
}

/** The CPU bowler picks a delivery. After a boundary, smarter bowlers go full or short. */
export function chooseDelivery(cfg: Cfg, lastWasBoundary: boolean, rng: Rng = Math.random): Delivery {
  const lw = { ...cfg.lengths };
  if (lastWasBoundary && cfg.adapt > 0) { lw.yorker += 0.25 * cfg.adapt; lw.bouncer += 0.15 * cfg.adapt; }
  const length = weighted(lw, rng);
  let line: Line;
  if (rng() < cfg.wideP) line = rng() < 0.7 ? "wideOff" : "wideLeg";
  else line = weighted({ leg: 0.16, stumps: 0.32, off: 0.27, outside: 0.25 } as Record<Line, number>, rng);
  const L = LENGTHS[length];
  const yb = rr(rng, L.yb[0], L.yb[1]);
  const hc = rr(rng, L.hc[0], L.hc[1]);
  const rise = hc / Math.max(0.1, yb - CONTACT_Y);
  const xc = LINES[line] + rr(rng, -0.05, 0.05);
  const swing = (rng() < 0.5 ? -1 : 1) * rr(rng, 0.3, 1) * cfg.swing;
  const slower = rng() < cfg.slowerP && length !== "bouncer";
  const T = cfg.T * rr(rng, 1 - cfg.tVar, 1 + cfg.tVar) * (slower ? 1.24 : 1);
  const kmh = Math.round(96 / T + 22 + rr(rng, -2, 2));
  const wide = line === "wideOff" || line === "wideLeg";
  const names: Record<Length, string> = { yorker: "Yorker", full: "Full", good: "Good length", short: "Short", bouncer: "Bouncer" };
  let label = slower ? "Slower ball" : names[length];
  if (!slower && Math.abs(swing) > 0.14 && length !== "bouncer" && length !== "short") label = swing > 0 ? "Outswinger" : "Inswinger";
  return { length, line, yb, rise, xr: -0.32, xc, swing, T, slower, wide, kmh, label };
}

/** Ball position t seconds after release (continues past the batter for misses). */
export function ballAt(d: Delivery, t: number) {
  const u = t / d.T;
  const y = REL_Y - (REL_Y - CONTACT_Y) * u;
  const a = d.xc - d.swing - d.xr;
  const x = u <= 1 ? d.xr + a * u + d.swing * u * u * u : d.xc + (a + 3 * d.swing) * (u - 1);
  let z: number;
  if (y >= d.yb) {
    const p = (REL_Y - y) / (REL_Y - d.yb);
    z = REL_Z * (1 - p) + 0.55 * p * (1 - p);
  } else z = d.rise * (d.yb - y);
  return { x, y, z };
}

/** Time at which the ball reaches the stumps' plane (y = 0). */
export const stumpsTime = (d: Delivery) => (d.T * REL_Y) / (REL_Y - CONTACT_Y);
export function hitsStumps(d: Delivery) {
  const p = ballAt(d, stumpsTime(d));
  return Math.abs(p.x) <= STUMP_HALF && p.z <= STUMP_TOP;
}

/* ---------------------------------------------------------------- the field */
export interface Fielder { name: string; x: number; y: number; deep: boolean }
const polar = (name: string, deg: number, r: number, deep = false): Fielder => ({ name, x: Math.sin(deg * DEG) * r, y: Math.cos(deg * DEG) * r, deep });

const DEEP_OFF = [polar("long-off", 14, 64, true), polar("deep cover", 48, 58, true), polar("deep point", 86, 55, true)];
const DEEP_LEG = [polar("long-on", -14, 64, true), polar("deep midwicket", -48, 58, true), polar("deep square leg", -86, 55, true)];

/** Builds the field for an over. Deep fielders move between overs so the gaps change. */
export function makeField(cfg: Cfg, over: number, rng: Rng = Math.random): Fielder[] {
  const f = [
    polar("keeper", 180, 3.5), polar("slip", 158, 14), polar("point", 96, 24), polar("cover", 56, 27),
    polar("mid-off", 16, 26), polar("mid-on", -16, 26), polar("midwicket", -56, 26), polar("square leg", -97, 24),
  ];
  const off = DEEP_OFF[Math.floor(rng() * 3)];
  const leg = DEEP_LEG[Math.floor(rng() * 3)];
  f.push(off, leg);
  if (cfg.deep >= 3 && over >= 1) {
    // HARD: from the second over the slip drops back to protect another boundary.
    f.splice(1, 1);
    const extra = [...DEEP_OFF, ...DEEP_LEG].filter((d) => d !== off && d !== leg);
    f.push(extra[Math.floor(rng() * extra.length)]);
  }
  f.push({ name: "bowler", x: -0.6, y: 16.5, deep: false });
  return f;
}

/** Distance from the striker to the boundary rope along direction (dx, dy). */
export function boundaryDist(dx: number, dy: number) {
  // ray (0,0)+s(dx,dy) vs ellipse centred (CX,CY)
  const A = (dx * dx) / (BOUND_A * BOUND_A) + (dy * dy) / (BOUND_B * BOUND_B);
  const B = 2 * ((0 - GROUND_CX) * dx / (BOUND_A * BOUND_A) + (0 - GROUND_CY) * dy / (BOUND_B * BOUND_B));
  const C = (GROUND_CX * GROUND_CX) / (BOUND_A * BOUND_A) + (GROUND_CY * GROUND_CY) / (BOUND_B * BOUND_B) - 1;
  return (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
}
export const insideBoundary = (x: number, y: number) =>
  ((x - GROUND_CX) / BOUND_A) ** 2 + ((y - GROUND_CY) / BOUND_B) ** 2 < 1;

/* ------------------------------------------------------------ shot physics */
const G_AIR = 13; // gravity incl. a fudge for drag
const ROLL_K = 9; // outfield deceleration (m/s²)
const F_SPEED = 7.2;
const F_REACT = 0.28;
const RUN_TIME = 2.35; // seconds per completed run

export interface ShotPath {
  ox: number; oy: number; oz: number;
  dx: number; dy: number;
  air: boolean;
  vh: number; vz: number;
  tLand: number;
  rollV: number;
  /** time the ball stops moving under its own steam (catch / field / rope / rest) */
  tEnd: number;
}

export function pathAt(p: ShotPath, t: number) {
  t = Math.min(t, p.tEnd);
  let s: number, z: number;
  if (p.air && t <= p.tLand) {
    s = p.vh * t;
    z = Math.max(0, p.oz + p.vz * t - (G_AIR * t * t) / 2);
  } else {
    const t0 = p.air ? p.tLand : 0;
    const s0 = p.air ? p.vh * p.tLand : 0;
    const v0 = p.air ? p.rollV : p.vh;
    const tt = Math.min(t - t0, v0 / ROLL_K);
    s = s0 + v0 * tt - (ROLL_K * tt * tt) / 2;
    z = p.air ? Math.abs(Math.sin((t - t0) * 7)) * 0.9 * Math.exp(-(t - t0) * 3) : Math.max(0, p.oz * (1 - t * 3)) + Math.abs(Math.sin(t * 9)) * 0.25 * Math.exp(-t * 4);
  }
  return { x: p.ox + p.dx * s, y: p.oy + p.dy * s, z };
}
const restTime = (p: ShotPath) => (p.air ? p.tLand : 0) + (p.air ? p.rollV : p.vh) / ROLL_K;

export type Outcome = "dot" | "runs" | "four" | "six" | "bowled" | "caught" | "wide";
export interface ShotEvent {
  outcome: Outcome;
  runs: number;
  /** contact → decisive moment (catch, boundary, fielded) */
  tEvent: number;
  /** when the ball is back with the keeper (runs complete) */
  tDone: number;
  fielder: number; // index, -1 none
  at: { x: number; y: number };
  text: string;
  sub: string;
  dropped: boolean;
}

export interface ShotInput { dir: number; loft: boolean; err: number }
export type Contact = "perfect" | "good" | "edge" | "miss";

export function classify(cfg: Cfg, err: number): Contact {
  const a = Math.abs(err);
  if (a <= cfg.P) return "perfect";
  if (a <= cfg.G) return "good";
  if (a <= cfg.E) return "edge";
  return "miss";
}

export function timingText(cfg: Cfg, err: number) {
  const c = classify(cfg, err);
  const ms = Math.round(Math.abs(err) * 1000);
  if (c === "perfect") return ms <= 8 ? "PERFECT TIMING" : `PERFECT · ${ms}ms ${err < 0 ? "EARLY" : "LATE"}`;
  return `${err < 0 ? "EARLY" : "LATE"} · ${ms}ms`;
}

/** Simulates where a struck ball goes and what the field does about it. */
export function simulate(path: ShotPath, field: Fielder[], cfg: Cfg, rng: Rng, catchable = true): ShotEvent {
  const dt = 0.02;
  const tRest = restTime(path);
  const tMax = Math.max(tRest, path.air ? path.tLand : 0) + 0.01;
  // ----- catches (lofted balls only)
  if (path.air && catchable) {
    for (let t = 0.05; t <= path.tLand; t += dt) {
      const b = pathAt(path, t);
      if (b.z > 2.7 || !insideBoundary(b.x, b.y)) continue;
      for (let i = 0; i < field.length; i++) {
        const f = field[i];
        if (f.name === "keeper" || f.name === "slip") continue;
        const reach = 1.7 + F_SPEED * Math.max(0, t - F_REACT);
        const dist = Math.hypot(b.x - f.x, b.y - f.y);
        if (dist <= reach) {
          const easy = dist < reach - 2.2 || t > 1.2 && dist < reach * 0.75;
          const pr = cfg.catchSkill * (easy ? 1 : 0.62) * (b.z > 2.2 ? 0.8 : 1);
          if (rng() < pr) {
            path.tEnd = t;
            return { outcome: "caught", runs: 0, tEvent: t, tDone: t, fielder: i, at: { x: b.x, y: b.y }, text: "CAUGHT!", sub: `Caught at ${f.name}`, dropped: false };
          }
          // dropped: the ball spills at the fielder's feet, he gathers it quickly
          const tf = t + 0.7;
          const back = throwBack(b.x, b.y, tf);
          const runs = runsFor(back);
          path.tEnd = t;
          return { outcome: runs ? "runs" : "dot", runs, tEvent: tf, tDone: back, fielder: i, at: { x: b.x, y: b.y }, text: runs ? `${runs} RUN${runs > 1 ? "S" : ""}` : "DOT BALL", sub: `Dropped at ${f.name}!`, dropped: true };
        }
      }
    }
    const land = pathAt(path, path.tLand);
    if (!insideBoundary(land.x, land.y)) {
      // time the ball crosses the rope
      let tc = path.tLand;
      for (let t = 0; t <= path.tLand; t += dt) { const b = pathAt(path, t); if (!insideBoundary(b.x, b.y)) { tc = t; break; } }
      path.tEnd = path.tLand;
      return { outcome: "six", runs: 6, tEvent: tc, tDone: tc, fielder: -1, at: land, text: "SIX!", sub: "Into the stands", dropped: false };
    }
  }
  // ----- ground phase: interception / boundary / rest
  const tStart = path.air ? path.tLand : 0;
  for (let t = tStart; t <= tMax; t += dt) {
    const b = pathAt(path, t);
    if (!insideBoundary(b.x, b.y)) {
      path.tEnd = t;
      return { outcome: "four", runs: 4, tEvent: t, tDone: t, fielder: -1, at: b, text: "FOUR!", sub: "Races to the rope", dropped: false };
    }
    if (b.z > 1.4) continue;
    for (let i = 0; i < field.length; i++) {
      const f = field[i];
      // the bowler is still off balance in his follow-through
      const reach = 1.5 + F_SPEED * Math.max(0, t - (f.name === "bowler" ? 0.55 : F_REACT));
      if (Math.hypot(b.x - f.x, b.y - f.y) <= reach) {
        path.tEnd = t;
        const back = throwBack(b.x, b.y, t);
        const runs = runsFor(back);
        return { outcome: runs ? "runs" : "dot", runs, tEvent: t, tDone: back, fielder: i, at: b, text: runs ? `${runs} RUN${runs > 1 ? "S" : ""}` : "DOT BALL", sub: `Fielded at ${f.name}`, dropped: false };
      }
    }
  }
  // came to rest – nearest fielder walks after it
  const b = pathAt(path, tRest);
  let best = 0, bt = Infinity;
  for (let i = 0; i < field.length; i++) {
    const tt = F_REACT + Math.max(0, Math.hypot(b.x - field[i].x, b.y - field[i].y) - 1.5) / F_SPEED;
    if (tt < bt) { bt = tt; best = i; }
  }
  const tf = Math.max(tRest, bt);
  path.tEnd = tRest;
  const back = throwBack(b.x, b.y, tf);
  const runs = runsFor(back);
  return { outcome: runs ? "runs" : "dot", runs, tEvent: tf, tDone: back, fielder: best, at: b, text: runs ? `${runs} RUN${runs > 1 ? "S" : ""}` : "DOT BALL", sub: `Fielded at ${field[best].name}`, dropped: false };
}

const throwBack = (x: number, y: number, tf: number) => tf + 0.35 + Math.hypot(x, y + 0.5) / 30;
const runsFor = (tBack: number) => clamp(Math.floor(tBack / RUN_TIME), 0, 3);

export interface ShotResult {
  contact: Contact;
  path: ShotPath | null;
  event: ShotEvent;
  edge: boolean;
  timing: string;
}

const mkEvent = (outcome: Outcome, text: string, sub: string, runs = 0, t = 0.25): ShotEvent =>
  ({ outcome, runs, tEvent: t, tDone: t, fielder: -1, at: { x: 0, y: 0 }, text, sub, dropped: false });

/**
 * Resolve a swing. `origin` is where bat meets ball. Direction convention:
 * dir -1 = leg side, 0 = straight, +1 = off side. Early timing drags the ball
 * to the leg side, late timing pushes it to the off side.
 */
export function resolveShot(d: Delivery, input: ShotInput, cfg: Cfg, field: Fielder[], origin: { x: number; y: number; z: number }, rng: Rng = Math.random): ShotResult {
  const contact = classify(cfg, input.err);
  const timing = timingText(cfg, input.err);
  const stumps = hitsStumps(d);
  if (contact === "miss") {
    return { contact, path: null, edge: false, timing, event: missEvent(d, stumps) };
  }
  if (contact === "edge") {
    if (input.err < 0) {
      // inside edge
      if (stumps && rng() < 0.45) return { contact, path: null, edge: true, timing, event: mkEvent("bowled", "BOWLED!", "Inside edge onto the stumps", 0, 0.12) };
      const th = -(150 + rr(rng, 0, 22)) * DEG;
      const path = groundPath(origin, th, rr(rng, 10, 24));
      return { contact, path, edge: true, timing, event: simulate(path, field, cfg, rng, false) };
    }
    const thin = rng() < 0.45;
    const pCatch = cfg.edgeCatch + (thin ? 0.08 : 0) + (input.loft ? 0.1 : 0);
    if (rng() < pCatch) {
      const who = thin ? "keeper" : field.some((f) => f.name === "slip") ? "slip" : "keeper";
      const idx = field.findIndex((f) => f.name === who);
      const fx = idx >= 0 ? field[idx] : { x: 0, y: -3.5 };
      return { contact, path: null, edge: true, timing, event: { ...mkEvent("caught", "CAUGHT BEHIND!", who === "slip" ? "Edged and taken at slip" : "Feathered to the keeper", 0, 0.3), fielder: idx, at: { x: fx.x, y: fx.y } } };
    }
    const th = (thin ? 168 + rr(rng, 0, 8) : 132 + rr(rng, 0, 26)) * DEG;
    const path = groundPath(origin, th, thin ? rr(rng, 12, 20) : rr(rng, 16, 30));
    const ev = simulate(path, field, cfg, rng, false);
    ev.sub = ev.outcome === "four" ? "Edged… and it runs away!" : "Off the edge";
    return { contact, path, edge: true, timing, event: ev };
  }

  // ---- clean contact
  const span = cfg.G - cfg.P;
  let q = contact === "perfect" ? 1 : 1 - (0.55 * (Math.abs(input.err) - cfg.P)) / span;
  let theta = input.dir * 68 - (input.err / cfg.G) * 34 + rr(rng, -5, 5);
  let power = 1;
  let loft = input.loft;
  let skier = false;
  const outsideOff = d.xc >= 0.33, onLeg = d.xc <= -0.12;
  switch (d.length) {
    case "yorker":
      if (loft && contact !== "perfect" && rng() < 0.55) {
        return { contact: "miss", path: null, edge: false, timing, event: missEvent(d, stumps, "Swung over a yorker") };
      }
      power = loft ? 0.85 : 0.6;
      break;
    case "full": power = 1.08; break;
    case "good": power = 0.96; break;
    case "short": power = theta < -22 ? 1.08 : outsideOff && theta > 30 ? 1.04 : 0.9; break;
    case "bouncer":
      if (theta < -22) { power = 1.02; loft = true; }
      else if (loft) { if (rng() < 0.4) skier = true; power = 0.9; }
      else power = 0.62;
      break;
  }
  if (outsideOff && theta < -30) { power *= 0.85; if (rng() < 0.25) skier = true; }
  if (onLeg && theta > 30) { power *= 0.82; if (q < 0.8 && rng() < 0.2) skier = true; }
  q = clamp(q * power, 0.15, 1.12);
  theta = clamp(theta, -110, 110) * DEG;
  if (skier) {
    const th = theta + rr(rng, -40, 40) * DEG;
    const path = airPath(origin, th, rr(rng, 15, 21), rr(rng, 58, 70) * DEG);
    const ev = simulate(path, field, cfg, rng);
    if (ev.outcome === "caught") ev.sub = `Top edge… taken at ${field[ev.fielder].name}`;
    return { contact, path, edge: false, timing, event: ev };
  }
  let path: ShotPath;
  if (loft) {
    const v = 14 + 18 * q;
    const ang = (contact === "perfect" ? rr(rng, 30, 35) : rr(rng, 25, 42)) * DEG;
    path = airPath(origin, theta, v, ang);
  } else {
    path = groundPath(origin, theta, 17 + 27 * q);
  }
  const ev = simulate(path, field, cfg, rng);
  if (ev.outcome === "four" && contact === "perfect") ev.sub = "Timed to perfection";
  if (ev.outcome === "six" && contact === "perfect") ev.sub = "Out of the ground!";
  return { contact, path, edge: false, timing, event: ev };
}

function missEvent(d: Delivery, stumps: boolean, sub?: string): ShotEvent {
  const ts = stumpsTime(d) - d.T;
  if (stumps) return mkEvent("bowled", "BOWLED!", sub ?? "Through the gate", 0, ts);
  if (d.wide) return mkEvent("wide", "WIDE", "One extra added", 1, 0.3);
  return mkEvent("dot", "BEATEN!", sub ?? "Past the outside edge", 0, 0.3);
}

function groundPath(o: { x: number; y: number; z: number }, th: number, v: number): ShotPath {
  const p: ShotPath = { ox: o.x, oy: o.y, oz: Math.min(o.z, 1), dx: Math.sin(th), dy: Math.cos(th), air: false, vh: v, vz: 0, tLand: 0, rollV: 0, tEnd: 0 };
  p.tEnd = restTime(p);
  return p;
}
function airPath(o: { x: number; y: number; z: number }, th: number, v: number, ang: number): ShotPath {
  const vh = v * Math.cos(ang), vz = v * Math.sin(ang);
  const z0 = Math.max(0.3, o.z);
  const tLand = (vz + Math.sqrt(vz * vz + 2 * G_AIR * z0)) / G_AIR;
  const p: ShotPath = { ox: o.x, oy: o.y, oz: z0, dx: Math.sin(th), dy: Math.cos(th), air: true, vh, vz, tLand, rollV: vh * 0.42, tEnd: 0 };
  p.tEnd = restTime(p);
  return p;
}

/* ---------------------------------------------------------------- scoring */
export const BALLS = 18;
export const WICKETS = 3;
/** Score: 10 per run; a win adds 150 + 25 per ball to spare (bonus capped at 550). */
export const RUN_POINTS = 10;
export const WIN_BASE = 150;
export const SPARE_BALL_POINTS = 25;
export const BONUS_CAP = 550;
export function finalScore(runs: number, won: boolean, ballsLeft: number) {
  const bonus = won ? Math.min(BONUS_CAP, WIN_BASE + SPARE_BALL_POINTS * Math.max(0, ballsLeft)) : 0;
  return runs * RUN_POINTS + bonus;
}
