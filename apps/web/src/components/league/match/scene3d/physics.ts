/**
 * BallPhysics – deterministic ball paths for the broadcast scene (pure; no DOM).
 *
 * A path is a list of contiguous segments in timeline milliseconds. Every number is derived from the
 * delivery / event plus a seeded RNG, so a replay of the same event produces the identical path.
 * The physics is a stylised approximation tuned for readability: real gravity, simple quadratic
 * drag on lofted hits, lateral acceleration for swing, a post-bounce deviation for seam / spin.
 */
import type { Delivery, Hand } from "../../../../league/engine/types";
import { clamp, type V3 } from "./math";
import { CONTACT_Y, PITCH_LEN, flightMs } from "./world";

export const G = 9.81;

export type BallSeg =
  /** Ballistic: z with gravity; x/y with optional drag (k, 1/s) and lateral acceleration ax. */
  | { k: "fly"; t0: number; t1: number; p0: V3; v: V3; drag: number; ax: number; g: number }
  /** Rolling along the ground from p0 to p1; `e` = end speed as a fraction of start speed. */
  | { k: "roll"; t0: number; t1: number; p0: V3; p1: V3; e: number }
  /** In an actor's hand (the renderer attaches it to the rig; `p` is the fallback position). */
  | { k: "held"; t0: number; t1: number; actor: string; p: V3 }
  /** Lying still. */
  | { k: "rest"; t0: number; t1: number; p: V3 }
  /** Out of sight (in the crowd). */
  | { k: "hidden"; t0: number; t1: number };

export interface BallSample { visible: boolean; held: string | null; seg: number }

/** Fills `out` with the ball position at time t; returns which segment answered. */
export function sampleBall(segs: readonly BallSeg[], t: number, out: V3, res: BallSample): BallSample {
  res.visible = false; res.held = null; res.seg = -1;
  if (!segs.length || t < segs[0].t0) return res;
  let i = segs.length - 1;
  for (let j = 0; j < segs.length; j++) if (t < segs[j].t1) { i = j; break; }
  const s = segs[i];
  const tt = Math.min(t, s.t1);
  res.seg = i;
  switch (s.k) {
    case "fly": {
      const dt = (tt - s.t0) / 1000;
      const h = s.drag > 0 ? (1 - Math.exp(-s.drag * dt)) / s.drag : dt;
      out[0] = s.p0[0] + s.v[0] * h + 0.5 * s.ax * dt * dt;
      out[1] = s.p0[1] + s.v[1] * h;
      out[2] = Math.max(0.036, s.p0[2] + s.v[2] * dt - 0.5 * s.g * dt * dt);
      res.visible = true;
      break;
    }
    case "roll": {
      const u = s.t1 > s.t0 ? clamp((tt - s.t0) / (s.t1 - s.t0), 0, 1) : 1;
      const k = (u * (2 - (1 - s.e) * u)) / (1 + s.e);
      out[0] = s.p0[0] + (s.p1[0] - s.p0[0]) * k;
      out[1] = s.p0[1] + (s.p1[1] - s.p0[1]) * k;
      out[2] = 0.036;
      res.visible = true;
      break;
    }
    case "held": out[0] = s.p[0]; out[1] = s.p[1]; out[2] = s.p[2]; res.visible = true; res.held = s.actor; break;
    case "rest": out[0] = s.p[0]; out[1] = s.p[1]; out[2] = s.p[2]; res.visible = true; break;
    case "hidden": break;
  }
  return res;
}

/** Ballistic segment from p0 reaching p1 after `ms` (drag on the horizontal, gravity on z). */
export function flyTo(t0: number, p0: V3, p1: V3, ms: number, drag = 0, ax = 0, g = G): BallSeg & { k: "fly" } {
  const T = Math.max(0.001, ms / 1000);
  const h = drag > 0 ? (1 - Math.exp(-drag * T)) / drag : T;
  return {
    k: "fly", t0, t1: t0 + ms, p0: [p0[0], p0[1], p0[2]], drag, ax, g,
    v: [(p1[0] - p0[0] - 0.5 * ax * T * T) / h, (p1[1] - p0[1]) / h, (p1[2] - p0[2] + 0.5 * g * T * T) / T],
  };
}

/** Flight time (ms) of a ballistic arc from height z0 up to apex height `apex` and down to z1. */
export function arcMs(z0: number, z1: number, apex: number, g = G): number {
  const h = Math.max(apex, z0 + 0.05, z1 + 0.05);
  return (Math.sqrt((2 * (h - z0)) / g) + Math.sqrt((2 * (h - z1)) / g)) * 1000;
}

export const rollTo = (t0: number, p0: V3, p1: V3, ms: number, e = 0): BallSeg => ({ k: "roll", t0, t1: t0 + ms, p0: [p0[0], p0[1], 0.036], p1: [p1[0], p1[1], 0.036], e });

/** Fraction of a roll's duration at which it has covered `f` of its distance. */
export function rollTimeFraction(f: number, e: number): number {
  // Solve u(2 − (1−e)u) = f(1+e) for u in [0,1].
  const a = 1 - e, c = f * (1 + e);
  if (a < 1e-6) return clamp(c / 2, 0, 1);
  const disc = 4 - 4 * a * c;
  return clamp((2 - Math.sqrt(Math.max(0, disc))) / (2 * a), 0, 1);
}

/* ------------------------------------------------------------------ delivery */

const LINE_X: Record<Delivery["line"], number> = { "wide-off": 1.05, off: 0.36, middle: 0.03, leg: -0.24, "down-leg": -0.95 };
const LENGTH_PITCH: Record<Delivery["length"], number> = { yorker: 1.75, full: 3.7, good: 6.1, short: 8.6, bouncer: 10.6, full_toss: -1 };
const ARRIVE_Z: Record<Delivery["length"], number> = { yorker: 0.1, full: 0.42, good: 0.78, short: 1.12, bouncer: 1.72, full_toss: 0.95 };

export interface DeliveryPlan {
  release: V3;
  bounce: V3 | null;
  arrive: V3;
  /** Release → arrival (ms). */
  flight: number;
  /** Bounce time after release (ms), or null for a full toss. */
  bounceAt: number | null;
  /** Segments from release (t = 0) to arrival. */
  segs: BallSeg[];
  spinTurn: number;
}

export interface DeliveryOpts {
  off: number;
  arm: Hand;
  spin: boolean;
  /** Bowler's type – picks the spin direction (off / orthodox / leg / wrist). */
  bowlType?: string;
  /** Seeded random [0,1). */
  rnd: () => number;
  /** Swing helps under clouds / humidity. */
  swingFactor?: number;
}

/** Plans release → bounce → arrival for a delivery. Arrival happens exactly `flightMs(speed)` after release. */
export function planDelivery(d: Delivery, o: DeliveryOpts): DeliveryPlan {
  const T = flightMs(d.speed);
  const side = o.arm === "L" ? -1 : 1;
  const wideBoost = d.extra === "wd" ? (d.line === "down-leg" ? -0.3 : 0.3) : 0;
  const ax0 = (LINE_X[d.line] + wideBoost) * o.off;
  const arriveZ = ARRIVE_Z[d.length];
  const release: V3 = [0.12 * side + (o.spin ? 0.05 : 0), PITCH_LEN - 0.95, o.spin ? 1.95 : 2.2];
  if (d.kind === "flighted") release[2] = 2.05;
  // Turn after pitching (m at the bat), signed in world x.
  let turn = 0;
  if (o.spin) {
    const t = o.bowlType ?? "off";
    // Off-break / left-arm wrist turn into a right-hander (towards leg, −x); leg-break / orthodox turn away (+x).
    let dir = t === "off" || t === "wrist" ? -1 : 1;
    if (d.kind === "wrong_un") dir = -dir;
    const amount = d.kind === "arm_ball" || d.kind === "quicker" ? 0.02 : d.kind === "flighted" ? 0.32 : 0.22;
    turn = dir * amount * o.off * (0.7 + 0.6 * o.rnd());
  } else {
    turn = (o.rnd() - 0.5) * 0.12; // seam
  }
  const arrive: V3 = [ax0, CONTACT_Y, arriveZ];
  const segs: BallSeg[] = [];
  const bounceY = LENGTH_PITCH[d.length];
  const swing = o.spin ? 0 : (o.rnd() - 0.5) * 1.6 * (o.swingFactor ?? 1); // lateral accel m/s²
  if (bounceY < 0) {
    segs.push(flyTo(0, release, arrive, T, 0, swing));
    return { release, bounce: null, arrive, flight: T, bounceAt: null, segs, spinTurn: 0 };
  }
  const d1 = release[1] - bounceY, d2 = Math.max(0.05, bounceY - CONTACT_Y);
  const slow = o.spin ? 0.8 : 0.9;
  const T1 = Math.round((T * d1) / (d1 + d2 / slow));
  const frac = d2 / (d1 + d2);
  const bounce: V3 = [ax0 - turn - (ax0 - release[0]) * frac * 0.15, bounceY, 0.036];
  segs.push(flyTo(0, release, bounce, T1, 0, swing));
  segs.push(flyTo(T1, bounce, arrive, T - T1));
  return { release, bounce, arrive, flight: T, bounceAt: T1, segs, spinTurn: turn };
}

/* ------------------------------------------------------------------ stumps */

/**
 * Collision volume of a set of stumps for the (slightly enlarged, r = 0.054 m) rendered ball: the centre of the
 * ball inside it means the ball visibly overlaps the wood. Half width across the three stumps, half depth along
 * the pitch and height (bails included).
 */
export const STUMPS_VOL = { halfX: 0.114 + 0.018 + 0.054, halfY: 0.018 + 0.054, top: 0.711 + 0.02 + 0.054 } as const;
/** How far outside the volume a re-routed ball passes (m). */
const CLEAR = 0.07;

/** Is the ball centre at (x, y, z) inside the stumps volume of end `end` (0 = striker's, 1 = bowler's)? */
export function inStumps(x: number, y: number, z: number, end: 0 | 1, pitchLen: number): boolean {
  const Y = end === 1 ? pitchLen : 0;
  return Math.abs(y - Y) < STUMPS_VOL.halfY && Math.abs(x) < STUMPS_VOL.halfX && z < STUMPS_VOL.top;
}

/**
 * Re-routes a ball path so that it never passes through a set of stumps unless `allowed(end, t)` says it hits them
 * (bowled, a direct hit). Every fly / roll segment that crosses the plane of a set of stumps inside the volume is split
 * at the crossing into two segments meeting at a waypoint just outside it – over the top when it is already near bail
 * height, otherwise past the nearer edge (`off` side when dead straight) – keeping the segment's timing and its end
 * points, so everything planned around the path (fielders, throws, cameras) is unchanged. A resting ball inside the
 * volume is nudged out. Pure; returns a new array.
 */
export function routeAroundStumps(segs: readonly BallSeg[], pitchLen: number, off: number, allowed: (end: 0 | 1, t: number) => boolean): BallSeg[] {
  const out: BallSeg[] = [];
  const tmp: V3 = [0, 0, 0];
  const res: BallSample = { visible: false, held: null, seg: -1 };
  const queue = [...segs];
  let guard = 0;
  while (queue.length) {
    const s = queue.shift()!;
    if (++guard > 400) { out.push(s); continue; }
    if (s.k === "rest") {
      for (const end of [0, 1] as const) {
        if (inStumps(s.p[0], s.p[1], s.p[2], end, pitchLen) && !allowed(end, s.t0)) {
          const sx = Math.abs(s.p[0]) > 0.02 ? Math.sign(s.p[0]) : off;
          out.push({ ...s, p: [sx * (STUMPS_VOL.halfX + CLEAR), s.p[1], s.p[2]] });
          break;
        }
        if (end === 1) out.push(s);
      }
      continue;
    }
    if (s.k !== "fly" && s.k !== "roll") { out.push(s); continue; }
    const split = crossing(s, pitchLen, allowed, tmp, res);
    if (!split) { out.push(s); continue; }
    const { t, end, x, z, slope } = split;
    const Y = end === 1 ? pitchLen : 0;
    // Over the top when within ~0.22 m of the bails (rising / bouncing balls) or when it travels along the line of
    // the stumps (a side-on throw), else past the nearer edge. A roll along the line passes in front / behind.
    const along = slope > 1.5;
    const over = s.k === "fly" && (z > STUMPS_VOL.top - 0.22 || along);
    const side = Math.abs(x) > 0.03 ? Math.sign(x) : off;
    const W: V3 = over ? [x, Y, STUMPS_VOL.top + CLEAR]
      : along ? [x, Y + (s.p0[1] >= Y ? 1 : -1) * (STUMPS_VOL.halfY + CLEAR), 0.036]
        : [side * (STUMPS_VOL.halfX + CLEAR + Math.min(0.5, slope * STUMPS_VOL.halfY)), Y, s.k === "roll" ? 0.036 : z];
    let a: BallSeg, b: BallSeg;
    if (s.k === "fly") {
      sampleBall([s], s.t1, tmp, res);
      const p1: V3 = [tmp[0], tmp[1], tmp[2]];
      a = flyTo(s.t0, s.p0, W, t - s.t0, s.drag, 0, s.g);
      b = flyTo(t, W, p1, s.t1 - t, s.drag, 0, s.g);
    } else {
      // Roll: same deceleration profile on both halves (speed at the split = 1 − (1 − e)·u of the start speed).
      const u = (t - s.t0) / Math.max(1e-6, s.t1 - s.t0);
      const e1 = Math.max(1e-3, 1 - (1 - s.e) * u);
      a = { k: "roll", t0: s.t0, t1: t, p0: [s.p0[0], s.p0[1], 0.036], p1: [W[0], W[1], 0.036], e: e1 };
      b = { k: "roll", t0: t, t1: s.t1, p0: [W[0], W[1], 0.036], p1: [s.p1[0], s.p1[1], 0.036], e: clamp(s.e / e1, 0, 1) };
    }
    out.push(a);
    // The second half may cross the other set of stumps (or graze the same one again): check it too.
    queue.unshift(b);
  }
  return out;
}

/** First crossing of a fly / roll segment through a stumps volume that is not allowed (null = none). */
function crossing(s: BallSeg & { k: "fly" | "roll" }, pitchLen: number, allowed: (end: 0 | 1, t: number) => boolean, tmp: V3, res: BallSample): { t: number; end: 0 | 1; x: number; z: number; slope: number } | null {
  const T = s.t1 - s.t0;
  if (T <= 0) return null;
  const n = Math.max(8, Math.ceil(T / 2));
  let py = NaN;
  for (let i = 0; i <= n; i++) {
    const t = s.t0 + (T * i) / n;
    sampleBall([s], t, tmp, res);
    const y = tmp[1];
    if (i > 0) {
      for (const end of [0, 1] as const) {
        const Y = end === 1 ? pitchLen : 0;
        if ((py - Y) * (y - Y) > 0 && Math.abs(y - Y) > STUMPS_VOL.halfY) continue;
        // Bisect the plane crossing between the two samples (or take the sample itself when it sits in the band).
        let lo = s.t0 + (T * (i - 1)) / n, hi = t;
        if ((py - Y) * (y - Y) <= 0) {
          for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; sampleBall([s], m, tmp, res); if ((tmp[1] - Y) * (py - Y) > 0) lo = m; else hi = m; }
        } else lo = hi;
        const tc = (lo + hi) / 2;
        sampleBall([s], tc + 1, tmp, res);
        const x1 = tmp[0], y1 = tmp[1];
        sampleBall([s], tc, tmp, res);
        // Lateral drift across the depth of the stumps (an angled path can clip a corner of the volume).
        const slope = Math.abs(y1 - tmp[1]) > 1e-6 ? Math.abs((x1 - tmp[0]) / (y1 - tmp[1])) : 0;
        const reach = STUMPS_VOL.halfX + Math.min(0.5, slope * STUMPS_VOL.halfY);
        if (Math.abs(tmp[0]) < reach && tmp[2] < STUMPS_VOL.top && !allowed(end, tc) && tc > s.t0 + 1 && tc < s.t1 - 1) return { t: tc, end, x: tmp[0], z: tmp[2], slope };
      }
    }
    py = y;
  }
  return null;
}

export interface BailState { x: number; y: number; z: number; rot: number }

/**
 * Bail / stump flight after the stumps are broken (analytic, deterministic per seed).
 * `i` 0..1 = bails, `dt` seconds since the hit, `dirY` = direction the ball travelled along the pitch.
 */
export function bailAt(i: number, dt: number, seed: number, stumpsY: number, dirY: number, out: BailState): BailState {
  const r1 = ((seed >>> (i * 5)) & 31) / 31, r2 = ((seed >>> (i * 5 + 11)) & 31) / 31;
  const vx = (i === 0 ? -1 : 1) * (0.8 + r1 * 1.6), vy = dirY * (2.2 + r2 * 2.5), vz = 3.2 + r1 * 1.8;
  const z0 = 0.72;
  const tl = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G; // landing time
  const t = Math.min(dt, tl);
  out.x = (i === 0 ? -0.06 : 0.06) + vx * t;
  out.y = stumpsY + vy * t;
  out.z = Math.max(0.01, z0 + vz * t - 0.5 * G * t * t);
  out.rot = (6 + r2 * 8) * t * (i === 0 ? -1 : 1);
  if (dt > tl) {
    const s = 1 - Math.exp(-(dt - tl) * 4);
    out.x += vx * 0.25 * s; out.y += vy * 0.25 * s; out.z = 0.01;
    out.rot += (2 + r1) * s;
  }
  return out;
}

/** Stump tilt (radians) for stump `i` (−1, 0, 1) `dt` seconds after being hit. */
export function stumpTilt(i: number, dt: number, seed: number, struck: number): number {
  if (dt <= 0) return 0;
  const hitHard = i === struck ? 1 : Math.abs(i - struck) === 1 ? 0.45 : 0.15;
  const target = (0.35 + ((seed >>> (i + 2)) & 7) / 20) * hitHard;
  return target * (1 - Math.exp(-dt * 9));
}

/** Time (ms after the segment start) at which a fly segment has covered horizontal distance `d` from its start. */
export function flyTimeAtDistance(s: BallSeg & { k: "fly" }, d: number): number {
  const v = Math.hypot(s.v[0], s.v[1]);
  if (v < 1e-6) return s.t1 - s.t0;
  if (s.drag <= 0) return Math.min(s.t1 - s.t0, (d / v) * 1000);
  const x = 1 - (d * s.drag) / v;
  return x <= 0 ? s.t1 - s.t0 : Math.min(s.t1 - s.t0, (-Math.log(x) / s.drag) * 1000);
}
