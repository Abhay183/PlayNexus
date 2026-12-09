import { canvasGame, clamp, PALETTE, type CanvasApi } from "../engine/canvas-game";
import { HOLES, TOTAL_PAR, holePoints, strokeCap, type Gate, type HoleDef, type Mill, type Zone } from "./holes";

/**
 * Putt Paradise – 9-hole top-down mini golf.
 *
 * Scoring (HIGHER_IS_BETTER):
 *   hole points = max(0, 100 + 40 × (par − strokes)) + 200 if the hole is aced (1 stroke).
 *   Water adds a 1-stroke penalty. At par + 4 strokes the ball is "picked up" (scored as par + 4 → 0 pts).
 *   won = total strokes ≤ total par (28).
 *
 * Anti-cheat derivation:
 *   maxScore: a hole-in-one on every hole is the theoretical ceiling:
 *     par 2: 100 + 40 + 200 = 340 (×2), par 3: 380 (×4), par 4: 420 (×3) → 680 + 1520 + 1260 = 3460.
 *   maxScorePerSecond: every hole costs at least the skippable intro (0.5 s), a putt that rolls to the cup
 *     (≥ ~0.4 s) and the unskippable cup celebration (2.0 s, 2.8 s for an ace) → ≥ 2.9 s per hole, plus the
 *     2.6 s round-complete banner. A perfect 3460 needs ≥ 9 × 3.7 + 2.6 ≈ 36 s → ~96 pts/s; 160 leaves ample headroom
 *     (launcher countdown time is extra) while still rejecting forged scores.
 *   minSessionSec: the run only ends after all 9 holes, which takes ≥ ~30 s even when perfect → 20.
 */

const W = 960;
const H = 600;
const R = 7;
const CUP_R = 11;
const MAX_SPEED = 1100;
const DRAG_MAX = 190;
const BASE_A = 170;
const BASE_K = 0.85;
const SAND_A = 950;
const SAND_K = 2.6;
const STOP_V = 7;
const COURSE_TOP = 60;
const CARD_Y = 552;

const CFG = {
  EASY: { fric: 1.25, guide: 480, bounces: 2, capture: 420, mover: 0.7 },
  NORMAL: { fric: 1, guide: 280, bounces: 1, capture: 340, mover: 1 },
  HARD: { fric: 0.78, guide: 130, bounces: 0, capture: 290, mover: 1.45 },
} as const;

type Cfg = (typeof CFG)[keyof typeof CFG];
type Phase = "intro" | "play" | "sunk" | "splash" | "pickup" | "final";

interface Seg { ax: number; ay: number; bx: number; by: number; r: number; e: number; bump: number }
interface OneWay { ax: number; ay: number; bx: number; by: number; dx: number; dy: number }
interface Ball { x: number; y: number; vx: number; vy: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; grav: number; rect?: boolean; rot?: number }
interface Banner { title: string; sub: string; color: string; t: number; dur: number; big?: boolean }
interface Tone { t: number; f: number; ms: number; type: OscillatorType; vol: number; slide?: number }

interface S {
  cfg: Cfg;
  idx: number;
  hole: HoleDef;
  segs: Seg[];
  ones: OneWay[];
  ball: Ball;
  rolling: boolean;
  lastPos: { x: number; y: number };
  strokes: number;
  phase: Phase;
  phaseT: number;
  holeT: number;
  anim: number;
  aim: number;
  power: number;
  charging: boolean;
  chargeT: number;
  drag: { x: number; y: number } | null;
  cards: (number | null)[];
  points: number[];
  total: number;
  totalStrokes: number;
  particles: Particle[];
  trail: { x: number; y: number }[];
  banner: Banner | null;
  sfx: Tone[];
  cdWall: number;
  cdMover: number;
  cdSand: number;
  powerStep: number;
  aimAcc: number;
  inSand: boolean;
  onSlope: boolean;
  slowT: number;
  lipLock: boolean;
  sinkT: number;
  bumpFlash: number[];
  ended: boolean;
  putted: boolean;
}

/* ---------------- geometry helpers ---------------- */

function inZone(z: Zone, x: number, y: number) {
  if (z.t === "rect") return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
  return (x - z.x) ** 2 + (y - z.y) ** 2 <= z.r * z.r;
}

function polySegs(pts: number[], closed: boolean, r: number, e: number, out: Seg[]) {
  const n = pts.length / 2;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    out.push({ ax: pts[i * 2], ay: pts[i * 2 + 1], bx: pts[j * 2], by: pts[j * 2 + 1], r, e, bump: -1 });
  }
}

function buildSegs(h: HoleDef): Seg[] {
  const out: Seg[] = [];
  polySegs(h.bounds, true, 6, 0.72, out);
  for (const b of h.blocks ?? []) polySegs(b, true, 3, 0.72, out);
  for (const r of h.rails ?? []) polySegs(r, false, 5, 0.72, out);
  (h.bumpers ?? []).forEach(([ax, ay, bx, by], i) => out.push({ ax, ay, bx, by, r: 6, e: 0.95, bump: i }));
  return out;
}

function millSeg(m: Mill, t: number, mul: number) {
  const a = m.phase + m.speed * mul * t;
  const c = Math.cos(a) * m.len, sn = Math.sin(a) * m.len;
  return { ax: m.x - c, ay: m.y - sn, bx: m.x + c, by: m.y + sn, w: m.speed * mul };
}

function gateOpen(gt: Gate, t: number, mul: number) {
  return clamp(0.5 + 0.8 * Math.sin(gt.speed * mul * t + gt.phase), 0, 1);
}

function gateSeg(gt: Gate, t: number, mul: number) {
  const o = gateOpen(gt, t, mul) * gt.travel;
  return { ax: gt.ax + gt.dx * o, ay: gt.ay + gt.dy * o, bx: gt.bx + gt.dx * o, by: gt.by + gt.dy * o };
}

/**
 * Resolve ball vs. capsule (segment with half-thickness `rad`). Optional surface velocity (sv) and
 * rotation (omega about cx, cy) for moving obstacles. Returns impact speed (>0), 0 for resting contact, -1 for none.
 */
function collideSeg(
  b: Ball, ax: number, ay: number, bx: number, by: number, rad: number, e: number,
  svx = 0, svy = 0, omega = 0, cx = 0, cy = 0,
): number {
  const abx = bx - ax, aby = by - ay;
  const L2 = abx * abx + aby * aby;
  const t = L2 ? clamp(((b.x - ax) * abx + (b.y - ay) * aby) / L2, 0, 1) : 0;
  const px = ax + abx * t, py = ay + aby * t;
  let nx = b.x - px, ny = b.y - py;
  const min = R + rad;
  const d2 = nx * nx + ny * ny;
  if (d2 >= min * min) return -1;
  const vx = svx - omega * (py - cy), vy = svy + omega * (px - cx);
  const d = Math.sqrt(d2);
  if (d < 1e-6) {
    const l = Math.sqrt(L2) || 1;
    nx = -aby / l; ny = abx / l;
    if (nx * (b.vx - vx) + ny * (b.vy - vy) > 0) { nx = -nx; ny = -ny; }
  } else { nx /= d; ny /= d; }
  b.x = px + nx * min; b.y = py + ny * min;
  const vn = (b.vx - vx) * nx + (b.vy - vy) * ny;
  if (vn < 0) {
    b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
    return -vn;
  }
  return 0;
}

function collideCircle(b: Ball, cx: number, cy: number, cr: number, e: number): number {
  const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy), min = R + cr;
  if (d >= min) return -1;
  const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
  b.x = cx + nx * min; b.y = cy + ny * min;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) { b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny; return -vn; }
  return 0;
}

function collideOneWay(b: Ball, o: OneWay, e: number): number {
  const side = (b.x - o.ax) * o.dx + (b.y - o.ay) * o.dy;
  if (side <= 0 || b.vx * o.dx + b.vy * o.dy >= 0) return -1;
  return collideSeg(b, o.ax, o.ay, o.bx, o.by, 4, e);
}

/** Trace the aim guide against static geometry, reflecting up to `bounces` times. */
function traceGuide(s: S, angle: number, length: number, bounces: number) {
  const ghost: Ball = { x: s.ball.x, y: s.ball.y, vx: Math.cos(angle), vy: Math.sin(angle) };
  const pts: { x: number; y: number }[] = [];
  const step = 3;
  let travelled = 0, nextDot = 12, left = bounces;
  while (travelled < length) {
    ghost.x += ghost.vx * step; ghost.y += ghost.vy * step;
    travelled += step;
    let hit = false;
    for (const sg of s.segs) if (collideSeg(ghost, sg.ax, sg.ay, sg.bx, sg.by, sg.r, 1) > 0) hit = true;
    for (const o of s.ones) if (collideOneWay(ghost, o, 1) > 0) hit = true;
    for (const [px, py, pr] of s.hole.posts ?? []) if (collideCircle(ghost, px, py, pr, 1) > 0) hit = true;
    if (hit) {
      const l = Math.hypot(ghost.vx, ghost.vy) || 1;
      ghost.vx /= l; ghost.vy /= l;
      pts.push({ x: ghost.x, y: ghost.y });
      if (--left < 0) break;
    }
    if (travelled >= nextDot) { pts.push({ x: ghost.x, y: ghost.y }); nextDot += 14; }
  }
  return pts;
}

/* ---------------- game flow ---------------- */

function loadHole(s: S, idx: number) {
  const h = HOLES[idx];
  s.idx = idx;
  s.hole = h;
  s.segs = buildSegs(h);
  s.ones = (h.oneWays ?? []).map(([ax, ay, bx, by, dx, dy]) => ({ ax, ay, bx, by, dx, dy }));
  s.ball = { x: h.tee[0], y: h.tee[1], vx: 0, vy: 0 };
  s.lastPos = { x: h.tee[0], y: h.tee[1] };
  s.rolling = false;
  s.strokes = 0;
  s.holeT = 0;
  s.phase = "intro";
  s.phaseT = 0;
  s.aim = Math.atan2(h.cup[1] - h.tee[1], h.cup[0] - h.tee[0]);
  s.power = 0;
  s.charging = false;
  s.drag = null;
  s.trail = [];
  s.inSand = false;
  s.onSlope = false;
  s.slowT = 0;
  s.lipLock = false;
  s.sinkT = 0;
  s.bumpFlash = (h.bumpers ?? []).map(() => 0);
  s.banner = { title: `HOLE ${idx + 1}`, sub: h.name, color: PALETTE.amber, t: 1.7, dur: 1.7, big: true };
}

function queueTone(s: S, t: number, f: number, ms: number, type: OscillatorType = "sine", vol = 0.25, slide?: number) {
  s.sfx.push({ t, f, ms, type, vol, slide });
}

function burst(s: S, x: number, y: number, n: number, colors: string[], speed: number, grav: number, size = 3, rect = false) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    const max = 0.6 + Math.random() * 0.8;
    s.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max,
      color: colors[i % colors.length], size: size * (0.6 + Math.random() * 0.8), grav, rect, rot: Math.random() * 6,
    });
  }
}

function putt(s: S, api: CanvasApi) {
  if (s.phase !== "play" || s.rolling) return;
  const p = s.power;
  s.power = 0;
  s.charging = false;
  if (p < 0.04) return;
  s.strokes++;
  s.putted = true;
  s.lastPos = { x: s.ball.x, y: s.ball.y };
  const sp = 40 + (MAX_SPEED - 40) * p;
  s.ball.vx = Math.cos(s.aim) * sp;
  s.ball.vy = Math.sin(s.aim) * sp;
  s.rolling = true;
  s.slowT = 0;
  s.lipLock = false;
  const f = 170 + 430 * p;
  api.ctx.sound.tone(f, 90, { type: "triangle", volume: 0.28 + 0.3 * p, slideTo: f * 0.62 });
  api.ctx.sound.tone(f * 2.2, 35, { type: "square", volume: 0.06 + 0.08 * p });
  burst(s, s.ball.x, s.ball.y, 6 + Math.round(p * 8), ["rgba(255,255,255,0.8)", "#B8F5D0"], 60 + 120 * p, 0, 2);
}

function finishHole(s: S, strokes: number, api: CanvasApi) {
  const par = s.hole.par;
  const pts = holePoints(par, strokes);
  s.cards[s.idx] = strokes;
  s.points[s.idx] = pts;
  s.total += pts;
  s.totalStrokes += strokes;
  api.setScore(s.total);
  return pts;
}

function sink(s: S, api: CanvasApi) {
  const h = s.hole;
  s.phase = "sunk";
  s.phaseT = 0;
  s.rolling = false;
  s.sinkT = 0;
  s.ball.vx = 0; s.ball.vy = 0;
  s.drag = null; s.charging = false;
  const pts = finishHole(s, s.strokes, api);
  const diff = s.strokes - h.par;
  const ace = s.strokes === 1;
  const names: Record<number, string> = { [-3]: "ALBATROSS!", [-2]: "EAGLE!", [-1]: "BIRDIE!", 0: "PAR", 1: "BOGEY", 2: "DOUBLE BOGEY" };
  const title = ace ? "HOLE IN ONE!" : names[diff] ?? `+${diff}`;
  const color = ace ? "#FFD95A" : diff < 0 ? PALETTE.green : diff === 0 ? PALETTE.cyan : diff <= 1 ? PALETTE.amber : PALETTE.red;
  s.banner = { title, sub: `${s.strokes} stroke${s.strokes === 1 ? "" : "s"}  ·  +${pts} pts`, color, t: ace ? 2.8 : 2, dur: ace ? 2.8 : 2, big: ace };
  const [cx, cy] = h.cup;
  // cup drop: hollow plunk + rattle
  api.ctx.sound.tone(560, 70, { type: "sine", volume: 0.35, slideTo: 240 });
  queueTone(s, 0.08, 330, 60, "triangle", 0.25, 200);
  queueTone(s, 0.16, 300, 40, "triangle", 0.15);
  if (ace) {
    api.ctx.sound.play("achievement");
    [523, 659, 784, 1047, 1319].forEach((f, i) => queueTone(s, 0.3 + i * 0.11, f, 160, "triangle", 0.3));
    queueTone(s, 0.95, 1568, 420, "sine", 0.28);
    queueTone(s, 0.95, 784, 420, "triangle", 0.2);
    burst(s, cx, cy, 90, ["#FFD95A", PALETTE.green, PALETTE.cyan, PALETTE.violet, PALETTE.red, "#FFFFFF"], 520, 380, 5, true);
    s.ball.x = cx; s.ball.y = cy;
  } else if (diff < 0) {
    api.ctx.sound.play("coin");
    queueTone(s, 0.3, 784, 120, "triangle", 0.22);
    queueTone(s, 0.42, 1047, 200, "triangle", 0.22);
    burst(s, cx, cy, 45, [PALETTE.green, PALETTE.cyan, "#FFD95A", "#FFFFFF"], 360, 300, 4, true);
  } else {
    api.ctx.sound.play("score");
    burst(s, cx, cy, 16, ["#FFFFFF", PALETTE.green], 160, 120, 3);
  }
}

function pickUp(s: S, api: CanvasApi) {
  s.phase = "pickup";
  s.phaseT = 0;
  s.rolling = false;
  s.ball.vx = 0; s.ball.vy = 0;
  s.drag = null; s.charging = false;
  const cap = strokeCap(s.hole.par);
  finishHole(s, cap, api);
  s.banner = { title: "PICKED UP", sub: `Stroke limit reached · scored ${cap} (+0 pts)`, color: PALETTE.red, t: 1.9, dur: 1.9 };
  api.ctx.sound.play("lose");
}

function splash(s: S, api: CanvasApi) {
  s.phase = "splash";
  s.phaseT = 0;
  s.rolling = false;
  s.drag = null; s.charging = false;
  burst(s, s.ball.x, s.ball.y, 30, ["#8FD8FF", "#FFFFFF", "#3FA9F5"], 220, 420, 3);
  s.ball.vx = 0; s.ball.vy = 0;
  api.ctx.sound.play("whoosh");
  api.ctx.sound.tone(900, 260, { type: "sine", volume: 0.3, slideTo: 140 });
  queueTone(s, 0.12, 420, 120, "sine", 0.15, 180);
}

function nextHole(s: S, api: CanvasApi) {
  if (s.idx + 1 < HOLES.length) {
    loadHole(s, s.idx + 1);
    return;
  }
  s.phase = "final";
  s.phaseT = 0;
  const diff = s.totalStrokes - TOTAL_PAR;
  const won = diff <= 0;
  s.banner = {
    title: won ? "ROUND COMPLETE!" : "ROUND COMPLETE",
    sub: `${s.totalStrokes} strokes (${diff === 0 ? "E" : diff > 0 ? `+${diff}` : diff}) · ${s.total} pts`,
    color: won ? PALETTE.green : PALETTE.amber, t: 2.6, dur: 2.6, big: true,
  };
  api.ctx.sound.play(won ? "win" : "levelup");
  if (won) burst(s, W / 2, H / 2 - 40, 70, [PALETTE.green, "#FFD95A", PALETTE.cyan, PALETTE.violet], 480, 360, 5, true);
}

function stopBall(s: S, api: CanvasApi) {
  s.ball.vx = 0; s.ball.vy = 0;
  s.rolling = false;
  s.slowT = 0;
  if (s.phase === "play" && s.strokes >= strokeCap(s.hole.par)) { pickUp(s, api); return; }
  const [cx, cy] = s.hole.cup;
  s.aim = Math.atan2(cy - s.ball.y, cx - s.ball.x);
}

function substep(s: S, h: number, t: number, api: CanvasApi) {
  const b = s.ball, hole = s.hole, mul = s.cfg.mover;
  if (s.rolling) {
    let fx = 0, fy = 0, onSlope = false;
    for (const sl of hole.slopes ?? []) {
      if (b.x >= sl.x && b.x <= sl.x + sl.w && b.y >= sl.y && b.y <= sl.y + sl.h) { fx += sl.fx; fy += sl.fy; onSlope = true; }
    }
    s.onSlope = onSlope;
    const sand = (hole.sand ?? []).some((z) => inZone(z, b.x, b.y));
    if (sand && !s.inSand && s.cdSand <= 0 && Math.hypot(b.vx, b.vy) > 60) {
      api.ctx.sound.play("thud");
      api.ctx.sound.tone(180, 120, { type: "sawtooth", volume: 0.08, slideTo: 90 });
      burst(s, b.x, b.y, 10, ["#F2D7A0", "#D8B676"], 90, 60, 2.5);
      s.cdSand = 0.25;
    }
    s.inSand = sand;
    b.vx += fx * h; b.vy += fy * h;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const a = (BASE_A + (sand ? SAND_A : 0)) * s.cfg.fric;
      const k = (BASE_K + (sand ? SAND_K : 0)) * s.cfg.fric;
      const ns = Math.max(0, sp - (a + k * sp) * h);
      b.vx *= ns / sp; b.vy *= ns / sp;
    }
    b.x += b.vx * h; b.y += b.vy * h;
  }

  // moving obstacles (can also knock a resting ball)
  let moverHit = -1;
  for (const m of hole.mills ?? []) {
    const sg = millSeg(m, t, mul);
    moverHit = Math.max(moverHit, collideSeg(b, sg.ax, sg.ay, sg.bx, sg.by, 5, 0.6, 0, 0, sg.w, m.x, m.y));
  }
  for (const gt of hole.gates ?? []) {
    const a = gateSeg(gt, t, mul), p = gateSeg(gt, t - h, mul);
    const vx = (a.ax - p.ax) / h, vy = (a.ay - p.ay) / h;
    moverHit = Math.max(moverHit, collideSeg(b, a.ax, a.ay, a.bx, a.by, 5, 0.6, vx, vy));
  }
  if (moverHit >= 0) {
    if (!s.rolling && Math.hypot(b.vx, b.vy) > 4) { s.rolling = true; s.drag = null; s.charging = false; s.power = 0; }
    if (moverHit > 50 && s.cdMover <= 0) {
      api.ctx.sound.play("hit");
      s.cdMover = 0.25;
    }
  }

  // static geometry
  let wallHit = 0, bumpHit = -1;
  for (const sg of s.segs) {
    const imp = collideSeg(b, sg.ax, sg.ay, sg.bx, sg.by, sg.r, sg.e);
    if (imp > 0) {
      if (sg.bump >= 0) {
        // springy bumper kick along the contact normal (velocity already reflected)
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const boost = Math.min(160, 40 + imp * 0.25);
        b.vx += (b.vx / sp) * boost; b.vy += (b.vy / sp) * boost;
        bumpHit = sg.bump;
        s.bumpFlash[sg.bump] = 1;
      } else wallHit = Math.max(wallHit, imp);
    }
  }
  for (const o of s.ones) {
    const imp = collideOneWay(b, o, 0.9);
    if (imp > 0) wallHit = Math.max(wallHit, imp);
  }
  for (const [px, py, pr] of hole.posts ?? []) {
    const imp = collideCircle(b, px, py, pr, 0.8);
    if (imp > 0) wallHit = Math.max(wallHit, imp);
  }
  if (bumpHit >= 0 && s.cdWall <= 0) {
    api.ctx.sound.play("bounce");
    s.cdWall = 0.08;
  } else if (wallHit > 45 && s.cdWall <= 0) {
    const v = clamp(wallHit / 900, 0.06, 0.32);
    api.ctx.sound.tone(260 + Math.min(500, wallHit * 0.35), 45, { type: "square", volume: v, slideTo: 180 });
    s.cdWall = 0.07;
  }

  if (!s.rolling) return;

  // cup: capture only when slow enough, otherwise lip out
  const [cx, cy] = hole.cup;
  const dx = cx - b.x, dy = cy - b.y, d = Math.hypot(dx, dy);
  const sp = Math.hypot(b.vx, b.vy);
  if (d < CUP_R) {
    if (sp < s.cfg.capture) { b.x = cx - dx * 0.5; b.y = cy - dy * 0.5; sink(s, api); return; }
    if (!s.lipLock) {
      s.lipLock = true;
      const cross = b.vx * dy - b.vy * dx;
      const off = Math.abs(cross) / (sp || 1);
      const ang = (0.12 + 0.35 * (off / CUP_R)) * (cross >= 0 ? -1 : 1);
      const c = Math.cos(ang), sn = Math.sin(ang);
      const nvx = (b.vx * c - b.vy * sn) * 0.8, nvy = (b.vx * sn + b.vy * c) * 0.8;
      b.vx = nvx; b.vy = nvy;
      api.ctx.sound.play("pop");
      s.banner = { title: "LIP OUT", sub: "Too fast to drop", color: PALETTE.amber, t: 0.9, dur: 0.9 };
    }
  } else if (d > CUP_R + R + 2) s.lipLock = false;
  if (d < CUP_R + 7 && d > 0.01 && sp < s.cfg.capture) {
    b.vx += (dx / d) * 520 * h; b.vy += (dy / d) * 520 * h;
  }

  if ((hole.water ?? []).some((z) => inZone(z, b.x, b.y))) { splash(s, api); return; }

  if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || b.x < 0 || b.x > W || b.y < 0 || b.y > H) {
    b.x = s.lastPos.x; b.y = s.lastPos.y;
    stopBall(s, api);
  }
}

function stepPhysics(s: S, dt: number, api: CanvasApi) {
  const b = s.ball;
  const sp = Math.hypot(b.vx, b.vy);
  const n = clamp(Math.ceil((sp * dt + 220 * dt * s.cfg.mover) / 1.5), 1, 80);
  const h = dt / n;
  const t0 = s.holeT;
  for (let i = 1; i <= n; i++) {
    substep(s, h, t0 + i * h, api);
    if (s.phase !== "play") break;
  }
  s.holeT = t0 + dt;
  if (s.phase !== "play" || !s.rolling) return;
  const v = Math.hypot(b.vx, b.vy);
  if (v < STOP_V && !s.onSlope) stopBall(s, api);
  else if (s.onSlope && v < 18) {
    s.slowT += dt;
    if (s.slowT > 0.6) stopBall(s, api);
  } else s.slowT = 0;
}

/* ---------------- rendering ---------------- */

const DECOR = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 46 }, () => ({ x: rnd() * W, y: COURSE_TOP + rnd() * (CARD_Y - COURSE_TOP), r: 14 + rnd() * 26, hue: rnd() }));
})();

function tracePoly(g: CanvasRenderingContext2D, pts: number[], closed = true) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  if (closed) g.closePath();
}

function traceZone(g: CanvasRenderingContext2D, z: Zone) {
  g.beginPath();
  if (z.t === "rect") g.roundRect(z.x, z.y, z.w, z.h, 6);
  else g.arc(z.x, z.y, z.r, 0, Math.PI * 2);
}

function drawRail(g: CanvasRenderingContext2D, pts: number[], closed: boolean, width: number) {
  g.lineJoin = "round"; g.lineCap = "round";
  tracePoly(g, pts, closed);
  g.strokeStyle = "rgba(4,20,12,0.65)"; g.lineWidth = width + 5; g.stroke();
  g.strokeStyle = "#E9E2CF"; g.lineWidth = width; g.stroke();
  g.save(); g.translate(-1, -1.5);
  tracePoly(g, pts, closed);
  g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = Math.max(1.5, width * 0.28); g.stroke();
  g.restore();
}

function drawCourse(s: S, g: CanvasRenderingContext2D) {
  const h = s.hole, t = s.anim;
  // drop shadow + turf
  g.save();
  g.shadowColor = "rgba(0,0,0,0.65)"; g.shadowBlur = 34; g.shadowOffsetY = 12;
  tracePoly(g, h.bounds); g.fillStyle = "#0F5A31"; g.fill();
  g.restore();
  g.save();
  tracePoly(g, h.bounds); g.clip();
  const turf = g.createLinearGradient(0, COURSE_TOP, W, CARD_Y);
  turf.addColorStop(0, "#33C46F"); turf.addColorStop(1, "#14894A");
  g.fillStyle = turf; g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(255,255,255,0.05)";
  for (let x = -H; x < W + H; x += 64) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 0); g.lineTo(x + 32 - H * 0.6, H); g.lineTo(x - H * 0.6, H); g.closePath(); g.fill();
  }
  const vg = g.createRadialGradient(W / 2, 300, 120, W / 2, 300, 620);
  vg.addColorStop(0, "rgba(255,255,255,0.05)"); vg.addColorStop(1, "rgba(0,30,10,0.28)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);

  // slopes: shaded ramp + drifting chevrons in the push direction
  for (const sl of h.slopes ?? []) {
    const len = Math.hypot(sl.fx, sl.fy) || 1, ux = sl.fx / len, uy = sl.fy / len;
    const cx = sl.x + sl.w / 2, cy = sl.y + sl.h / 2;
    const half = Math.abs(ux) * sl.w / 2 + Math.abs(uy) * sl.h / 2;
    const gr = g.createLinearGradient(cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half);
    gr.addColorStop(0, "rgba(255,255,255,0.10)"); gr.addColorStop(1, "rgba(0,25,10,0.30)");
    g.fillStyle = gr; g.fillRect(sl.x, sl.y, sl.w, sl.h);
    g.save();
    g.beginPath(); g.rect(sl.x, sl.y, sl.w, sl.h); g.clip();
    const off = (t * 26) % 40;
    g.strokeStyle = "rgba(230,255,240,0.28)"; g.lineWidth = 3; g.lineCap = "round"; g.lineJoin = "round";
    const ang = Math.atan2(uy, ux);
    for (let gx = sl.x - 40; gx < sl.x + sl.w + 40; gx += 40) {
      for (let gy = sl.y - 40; gy < sl.y + sl.h + 40; gy += 40) {
        const px = gx + 20 + ux * off, py = gy + 20 + uy * off;
        g.save(); g.translate(px, py); g.rotate(ang);
        g.beginPath(); g.moveTo(-5, -8); g.lineTo(4, 0); g.lineTo(-5, 8); g.stroke();
        g.restore();
      }
    }
    g.restore();
  }

  // sand
  for (const z of h.sand ?? []) {
    const zx = z.t === "rect" ? z.x + z.w / 2 : z.x, zy = z.t === "rect" ? z.y + z.h / 2 : z.y;
    const zr = z.t === "rect" ? Math.max(z.w, z.h) / 2 : z.r;
    const sg = g.createRadialGradient(zx - zr * 0.3, zy - zr * 0.3, 2, zx, zy, zr * 1.1);
    sg.addColorStop(0, "#F6E2B0"); sg.addColorStop(1, "#CFA866");
    g.save(); g.shadowColor = "rgba(0,0,0,0.3)"; g.shadowBlur = 8;
    traceZone(g, z); g.fillStyle = sg; g.fill(); g.restore();
    g.fillStyle = "rgba(140,100,40,0.35)";
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399, rr = zr * 0.85 * Math.sqrt((i + 0.5) / 26);
      g.fillRect(zx + Math.cos(a) * rr, zy + Math.sin(a) * rr, 2, 2);
    }
    traceZone(g, z); g.strokeStyle = "rgba(255,240,200,0.55)"; g.lineWidth = 2; g.stroke();
  }

  // water with animated ripples
  for (const z of h.water ?? []) {
    g.save();
    traceZone(g, z); g.clip();
    const wg = g.createLinearGradient(0, COURSE_TOP, 0, CARD_Y);
    wg.addColorStop(0, "#2F9CF0"); wg.addColorStop(1, "#1557B0");
    g.fillStyle = wg; g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 2;
    const bx = z.t === "rect" ? z.x : z.x - z.r, by = z.t === "rect" ? z.y : z.y - z.r;
    const bw = z.t === "rect" ? z.w : z.r * 2, bh = z.t === "rect" ? z.h : z.r * 2;
    for (let yy = by + 10; yy < by + bh; yy += 18) {
      g.beginPath();
      for (let xx = bx; xx <= bx + bw; xx += 6) {
        const y2 = yy + Math.sin(xx * 0.06 + t * 2.2 + yy * 0.1) * 2.5;
        if (xx === bx) g.moveTo(xx, y2); else g.lineTo(xx, y2);
      }
      g.stroke();
    }
    g.restore();
    traceZone(g, z); g.strokeStyle = "rgba(190,235,255,0.75)"; g.lineWidth = 3; g.stroke();
  }

  // tee mat
  const [tx, ty] = h.tee;
  g.fillStyle = "rgba(0,40,20,0.35)"; g.beginPath(); g.roundRect(tx - 20, ty - 20, 40, 40, 8); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.25)"; g.lineWidth = 1.5; g.stroke();

  // cup
  const [cx, cy] = h.cup;
  g.fillStyle = "rgba(255,255,255,0.85)"; g.beginPath(); g.arc(cx, cy, CUP_R + 2.5, 0, Math.PI * 2); g.fill();
  const cg = g.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, CUP_R);
  cg.addColorStop(0, "#000000"); cg.addColorStop(1, "#1B2A22");
  g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, CUP_R, 0, Math.PI * 2); g.fill();
  g.restore();

  // sliding gates (drawn under rails so the retracted part hides inside the wall)
  for (const gt of h.gates ?? []) {
    const sg = gateSeg(gt, s.holeT, s.cfg.mover);
    g.lineCap = "round";
    g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 14;
    g.beginPath(); g.moveTo(sg.ax, sg.ay); g.lineTo(sg.bx, sg.by); g.stroke();
    g.strokeStyle = PALETTE.amber; g.lineWidth = 10; g.stroke();
    g.save(); g.setLineDash([9, 9]); g.lineCap = "butt"; g.strokeStyle = "#2A1E08"; g.lineWidth = 10; g.stroke(); g.restore();
  }

  drawRail(g, h.bounds, true, 10);
  for (const r of h.rails ?? []) drawRail(g, r, false, 9);
  for (const b of h.blocks ?? []) {
    g.save(); g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 12; g.shadowOffsetY = 6;
    tracePoly(g, b);
    const bg = g.createLinearGradient(0, b[1], 0, b[5]);
    bg.addColorStop(0, "#36507A"); bg.addColorStop(1, "#1F2C48");
    g.fillStyle = bg; g.fill(); g.restore();
    tracePoly(g, b); g.strokeStyle = "#E9E2CF"; g.lineWidth = 6; g.lineJoin = "round"; g.stroke();
  }
  for (const [px, py, pr] of h.posts ?? []) {
    g.save(); g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 8; g.shadowOffsetY = 4;
    const pg = g.createRadialGradient(px - pr * 0.4, py - pr * 0.4, 1, px, py, pr);
    pg.addColorStop(0, "#4A6494"); pg.addColorStop(1, "#1C2742");
    g.fillStyle = pg; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill(); g.restore();
    g.strokeStyle = "#E9E2CF"; g.lineWidth = 3.5; g.beginPath(); g.arc(px, py, pr - 1.5, 0, Math.PI * 2); g.stroke();
    g.fillStyle = PALETTE.cyan; g.beginPath(); g.arc(px, py, Math.max(2, pr * 0.28), 0, Math.PI * 2); g.fill();
  }
  (h.bumpers ?? []).forEach(([ax, ay, bx, by], i) => {
    const f = s.bumpFlash[i] ?? 0;
    g.save(); g.lineCap = "round";
    g.shadowColor = PALETTE.violet; g.shadowBlur = 14 + f * 20;
    g.strokeStyle = f > 0 ? "#C4B0FF" : PALETTE.violet; g.lineWidth = 12 + f * 3;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    g.shadowBlur = 0; g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 3; g.stroke();
    g.restore();
  });
  for (const o of s.ones) {
    g.save(); g.lineCap = "round";
    g.shadowColor = PALETTE.cyan; g.shadowBlur = 12;
    g.strokeStyle = "rgba(0,212,255,0.85)"; g.lineWidth = 8;
    g.beginPath(); g.moveTo(o.ax, o.ay); g.lineTo(o.bx, o.by); g.stroke();
    g.restore();
    const len = Math.hypot(o.bx - o.ax, o.by - o.ay), n = Math.max(2, Math.floor(len / 30));
    const pulse = 0.55 + 0.45 * Math.sin(t * 4);
    g.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`; g.lineWidth = 3; g.lineCap = "round"; g.lineJoin = "round";
    const ang = Math.atan2(o.dy, o.dx);
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      const px = o.ax + (o.bx - o.ax) * k + o.dx * 10, py = o.ay + (o.by - o.ay) * k + o.dy * 10;
      g.save(); g.translate(px, py); g.rotate(ang);
      g.beginPath(); g.moveTo(-4, -6); g.lineTo(3, 0); g.lineTo(-4, 6); g.stroke();
      g.restore();
    }
  }
}

function drawMovers(s: S, g: CanvasRenderingContext2D) {
  for (const m of s.hole.mills ?? []) {
    const sg = millSeg(m, s.holeT, s.cfg.mover);
    g.save();
    g.lineCap = "round";
    g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = 10; g.shadowOffsetY = 6;
    g.strokeStyle = "#FF4D6D"; g.lineWidth = 11;
    g.beginPath(); g.moveTo(sg.ax, sg.ay); g.lineTo(sg.bx, sg.by); g.stroke();
    g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.setLineDash([8, 10]); g.lineCap = "butt"; g.strokeStyle = "#FFFFFF"; g.lineWidth = 11; g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#2A3350"; g.beginPath(); g.arc(m.x, m.y, 9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#E9E2CF"; g.lineWidth = 3; g.stroke();
    g.restore();
  }
}

function drawFlag(s: S, g: CanvasRenderingContext2D) {
  const [cx, cy] = s.hole.cup;
  const near = Math.hypot(s.ball.x - cx, s.ball.y - cy);
  const alpha = s.phase === "sunk" ? 1 : clamp((near - 26) / 60, 0.22, 1);
  g.save(); g.globalAlpha = alpha;
  const top = cy - 50;
  g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 26, cy - 8); g.stroke();
  g.strokeStyle = "#F7F8FC"; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, top); g.stroke();
  const wv = Math.sin(s.anim * 5) * 3;
  g.fillStyle = PALETTE.red; g.shadowColor = PALETTE.red; g.shadowBlur = 10;
  g.beginPath(); g.moveTo(cx, top); g.quadraticCurveTo(cx + 15, top + 3 + wv, cx + 30, top + 9 + wv * 0.5);
  g.quadraticCurveTo(cx + 15, top + 13 + wv, cx, top + 18); g.closePath(); g.fill();
  g.shadowBlur = 0; g.fillStyle = "#FFFFFF"; g.font = "800 11px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(String(s.idx + 1), cx + 11, top + 9 + wv * 0.4);
  g.restore();
}

function drawBall(s: S, g: CanvasRenderingContext2D) {
  if (s.phase === "splash") return;
  const b = s.ball;
  let scale = 1;
  if (s.phase === "sunk") scale = clamp(1 - s.sinkT * 3, 0, 1);
  if (scale <= 0) return;
  // trail
  for (let i = 0; i < s.trail.length; i++) {
    const p = s.trail[i], k = (i + 1) / s.trail.length;
    g.fillStyle = `rgba(255,255,255,${0.16 * k})`;
    g.beginPath(); g.arc(p.x, p.y, R * k * 0.9, 0, Math.PI * 2); g.fill();
  }
  const r = R * scale;
  g.fillStyle = "rgba(0,0,0,0.35)"; g.beginPath(); g.ellipse(b.x + 2.5, b.y + 3.5, r, r * 0.8, 0, 0, Math.PI * 2); g.fill();
  const bg = g.createRadialGradient(b.x - r * 0.4, b.y - r * 0.45, 0.5, b.x, b.y, r);
  bg.addColorStop(0, "#FFFFFF"); bg.addColorStop(0.7, "#E8ECF6"); bg.addColorStop(1, "#A9B3CC");
  g.save(); g.shadowColor = "rgba(255,255,255,0.6)"; g.shadowBlur = 8;
  g.fillStyle = bg; g.beginPath(); g.arc(b.x, b.y, r, 0, Math.PI * 2); g.fill();
  g.restore();
}

function powerColor(p: number) {
  return p < 0.5 ? PALETTE.green : p < 0.8 ? PALETTE.amber : PALETTE.red;
}

function drawAim(s: S, g: CanvasRenderingContext2D) {
  if (s.phase !== "play" || s.rolling) return;
  const active = s.drag !== null || s.charging;
  const p = s.power;
  const len = s.cfg.guide * (active ? clamp(p, 0.22, 1) : 0.22);
  const pts = traceGuide(s, s.aim, len, s.cfg.bounces);
  pts.forEach((pt, i) => {
    const a = (1 - i / (pts.length + 2)) * (active ? 0.95 : 0.5);
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.beginPath(); g.arc(pt.x, pt.y, active ? 3 : 2.4, 0, Math.PI * 2); g.fill();
  });
  const b = s.ball;
  if (!active) {
    // idle: soft pulsing ring to invite a putt
    const pr = R + 7 + Math.sin(s.anim * 4) * 2;
    g.strokeStyle = "rgba(255,255,255,0.45)"; g.lineWidth = 2;
    g.beginPath(); g.arc(b.x, b.y, pr, 0, Math.PI * 2); g.stroke();
    return;
  }
  // slingshot band behind the ball
  if (s.drag) {
    const bx = b.x - Math.cos(s.aim) * p * 70, by = b.y - Math.sin(s.aim) * p * 70;
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 3; g.setLineDash([4, 5]);
    g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
    g.fillStyle = "rgba(255,255,255,0.5)"; g.beginPath(); g.arc(bx, by, 4, 0, Math.PI * 2); g.fill();
  }
  // power ring
  g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = 5;
  g.beginPath(); g.arc(b.x, b.y, R + 10, 0, Math.PI * 2); g.stroke();
  g.save(); g.strokeStyle = powerColor(p); g.shadowColor = powerColor(p); g.shadowBlur = 10; g.lineWidth = 5; g.lineCap = "round";
  g.beginPath(); g.arc(b.x, b.y, R + 10, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke(); g.restore();
}

function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = "rgba(9,11,20,0.72)"; g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 1; g.stroke();
}

/** True when the canvas is displayed small (phones): switch to a bigger, simpler HUD. */
const isCompact = (g: CanvasRenderingContext2D) => g.canvas.clientWidth > 0 && g.canvas.clientWidth < 640;

function cardColor(sc: number | null, par: number) {
  return sc === null ? "rgba(150,158,179,0.5)" : sc === 1 ? "#FFD95A" : sc < par ? PALETTE.green : sc === par ? PALETTE.text : sc >= strokeCap(par) ? PALETTE.red : PALETTE.amber;
}

function drawHudCompact(s: S, g: CanvasRenderingContext2D) {
  const h = s.hole;
  g.textBaseline = "middle";
  pill(g, 8, 4, W - 16, 54);
  g.textAlign = "left"; g.font = "900 34px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
  g.fillText(`HOLE ${s.idx + 1}/9`, 22, 32);
  g.textAlign = "center"; g.fillStyle = PALETTE.cyan;
  g.fillText(`PAR ${h.par}`, 395, 32);
  const cap = strokeCap(h.par);
  g.fillStyle = s.strokes >= cap - 1 ? PALETTE.red : PALETTE.text;
  g.fillText(`STROKES ${s.strokes}/${cap}`, 615, 32);
  g.textAlign = "right"; g.fillStyle = PALETTE.text;
  g.fillText(s.total.toLocaleString("en-US"), 936, 32);
  const y = CARD_Y - 2, ch = 48, cw = 88;
  pill(g, 8, y, W - 16, ch);
  HOLES.forEach((hd, i) => {
    const cx = 18 + i * cw;
    const cur = i === s.idx && s.phase !== "final";
    if (cur) {
      g.fillStyle = "rgba(34,201,138,0.2)"; g.beginPath(); g.roundRect(cx, y + 4, cw - 8, ch - 8, 8); g.fill();
      g.strokeStyle = PALETTE.green; g.lineWidth = 2; g.stroke();
    }
    const sc = s.cards[i];
    g.textAlign = "center"; g.font = "900 32px system-ui, sans-serif"; g.fillStyle = cardColor(sc, hd.par);
    g.fillText(sc === null ? (cur ? String(s.strokes || "·") : "–") : String(sc), cx + (cw - 8) / 2, y + ch / 2 + 1);
  });
  g.textAlign = "right"; g.font = "900 32px system-ui, sans-serif"; g.fillStyle = PALETTE.cyan;
  g.fillText(`Σ ${s.totalStrokes}`, 940, y + ch / 2 + 1);
}

function drawHud(s: S, g: CanvasRenderingContext2D) {
  if (isCompact(g)) { drawHudPower(s, g, false); drawHudCompact(s, g); return; }
  const h = s.hole;
  g.textBaseline = "middle";
  // left: hole + name
  pill(g, 12, 8, 330, 44);
  g.textAlign = "left";
  g.font = "900 22px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
  g.fillText(`HOLE ${s.idx + 1}`, 26, 31);
  g.font = "700 15px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  g.fillText("/ 9", 122, 32);
  g.font = "700 18px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
  g.fillText(h.name, 156, 31);
  // centre: par + strokes
  pill(g, 356, 8, 248, 44);
  g.textAlign = "center";
  g.font = "800 20px system-ui, sans-serif";
  g.fillStyle = PALETTE.cyan; g.fillText(`PAR ${h.par}`, 410, 31);
  const cap = strokeCap(h.par);
  const warn = s.strokes >= cap - 1;
  g.fillStyle = warn ? PALETTE.red : PALETTE.text;
  g.fillText(`STROKES ${s.strokes}`, 526, 26);
  g.font = "700 11px system-ui, sans-serif"; g.fillStyle = warn ? PALETTE.red : PALETTE.muted;
  g.fillText(`PICK-UP AT ${cap}`, 526, 44);
  // right: score
  pill(g, 618, 8, 330, 44);
  const diff = s.totalStrokes - HOLES.slice(0, s.cards.filter((c) => c !== null).length).reduce((a, x) => a + x.par, 0);
  g.textAlign = "left"; g.font = "700 15px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  g.fillText("SCORE", 634, 31);
  g.font = "900 22px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
  g.fillText(s.total.toLocaleString("en-US"), 694, 31);
  g.textAlign = "right"; g.font = "800 18px system-ui, sans-serif";
  g.fillStyle = diff < 0 ? PALETTE.green : diff === 0 ? PALETTE.cyan : PALETTE.amber;
  g.fillText(`${diff === 0 ? "E" : diff > 0 ? `+${diff}` : diff} vs par`, 934, 31);

  drawHudPower(s, g, true);
  drawScorecard(s, g);
}

function drawHudPower(s: S, g: CanvasRenderingContext2D, label: boolean) {
  const mx = 920, my = 150, mh = 300;
  const active = s.drag !== null || s.charging;
  g.fillStyle = "rgba(9,11,20,0.7)"; g.beginPath(); g.roundRect(mx, my, 22, mh, 11); g.fill();
  if (s.power > 0) {
    const ph = (mh - 6) * s.power;
    const pg = g.createLinearGradient(0, my + mh, 0, my);
    pg.addColorStop(0, PALETTE.green); pg.addColorStop(0.6, PALETTE.amber); pg.addColorStop(1, PALETTE.red);
    g.fillStyle = pg; g.beginPath(); g.roundRect(mx + 3, my + mh - 3 - ph, 16, ph, 8); g.fill();
  }
  if (!label) return;
  g.save(); g.translate(mx + 11, my + mh + 16); g.font = "800 10px system-ui, sans-serif"; g.textAlign = "center";
  g.fillStyle = active ? PALETTE.text : PALETTE.muted; g.fillText("POWER", 0, 0); g.restore();
}

function drawScorecard(s: S, g: CanvasRenderingContext2D) {
  const y = CARD_Y + 4, ch = 42;
  pill(g, 12, y, W - 24, ch);
  const x0 = 22, cw = 76;
  g.textAlign = "left"; g.font = "800 12px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  g.fillText("HOLE", x0, y + 14); g.fillText("STROKES", x0, y + 31);
  HOLES.forEach((hd, i) => {
    const cx = x0 + 84 + i * cw;
    const cur = i === s.idx && s.phase !== "final";
    if (cur) {
      g.fillStyle = "rgba(34,201,138,0.18)"; g.beginPath(); g.roundRect(cx - 4, y + 4, cw - 8, ch - 8, 8); g.fill();
      g.strokeStyle = PALETTE.green; g.lineWidth = 1.5; g.stroke();
    }
    g.textAlign = "center";
    g.font = "700 11px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
    g.fillText(`${i + 1} · P${hd.par}`, cx + cw / 2 - 4, y + 14);
    const sc = s.cards[i];
    g.font = "900 17px system-ui, sans-serif"; g.fillStyle = cardColor(sc, hd.par);
    g.fillText(sc === null ? (cur ? String(s.strokes || "·") : "–") : String(sc), cx + cw / 2 - 4, y + 31);
  });
  const tx = x0 + 84 + 9 * cw + 6;
  g.textAlign = "left"; g.font = "800 11px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  g.fillText(`TOTAL · P${TOTAL_PAR}`, tx, y + 14);
  g.font = "900 17px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
  g.fillText(String(s.totalStrokes), tx, y + 31);
}

function drawBanner(s: S, g: CanvasRenderingContext2D) {
  const b = s.banner;
  if (!b) return;
  const k = 1 - b.t / b.dur;
  const appear = clamp(k * 6, 0, 1), fade = clamp(b.t * 3, 0, 1);
  const ease = 1 - (1 - appear) ** 3;
  g.save();
  g.globalAlpha = fade;
  const cy = s.phase === "intro" || s.phase === "final" ? 290 : 250;
  const big = !!b.big;
  const pw = big ? 520 : 400, ph = big ? 150 : 96;
  const F = isCompact(g) ? 1.6 : 1;
  g.translate(W / 2, cy);
  g.scale((0.85 + 0.15 * ease) * F, (0.85 + 0.15 * ease) * F);
  g.fillStyle = "rgba(6,10,18,0.78)"; g.beginPath(); g.roundRect(-pw / 2, -ph / 2, pw, ph, 20); g.fill();
  g.strokeStyle = b.color; g.globalAlpha = fade * 0.7; g.lineWidth = 2; g.stroke();
  g.globalAlpha = fade;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = b.color; g.shadowBlur = 22;
  g.fillStyle = b.color; g.font = `900 ${big ? 50 : 36}px system-ui, sans-serif`;
  const titleY = s.phase === "intro" ? -36 : big ? -18 : -12;
  g.fillText(b.title, 0, titleY);
  g.shadowBlur = 0;
  g.fillStyle = PALETTE.text; g.font = `700 ${big ? 22 : 18}px system-ui, sans-serif`;
  g.fillText(b.sub, 0, titleY + (big ? 46 : 34));
  if (s.phase === "intro") {
    g.font = "800 18px system-ui, sans-serif"; g.fillStyle = PALETTE.cyan;
    g.fillText(`PAR ${s.hole.par}`, 0, 38);
    g.font = "600 15px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
    g.fillText(s.hole.tip, 0, 60);
  }
  g.restore();
}

function drawParticles(s: S, g: CanvasRenderingContext2D) {
  for (const p of s.particles) {
    const a = clamp(p.life / p.max, 0, 1);
    g.globalAlpha = a;
    g.fillStyle = p.color;
    if (p.rect) {
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot ?? 0);
      g.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size); g.restore();
    } else { g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill(); }
  }
  g.globalAlpha = 1;
}

/* ---------------- module ---------------- */

export default canvasGame<S>({
  width: W,
  height: H,
  background: "#06110D",
  init(api) {
    const s = {
      cfg: CFG[api.ctx.difficulty],
      cards: HOLES.map(() => null),
      points: HOLES.map(() => 0),
      total: 0,
      totalStrokes: 0,
      particles: [],
      sfx: [],
      cdWall: 0, cdMover: 0, cdSand: 0,
      powerStep: 0, aimAcc: 0, chargeT: 0,
      anim: 0,
      ended: false,
      putted: false,
    } as unknown as S;
    loadHole(s, 0);
    return s;
  },
  onKeyDown(s, key) {
    if (key !== " " && key !== "Enter" && key !== "Spacebar") return;
    if (s.phase === "intro") { if (s.phaseT > 0.5) s.phaseT = 99; return; }
    if (s.phase === "play" && !s.rolling && !s.drag) {
      s.charging = true; s.chargeT = 0; s.power = 0; s.powerStep = 0;
    }
  },
  onKeyUp(s, key, api) {
    if ((key === " " || key === "Enter" || key === "Spacebar") && s.charging) putt(s, api);
  },
  onPointerDown(s, p) {
    if (s.phase === "intro") { if (s.phaseT > 0.5) s.phaseT = 99; return; }
    if (s.phase === "play" && !s.rolling) {
      s.drag = { x: p.x, y: p.y }; s.charging = false; s.power = 0; s.powerStep = 0;
    }
  },
  onPointerMove(s, p, api) {
    if (!s.drag) return;
    const dx = s.drag.x - p.x, dy = s.drag.y - p.y, len = Math.hypot(dx, dy);
    if (len > 6) s.aim = Math.atan2(dy, dx);
    s.power = clamp((len - 6) / DRAG_MAX, 0, 1);
    const step = Math.floor(s.power * 10);
    if (step !== s.powerStep) {
      s.powerStep = step;
      api.ctx.sound.tone(260 + step * 55, 22, { type: "sine", volume: 0.07 });
    }
  },
  onPointerUp(s, _p, api) {
    if (!s.drag) return;
    s.drag = null;
    if (s.power >= 0.04) putt(s, api); else s.power = 0;
  },
  update(s, dt, api) {
    s.anim += dt;
    s.phaseT += dt;
    s.cdWall -= dt; s.cdMover -= dt; s.cdSand -= dt;
    for (let i = 0; i < s.bumpFlash.length; i++) s.bumpFlash[i] = Math.max(0, s.bumpFlash[i] - dt * 3);
    if (s.banner) { s.banner.t -= dt; if (s.banner.t <= 0) s.banner = null; }
    for (let i = s.sfx.length - 1; i >= 0; i--) {
      const q = s.sfx[i];
      q.t -= dt;
      if (q.t <= 0) {
        if (q.f > 0) api.ctx.sound.tone(q.f, q.ms, { type: q.type, volume: q.vol, slideTo: q.slide });
        s.sfx.splice(i, 1);
      }
    }
    for (let i = s.particles.length - 1; i >= 0; i--) {
      const p = s.particles[i];
      p.life -= dt;
      if (p.life <= 0) { s.particles.splice(i, 1); continue; }
      p.vy += p.grav * dt; p.vx *= 1 - 1.5 * dt; p.vy *= 1 - 0.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.rot !== undefined) p.rot += dt * 6;
    }

    switch (s.phase) {
      case "intro":
        if (s.phaseT < dt * 1.5) api.ctx.sound.play("select");
        s.holeT += dt;
        if (s.phaseT >= 1.7) {
          s.phase = "play"; s.phaseT = 0;
          if (s.banner && s.banner.big) s.banner = null;
        }
        return;
      case "sunk":
        s.holeT += dt;
        s.sinkT += dt;
        if (s.phaseT >= (s.strokes === 1 ? 2.8 : 2.0)) nextHole(s, api);
        return;
      case "pickup":
        s.holeT += dt;
        if (s.phaseT >= 1.9) nextHole(s, api);
        return;
      case "splash":
        s.holeT += dt;
        if (s.phaseT >= 1.0) {
          s.strokes += 1;
          s.ball = { x: s.lastPos.x, y: s.lastPos.y, vx: 0, vy: 0 };
          s.trail = [];
          if (s.strokes >= strokeCap(s.hole.par)) { pickUp(s, api); return; }
          s.phase = "play"; s.phaseT = 0;
          s.banner = { title: "+1 PENALTY", sub: "Water hazard · replay from your last spot", color: "#3FA9F5", t: 1.4, dur: 1.4 };
          api.ctx.sound.play("place");
          const [cx, cy] = s.hole.cup;
          s.aim = Math.atan2(cy - s.ball.y, cx - s.ball.x);
        }
        return;
      case "final":
        if (s.phaseT >= 2.6 && !s.ended) {
          s.ended = true;
          api.end({ score: s.total, won: s.totalStrokes <= TOTAL_PAR });
        }
        return;
      case "play":
        break;
    }

    // keyboard aiming
    if (!s.rolling && !s.drag) {
      let rot = 0;
      if (api.held("ArrowLeft", "a", "A")) rot -= 1.6;
      if (api.held("ArrowRight", "d", "D")) rot += 1.6;
      if (api.held("ArrowUp", "w", "W")) rot -= 0.35;
      if (api.held("ArrowDown", "s", "S")) rot += 0.35;
      if (rot) {
        s.aim += rot * dt;
        s.aimAcc += Math.abs(rot * dt);
        if (s.aimAcc > 0.09) { s.aimAcc = 0; api.ctx.sound.tone(1500, 12, { type: "square", volume: 0.04 }); }
      }
      if (s.charging) {
        s.chargeT += dt;
        const ph = (s.chargeT / 1.3) % 2;
        s.power = ph < 1 ? ph : 2 - ph;
        const step = Math.floor(s.power * 10);
        if (step !== s.powerStep) {
          s.powerStep = step;
          api.ctx.sound.tone(260 + step * 55, 22, { type: "sine", volume: 0.07 });
        }
      }
    }

    stepPhysics(s, dt, api);

    if (s.rolling && Math.hypot(s.ball.vx, s.ball.vy) > 120) {
      s.trail.push({ x: s.ball.x, y: s.ball.y });
      if (s.trail.length > 8) s.trail.shift();
    } else if (s.trail.length) s.trail.shift();
  },
  render(s, g) {
    // backdrop: dark garden with soft hedges
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#071510"); bg.addColorStop(1, "#0A1C2A");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    for (const d of DECOR) {
      g.fillStyle = d.hue < 0.5 ? "rgba(34,201,138,0.07)" : "rgba(0,212,255,0.05)";
      g.beginPath(); g.arc(d.x, d.y, d.r, 0, Math.PI * 2); g.fill();
    }
    drawCourse(s, g);
    drawAim(s, g);
    drawBall(s, g);
    drawMovers(s, g);
    drawFlag(s, g);
    drawParticles(s, g);
    if (s.phase === "play" && !s.putted && !s.rolling && !s.drag && !s.charging) {
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "rgba(247,248,252,0.9)";
      if (isCompact(g)) {
        g.font = "800 30px system-ui, sans-serif";
        g.fillText("Drag back from the ball & release", W / 2, 140);
      } else {
        g.font = "700 15px system-ui, sans-serif";
        g.fillText("Drag back from the ball & release to putt  ·  Arrows aim, hold Space for power", W / 2, 150);
      }
    }
    drawHud(s, g);
    drawBanner(s, g);
  },
});
