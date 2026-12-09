/**
 * Spin Rally – pseudo-3D table tennis against a CPU opponent.
 *
 * Scoring (also stated in meta.json instructions):
 *   score = pointsWon × 100 + min(longestRally, 30) × 20 + (won ? 1000 : 0)
 *   - A game is first to 11, win by 2, capped at 15 (at 14–14 the next point wins),
 *     so the player can win at most 15 points            → ≤ 1500
 *   - Longest rally (paddle contacts in one point, serve included), capped at 30 → ≤ 600
 *   - Win bonus                                           → 1000
 *   ⇒ maxScore = 1500 + 600 + 1000 = 3100.
 *
 * Anti-cheat derivation (meta.json):
 *   - The quickest possible point is: serve-ready delay (≥0.45 s) + serve flight and the
 *     ball passing the CPU (~1.5 s) + post-point pause (1.6 s) ≈ 3.5 s; CPU serves are slower
 *     (≥1 s wind-up). An 11–0 win therefore needs ≥ ~38 s of play (+2.6 s end banner, +3 s
 *     launcher countdown) and is worth ~1100 + 1000 + a small rally bonus ≈ 2150 → ≈ 52 pts/s.
 *     The rally bonus accrues at most 20 per contact and a contact takes ≥ ~0.5 s (≤ 40 pts/s).
 *     maxScorePerSecond = 80 leaves ~50 % headroom for a flawless run.
 *   - minSessionSec = 25: even a whitewash in either direction takes ≥ ~38 s.
 */
import { canvasGame, clamp, PALETTE, rand, type CanvasApi } from "../engine/canvas-game";
import {
  FLOOR, HW, L, NET, NET_H, NET_OVERHANG, R,
  netErrorT, opp, predict, solveServe, solveShot, step,
  type Ball, type BallEvent, type Side,
} from "./physics";

const W = 960;
const H = 600;
// Camera: perspective from behind the player's end.
const HZ = 118;
const F = 700;
const D = 2.2;
const CAMH = 1.15;

const PZ = -0.15; // player paddle plane (drawing + pointer mapping)
const ZONE_NEAR = -0.75;
const ZONE_FAR = 0.55;
const Z_IDEAL = -0.1;
const CPU_Z = L + 0.3;
const SMASH_H = 0.5;
const PADDLE_Y_MIN = 0.02;
const PADDLE_Y_MAX = 0.85;
const PADDLE_X_MAX = 1.15;

const WIN_PTS = 11;
const CAP_PTS = 15;
const RALLY_CAP = 30;
const PT_POINT = 100;
const PT_RALLY = 20;
const PT_WIN = 1000;
const DEAD_TIME = 1.6;
const OVER_TIME = 2.6;
const SERVE_READY = 0.45;

const ACCENT = "#FF8A2B";
const CPU_COL = "#2FD8FF";
const TOP_COL = "#FF7A2F";
const BACK_COL = "#4FC8FF";

const CFG = {
  EASY: {
    react: 0.32, err: 0.16, speed: 1.7, reach: 0.15, unforced: 0.13, errScale: 1.4,
    tMin: 0.9, tMax: 1.05, spin: 0.3, aimAway: 0.2, smashUse: 0.1, drop: 0, lob: 0.35,
    reachX: 0.2, reachY: 0.24, smashErr: 0.45,
  },
  NORMAL: {
    react: 0.2, err: 0.09, speed: 2.3, reach: 0.16, unforced: 0.065, errScale: 1,
    tMin: 0.78, tMax: 0.98, spin: 0.65, aimAway: 0.5, smashUse: 0.35, drop: 0.06, lob: 0.5,
    reachX: 0.17, reachY: 0.22, smashErr: 0.3,
  },
  HARD: {
    react: 0.12, err: 0.045, speed: 3.0, reach: 0.17, unforced: 0.03, errScale: 0.6,
    tMin: 0.62, tMax: 0.85, spin: 1, aimAway: 0.8, smashUse: 0.6, drop: 0.12, lob: 0.6,
    reachX: 0.15, reachY: 0.2, smashErr: 0.18,
  },
} as const;
type Cfg = (typeof CFG)[keyof typeof CFG];

type Phase = "serve" | "play" | "dead" | "over";
interface V3 { x: number; y: number; z: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; r: number }
interface Ripple { x: number; z: number; t: number; color: string }
interface Banner { text: string; sub: string; color: string; t: number }
interface Flag { touch: boolean }

interface S {
  cfg: Cfg;
  flag: Flag;
  phase: Phase;
  pt: number;
  ball: Ball;
  trail: V3[];
  spinAngle: number;
  server: Side;
  pScore: number;
  cScore: number;
  hitter: Side;
  isServe: boolean;
  serveStage: number;
  bounceCount: number;
  netTouched: boolean;
  replay: boolean;
  lastSmash: boolean;
  lastPower: number;
  rally: number;
  longest: number;
  score: number;
  paddle: { x: number; y: number; tx: number; ty: number; vx: number; vy: number; swing: number };
  keyMode: boolean;
  smashArm: number;
  assistY: number | null;
  cpu: { x: number; y: number; z: number; tx: number; ty: number; tz: number; react: number; pending: boolean; done: boolean; swing: number };
  cpuServeAt: number;
  camX: number;
  shake: number;
  banner: Banner | null;
  status: string;
  tag: { text: string; color: string } | null;
  fb: { text: string; color: string; t: number; x: number; y: number } | null;
  parts: Particle[];
  ripples: Ripple[];
  tipT: number;
  sfxAt: Record<string, number>;
  won: boolean | null;
}

const flags = new WeakMap<HTMLCanvasElement, Flag>();

/* ---------------- projection ---------------- */

function proj(s: S, x: number, y: number, z: number) {
  const d = Math.max(0.35, z + D);
  const k = F / d;
  return { x: W / 2 + (x - s.camX) * k, y: HZ + (CAMH - y) * k, k };
}

function pointerToWorld(s: S, sx: number, sy: number) {
  const k = F / (PZ + D);
  return {
    x: clamp((sx - W / 2) / k + s.camX, -PADDLE_X_MAX, PADDLE_X_MAX),
    y: clamp(CAMH - (sy - HZ) / k, PADDLE_Y_MIN, PADDLE_Y_MAX),
  };
}

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

/* ---------------- sound ---------------- */

function sfx(s: S, api: CanvasApi, key: string, gap: number, fn: () => void) {
  const now = api.time;
  if (now - (s.sfxAt[key] ?? -99) < gap) return;
  s.sfxAt[key] = now;
  fn();
}

function hitSound(s: S, api: CanvasApi, power: number, smash: boolean) {
  sfx(s, api, "hit", 0.06, () => {
    const f = 380 + power * 560;
    api.ctx.sound.tone(f, 70, { type: "triangle", volume: 0.5, slideTo: f * 0.62 });
    api.ctx.sound.tone(f * 2.4, 25, { type: "square", volume: 0.12 });
    if (smash) {
      api.ctx.sound.play("whoosh");
      api.ctx.sound.tone(170, 160, { type: "sawtooth", volume: 0.35, slideTo: 80 });
    }
  });
}

/* ---------------- match flow ---------------- */

function liveScore(s: S) {
  return s.pScore * PT_POINT + Math.min(s.longest, RALLY_CAP) * PT_RALLY + (s.won ? PT_WIN : 0);
}

function nextServer(s: S): Side {
  const total = s.pScore + s.cScore;
  if (s.pScore >= WIN_PTS - 1 && s.cScore >= WIN_PTS - 1) return total % 2 === 0 ? "P" : "C";
  return Math.floor(total / 2) % 2 === 0 ? "P" : "C";
}

function matchWinner(s: S): Side | null {
  const { pScore: p, cScore: c } = s;
  if (p >= CAP_PTS) return "P";
  if (c >= CAP_PTS) return "C";
  if (p >= WIN_PTS && p - c >= 2) return "P";
  if (c >= WIN_PTS && c - p >= 2) return "C";
  return null;
}

/** Who would win the game by taking the next point (game point), if anyone. */
function gamePointFor(s: S): Side | null {
  const test = (side: Side) => {
    const p = s.pScore + (side === "P" ? 1 : 0), c = s.cScore + (side === "C" ? 1 : 0);
    return matchWinner({ ...s, pScore: p, cScore: c }) === side;
  };
  if (test("P")) return "P";
  if (test("C")) return "C";
  return null;
}

function enterServe(s: S, api: CanvasApi) {
  s.phase = "serve";
  s.pt = 0;
  s.isServe = true;
  s.serveStage = 0;
  s.bounceCount = 0;
  s.netTouched = false;
  s.replay = false;
  s.lastSmash = false;
  s.rally = 0;
  s.trail = [];
  s.assistY = null;
  s.hitter = s.server;
  s.ball = { x: 0, y: 0.3, z: PZ + 0.05, vx: 0, vy: 0, vz: 0, spin: 0, side: 0 };
  s.cpu.pending = false;
  s.cpu.done = false;
  s.cpuServeAt = rand(1.0, 1.4);
  const gp = gamePointFor(s);
  const deuce = s.pScore >= WIN_PTS - 1 && s.pScore === s.cScore && s.pScore < CAP_PTS - 1;
  if (gp) {
    s.tag = { text: gp === "P" ? "GAME POINT · YOU" : "GAME POINT · CPU", color: gp === "P" ? ACCENT : PALETTE.red };
    sfx(s, api, "gp", 0.5, () => api.ctx.sound.play("powerup"));
  } else if (deuce) {
    s.tag = { text: "DEUCE", color: PALETTE.amber };
    sfx(s, api, "deuce", 0.5, () => api.ctx.sound.play("select"));
  } else s.tag = null;
}

function award(s: S, api: CanvasApi, winner: Side, kind: "NET" | "OUT" | "WIDE" | "FAULT" | "WINNER") {
  if (s.phase !== "play") return;
  if (winner === "P") s.pScore++;
  else s.cScore++;
  s.longest = Math.max(s.longest, s.rally);
  const mine = winner === "P";
  const text = kind === "WINNER" ? (mine ? "WINNER!" : "MISSED") : kind;
  const who = kind === "WINNER" ? "" : s.hitter === "P" ? "Your shot · " : "CPU shot · ";
  s.banner = { text, sub: `${who}Point to ${mine ? "you" : "CPU"}`, color: mine ? PALETTE.green : PALETTE.red, t: 0 };
  if (mine) {
    api.ctx.sound.play("score");
    if (s.rally >= 8) api.ctx.sound.play("combo");
  } else {
    api.ctx.sound.play("error");
  }
  const w = matchWinner(s);
  if (w) {
    s.won = w === "P";
    s.phase = "over";
    s.pt = 0;
    s.tag = null;
    s.banner = {
      text: s.won ? "YOU WIN!" : "CPU WINS",
      sub: `Final score ${s.pScore} – ${s.cScore} · Longest rally ${s.longest}`,
      color: s.won ? ACCENT : PALETTE.red, t: 0,
    };
    api.ctx.sound.play(s.won ? "win" : "lose");
  } else {
    s.phase = "dead";
    s.pt = 0;
    s.server = nextServer(s);
  }
  s.score = liveScore(s);
  api.setScore(s.score);
}

function callLet(s: S, api: CanvasApi) {
  s.phase = "dead";
  s.pt = 0;
  s.replay = true;
  s.banner = { text: "LET", sub: "Serve clipped the net · replay", color: PALETTE.amber, t: 0 };
  api.ctx.sound.play("flip");
}

/* ---------------- shots ---------------- */

function launch(s: S, v: { vx: number; vy: number; vz: number }, spin: number, side: number) {
  s.ball.vx = v.vx;
  s.ball.vy = v.vy;
  s.ball.vz = v.vz;
  s.ball.spin = spin;
  s.ball.side = side;
}

function burst(s: S, api: CanvasApi, p: V3, color: string, n: number, speed: number) {
  const q = proj(s, p.x, p.y, p.z);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = rand(0.3, 1) * speed;
    const life = rand(0.3, 0.7);
    s.parts.push({ x: q.x, y: q.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life, max: life, color, r: rand(1.5, 3.5) });
  }
}

function playerServe(s: S, api: CanvasApi) {
  const from = { x: s.ball.x, y: 0.14, z: s.ball.z };
  s.ball.y = from.y;
  const xt = clamp(s.paddle.x * 0.8 + s.paddle.vx * 0.1 + rand(-0.04, 0.04), -0.6, 0.6);
  const zt = rand(L - 0.75, L - 0.25);
  const clear = Math.random() < 0.03 ? -0.006 : rand(0.06, 0.18);
  launch(s, solveServe(from, xt, zt, "P", clear), 0, 0);
  s.phase = "play";
  s.pt = 0;
  s.hitter = "P";
  s.rally = 1;
  s.lastPower = 0.3;
  s.cpu.react = s.cfg.react;
  s.cpu.pending = true;
  s.cpu.done = false;
  s.paddle.swing = 1;
  api.ctx.sound.play("swipe");
  hitSound(s, api, 0.35, false);
  burst(s, api, from, ACCENT, 10, 120);
}

function cpuServe(s: S, api: CanvasApi) {
  const from = { x: s.cpu.x, y: 0.14, z: L + 0.12 };
  s.ball.x = from.x; s.ball.y = from.y; s.ball.z = from.z;
  const xt = clamp(rand(-0.55, 0.55) + (Math.random() < s.cfg.aimAway ? -Math.sign(s.paddle.x || 1) * 0.15 : 0), -0.6, 0.6);
  const zt = rand(0.25, 0.7);
  const clear = Math.random() < 0.03 ? -0.006 : rand(0.06, 0.18);
  launch(s, solveServe(from, xt, zt, "C", clear), 0, 0);
  s.phase = "play";
  s.pt = 0;
  s.hitter = "C";
  s.rally = 1;
  s.cpu.swing = 1;
  s.assistY = predictPlayerY(s);
  api.ctx.sound.play("swipe");
  hitSound(s, api, 0.3, false);
}

function predictPlayerY(s: S) {
  const p = predict(s.ball, "P", Z_IDEAL);
  return p.ok ? clamp(p.y, PADDLE_Y_MIN, PADDLE_Y_MAX) : null;
}

function playerHit(s: S, api: CanvasApi) {
  const b = s.ball;
  const pd = s.paddle;
  const from = { x: b.x, y: b.y, z: b.z };
  const t = clamp((b.z - Z_IDEAL) / 0.6, -1, 1); // + early, - late
  const smash = b.y >= SMASH_H && (s.smashArm > 0 || pd.vy > 2.4);
  const power = clamp(Math.hypot(pd.vx, pd.vy) / 4, 0, 1);
  const spin = smash ? 0.25 : clamp(pd.vy / 2.6, -1, 1);
  const side = smash ? 0 : clamp(pd.vx / 5, -0.5, 0.5);
  const sideSign = b.x >= 0 ? 1 : -1;
  const xt = clamp(-sideSign * t * 0.42 + b.x * 0.25 + pd.vx * 0.09 + rand(-0.06, 0.06), -0.95, 0.95);
  let zt = clamp(NET + 0.85 + spin * 0.12 + power * 0.15 + rand(-0.18, 0.18), NET + 0.35, L - 0.06);
  const T = smash ? 0.46 : 0.92 - power * 0.28 - Math.max(0, spin) * 0.08 + Math.max(0, -spin) * 0.08;
  // Mistimed or scraped-off-the-floor contacts can find the net or sail long.
  let errP = Math.abs(t) > 0.8 ? (Math.abs(t) - 0.8) * 2 : 0;
  if (b.y < 0.08) errP += 0.25;
  if (smash && b.y < SMASH_H + 0.05) errP += 0.1;
  let v;
  if (Math.random() < clamp(errP, 0, 0.7)) {
    const nt = t < 0 || b.y < 0.1 ? netErrorT(from, zt, spin) : null;
    if (nt) v = solveShot(from, xt, zt, nt, spin, side, -1);
    else {
      zt = L + rand(0.15, 0.45);
      v = solveShot(from, xt, zt, T * 0.85, spin, side, 0.04);
    }
  } else {
    v = solveShot(from, xt, zt, T, spin, side, 0.03 + rand(0, 0.06));
  }
  launch(s, v, spin, side);
  s.hitter = "P";
  s.isServe = false;
  s.bounceCount = 0;
  s.netTouched = false;
  s.rally++;
  s.lastSmash = smash;
  s.lastPower = smash ? 1 : power;
  s.cpu.react = s.cfg.react * (smash ? 1.25 : 1);
  s.cpu.pending = true;
  s.cpu.done = false;
  s.assistY = null;
  pd.swing = 1;
  s.shake = smash ? 1 : 0;
  hitSound(s, api, smash ? 1 : power, smash);
  burst(s, api, from, smash ? "#FFD27A" : ACCENT, smash ? 28 : 12, smash ? 320 : 160);
  const parts: string[] = [];
  let color: string = PALETTE.text;
  if (smash) { parts.push("SMASH!"); color = "#FFD27A"; }
  else {
    parts.push(Math.abs(t) < 0.35 ? "PERFECT" : t > 0 ? "EARLY" : "LATE");
    if (spin > 0.35) { parts.push("TOPSPIN"); color = TOP_COL; }
    else if (spin < -0.35) { parts.push("BACKSPIN"); color = BACK_COL; }
  }
  const q = proj(s, pd.x, pd.y, PZ);
  s.fb = { text: parts.join(" · "), color, t: 0, x: q.x, y: q.y - 70 };
}

function cpuHit(s: S, api: CanvasApi) {
  const c = s.cfg;
  const b = s.ball;
  const from = { x: b.x, y: b.y, z: b.z };
  const speed = Math.hypot(b.vx, b.vz);
  const errP = c.unforced + Math.abs(b.spin) * 0.06 * c.errScale
    + (s.lastSmash ? c.smashErr : 0) + Math.max(0, speed - 3.6) * 0.08 * c.errScale;
  const smash = b.y >= 0.55 && Math.random() < c.smashUse;
  const lob = !smash && (s.lastSmash || s.lastPower > 0.8) && Math.random() < c.lob;
  const drop = !smash && !lob && Math.random() < c.drop;
  let xt = Math.random() < c.aimAway
    ? -Math.sign(s.paddle.x || (Math.random() < 0.5 ? 1 : -1)) * rand(0.32, 0.62)
    : rand(-0.45, 0.45);
  let zt = rand(0.3, 0.95);
  let spin = clamp(rand(-c.spin * 0.6, c.spin), -1, 1);
  let T = rand(c.tMin, c.tMax);
  if (smash) { T = 0.5; spin = 0.2; zt = rand(0.3, 0.8); }
  else if (lob) { T = 1.3; spin = -0.2; zt = rand(0.3, 0.6); }
  else if (drop) { T = 1.0; spin = -0.8; zt = rand(0.95, 1.12); }
  const side = rand(-0.3, 0.3) * c.spin;
  let v;
  if (Math.random() < clamp(errP, 0, 0.8)) {
    const r = Math.random();
    const nt = r < 0.45 ? netErrorT(from, zt, spin) : null;
    if (nt) v = solveShot(from, xt, zt, nt, spin, side, -1);
    else if (r < 0.75) { zt = -rand(0.15, 0.45); v = solveShot(from, xt, zt, T * 0.9, spin, side, 0.04); }
    else { xt = Math.sign(xt || 1) * (HW + rand(0.06, 0.25)); v = solveShot(from, xt, zt, T, spin, side, 0.05); }
  } else {
    v = solveShot(from, xt, zt, T, spin, side, 0.03 + rand(0, 0.06));
  }
  launch(s, v, spin, side);
  s.hitter = "C";
  s.isServe = false;
  s.bounceCount = 0;
  s.netTouched = false;
  s.rally++;
  s.lastSmash = false;
  s.cpu.swing = 1;
  s.cpu.done = true;
  s.assistY = predictPlayerY(s);
  hitSound(s, api, smash ? 1 : clamp(1.1 - T, 0.1, 0.8), smash);
  burst(s, api, from, CPU_COL, smash ? 22 : 8, smash ? 240 : 110);
  if (smash) s.shake = 0.6;
}

/* ---------------- rules ---------------- */

function onTable(s: S, api: CanvasApi, side: Side, x: number, z: number) {
  const spin = s.ball.spin;
  s.ripples.push({ x, z, t: 0, color: spin > 0.2 ? TOP_COL : spin < -0.2 ? BACK_COL : "#FFFFFF" });
  sfx(s, api, "bounce", 0.05, () => {
    api.ctx.sound.tone(1150, 38, { type: "sine", volume: 0.38, slideTo: 720 });
    api.ctx.sound.tone(2300, 14, { type: "triangle", volume: 0.1 });
  });
  if (s.phase !== "play") return;
  const h = s.hitter;
  if (s.isServe && s.serveStage === 0) {
    if (side === h) { s.serveStage = 1; return; }
    award(s, api, opp(h), "FAULT");
    return;
  }
  if (side === opp(h)) {
    s.bounceCount++;
    if (s.isServe && s.netTouched && s.bounceCount === 1) { callLet(s, api); return; }
    if (s.bounceCount >= 2) award(s, api, h, "WINNER");
  } else {
    award(s, api, opp(h), s.netTouched ? "NET" : "FAULT");
  }
}

function ballDead(s: S, api: CanvasApi) {
  if (s.phase !== "play") return;
  const h = s.hitter;
  if (s.bounceCount >= 1) award(s, api, h, "WINNER");
  else award(s, api, opp(h), s.netTouched ? "NET" : Math.abs(s.ball.x) > HW + 0.05 && Math.abs(s.ball.z - NET) < NET + 0.2 ? "WIDE" : "OUT");
}

function handleEvents(s: S, api: CanvasApi, ev: BallEvent[]) {
  for (const e of ev) {
    if (e.kind === "table") onTable(s, api, e.side, e.x, e.z);
    else if (e.kind === "net") {
      sfx(s, api, "net", 0.15, () => {
        api.ctx.sound.play("thud");
        api.ctx.sound.tone(e.cord ? 520 : 240, 60, { type: "triangle", volume: 0.25, slideTo: 180 });
      });
      if (s.phase === "play") s.netTouched = true;
    } else if (e.kind === "floor") {
      sfx(s, api, "floor", 0.12, () => api.ctx.sound.tone(620, 30, { type: "sine", volume: 0.16, slideTo: 420 }));
      ballDead(s, api);
    }
  }
}

/* ---------------- per-frame logic ---------------- */

function updatePaddle(s: S, dt: number, api: CanvasApi) {
  const pd = s.paddle;
  const kx = (api.held("ArrowRight", "d", "D") ? 1 : 0) - (api.held("ArrowLeft", "a", "A") ? 1 : 0);
  const ky = (api.held("ArrowUp", "w", "W") ? 1 : 0) - (api.held("ArrowDown", "s", "S") ? 1 : 0);
  if (kx || ky) s.keyMode = true;
  if (s.keyMode) {
    pd.tx = clamp(pd.tx + kx * 2.4 * dt, -PADDLE_X_MAX, PADDLE_X_MAX);
    pd.ty = clamp(pd.ty + ky * 1.6 * dt, PADDLE_Y_MIN, PADDLE_Y_MAX);
    // Keyboard height assist: drift toward the incoming ball's height (Up/Down override).
    if (!ky && s.assistY !== null && s.phase === "play" && s.hitter === "C") {
      pd.ty += (s.assistY - pd.ty) * Math.min(1, 3.2 * dt);
    }
  }
  const k = 1 - Math.exp(-22 * dt);
  const ox = pd.x, oy = pd.y;
  pd.x += (pd.tx - pd.x) * k;
  pd.y += (pd.ty - pd.y) * k;
  const ivx = (pd.x - ox) / dt, ivy = (pd.y - oy) / dt;
  const m = 1 - Math.exp(-18 * dt);
  pd.vx += (ivx - pd.vx) * m;
  pd.vy += (ivy - pd.vy) * m;
  pd.swing = Math.max(0, pd.swing - dt * 4);
  s.camX += (pd.x * 0.12 - s.camX) * Math.min(1, dt * 3);
}

function updateCpu(s: S, dt: number) {
  const c = s.cpu;
  const cfg = s.cfg;
  if (s.phase === "play" && s.hitter === "P" && c.pending) {
    c.react -= dt;
    if (c.react <= 0) {
      c.pending = false;
      const p = predict(s.ball, "C", CPU_Z);
      const difficulty = 1 + (s.lastSmash ? 1 : 0) + Math.abs(s.ball.spin) * 0.6 + s.lastPower * 0.4;
      c.tx = clamp(p.x + gauss() * cfg.err * difficulty, -1.3, 1.3);
      c.ty = clamp(p.y, 0.05, 0.9);
      c.tz = p.ok ? Math.max(L - 0.6, Math.min(CPU_Z, p.z)) : CPU_Z;
    }
  } else if (s.phase === "serve" && s.server === "C") {
    c.tz = L + 0.12;
    c.ty = 0.28;
  } else if (s.hitter === "C" || s.phase !== "play") {
    c.tx = s.cfg.aimAway > 0.5 ? -s.paddle.x * 0.15 : 0;
    c.ty = 0.3;
    c.tz = CPU_Z;
  }
  const vx = clamp((c.tx - c.x) * 9, -cfg.speed, cfg.speed);
  c.x += vx * dt;
  c.y += (c.ty - c.y) * Math.min(1, dt * 8);
  c.z += (c.tz - c.z) * Math.min(1, dt * 5);
  c.swing = Math.max(0, c.swing - dt * 4);
}

function checkContacts(s: S, api: CanvasApi, prevZ: number) {
  if (s.phase !== "play") return;
  const b = s.ball;
  const ready = s.bounceCount === 1 && (!s.isServe || s.serveStage === 1);
  if (s.hitter === "C" && ready && b.vz < 0 && b.z <= ZONE_FAR && b.z >= ZONE_NEAR) {
    const dx = (b.x - s.paddle.x) / s.cfg.reachX;
    const dy = (b.y - s.paddle.y) / s.cfg.reachY;
    if (dx * dx + dy * dy <= 1) playerHit(s, api);
  } else if (s.hitter === "P" && ready && !s.cpu.done && b.vz > 0 && prevZ < s.cpu.z && b.z >= s.cpu.z) {
    s.cpu.done = true;
    if (Math.abs(s.cpu.x - b.x) <= s.cfg.reach) cpuHit(s, api);
    else s.cpu.swing = 0.6; // whiff
  }
}

/* ---------------- rendering ---------------- */

function drawArena(s: S, g: CanvasRenderingContext2D, t: number) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#070A16");
  sky.addColorStop(0.45, "#0E1430");
  sky.addColorStop(1, "#05070F");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // Arena lights.
  for (let i = 0; i < 5; i++) {
    const lx = 110 + i * 185 - s.camX * 40;
    const grad = g.createRadialGradient(lx, 30, 2, lx, 30, 120);
    grad.addColorStop(0, "rgba(255,240,220,0.35)");
    grad.addColorStop(1, "rgba(255,240,220,0)");
    g.fillStyle = grad;
    g.fillRect(lx - 120, -90, 240, 240);
    g.fillStyle = "rgba(255,245,230,0.9)";
    g.beginPath(); g.ellipse(lx, 30, 14, 4, 0, 0, Math.PI * 2); g.fill();
  }
  // Faint light beams.
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 3; i++) {
    const lx = 200 + i * 280 - s.camX * 40;
    const beam = g.createLinearGradient(0, 30, 0, 420);
    beam.addColorStop(0, "rgba(120,150,255,0.07)");
    beam.addColorStop(1, "rgba(120,150,255,0)");
    g.fillStyle = beam;
    g.beginPath(); g.moveTo(lx - 10, 30); g.lineTo(lx + 10, 30); g.lineTo(lx + 160, 420); g.lineTo(lx - 160, 420); g.closePath(); g.fill();
  }
  g.restore();
  // Floor.
  const backZ = L + 2.4;
  const fl = proj(s, -6, FLOOR, backZ), fr = proj(s, 6, FLOOR, backZ);
  const floorTop = fl.y;
  const floor = g.createLinearGradient(0, floorTop, 0, H);
  floor.addColorStop(0, "#1A1030");
  floor.addColorStop(1, "#2A1535");
  g.fillStyle = floor;
  g.fillRect(0, floorTop, W, H - floorTop);
  // Court lines on the floor.
  g.strokeStyle = "rgba(255,138,43,0.18)";
  g.lineWidth = 1;
  for (let i = -4; i <= 4; i++) {
    const a = proj(s, i * 0.9, FLOOR, backZ), b2 = proj(s, i * 2.2, FLOOR, -1.6);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b2.x, b2.y); g.stroke();
  }
  for (const z of [L + 1.6, L + 0.8, -0.8]) {
    const a = proj(s, -6, FLOOR, z), b2 = proj(s, 6, FLOOR, z);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b2.x, b2.y); g.stroke();
  }
  // Crowd silhouettes in the stands.
  const crowdBase = proj(s, 0, FLOOR + 0.55, backZ).y;
  for (const c of CROWD) {
    const cx = c.x - s.camX * 30;
    const cy = crowdBase - c.row * 30 - 6 + Math.sin(t * c.sp + c.ph) * c.bob;
    g.fillStyle = c.col;
    g.beginPath(); g.ellipse(cx, cy + 16, 15, 12, 0, Math.PI, 0); g.fill();
    g.beginPath(); g.arc(cx, cy, 7.5, 0, Math.PI * 2); g.fill();
    if (c.glow) {
      g.fillStyle = c.glow;
      g.globalAlpha = 0.5 + 0.5 * Math.sin(t * 3 + c.ph);
      g.beginPath(); g.arc(cx + 9, cy + 4, 1.8, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
  // Barrier boards behind the CPU.
  const bt = proj(s, 0, FLOOR + 0.55, backZ);
  const bh = floorTop - bt.y;
  const board = g.createLinearGradient(0, bt.y, 0, floorTop);
  board.addColorStop(0, "#1B2347");
  board.addColorStop(1, "#0F1430");
  g.fillStyle = board;
  g.fillRect(fl.x, bt.y, fr.x - fl.x, bh);
  g.fillStyle = "rgba(255,138,43,0.9)";
  g.fillRect(fl.x, bt.y, fr.x - fl.x, 2);
  g.fillStyle = "rgba(47,216,255,0.6)";
  g.fillRect(fl.x, floorTop - 2, fr.x - fl.x, 2);
  g.font = `800 ${Math.round(bh * 0.5)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const scroll = (t * 30) % 260;
  for (let x = -260; x < W + 260; x += 260) {
    g.fillStyle = "rgba(255,138,43,0.22)";
    g.fillText("SPIN RALLY", x + scroll - s.camX * 40, bt.y + bh / 2 + 1);
  }
}

/** Deterministic crowd layout (no Math.random so it never shimmers between runs). */
const CROWD = (() => {
  const out: { x: number; row: number; col: string; sp: number; ph: number; bob: number; glow: string | null }[] = [];
  const cols = ["#121733", "#161C3D", "#1A2047", "#1E2450"];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let row = 3; row >= 0; row--) {
    for (let x = -40 + row * 13; x < W + 60; x += 26 + rnd() * 8) {
      const r = rnd();
      out.push({
        x, row, col: cols[row % cols.length], sp: 1.5 + rnd() * 2, ph: rnd() * 6, bob: rnd() < 0.3 ? 2.5 : 0.6,
        glow: r < 0.05 ? "#FF8A2B" : r < 0.09 ? "#2FD8FF" : null,
      });
    }
  }
  return out;
})();

function drawShadowBlob(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a: number) {
  const grad = g.createRadialGradient(x, y, 0, x, y, rx);
  grad.addColorStop(0, `rgba(0,0,0,${a})`);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
}

function drawTable(s: S, g: CanvasRenderingContext2D) {
  // Floor shadow.
  const s1 = proj(s, -HW - 0.1, FLOOR, -0.1), s2 = proj(s, HW + 0.1, FLOOR, -0.1);
  const s3 = proj(s, HW + 0.1, FLOOR, L + 0.1), s4 = proj(s, -HW - 0.1, FLOOR, L + 0.1);
  g.fillStyle = "rgba(0,0,0,0.38)";
  g.beginPath(); g.moveTo(s1.x, s1.y); g.lineTo(s2.x, s2.y); g.lineTo(s3.x, s3.y); g.lineTo(s4.x, s4.y); g.closePath(); g.fill();
  // Legs.
  g.lineCap = "round";
  for (const lz of [L - 0.3, 0.3]) {
    for (const lx of [-HW + 0.15, HW - 0.15]) {
      const a = proj(s, lx, -0.05, lz), b = proj(s, lx, FLOOR, lz);
      g.strokeStyle = "#2B3350";
      g.lineWidth = Math.max(2, 0.05 * a.k);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
  }
  // Under-frame.
  const u1 = proj(s, -HW + 0.15, -0.12, 0.3), u2 = proj(s, HW - 0.15, -0.12, 0.3);
  g.strokeStyle = "#20263F"; g.lineWidth = 4;
  g.beginPath(); g.moveTo(u1.x, u1.y); g.lineTo(u2.x, u2.y); g.stroke();

  const c0 = proj(s, -HW, 0, 0), c1 = proj(s, HW, 0, 0), c2 = proj(s, HW, 0, L), c3 = proj(s, -HW, 0, L);
  // Front face (thickness).
  const f0 = proj(s, -HW, -0.045, 0), f1 = proj(s, HW, -0.045, 0);
  g.fillStyle = "#0B1E3D";
  g.beginPath(); g.moveTo(c0.x, c0.y); g.lineTo(c1.x, c1.y); g.lineTo(f1.x, f1.y); g.lineTo(f0.x, f0.y); g.closePath(); g.fill();
  // Side faces.
  const sf = proj(s, HW, -0.045, L), sb = proj(s, -HW, -0.045, L);
  g.fillStyle = "#0A1933";
  g.beginPath(); g.moveTo(c1.x, c1.y); g.lineTo(c2.x, c2.y); g.lineTo(sf.x, sf.y); g.lineTo(f1.x, f1.y); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(c0.x, c0.y); g.lineTo(c3.x, c3.y); g.lineTo(sb.x, sb.y); g.lineTo(f0.x, f0.y); g.closePath(); g.fill();
  // Top.
  const top = g.createLinearGradient(0, c3.y, 0, c0.y);
  top.addColorStop(0, "#123B73");
  top.addColorStop(1, "#1F5FB0");
  g.fillStyle = top;
  g.beginPath(); g.moveTo(c0.x, c0.y); g.lineTo(c1.x, c1.y); g.lineTo(c2.x, c2.y); g.lineTo(c3.x, c3.y); g.closePath(); g.fill();
  // Sheen.
  const mid = proj(s, 0, 0, L * 0.35);
  const sheen = g.createRadialGradient(mid.x, mid.y, 10, mid.x, mid.y, 320);
  sheen.addColorStop(0, "rgba(255,255,255,0.13)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = sheen;
  g.fill();
  // Lines.
  g.strokeStyle = "rgba(255,255,255,0.95)";
  g.lineJoin = "round";
  g.lineWidth = 3;
  g.stroke();
  const m0 = proj(s, 0, 0, 0), m1 = proj(s, 0, 0, L);
  g.lineWidth = 1.5;
  g.strokeStyle = "rgba(255,255,255,0.7)";
  g.beginPath(); g.moveTo(m0.x, m0.y); g.lineTo(m1.x, m1.y); g.stroke();
  // Bounce ripples.
  for (const r of s.ripples) {
    const p = proj(s, r.x, 0, r.z);
    const a = 1 - r.t / 0.5;
    g.strokeStyle = r.color;
    g.globalAlpha = Math.max(0, a) * 0.8;
    g.lineWidth = 2;
    const rad = (0.03 + r.t * 0.3) * p.k;
    g.beginPath(); g.ellipse(p.x, p.y, rad, rad * 0.32, 0, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;
}

function drawNet(s: S, g: CanvasRenderingContext2D) {
  const xl = -HW - NET_OVERHANG, xr = HW + NET_OVERHANG;
  const a = proj(s, xl, 0, NET), b = proj(s, xr, 0, NET), c = proj(s, xr, NET_H, NET), d = proj(s, xl, NET_H, NET);
  g.fillStyle = "rgba(20,24,40,0.45)";
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.closePath(); g.fill();
  g.strokeStyle = "rgba(230,235,255,0.22)";
  g.lineWidth = 1;
  const n = 36;
  g.beginPath();
  for (let i = 1; i < n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    g.moveTo(x, a.y); g.lineTo(x, d.y);
  }
  for (let j = 1; j < 4; j++) {
    const y = a.y + ((d.y - a.y) * j) / 4;
    g.moveTo(a.x, y); g.lineTo(b.x, y);
  }
  g.stroke();
  g.strokeStyle = "#F4F6FF";
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(c.x, c.y); g.stroke();
  g.strokeStyle = "#3A4466";
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(a.x, a.y + 2); g.lineTo(d.x, d.y - 2); g.moveTo(b.x, b.y + 2); g.lineTo(c.x, c.y - 2); g.stroke();
}

function drawBallShadow(s: S, g: CanvasRenderingContext2D) {
  const b = s.ball;
  const overTable = Math.abs(b.x) <= HW && b.z >= 0 && b.z <= L && b.y >= -0.01;
  const gy = overTable ? 0 : FLOOR;
  const p = proj(s, b.x, gy, b.z);
  const hgt = Math.max(0, b.y - gy);
  const a = clamp(0.55 - hgt * 0.5, 0.12, 0.55);
  const r = (R * 1.8 + hgt * 0.04) * p.k;
  drawShadowBlob(g, p.x, p.y, r, r * 0.4, a);
}

function drawBall(s: S, g: CanvasRenderingContext2D) {
  const b = s.ball;
  drawBallShadow(s, g);
  // Trail.
  const spinCol = b.spin > 0.2 ? TOP_COL : b.spin < -0.2 ? BACK_COL : "#FFFFFF";
  if (s.trail.length > 1) {
    g.lineCap = "round";
    for (let i = 1; i < s.trail.length; i++) {
      const p0 = s.trail[i - 1], p1 = s.trail[i];
      const q0 = proj(s, p0.x, p0.y, p0.z), q1 = proj(s, p1.x, p1.y, p1.z);
      const f = i / s.trail.length;
      g.strokeStyle = spinCol;
      g.globalAlpha = f * 0.5;
      g.lineWidth = Math.max(1, R * 1.6 * q1.k * f);
      g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q1.x, q1.y); g.stroke();
    }
    g.globalAlpha = 1;
  }
  const p = proj(s, b.x, b.y, b.z);
  const r = Math.max(2.5, R * 1.4 * p.k);
  const glow = g.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, r * 3.2);
  glow.addColorStop(0, "rgba(255,190,120,0.45)");
  glow.addColorStop(1, "rgba(255,190,120,0)");
  g.fillStyle = glow;
  g.beginPath(); g.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2); g.fill();
  const body = g.createRadialGradient(p.x - r * 0.35, p.y - r * 0.35, r * 0.1, p.x, p.y, r);
  body.addColorStop(0, "#FFFFFF");
  body.addColorStop(1, "#F2D9BE");
  g.fillStyle = body;
  g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
  // Rotating seam shows spin direction.
  if (Math.abs(b.spin) > 0.15 && r > 3) {
    g.strokeStyle = spinCol;
    g.lineWidth = Math.max(1, r * 0.28);
    g.beginPath();
    const yy = Math.sin(s.spinAngle) * r * 0.7;
    g.ellipse(p.x, p.y + yy, r * 0.8, r * 0.22 * Math.abs(Math.cos(s.spinAngle)) + 0.5, 0, 0, Math.PI * 2);
    g.stroke();
  }
}

function drawPlayerPaddle(s: S, g: CanvasRenderingContext2D, t: number) {
  const pd = s.paddle;
  const b = s.ball;
  // Aim ring: the incoming ball's position mapped onto the paddle plane.
  const incoming = s.phase === "play" && s.hitter === "C" && b.z < NET + 0.3 && b.vz < 0;
  const smashReady = incoming && s.bounceCount === 1 && b.y >= SMASH_H;
  if (incoming && b.z > ZONE_NEAR) {
    const q = proj(s, b.x, b.y, PZ);
    const near = clamp(1 - (b.z - ZONE_FAR) / 1.2, 0.25, 1);
    g.strokeStyle = smashReady ? "#FFD27A" : "rgba(255,255,255,0.75)";
    g.globalAlpha = near;
    g.lineWidth = 2;
    g.setLineDash([5, 5]);
    g.beginPath(); g.arc(q.x, q.y, R * 2.2 * q.k + 6, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }
  const p = proj(s, pd.x, pd.y, PZ);
  const rx = 0.09 * p.k, ry = 0.1 * p.k;
  const tilt = clamp(pd.vx * 0.07, -0.55, 0.55) + (pd.x < 0 ? -0.12 : 0.12);
  const lift = pd.swing * 0.25;
  g.save();
  g.translate(p.x, p.y);
  g.rotate(tilt);
  g.scale(1 + lift * 0.3, 1 - lift * 0.1);
  g.globalAlpha = 0.9;
  if (smashReady) {
    g.shadowColor = "#FFD27A";
    g.shadowBlur = 24 + Math.sin(t * 18) * 8;
  } else {
    g.shadowColor = ACCENT;
    g.shadowBlur = 14;
  }
  // Handle.
  const hw = rx * 0.32;
  const handle = g.createLinearGradient(-hw, 0, hw, 0);
  handle.addColorStop(0, "#8A5A32");
  handle.addColorStop(0.5, "#D9A066");
  handle.addColorStop(1, "#8A5A32");
  g.fillStyle = handle;
  g.beginPath(); g.roundRect(-hw, ry * 0.75, hw * 2, ry * 1.05, hw * 0.6); g.fill();
  // Blade.
  g.fillStyle = "#2A0F08";
  g.beginPath(); g.ellipse(0, 0, rx * 1.06, ry * 1.06, 0, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  const rub = g.createRadialGradient(-rx * 0.35, -ry * 0.4, rx * 0.1, 0, 0, ry);
  rub.addColorStop(0, "#FF7A4A");
  rub.addColorStop(1, "#C2261A");
  g.fillStyle = rub;
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.35)";
  g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(0, 0, rx * 0.86, ry * 0.86, 0, Math.PI * 1.1, Math.PI * 1.6); g.stroke();
  g.restore();
  g.globalAlpha = 1;
  if (smashReady) {
    g.font = "800 18px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillStyle = "#FFD27A";
    g.fillText("SMASH! (Space / flick up)", p.x, p.y - ry - 18);
  }
}

function drawCpu(s: S, g: CanvasRenderingContext2D, t: number) {
  const c = s.cpu;
  const bz = L + 0.75;
  const bx = c.x - 0.12;
  const lean = clamp((c.tx - c.x) * 0.6, -0.3, 0.3);
  const base = proj(s, bx, FLOOR, bz);
  const chest = proj(s, bx, 0.25, bz);
  const head = proj(s, bx + lean * 0.2, 0.62 + Math.sin(t * 2.4) * 0.01, bz);
  const k = chest.k;
  drawShadowBlob(g, base.x, base.y, 0.35 * k, 0.08 * k, 0.5);
  // Legs.
  g.strokeStyle = "#1A2140";
  g.lineCap = "round";
  g.lineWidth = 0.08 * k;
  const hip = proj(s, bx, -0.15, bz);
  g.beginPath();
  g.moveTo(hip.x - 0.08 * k, hip.y); g.lineTo(base.x - 0.12 * k, base.y);
  g.moveTo(hip.x + 0.08 * k, hip.y); g.lineTo(base.x + 0.12 * k, base.y);
  g.stroke();
  // Torso.
  const tw = 0.34 * k, th = 0.48 * k;
  const torso = g.createLinearGradient(chest.x - tw / 2, 0, chest.x + tw / 2, 0);
  torso.addColorStop(0, "#1C2A52");
  torso.addColorStop(0.5, "#2C407A");
  torso.addColorStop(1, "#1C2A52");
  g.fillStyle = torso;
  g.beginPath(); g.roundRect(chest.x - tw / 2, chest.y - th * 0.55, tw, th, tw * 0.3); g.fill();
  g.fillStyle = CPU_COL;
  g.globalAlpha = 0.85;
  g.beginPath(); g.roundRect(chest.x - tw * 0.3, chest.y - th * 0.3, tw * 0.6, th * 0.08, 3); g.fill();
  g.globalAlpha = 1;
  // Head.
  const hr = 0.11 * k;
  g.fillStyle = "#24345F";
  g.beginPath(); g.arc(head.x, head.y, hr, 0, Math.PI * 2); g.fill();
  g.shadowColor = CPU_COL;
  g.shadowBlur = 12;
  g.fillStyle = CPU_COL;
  g.beginPath(); g.roundRect(head.x - hr * 0.75, head.y - hr * 0.22, hr * 1.5, hr * 0.42, hr * 0.2); g.fill();
  g.shadowBlur = 0;
  // Arm to paddle.
  const pp = proj(s, c.x, c.y, c.z + c.swing * 0.1);
  const shoulder = proj(s, bx + 0.15, 0.4, bz);
  g.strokeStyle = "#2C407A";
  g.lineWidth = 0.06 * k;
  g.beginPath(); g.moveTo(shoulder.x, shoulder.y); g.lineTo(pp.x, pp.y + 0.08 * pp.k); g.stroke();
  // Paddle.
  const prx = 0.08 * pp.k, pry = 0.09 * pp.k;
  g.save();
  g.translate(pp.x, pp.y);
  g.rotate(-0.2 - c.swing * 0.5);
  g.fillStyle = "#8A5A32";
  g.fillRect(-prx * 0.25, pry * 0.7, prx * 0.5, pry * 0.9);
  g.shadowColor = CPU_COL;
  g.shadowBlur = 10;
  g.fillStyle = "#0E1B2A";
  g.beginPath(); g.ellipse(0, 0, prx, pry, 0, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = CPU_COL;
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
}

function drawHud(s: S, g: CanvasRenderingContext2D, t: number) {
  g.textBaseline = "middle";
  // Scoreboard.
  const x0 = 18, y0 = 16, cw = 250, ch = 96;
  g.fillStyle = "rgba(10,13,28,0.82)";
  g.strokeStyle = "rgba(255,255,255,0.1)";
  g.lineWidth = 1;
  g.beginPath(); g.roundRect(x0, y0, cw, ch, 14); g.fill(); g.stroke();
  const rows: [string, number, string, Side][] = [["YOU", s.pScore, ACCENT, "P"], ["CPU", s.cScore, CPU_COL, "C"]];
  rows.forEach(([name, val, col, side], i) => {
    const y = y0 + 28 + i * 40;
    g.fillStyle = col;
    g.beginPath(); g.roundRect(x0 + 14, y - 13, 5, 26, 2); g.fill();
    g.font = "800 22px system-ui, sans-serif";
    g.textAlign = "left";
    g.fillStyle = PALETTE.text;
    g.fillText(name, x0 + 30, y);
    if (s.server === side && s.phase !== "over") {
      g.fillStyle = "#FFF3E0";
      g.shadowColor = ACCENT; g.shadowBlur = 8;
      g.beginPath(); g.arc(x0 + 92, y, 6, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      g.font = "700 13px system-ui, sans-serif";
      g.fillStyle = PALETTE.muted;
      g.fillText("SERVE", x0 + 104, y + 1);
    }
    g.font = "900 34px system-ui, sans-serif";
    g.textAlign = "right";
    g.fillStyle = col;
    g.fillText(String(val), x0 + cw - 16, y + 1);
  });
  g.font = "600 13px system-ui, sans-serif";
  g.textAlign = "left";
  g.fillStyle = PALETTE.muted;
  g.fillText(`First to ${WIN_PTS} · win by 2 · cap ${CAP_PTS}`, x0 + 4, y0 + ch + 16);

  // Score + rally panel.
  const rx = W - 18 - 210;
  g.fillStyle = "rgba(10,13,28,0.82)";
  g.strokeStyle = "rgba(255,255,255,0.1)";
  g.beginPath(); g.roundRect(rx, y0, 210, ch, 14); g.fill(); g.stroke();
  g.textAlign = "right";
  g.font = "700 13px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.fillText("SCORE", rx + 194, y0 + 20);
  g.font = "900 32px system-ui, sans-serif";
  g.fillStyle = PALETTE.text;
  g.fillText(s.score.toLocaleString("en-US"), rx + 194, y0 + 48);
  g.font = "700 16px system-ui, sans-serif";
  g.fillStyle = s.rally >= 8 ? ACCENT : PALETTE.muted;
  g.fillText(`RALLY ${s.rally}  ·  BEST ${Math.max(s.longest, s.phase === "play" ? s.rally : 0)}`, rx + 194, y0 + 78);

  // Status pill.
  const status = s.status;
  if (status) {
    g.font = "800 18px system-ui, sans-serif";
    const tw = g.measureText(status).width + 40;
    const px = W / 2 - tw / 2, py = 20;
    g.fillStyle = "rgba(10,13,28,0.85)";
    g.strokeStyle = s.phase === "serve" && s.server === "P" ? ACCENT : "rgba(255,255,255,0.15)";
    g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(px, py, tw, 36, 18); g.fill(); g.stroke();
    g.textAlign = "center";
    g.fillStyle = PALETTE.text;
    const pulse = s.phase === "serve" && s.server === "P" ? 0.75 + 0.25 * Math.sin(t * 6) : 1;
    g.globalAlpha = pulse;
    g.fillText(status, W / 2, py + 19);
    g.globalAlpha = 1;
  }
  if (s.tag) {
    g.font = "900 16px system-ui, sans-serif";
    const tw = g.measureText(s.tag.text).width + 28;
    g.fillStyle = s.tag.color;
    g.shadowColor = s.tag.color; g.shadowBlur = 14;
    g.beginPath(); g.roundRect(W / 2 - tw / 2, 64, tw, 28, 14); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = "#120A04";
    g.textAlign = "center";
    g.fillText(s.tag.text, W / 2, 79);
  }

  // Shot feedback.
  if (s.fb && s.fb.t < 0.9) {
    const a = 1 - s.fb.t / 0.9;
    g.globalAlpha = a;
    g.font = "900 20px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillStyle = s.fb.color;
    g.shadowColor = "rgba(0,0,0,0.8)"; g.shadowBlur = 6;
    g.fillText(s.fb.text, s.fb.x, s.fb.y - s.fb.t * 40);
    g.shadowBlur = 0;
    g.globalAlpha = 1;
  }

  // Call banner.
  if (s.banner) {
    const bt = s.banner.t;
    const life = s.phase === "over" ? 99 : 1.5;
    if (bt < life) {
      const pop = bt < 0.18 ? 0.6 + (bt / 0.18) * 0.5 : bt < 0.3 ? 1.1 - ((bt - 0.18) / 0.12) * 0.1 : 1;
      const a = bt > life - 0.3 ? (life - bt) / 0.3 : 1;
      g.save();
      g.globalAlpha = clamp(a, 0, 1);
      g.translate(W / 2, 330);
      g.scale(pop, pop);
      g.fillStyle = "rgba(8,10,22,0.7)";
      g.beginPath(); g.roundRect(-230, -56, 460, 104, 22); g.fill();
      g.font = "900 58px system-ui, sans-serif";
      g.textAlign = "center";
      g.shadowColor = s.banner.color; g.shadowBlur = 26;
      g.fillStyle = s.banner.color;
      g.fillText(s.banner.text, 0, -12);
      g.shadowBlur = 0;
      g.font = "700 18px system-ui, sans-serif";
      g.fillStyle = PALETTE.text;
      g.fillText(s.banner.sub, 0, 30);
      g.restore();
    }
  }

  // First-serve tip.
  if (s.tipT < 9 && s.pScore + s.cScore < 2) {
    const a = s.tipT > 8 ? 9 - s.tipT : 1;
    g.globalAlpha = a * 0.92;
    g.font = "600 15px system-ui, sans-serif";
    const tip = "Put the paddle in the ball's path (follow the dashed ring) · brush up = topspin · down = backspin";
    const tw = g.measureText(tip).width + 30;
    g.fillStyle = "rgba(10,13,28,0.85)";
    g.beginPath(); g.roundRect(W / 2 - tw / 2, H - 44, tw, 30, 15); g.fill();
    g.fillStyle = PALETTE.text;
    g.textAlign = "center";
    g.fillText(tip, W / 2, H - 29);
    g.globalAlpha = 1;
  }
}

function statusText(s: S): string {
  if (s.phase === "serve") return s.server === "P" ? "YOUR SERVE · tap / click / Space" : "CPU SERVING";
  if (s.phase === "play") {
    if (s.hitter === "C") return s.ball.z < ZONE_NEAR ? "" : s.ball.z < NET ? "YOUR SHOT" : "INCOMING";
    return s.rally > 1 ? `RALLY ${s.rally}` : "SERVE IN";
  }
  if (s.phase === "dead") return s.replay ? "REPLAY THE SERVE" : `${s.server === "P" ? "Your" : "CPU"} serve next`;
  return "GAME OVER";
}

/* ---------------- module ---------------- */

function freshState(api: CanvasApi): S {
  const canvas = api.ctx.container.querySelector("canvas");
  let flag: Flag = { touch: false };
  if (canvas) {
    const existing = flags.get(canvas);
    if (existing) flag = existing;
    else {
      flags.set(canvas, flag);
      const f = flag;
      const sense = (e: PointerEvent) => { f.touch = e.pointerType === "touch" || e.pointerType === "pen"; };
      canvas.addEventListener("pointerdown", sense);
      canvas.addEventListener("pointermove", sense);
    }
  }
  const s: S = {
    cfg: CFG[api.ctx.difficulty] ?? CFG.NORMAL,
    flag,
    phase: "serve", pt: 0,
    ball: { x: 0, y: 0.3, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, side: 0 },
    trail: [], spinAngle: 0,
    server: "P", pScore: 0, cScore: 0, hitter: "P",
    isServe: true, serveStage: 0, bounceCount: 0, netTouched: false, replay: false,
    lastSmash: false, lastPower: 0,
    rally: 0, longest: 0, score: 0,
    paddle: { x: 0.2, y: 0.25, tx: 0.2, ty: 0.25, vx: 0, vy: 0, swing: 0 },
    keyMode: false, smashArm: 0, assistY: null,
    cpu: { x: 0, y: 0.3, z: CPU_Z, tx: 0, ty: 0.3, tz: CPU_Z, react: 0, pending: false, done: false, swing: 0 },
    cpuServeAt: 1.2,
    camX: 0, shake: 0,
    banner: null, status: "", tag: null, fb: null,
    parts: [], ripples: [], tipT: 0, sfxAt: {}, won: null,
  };
  return s;
}

function tryServe(s: S, api: CanvasApi) {
  if (s.phase === "serve" && s.server === "P" && s.pt >= SERVE_READY) playerServe(s, api);
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: "#070A16",
  init(api) {
    const s = freshState(api);
    enterServe(s, api);
    s.status = statusText(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (key === " " || key === "Spacebar" || key === "Enter") {
      if (s.phase === "serve") tryServe(s, api);
      else s.smashArm = 0.4;
    }
  },
  onPointerDown(s, p, api) {
    s.keyMode = false;
    const w = pointerToWorld(s, p.x, p.y - (s.flag.touch ? 70 : 0));
    s.paddle.tx = w.x; s.paddle.ty = w.y;
    tryServe(s, api);
  },
  onPointerMove(s, p) {
    s.keyMode = false;
    const w = pointerToWorld(s, p.x, p.y - (s.flag.touch ? 70 : 0));
    s.paddle.tx = w.x; s.paddle.ty = w.y;
  },
  update(s, dt, api) {
    s.pt += dt;
    s.tipT += dt;
    s.smashArm = Math.max(0, s.smashArm - dt);
    s.shake = Math.max(0, s.shake - dt * 3);
    updatePaddle(s, dt, api);
    updateCpu(s, dt);

    if (s.phase === "serve") {
      if (s.server === "P") {
        const bob = Math.abs(Math.sin(s.pt * 3.2)) * 0.08;
        s.ball.x = clamp(s.paddle.x, -HW + 0.08, HW - 0.08);
        s.ball.y = clamp(s.paddle.y, 0.12, 0.5) + 0.06 + bob;
        s.ball.z = PZ + 0.05;
      } else {
        s.ball.x = s.cpu.x;
        s.ball.y = 0.28 + Math.abs(Math.sin(s.pt * 3)) * 0.1;
        s.ball.z = L + 0.12;
        if (s.pt >= s.cpuServeAt) cpuServe(s, api);
      }
      s.trail = [];
    } else {
      const sub = 4;
      const ev: BallEvent[] = [];
      for (let i = 0; i < sub; i++) {
        const prevZ = s.ball.z;
        ev.length = 0;
        step(s.ball, dt / sub, ev);
        handleEvents(s, api, ev);
        checkContacts(s, api, prevZ);
      }
      const b = s.ball;
      if (s.phase === "play" && (b.z < -1.6 || b.z > L + 1.8 || Math.abs(b.x) > 3.2)) ballDead(s, api);
      s.trail.push({ x: b.x, y: b.y, z: b.z });
      if (s.trail.length > 12) s.trail.shift();
      s.spinAngle += dt * (6 + Math.abs(b.spin) * 22) * (b.spin >= 0 ? 1 : -1);
    }

    if (s.phase === "dead" && s.pt >= DEAD_TIME) enterServe(s, api);
    if (s.phase === "over" && s.pt >= OVER_TIME) {
      api.end({ score: liveScore(s), won: s.won === true });
      return;
    }

    for (const p of s.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.life -= dt; }
    s.parts = s.parts.filter((p) => p.life > 0);
    for (const r of s.ripples) r.t += dt;
    s.ripples = s.ripples.filter((r) => r.t < 0.5);
    if (s.banner) s.banner.t += dt;
    if (s.fb) s.fb.t += dt;
    s.status = statusText(s);
  },
  render(s, g, api) {
    const t = api.time;
    g.save();
    if (s.shake > 0) g.translate(rand(-1, 1) * s.shake * 5, rand(-1, 1) * s.shake * 4);
    drawArena(s, g, t);
    const bz = s.ball.z;
    const showBall = !(s.phase === "serve" && s.server === "C" && s.pt < 0.15);
    if (showBall && bz > s.cpu.z + 0.02) drawBall(s, g);
    drawCpu(s, g, t);
    if (showBall && bz > L && bz <= s.cpu.z + 0.02 && s.ball.y < 0) drawBall(s, g);
    drawTable(s, g);
    if (showBall && bz > L && bz <= s.cpu.z + 0.02 && s.ball.y >= 0) drawBall(s, g);
    if (showBall && bz > NET && bz <= L) drawBall(s, g);
    drawNet(s, g);
    if (showBall && bz <= NET && bz >= PZ) drawBall(s, g);
    drawPlayerPaddle(s, g, t);
    if (showBall && bz < PZ) drawBall(s, g);
    for (const p of s.parts) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    g.restore();
    const vig = g.createRadialGradient(W / 2, H * 0.55, H * 0.35, W / 2, H * 0.55, W * 0.72);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.45)");
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);
    drawHud(s, g, t);
  },
});
