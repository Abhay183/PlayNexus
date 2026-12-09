/**
 * Spin Rally – ball physics in table space (metres-ish, slowed for readability).
 *
 * Axes: x = across the table (0 = centre line), y = height above the playing
 * surface, z = along the table (0 = player's end line, L = CPU's end line).
 * Spin: +1 = full topspin (dips in flight, skids low and fast off the table),
 * -1 = full backspin (floats, checks up off the table). `side` = sidespin curve.
 */
export const L = 2.74;
export const HW = 0.7625;
export const NET = L / 2;
export const NET_H = 0.1525;
export const NET_OVERHANG = 0.15;
export const R = 0.02;
export const G = 6.0;
export const FLOOR = -0.76;
export const E = 0.84;
const SIDE_ACC = 1.2;

export type Side = "P" | "C";
export const opp = (s: Side): Side => (s === "P" ? "C" : "P");

export interface Ball {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  spin: number; side: number;
}

export type BallEvent =
  | { kind: "table"; side: Side; x: number; z: number }
  | { kind: "net"; cord: boolean }
  | { kind: "floor" };

export const gravity = (spin: number) => G * (1 + 0.4 * spin);

/** Advance the ball by dt, pushing contact events into `out` (if given). */
export function step(b: Ball, dt: number, out: BallEvent[] | null) {
  const pz = b.z;
  const py = b.y;
  b.vy -= gravity(b.spin) * dt;
  b.vx += b.side * SIDE_ACC * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;

  // Net: test the crossing of the net plane.
  if ((pz - NET) * (b.z - NET) < 0 && Math.abs(b.x) < HW + NET_OVERHANG) {
    const f = (NET - pz) / (b.z - pz);
    const yc = py + (b.y - py) * f;
    if (yc - R < NET_H && yc > -0.03) {
      if (yc - R > NET_H - 0.014) {
        // Clipped the cord: loses pace and pops up, usually trickles over.
        b.vz *= 0.6;
        b.vy = Math.abs(b.vy) * 0.25 + 0.35;
        b.spin *= 0.3;
        out?.push({ kind: "net", cord: true });
      } else {
        const dir = Math.sign(b.vz) || 1;
        b.z = NET - dir * 0.025;
        b.vz = -b.vz * 0.12;
        b.vy = Math.min(b.vy, 0) * 0.3;
        b.vx *= 0.4;
        out?.push({ kind: "net", cord: false });
      }
    }
  }

  // Table surface.
  if (b.y < R && b.vy < 0 && py >= R - 0.04 && Math.abs(b.x) <= HW && b.z >= 0 && b.z <= L) {
    b.y = R;
    b.vy = -b.vy * E * (1 - 0.15 * b.spin);
    b.vz *= 1 + 0.2 * b.spin;
    b.vx += b.side * 0.3;
    b.spin *= 0.5;
    b.side *= 0.5;
    out?.push({ kind: "table", side: b.z < NET ? "P" : "C", x: b.x, z: b.z });
  }

  // Floor (only reached once the ball has left the table area).
  if (b.y < FLOOR + R && b.vy < 0) {
    b.y = FLOOR + R;
    b.vy = -b.vy * 0.5;
    b.vz *= 0.6;
    b.vx *= 0.6;
    b.spin = 0;
    b.side = 0;
    out?.push({ kind: "floor" });
  }
}

export interface ShotVel { vx: number; vy: number; vz: number; T: number }

/** Height at which a trajectory crosses the net plane. */
function netHeight(y0: number, z0: number, vy: number, vz: number, g: number) {
  const tn = (NET - z0) / vz;
  if (tn <= 0) return Infinity;
  return y0 + vy * tn - 0.5 * g * tn * tn;
}

/**
 * Velocities that land the ball at (xt, zt) after T seconds, lengthening T (a
 * higher arc) until the net is cleared by `clear` metres. Negative `clear`
 * produces deliberate net-cord / net errors.
 */
export function solveShot(
  from: { x: number; y: number; z: number },
  xt: number, zt: number, T: number, spin: number, side: number, clear: number,
): ShotVel {
  const g = gravity(spin);
  const crosses = (from.z - NET) * (zt - NET) < 0;
  let t = T;
  let out: ShotVel = { vx: 0, vy: 0, vz: 0, T: t };
  for (let i = 0; i < 40; i++) {
    const vz = (zt - from.z) / t;
    const vy = (R - from.y) / t + 0.5 * g * t;
    const vx = (xt - from.x) / t - 0.5 * side * SIDE_ACC * t;
    out = { vx, vy, vz, T: t };
    if (!crosses || netHeight(from.y, from.z, vy, vz, g) - R >= NET_H + clear) break;
    t += 0.03;
  }
  return out;
}

/** Flight time that makes a shot catch the net (for unforced errors); null if impossible. */
export function netErrorT(from: { y: number; z: number }, zt: number, spin: number): number | null {
  const g = gravity(spin);
  const f = (NET - from.z) / (zt - from.z);
  if (f <= 0 || f >= 1) return null;
  const want = NET_H - 0.05;
  const t2 = (want - R - from.y * (1 - f)) / (0.5 * g * f * (1 - f));
  if (t2 <= 0.04) return null;
  return Math.sqrt(t2);
}

/**
 * A legal serve: first bounce on the server's half, then a landing at (xt, zt)
 * on the receiver's half, clearing the net by `clear` (negative => clips the cord).
 */
export function solveServe(from: { x: number; y: number; z: number }, xt: number, zt: number, server: Side, clear: number): ShotVel {
  let best: ShotVel = { vx: 0, vy: 0, vz: 0, T: 1 };
  let bestErr = Infinity;
  for (let T2 = 0.3; T2 <= 1.4; T2 += 0.005) {
    const vy2 = 0.5 * G * T2;
    const a = vy2 / E;
    const disc = a * a - 2 * G * (from.y - R);
    if (disc < 0) continue;
    const T1 = (a - Math.sqrt(disc)) / G;
    if (T1 <= 0.02) continue;
    const vz = (zt - from.z) / (T1 + T2);
    const zb = from.z + vz * T1;
    const own = server === "P" ? zb > 0.12 && zb < NET - 0.15 : zb > NET + 0.15 && zb < L - 0.12;
    if (!own) continue;
    const vy0 = G * T1 - a;
    const cand = { vx: (xt - from.x) / (T1 + T2), vy: vy0, vz, T: T1 + T2 };
    const tn = (NET - zb) / vz;
    const margin = R + vy2 * tn - 0.5 * G * tn * tn - R - NET_H;
    if (clear >= 0) {
      best = cand;
      if (margin >= clear) return cand;
    } else if (Math.abs(margin - clear) < bestErr) {
      // Deliberate net-cord serve: closest match to the requested (negative) clearance.
      bestErr = Math.abs(margin - clear);
      best = cand;
    }
  }
  return best;
}

export interface Prediction { ok: boolean; x: number; y: number; z: number; t: number }

/**
 * Simulate ahead: where will the ball be when, after bouncing on `side`, it
 * reaches the plane z = planeZ? If it would bounce twice first, return its apex.
 */
export function predict(b: Ball, side: Side, planeZ: number, maxT = 3): Prediction {
  const c: Ball = { ...b };
  const dt = 1 / 240;
  const ev: BallEvent[] = [];
  let bounced = false;
  let apex: Prediction | null = null;
  for (let t = 0; t < maxT; t += dt) {
    ev.length = 0;
    const vyBefore = c.vy;
    step(c, dt, ev);
    for (const e of ev) {
      if (e.kind === "table" && e.side === side) {
        if (bounced) return apex ?? { ok: true, x: c.x, y: c.y, z: c.z, t };
        bounced = true;
      } else if (e.kind === "floor") {
        return { ok: false, x: c.x, y: c.y, z: c.z, t };
      }
    }
    if (bounced && !apex && vyBefore > 0 && c.vy <= 0) apex = { ok: true, x: c.x, y: c.y, z: c.z, t };
    const crossed = side === "C" ? c.z >= planeZ : c.z <= planeZ;
    if (crossed) return { ok: bounced, x: c.x, y: c.y, z: c.z, t };
  }
  return { ok: false, x: c.x, y: c.y, z: c.z, t: maxT };
}
