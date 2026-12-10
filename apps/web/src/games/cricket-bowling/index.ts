/**
 * Wicket Hunter – defend a total with the ball against a CPU batter.
 *
 * Scoring (see rules.ts): 150 per wicket, 20 per dot ball (a wicket ball that
 * concedes nothing is also a dot), and when the total is defended a win bonus of
 * 400 + 10 × runs left unused in the target (capped at 40 runs) + 20 × legal balls
 * left (when the side is bowled out early).
 *
 * Anti-cheat derivation (meta.json):
 *  - maxScore = 3 × 150 + 18 × 20 (dots and balls-left share the 18 balls)
 *    + 400 + 40 × 10 = 1610 (hard cap; real runs top out lower).
 *  - Fastest possible run: three wickets in three balls. Each ball has a fixed
 *    minimum cycle: ~0.3 s before the needle can reach the sweet spot on Hard,
 *    ≥ 0.85 s of ball flight, ≥ 2.6 s of wicket replay/banner, so ≈ 3.7 s per ball
 *    → ≈ 11 s for 1610 points ≈ 146 pts/s. maxScorePerSecond = 160 keeps that legal
 *    (plus the server's 50-point grace), while anything faster is rejected.
 *  - minSessionSec = 9 (three deliveries cannot be completed faster).
 */
import { canvasGame, clamp, PALETTE, rand, type CanvasApi, type Pointer } from "../engine/canvas-game";
import {
  applyError, ballAt, BAT_Z, CFG, decide, facts, FIELDERS, KEEPER_Z, makePath, MARKER_L_MAX, MARKER_L_MIN, MARKER_X,
  METER_SWEET, PAD_Z, PTS_DOT, PTS_WICKET, RELEASE, releaseAccuracy, STUMP_H, STUMPS_Z, TOTAL_BALLS, TOTAL_WICKETS,
  TYPE_INFO, TYPES, winBonus, type Cfg, type DType, type Facts, type Outcome, type Path,
} from "./rules";
import { gfxOf, with3d } from "../cricket3d/host";
import { drawBowlHud } from "./hud3d";

/** Coarse pointer (phones / tablets) – only changes the HUD's help wording and control sizes. */
const coarse = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

const W = 960;
const H = 600;
const CX = W / 2;
const F = 2126;
const CAMZ = -20;
const CAMH = 10;
const HZ = -280;
const ACCENT = "#FF6B4A";
const GOLD = "#FFC857";
const BAT_X = 0.34;
const GRAV_FREE = 9.8;

/* ---------------- projection ---------------- */
interface P2 { x: number; y: number; s: number }
function proj(x: number, y: number, z: number): P2 {
  const d = Math.max(0.6, z - CAMZ);
  const s = F / d;
  return { x: CX + x * s, y: HZ + (CAMH - y) * s, s };
}
function unproject(sx: number, sy: number): { x: number; z: number } | null {
  if (sy <= HZ + 4) return null;
  const d = (F * CAMH) / (sy - HZ);
  return { x: ((sx - CX) * d) / F, z: d + CAMZ };
}

/* ---------------- static scenery (precomputed once) ---------------- */
const BOUND_ZC = 10;
const BOUND_R = 34;
const BOARD_H = 0.7;
function seeded(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const ROPE: P2[] = [];
const BOARD_TOP: P2[] = [];
const BOARD_BOT: P2[] = [];
for (let th = -0.9; th <= 0.9001; th += 0.02) {
  ROPE.push(proj(Math.sin(th) * BOUND_R, 0, BOUND_ZC + Math.cos(th) * BOUND_R));
  BOARD_BOT.push(proj(Math.sin(th) * (BOUND_R + 3), 0, BOUND_ZC + Math.cos(th) * (BOUND_R + 3)));
  BOARD_TOP.push(proj(Math.sin(th) * (BOUND_R + 3), BOARD_H, BOUND_ZC + Math.cos(th) * (BOUND_R + 3)));
}
/** Screen y of the top of the boundary boards at screen x. */
function boardTopAt(x: number): number {
  for (let i = 0; i < BOARD_TOP.length - 1; i++) {
    const a = BOARD_TOP[i], b = BOARD_TOP[i + 1];
    if ((x >= a.x && x <= b.x) || (x <= a.x && x >= b.x)) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  }
  return BOARD_TOP[Math.floor(BOARD_TOP.length / 2)].y;
}
interface Dot { x: number; y: number; r: number; c: string; p: number }
/** Crowd in the stands above the boards (screen space; rows shrink towards the top). */
const CROWD: Dot[] = (() => {
  const rnd = seeded(7);
  const cols = ["#FF6B4A", "#FFB547", "#F7F8FC", "#00D4FF", "#805CFF", "#22C98A", "#FF4D6D", "#C9D2E8"];
  const out: Dot[] = [];
  for (let x = 2; x < W; x += 5.2) {
    const top = boardTopAt(x);
    for (let y = top - 4, row = 0; y > -4; row++) {
      const r = Math.max(1.1, 2.3 - row * 0.18);
      if (rnd() > 0.12) out.push({ x: x + (rnd() - 0.5) * 2.5, y, r, c: cols[Math.floor(rnd() * cols.length)], p: rnd() * 6.28 });
      y -= r * 2.6;
    }
  }
  return out;
})();

/* ---------------- layout ---------------- */
interface Btn { x: number; y: number; w: number; h: number }
const TYPE_BTNS: Btn[] = TYPES.map((_, i) => ({ x: 14, y: 150 + i * 66, w: 158, h: 58 }));
const BOWL_BTN: Btn = { x: W - 14 - 158, y: 470, w: 158, h: 74 };
const METER = { x: 330, y: 90, w: 300, h: 16 };
const HINT = { x: 300, y: 560, w: 360 };
const inBtn = (b: Btn, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

/* ---------------- state ---------------- */
type Phase = "plan" | "runup" | "live" | "result" | "end";
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; c: string; size: number }
interface Stump { x: number; ang: number; vang: number; dx: number; dy: number; vx: number; vy: number }
interface Fielder { x: number; z: number; hx: number; hz: number; tx: number; tz: number; pose: "ready" | "catch" | "run" | "dive"; poseT: number }
interface Banner { text: string; sub: string; color: string; t: number }
interface Free { x: number; y: number; z: number; vx: number; vy: number; vz: number; bounce: number }
interface Queued { at: number; fn: () => void }

interface S {
  cfg: Cfg;
  phase: Phase;
  pt: number;
  type: DType;
  dirs: Record<DType, 1 | -1>;
  marker: { x: number; L: number };
  dragging: boolean;
  needle: number;
  accLabel: string;
  accT: number;
  path: Path | null;
  facts: Facts | null;
  outcome: Outcome | null;
  kmh: number;
  // ball
  bt: number; // time since release
  bz: number;
  bounced: boolean;
  ballMode: "hand" | "delivery" | "free" | "held" | "gone";
  free: Free;
  trail: { x: number; y: number }[];
  contactDone: boolean;
  // match
  target: number;
  runs: number;
  wkts: number;
  legal: number;
  dots: number;
  score: number;
  strip: string[];
  history: DType[];
  faced: number;
  // visuals
  batShot: Outcome["shot"] | "stance";
  batT0: number; // time of contact (api.time based)
  stumps: Stump[];
  stumpsHit: boolean;
  fielders: Fielder[];
  particles: Particle[];
  banner: Banner | null;
  appeal: number;
  bowlerZ: number;
  bowlerT: number;
  footT: number;
  moveSnd: number;
  shake: number;
  flash: number;
  queue: Queued[];
  now: number;
  notice: { text: string; t: number } | null;
  endT: number;
  won: boolean;
  lastBall: { type: DType; kmh: number; label: string } | null;
}

function freshStumps(): Stump[] {
  return [-0.08, 0, 0.08].map((x) => ({ x, ang: 0, vang: 0, dx: 0, dy: 0, vx: 0, vy: 0 }));
}
function freshFielders(): Fielder[] {
  return FIELDERS.map((f) => ({ x: f.x, z: f.z, hx: f.x, hz: f.z, tx: f.x, tz: f.z, pose: "ready", poseT: 0 }));
}

function init(api: CanvasApi): S {
  const cfg = CFG[api.ctx.difficulty];
  return {
    cfg, phase: "plan", pt: 0, type: "pace", dirs: { pace: 1, swing: -1, spin: 1, yorker: 1, bouncer: 1 },
    marker: { x: 0, L: TYPE_INFO.pace.suggestL }, dragging: false, needle: 0, accLabel: "", accT: 0,
    path: null, facts: null, outcome: null, kmh: 0,
    bt: 0, bz: RELEASE.z, bounced: false, ballMode: "hand", free: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, bounce: 0 }, trail: [], contactDone: false,
    target: cfg.target + Math.floor(rand(0, 3)) - 1, runs: 0, wkts: 0, legal: 0, dots: 0, score: 0, strip: [], history: [], faced: 0,
    batShot: "stance", batT0: -99, stumps: freshStumps(), stumpsHit: false, fielders: freshFielders(), particles: [], banner: null, appeal: -1,
    bowlerZ: -8, bowlerT: -1, footT: 0, moveSnd: 0, shake: 0, flash: 0, queue: [], now: 0,
    notice: { text: "Defend the total! Pick a delivery, set your mark, then BOWL", t: 0.5 }, endT: 0, won: false, lastBall: null,
  };
}

/* ---------------- sound helpers ---------------- */
const sfx = {
  foot: (api: CanvasApi) => api.ctx.sound.tone(rand(70, 95), 45, { type: "sine", volume: 0.32, slideTo: 50 }),
  release: (api: CanvasApi) => { api.ctx.sound.play("whoosh"); api.ctx.sound.tone(620, 160, { type: "sawtooth", volume: 0.05, slideTo: 180 }); },
  bounce: (api: CanvasApi) => { api.ctx.sound.tone(170, 70, { type: "triangle", volume: 0.45, slideTo: 80 }); },
  crack: (api: CanvasApi, big: boolean) => {
    api.ctx.sound.tone(1500, 45, { type: "square", volume: big ? 0.32 : 0.2, slideTo: 520 });
    api.ctx.sound.tone(240, 90, { type: "triangle", volume: 0.35, slideTo: 120 });
    if (big) api.ctx.sound.play("hit");
  },
  block: (api: CanvasApi) => { api.ctx.sound.tone(420, 50, { type: "triangle", volume: 0.3, slideTo: 260 }); api.ctx.sound.play("thud"); },
  nick: (api: CanvasApi) => api.ctx.sound.tone(2100, 30, { type: "square", volume: 0.15, slideTo: 1600 }),
  gloves: (api: CanvasApi) => api.ctx.sound.tone(300, 70, { type: "triangle", volume: 0.32, slideTo: 140 }),
  pad: (api: CanvasApi) => { api.ctx.sound.tone(130, 90, { type: "sine", volume: 0.5, slideTo: 70 }); api.ctx.sound.play("thud"); },
  clatter: (api: CanvasApi, s: S) => {
    api.ctx.sound.play("explode");
    [0, 0.05, 0.11, 0.19].forEach((d, i) => later(s, d, () => api.ctx.sound.tone(1900 - i * 300, 60, { type: "square", volume: 0.16, slideTo: 700 - i * 80 })));
  },
  appeal: (api: CanvasApi) => {
    api.ctx.sound.tone(250, 420, { type: "sawtooth", volume: 0.16, slideTo: 520 });
    api.ctx.sound.tone(330, 420, { type: "square", volume: 0.08, slideTo: 660 });
  },
  wicket: (api: CanvasApi) => { api.ctx.sound.play("combo"); },
  four: (api: CanvasApi) => { api.ctx.sound.play("score"); api.ctx.sound.tone(520, 260, { type: "triangle", volume: 0.2, slideTo: 330 }); },
  six: (api: CanvasApi) => { api.ctx.sound.play("levelup"); api.ctx.sound.tone(700, 500, { type: "sawtooth", volume: 0.08, slideTo: 300 }); },
};
function later(s: S, delay: number, fn: () => void) { s.queue.push({ at: s.now + delay, fn }); }

/* ---------------- flow ---------------- */
function oversText(legal: number) { return `${Math.floor(legal / 6)}.${legal % 6}`; }

function startRunup(s: S, api: CanvasApi) {
  if (s.phase !== "plan") return;
  s.phase = "runup";
  s.pt = 0;
  s.needle = 0;
  s.bowlerZ = -8;
  s.footT = 0;
  s.notice = null;
  api.ctx.sound.play("click");
}

function release(s: S, api: CanvasApi, pos: number) {
  if (s.phase !== "runup") return;
  const { acc, label } = releaseAccuracy(pos, s.cfg.perfect);
  s.accLabel = label;
  s.accT = s.now;
  if (label === "PERFECT") api.ctx.sound.play("coin");
  const pt = applyError(s.marker.x, s.marker.L, acc, pos, s.type);
  const seam = s.type === "pace" || s.type === "bouncer" ? rand(-0.012, 0.012) : 0;
  s.path = makePath(s.type, s.dirs[s.type], pt.x, pt.L, seam);
  s.facts = facts(s.path);
  s.outcome = decide(s.path, s.facts, {
    cfg: s.cfg, history: s.history, ballsFaced: s.faced, need: s.target - s.runs, ballsLeft: TOTAL_BALLS - s.legal, perfect: acc === 1,
  });
  const k = TYPE_INFO[s.type].kmh;
  s.kmh = Math.round(rand(k[0], k[1]) - (1 - acc) * 4);
  s.phase = "live";
  s.pt = 0;
  s.bt = 0;
  s.bz = RELEASE.z;
  s.bounced = false;
  s.ballMode = "delivery";
  s.contactDone = false;
  s.trail = [];
  s.bowlerT = s.now;
  sfx.release(api);
  // The batter commits to his shot as the ball arrives.
  s.batT0 = s.now + timeToZ(s.path, BAT_Z);
  s.batShot = s.outcome.shot;
}

/** Ball travel time from release to depth z (constant pace, 8% slower after the bounce). */
function timeToZ(p: Path, z: number) {
  const v = p.v;
  if (z <= p.pz) return (z - RELEASE.z) / v;
  return (p.pz - RELEASE.z) / v + (z - p.pz) / (v * 0.92);
}
function zAtTime(p: Path, t: number) {
  const t1 = (p.pz - RELEASE.z) / p.v;
  if (t <= t1) return RELEASE.z + p.v * t;
  return p.pz + (t - t1) * p.v * 0.92;
}

function burst(s: S, x: number, y: number, z: number, c: string, n: number, sp = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI;
    const v = rand(0.4, 1) * sp;
    s.particles.push({ x, y, z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.abs(Math.cos(b)) * v + 1, vz: Math.sin(a) * Math.sin(b) * v, life: rand(0.5, 1.1), max: 1.1, c, size: rand(0.03, 0.07) });
  }
}

function launchFree(s: S, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
  s.free = { x, y, z, vx, vy, vz, bounce: 0 };
  s.ballMode = "free";
}

/** Velocity that carries the ball from (x,y,z) to (tx,ty,tz) in T seconds under gravity. */
function aimTo(s: S, from: { x: number; y: number; z: number }, tx: number, ty: number, tz: number, T: number) {
  launchFree(s, from.x, from.y, from.z, (tx - from.x) / T, (ty - from.y + 0.5 * GRAV_FREE * T * T) / T, (tz - from.z) / T);
}

function showResult(s: S, delay: number) {
  const o = s.outcome!;
  later(s, delay, () => {
    const color = o.kind === "out" ? GOLD : o.kind === "wide" ? "#C77DFF" : o.runs >= 4 ? PALETTE.red : o.runs === 0 ? PALETTE.cyan : "#E6E9F5";
    s.banner = { text: o.headline, sub: o.sub, color, t: s.now };
    s.phase = "result";
    s.pt = 0;
  });
}

/** The ball reaches the batter: play out the decided outcome. */
function contact(s: S, api: CanvasApi) {
  const o = s.outcome!;
  const p = s.path!;
  const at = ballAt(p, BAT_Z);
  const from = { x: at.x, y: Math.max(0.15, at.y), z: BAT_Z };
  s.contactDone = true;
  const keepGoing = o.kind === "wide" || o.shot === "leave" || o.shot === "duck" || o.shot === "beaten" || o.dismissal === "bowled" || o.dismissal === "lbw";
  if (keepGoing) return; // handled as the ball travels on
  if (o.kind === "out") {
    const fi = o.fielder ?? -1;
    if (o.dismissal === "caughtBehind" || o.shot === "edge") {
      sfx.nick(api);
      const f = s.fielders[fi >= 0 ? fi : 0];
      const T = fi === 0 ? 0.32 : 0.45;
      aimTo(s, from, f.x + rand(-0.2, 0.2), 0.7, f.z, T);
      f.pose = "dive"; f.poseT = s.now;
      later(s, T, () => { s.ballMode = "held"; sfx.gloves(api); f.pose = "catch"; f.poseT = s.now; });
      showResult(s, T + 0.35);
    } else if (fi >= 0) {
      sfx.crack(api, false);
      const f = s.fielders[fi];
      const T = fi <= 5 ? 0.7 : 1.5;
      const tx = f.x + rand(-1.5, 1.5), tz = f.z + rand(-1.5, 1.5);
      f.tx = tx; f.tz = tz; f.pose = "run"; f.poseT = s.now;
      aimTo(s, from, tx, 1.8, tz, T);
      later(s, T, () => { s.ballMode = "held"; f.x = tx; f.z = tz; f.pose = "catch"; f.poseT = s.now; api.ctx.sound.play("pop"); });
      showResult(s, T + 0.3);
    } else {
      // caught in the deep behind the camera: high skier towards long-on
      sfx.crack(api, true);
      const d = o.dir ?? { x: 0.3, z: -1 };
      launchFree(s, from.x, from.y, from.z, d.x * 9, 15, d.z * 13);
      showResult(s, 1.5);
    }
    return;
  }
  // runs / dots off the bat
  if (o.shot === "block") {
    sfx.block(api);
    launchFree(s, from.x, from.y, from.z, rand(-0.6, 0.6), 0.8, -2.2);
    showResult(s, 0.7);
    return;
  }
  const d = o.dir ?? { x: 0, z: -1 };
  const big = o.runs >= 4;
  sfx.crack(api, big);
  s.shake = big ? 0.5 : 0.2;
  if (o.runs === 6) {
    launchFree(s, from.x, from.y, from.z, d.x * 20, 17, d.z * 20);
    burst(s, from.x, from.y, from.z, GOLD, 18, 4);
  } else if (o.runs === 4) {
    launchFree(s, from.x, from.y, from.z, d.x * 26, 1.8, d.z * 26);
  } else {
    launchFree(s, from.x, from.y, from.z, d.x * (8 + o.runs * 3), 1.5, d.z * (8 + o.runs * 3));
    // nearest visible fielder gives chase
    let best = -1, bd = 1e9;
    s.fielders.forEach((f, i) => {
      if (i === 0) return;
      const tx = from.x + d.x * 14, tz = from.z + d.z * 14;
      const dd = Math.hypot(f.x - tx, f.z - tz);
      if (dd < bd) { bd = dd; best = i; }
    });
    if (best > 0 && bd < 16) {
      const f = s.fielders[best];
      f.tx = from.x + d.x * 12; f.tz = from.z + d.z * 12; f.pose = "run"; f.poseT = s.now;
    }
  }
  showResult(s, big ? 1.1 : 0.95);
}

function stumpsSmash(s: S, api: CanvasApi, x: number) {
  if (s.stumpsHit) return;
  s.stumpsHit = true;
  s.stumps.forEach((st) => {
    const near = 1 - Math.min(1, Math.abs(st.x - x) / 0.2);
    st.vang = (rand(3, 7) + near * 6) * (st.x <= x ? -1 : 1) * (Math.random() < 0.2 ? -1 : 1);
    st.vx = (st.x - x) * 2 + rand(-0.4, 0.4);
    st.vy = rand(0.5, 2.2) * (0.4 + near);
  });
  burst(s, x, 0.6, STUMPS_Z, "#FFE6B0", 26, 4);
  s.shake = 0.8;
  s.flash = 1;
  sfx.clatter(api, s);
  later(s, 0.35, () => sfx.wicket(api));
}

function settle(s: S, api: CanvasApi) {
  const o = s.outcome!;
  s.lastBall = { type: s.type, kmh: s.kmh, label: s.accLabel };
  if (o.kind === "wide") {
    s.runs += 1;
    s.strip.push("Wd");
  } else {
    s.legal++;
    s.faced++;
    s.history.push(s.type);
    s.runs += o.runs;
    if (o.runs === 0) { s.dots++; s.score += PTS_DOT; }
    if (o.kind === "out") { s.wkts++; s.score += PTS_WICKET; s.faced = 0; s.strip.push("W"); }
    else s.strip.push(o.runs === 0 ? "•" : String(o.runs));
  }
  if (s.strip.length > 6) s.strip.shift();
  api.setScore(s.score);
  const chased = s.runs >= s.target;
  const allOut = s.wkts >= TOTAL_WICKETS;
  const done = s.legal >= TOTAL_BALLS;
  if (chased || allOut || done) {
    s.won = !chased;
    if (s.won) { s.score += winBonus(s.target, s.runs, s.legal); api.setScore(s.score); }
    s.phase = "end";
    s.pt = 0;
    s.endT = s.now;
    s.banner = s.won
      ? { text: "TOTAL DEFENDED!", sub: allOut ? `All out for ${s.runs} – won by ${s.target - 1 - s.runs} runs` : `Held them to ${s.runs}/${s.wkts} – won by ${s.target - 1 - s.runs} runs`, color: GOLD, t: s.now }
      : { text: "TARGET CHASED", sub: `They got there with ${TOTAL_BALLS - s.legal} balls to spare`, color: PALETTE.red, t: s.now };
    api.ctx.sound.play(s.won ? "win" : "lose");
    return;
  }
  // next ball
  s.phase = "plan";
  s.pt = 0;
  s.ballMode = "hand";
  s.banner = null;
  s.path = null;
  s.outcome = null;
  s.trail = [];
  s.stumps = freshStumps();
  s.stumpsHit = false;
  s.fielders = freshFielders();
  s.batShot = "stance";
  s.batT0 = -99;
  s.appeal = -1;
  s.bowlerZ = -8;
  if (o.kind === "out") s.notice = { text: `New batter in · ${TOTAL_WICKETS - s.wkts} wicket${TOTAL_WICKETS - s.wkts > 1 ? "s" : ""} to take`, t: s.now };
  else if (o.kind !== "wide" && s.legal % 6 === 0) s.notice = { text: `End of over ${s.legal / 6} · need ${s.target - s.runs} off ${TOTAL_BALLS - s.legal}`, t: s.now };
  else s.notice = null;
}

/* ---------------- input ---------------- */
function selectType(s: S, i: number, api: CanvasApi) {
  if (s.phase !== "plan") return;
  const t = TYPES[i];
  if (!t) return;
  if (s.type === t) {
    if (t === "swing" || t === "spin") { s.dirs[t] = s.dirs[t] === 1 ? -1 : 1; api.ctx.sound.play("flip"); }
    return;
  }
  s.type = t;
  const want = TYPE_INFO[t].suggestL;
  if (t === "yorker" || t === "bouncer" || Math.abs(s.marker.L - want) > 4) s.marker.L = want;
  api.ctx.sound.play("select");
}

/** Ground point under a virtual-canvas position: through the 3D camera when the 3D stage is up. */
function groundUnder(p: Pointer, api: CanvasApi): { x: number; z: number } | null {
  const gfx = gfxOf<S>(api.ctx);
  if (gfx?.mode === "3d" && gfx.view?.groundAt) {
    const c = api.ctx.container.querySelector<HTMLCanvasElement>("canvas[data-gfx]");
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const g = gfx.view.groundAt(r.left + (p.x / W) * r.width, r.top + (p.y / H) * r.height);
    return g ? { x: g.x, z: g.y } : null;
  }
  return unproject(p.x, p.y);
}

function setMarkerFromPointer(s: S, p: Pointer, api: CanvasApi) {
  const w = groundUnder(p, api);
  if (!w) return;
  const L = clamp(STUMPS_Z - w.z, MARKER_L_MIN, MARKER_L_MAX);
  const x = clamp(w.x, -MARKER_X, MARKER_X);
  const moved = Math.hypot(x - s.marker.x, (L - s.marker.L) * 0.2) > 0.05;
  s.marker = { x, L };
  if (moved && s.now - s.moveSnd > 0.09) { s.moveSnd = s.now; api.ctx.sound.play("move"); }
}

/* ---------------- drawing helpers ---------------- */
function quad(g: CanvasRenderingContext2D, a: P2, b: P2, c: P2, d: P2) {
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.closePath();
}
function groundLine(g: CanvasRenderingContext2D, x1: number, z1: number, x2: number, z2: number, w: number) {
  const a = proj(x1, 0, z1), b = proj(x2, 0, z2);
  g.lineWidth = Math.max(1, w * (a.s + b.s) * 0.5);
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
}
function groundEllipse(g: CanvasRenderingContext2D, x: number, z: number, rx: number, rz: number) {
  const c = proj(x, 0, z);
  const d = z - CAMZ;
  g.beginPath();
  g.ellipse(c.x, c.y, Math.max(0.5, rx * c.s), Math.max(0.5, rz * c.s * (CAMH / d) * 1.1), 0, 0, Math.PI * 2);
}
function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 14) {
  g.save();
  g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 18; g.shadowOffsetY = 4;
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, "rgba(28,34,56,0.92)"); gr.addColorStop(1, "rgba(14,18,32,0.92)");
  g.fillStyle = gr;
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  g.strokeStyle = "rgba(255,255,255,0.09)"; g.lineWidth = 1.5; g.stroke();
  g.restore();
}
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ---------------- scene ---------------- */
function drawBackground(g: CanvasRenderingContext2D, s: S) {
  // stands
  const st = g.createLinearGradient(0, 0, 0, 120);
  st.addColorStop(0, "#05060D"); st.addColorStop(1, "#141A33");
  g.fillStyle = st; g.fillRect(0, 0, W, 140);
  for (const d of CROWD) {
    const tw = 0.75 + 0.25 * Math.sin(s.now * 2.2 + d.p) * (s.shake > 0.3 ? 2 : 1);
    g.globalAlpha = 0.55 * tw;
    g.fillStyle = d.c;
    g.fillRect(d.x - d.r, d.y - d.r - (s.shake > 0.3 ? Math.abs(Math.sin(s.now * 14 + d.p)) * 2 : 0), d.r * 2, d.r * 2.2);
  }
  g.globalAlpha = 1;
  // camera flashes
  for (let i = 0; i < 3; i++) {
    const k = Math.floor(s.now * 3 + i * 17.3);
    const r = seeded(k)();
    if (r < 0.35) {
      const d = CROWD[Math.floor(seeded(k + 9)() * CROWD.length)];
      if (d) { g.fillStyle = "rgba(255,255,255,0.8)"; g.beginPath(); g.arc(d.x, d.y, 1.6, 0, Math.PI * 2); g.fill(); }
    }
  }
  // floodlight glows
  for (const lx of [70, W - 70]) {
    const lg = g.createRadialGradient(lx, 6, 0, lx, 6, 190);
    lg.addColorStop(0, "rgba(255,244,214,0.55)"); lg.addColorStop(0.15, "rgba(255,230,180,0.18)"); lg.addColorStop(1, "rgba(255,230,180,0)");
    g.fillStyle = lg; g.fillRect(lx - 190, 0, 380, 200);
    g.fillStyle = "#FFF7E0";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(lx - 16 + i * 9, 2 + j * 7, 6, 4);
  }
  // grass below the boards: mowing stripes are horizontal bands in this view
  const grassTop = Math.min(...BOARD_BOT.map((p) => p.y)) - 2;
  for (let z = -12, i = 0; z < 90; z += 3.2, i++) {
    const a = proj(0, 0, z), b = proj(0, 0, z + 3.2);
    const y0 = Math.max(grassTop, b.y), y1 = Math.min(H, a.y);
    if (y1 <= y0) continue;
    g.fillStyle = i % 2 ? "#14552F" : "#186338";
    g.fillRect(0, y0, W, y1 - y0 + 0.5);
  }
  // vignette tint for depth
  const vg = g.createLinearGradient(0, grassTop, 0, H);
  vg.addColorStop(0, "rgba(6,10,22,0.45)"); vg.addColorStop(0.35, "rgba(6,10,22,0)"); vg.addColorStop(1, "rgba(6,10,22,0.25)");
  g.fillStyle = vg; g.fillRect(0, grassTop, W, H - grassTop);
  // advertising-free LED boards
  for (let i = 0; i < BOARD_TOP.length - 1; i++) {
    const a = BOARD_BOT[i], b = BOARD_BOT[i + 1], c = BOARD_TOP[i + 1], d = BOARD_TOP[i];
    if (Math.max(a.x, b.x) < -20 || Math.min(a.x, b.x) > W + 20) continue;
    const phase = Math.floor(i / 6 + s.now * 0.6) % 3;
    g.fillStyle = phase === 0 ? "#3A1F5E" : phase === 1 ? "#5A2218" : "#0E3C4E";
    quad(g, a, b, c, d); g.fill();
    g.fillStyle = phase === 0 ? "rgba(199,125,255,0.85)" : phase === 1 ? "rgba(255,107,74,0.85)" : "rgba(0,212,255,0.8)";
    if (i % 2 === 0) g.fillRect((a.x + b.x) / 2 - 1, (a.y + d.y) / 2 - 1, 2.5, 2);
  }
  // boundary rope
  g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = 2;
  g.beginPath(); ROPE.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  // 30-yard circle (dashed)
  g.setLineDash([6, 8]); g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 1.5;
  g.beginPath();
  for (let th = -1.2, i = 0; th <= 1.2; th += 0.03, i++) {
    const p = proj(Math.sin(th) * 27, 0, 10 + Math.cos(th) * 27);
    if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
  }
  g.stroke(); g.setLineDash([]);
}

function drawPitch(g: CanvasRenderingContext2D) {
  const hw = 1.52;
  const a = proj(-hw, 0, -2), b = proj(hw, 0, -2), c = proj(hw, 0, 22.2), d = proj(-hw, 0, 22.2);
  const pg = g.createLinearGradient(0, c.y, 0, a.y);
  pg.addColorStop(0, "#B49A6A"); pg.addColorStop(0.5, "#C9AF7D"); pg.addColorStop(1, "#D6BE8E");
  g.fillStyle = pg; quad(g, a, b, c, d); g.fill();
  // edge shading
  g.save(); quad(g, a, b, c, d); g.clip();
  g.fillStyle = "rgba(90,70,40,0.18)";
  groundEllipse(g, 0, 17.5, 0.9, 2.2); g.fill();
  groundEllipse(g, 0.2, 14.5, 0.6, 2.5); g.fill();
  groundEllipse(g, -0.3, 2.2, 0.8, 1.6); g.fill();
  g.fillStyle = "rgba(255,255,255,0.05)";
  groundEllipse(g, 0, 10, 1.1, 5); g.fill();
  g.restore();
  // creases
  g.strokeStyle = "rgba(255,255,255,0.9)";
  for (const zEnd of [0, STUMPS_Z]) {
    const pop = zEnd === 0 ? 1.22 : STUMPS_Z - 1.22;
    groundLine(g, -2.2, pop, 2.2, pop, 0.05);
    groundLine(g, -1.32, zEnd, 1.32, zEnd, 0.05);
    for (const rx of [-1.32, 1.32]) groundLine(g, rx, zEnd === 0 ? -1.2 : STUMPS_Z + 1.2, rx, pop, 0.05);
  }
  // near stumps (bowler's end) – drawn flat-ish, small
  drawStumpSet(g, 0, 0, freshStumps(), 0.85);
}

function drawZones(g: CanvasRenderingContext2D, s: S) {
  if (s.phase !== "plan" && s.phase !== "runup") return;
  const zones: [number, number, string, string][] = [
    [0, 1.8, "YORKER", "rgba(0,212,255,0.13)"],
    [1.8, 3.8, "FULL", "rgba(255,255,255,0.05)"],
    [3.8, 7, "GOOD", "rgba(34,201,138,0.15)"],
    [7, 9, "BACK", "rgba(255,255,255,0.05)"],
    [9, 12, "SHORT", "rgba(199,125,255,0.12)"],
  ];
  const al = s.phase === "plan" ? 1 : 0.5;
  g.globalAlpha = al;
  for (const [l0, l1, name, col] of zones) {
    const z0 = STUMPS_Z - l1, z1 = STUMPS_Z - l0;
    g.fillStyle = col;
    quad(g, proj(-1.5, 0, z0), proj(1.5, 0, z0), proj(1.5, 0, z1), proj(-1.5, 0, z1)); g.fill();
    const m = proj(1.62, 0, (z0 + z1) / 2);
    g.font = `700 ${Math.round(clamp(m.s * 0.2, 10, 15))}px system-ui, sans-serif`;
    g.textAlign = "left"; g.textBaseline = "middle";
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.fillText(name, m.x, m.y);
  }
  // off / leg labels
  const o = proj(-2.4, 0, 12.5), l = proj(2.4, 0, 12.5);
  g.font = "800 14px system-ui, sans-serif"; g.fillStyle = "rgba(255,255,255,0.35)"; g.textAlign = "center";
  g.fillText("OFF", o.x - 26, o.y); g.fillText("LEG", l.x + 44, l.y);
  // stump line guide
  g.strokeStyle = "rgba(255,255,255,0.12)"; g.setLineDash([4, 6]);
  groundLine(g, 0, 8, 0, STUMPS_Z, 0.02);
  g.setLineDash([]);
  g.globalAlpha = 1;
}

function drawMarker(g: CanvasRenderingContext2D, s: S) {
  if (s.phase !== "plan" && s.phase !== "runup") return;
  const z = STUMPS_Z - s.marker.L;
  const col = TYPE_INFO[s.type].color;
  const pulse = 0.5 + 0.5 * Math.sin(s.now * 5);
  // predicted path (assist on Easy/Normal)
  if (s.cfg.showPath) {
    const p = makePath(s.type, s.dirs[s.type], s.marker.x, s.marker.L, 0);
    g.save();
    g.setLineDash([3, 6]); g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,0.28)";
    g.beginPath();
    for (let zz = 6; zz <= STUMPS_Z; zz += 0.4) {
      const b = ballAt(p, zz); const q = proj(b.x, 0, zz);
      if (zz === 6) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
    }
    g.stroke(); g.setLineDash([]);
    const end = ballAt(p, STUMPS_Z), q = proj(end.x, 0, STUMPS_Z);
    g.fillStyle = "rgba(255,255,255,0.4)"; g.beginPath(); g.arc(q.x, q.y, 3, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  // scatter (expected miss for a GOOD release)
  g.strokeStyle = "rgba(255,255,255,0.25)"; g.lineWidth = 1;
  g.setLineDash([2, 4]);
  groundEllipse(g, s.marker.x, z, 0.22 * TYPE_INFO[s.type].scatter, 1.0 * TYPE_INFO[s.type].scatter); g.stroke();
  g.setLineDash([]);
  g.save();
  g.shadowColor = col; g.shadowBlur = 14;
  g.strokeStyle = col; g.lineWidth = 3;
  groundEllipse(g, s.marker.x, z, 0.16 + pulse * 0.03, 0.6 + pulse * 0.1); g.stroke();
  g.fillStyle = col + "55"; groundEllipse(g, s.marker.x, z, 0.08, 0.3); g.fill();
  g.restore();
  // movement hint arrow
  if (s.type === "swing" || s.type === "spin") {
    const dir = s.dirs[s.type];
    const c = proj(s.marker.x, 0, z);
    const ax = c.x + dir * 34, ay = c.y - 14;
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(c.x + dir * 8, ay); g.quadraticCurveTo(c.x + dir * 22, ay - 6, ax, ay); g.stroke();
    g.beginPath(); g.moveTo(ax + dir * 6, ay); g.lineTo(ax - dir * 2, ay - 5); g.lineTo(ax - dir * 2, ay + 5); g.closePath(); g.fill();
  }
}

function drawStumpSet(g: CanvasRenderingContext2D, xBase: number, z: number, stumps: Stump[], alpha = 1) {
  const base = proj(xBase, 0, z);
  const sc = base.s;
  g.save();
  g.globalAlpha = alpha;
  for (const st of stumps) {
    const p = proj(xBase + st.x + st.dx, st.dy, z);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(st.ang);
    const w = Math.max(1.5, 0.038 * sc), h = STUMP_H * sc;
    const gr = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    gr.addColorStop(0, "#FFF2D6"); gr.addColorStop(1, "#C9A56B");
    g.fillStyle = gr;
    g.fillRect(-w / 2, -h, w, h);
    g.restore();
  }
  // bails
  if (stumps.every((st) => st.ang === 0)) {
    const l = proj(xBase - 0.1, STUMP_H + 0.012, z), r = proj(xBase + 0.1, STUMP_H + 0.012, z);
    g.strokeStyle = "#FFE7B8"; g.lineWidth = Math.max(1, 0.025 * sc);
    g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke();
  }
  g.restore();
}

/** Simple fielder figure (bowling side kit). */
function drawFielder(g: CanvasRenderingContext2D, f: Fielder, keeper: boolean, now: number) {
  const p = proj(f.x, 0, f.z);
  const s = p.s;
  g.save();
  g.translate(p.x, p.y);
  // shadow
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.beginPath(); g.ellipse(0, 0, 0.35 * s, 0.07 * s, 0, 0, Math.PI * 2); g.fill();
  const crouch = f.pose === "ready" ? (keeper ? 0.45 : 0.25) : f.pose === "dive" ? 0.3 : 0;
  const hip = (0.9 - crouch * 0.6) * s;
  const run = f.pose === "run" ? Math.sin(now * 16) * 0.12 * s : 0;
  // legs
  g.strokeStyle = keeper ? "#F4F4F4" : "#E9ECF5"; g.lineCap = "round"; g.lineWidth = 0.14 * s;
  g.beginPath(); g.moveTo(-0.1 * s, -hip); g.lineTo(-0.16 * s - run, 0); g.moveTo(0.1 * s, -hip); g.lineTo(0.16 * s + run, 0); g.stroke();
  // body
  const torso = 0.55 * s;
  const jg = g.createLinearGradient(0, -hip - torso, 0, -hip);
  jg.addColorStop(0, "#FF8A5C"); jg.addColorStop(1, "#C7432A");
  g.fillStyle = jg;
  g.beginPath(); g.roundRect(-0.19 * s, -hip - torso, 0.38 * s, torso + 0.05 * s, 0.08 * s); g.fill();
  // arms
  const up = f.pose === "catch";
  g.strokeStyle = "#E06A45"; g.lineWidth = 0.09 * s;
  g.beginPath();
  if (up) { g.moveTo(-0.17 * s, -hip - torso * 0.85); g.lineTo(-0.3 * s, -hip - torso - 0.35 * s); g.moveTo(0.17 * s, -hip - torso * 0.85); g.lineTo(0.3 * s, -hip - torso - 0.35 * s); }
  else { g.moveTo(-0.17 * s, -hip - torso * 0.8); g.lineTo(-0.26 * s, -hip - 0.05 * s); g.moveTo(0.17 * s, -hip - torso * 0.8); g.lineTo(0.26 * s, -hip - 0.05 * s); }
  g.stroke();
  if (keeper || up) {
    g.fillStyle = keeper ? "#F2F2F2" : "#F6D3B5";
    const gy = up ? -hip - torso - 0.37 * s : -hip - 0.05 * s;
    g.beginPath(); g.arc(-0.3 * s, gy, 0.07 * s, 0, Math.PI * 2); g.arc(0.3 * s, gy, 0.07 * s, 0, Math.PI * 2); g.fill();
  }
  // head + cap
  g.fillStyle = "#E7B48F";
  g.beginPath(); g.arc(0, -hip - torso - 0.13 * s, 0.11 * s, 0, Math.PI * 2); g.fill();
  g.fillStyle = keeper ? "#1D2340" : "#7A1F12";
  g.beginPath(); g.arc(0, -hip - torso - 0.16 * s, 0.115 * s, Math.PI, 0); g.fill();
  g.restore();
}

/** Batter keyframes: [time relative to contact, bat angle, crouch, hands lift]. Bat angle + = toe swings to screen-left (off). */
type Key = [number, number, number, number];
const SHOTS: Record<string, Key[]> = {
  stance: [[-9, 0.22, 0.12, 0]],
  drive: [[-0.5, 0.22, 0.12, 0], [-0.26, -2.3, 0.08, 0.28], [0, 0.35, 0.2, 0], [0.3, 2.6, 0.05, 0.45], [1.6, 2.4, 0.05, 0.4]],
  loft: [[-0.5, 0.22, 0.12, 0], [-0.26, -2.5, 0.05, 0.3], [0, 0.6, 0.1, 0.1], [0.32, 3.1, 0, 0.6], [1.6, 2.9, 0, 0.5]],
  cut: [[-0.5, 0.22, 0.12, 0], [-0.25, -2.3, 0.05, 0.35], [0, 1.4, 0.1, 0.25], [0.3, 2.3, 0.1, 0.4], [1.6, 2.1, 0.1, 0.35]],
  pull: [[-0.5, 0.22, 0.12, 0], [-0.25, -2.0, 0.05, 0.35], [0, -1.55, 0.1, 0.35], [0.3, 1.6, 0.05, 0.45], [1.6, 1.8, 0.05, 0.45]],
  glance: [[-0.5, 0.22, 0.12, 0], [-0.22, -1.2, 0.1, 0.2], [0, -0.45, 0.15, 0.05], [0.4, -0.7, 0.12, 0.1]],
  block: [[-0.5, 0.22, 0.12, 0], [-0.22, -1.5, 0.12, 0.25], [0, 0.12, 0.22, 0], [1.6, 0.1, 0.22, 0]],
  defend: [[-0.5, 0.22, 0.12, 0], [-0.22, -1.5, 0.12, 0.25], [0, 0.12, 0.22, 0], [1.6, 0.1, 0.22, 0]],
  edge: [[-0.5, 0.22, 0.12, 0], [-0.24, -1.9, 0.1, 0.25], [0, 0.45, 0.18, 0.05], [0.3, 1.3, 0.12, 0.2]],
  beaten: [[-0.5, 0.22, 0.12, 0], [-0.24, -2.0, 0.1, 0.25], [0.02, 0.5, 0.2, 0.02], [0.35, 1.5, 0.12, 0.2], [1.6, 1.2, 0.1, 0.15]],
  leave: [[-0.5, 0.22, 0.12, 0], [-0.2, -2.6, 0.05, 0.55], [1.6, -2.7, 0.05, 0.55]],
  duck: [[-0.5, 0.22, 0.12, 0], [-0.2, -0.6, 0.75, 0.0], [0.6, -0.6, 0.75, 0], [1.4, 0.2, 0.2, 0]],
};
function batPose(shot: string, t: number): { ang: number; crouch: number; lift: number } {
  const k = SHOTS[shot] ?? SHOTS.stance;
  if (t <= k[0][0]) return { ang: k[0][1], crouch: k[0][2], lift: k[0][3] };
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t <= b[0]) {
      const u = ease((t - a[0]) / (b[0] - a[0]));
      return { ang: lerp(a[1], b[1], u), crouch: lerp(a[2], b[2], u), lift: lerp(a[3], b[3], u) };
    }
  }
  const l = k[k.length - 1];
  return { ang: l[1], crouch: l[2], lift: l[3] };
}

function drawBatter(g: CanvasRenderingContext2D, s: S) {
  const t = s.now - s.batT0;
  const pose = batPose(s.batShot, t);
  const p = proj(BAT_X, 0, PAD_Z);
  const k = p.s;
  const idle = Math.sin(s.now * 2.4) * 0.01;
  const crouch = pose.crouch + (s.batShot === "stance" ? idle : 0);
  g.save();
  g.translate(p.x, p.y);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.ellipse(-0.05 * k, 0, 0.42 * k, 0.08 * k, 0, 0, Math.PI * 2); g.fill();
  const knee = (0.5 - crouch * 0.18) * k;
  const hip = (0.92 - crouch * 0.42) * k;
  // pads
  for (const lx of [-0.16, 0.1]) {
    const pg = g.createLinearGradient(lx * k, 0, (lx + 0.15) * k, 0);
    pg.addColorStop(0, "#FFFFFF"); pg.addColorStop(1, "#C8CEDC");
    g.fillStyle = pg;
    g.beginPath(); g.roundRect(lx * k - 0.075 * k, -knee - 0.06 * k, 0.15 * k, knee + 0.06 * k, 0.05 * k); g.fill();
    g.strokeStyle = "rgba(120,130,160,0.5)"; g.lineWidth = Math.max(0.6, 0.008 * k);
    for (let i = 1; i < 4; i++) { const xx = lx * k - 0.075 * k + (0.15 * k * i) / 4; g.beginPath(); g.moveTo(xx, -knee); g.lineTo(xx, -0.02 * k); g.stroke(); }
  }
  // thighs
  g.strokeStyle = "#E9EEF7"; g.lineWidth = 0.15 * k; g.lineCap = "round";
  g.beginPath(); g.moveTo(-0.14 * k, -knee); g.lineTo(-0.08 * k, -hip); g.moveTo(0.1 * k, -knee); g.lineTo(0.06 * k, -hip); g.stroke();
  // torso (batting side kit: deep navy + cyan)
  const tor = 0.56 * k;
  const tg = g.createLinearGradient(0, -hip - tor, 0, -hip);
  tg.addColorStop(0, "#1C9BD0"); tg.addColorStop(1, "#0E4E7A");
  g.fillStyle = tg;
  g.beginPath(); g.roundRect(-0.2 * k, -hip - tor, 0.4 * k, tor + 0.04 * k, 0.09 * k); g.fill();
  g.fillStyle = "rgba(0,212,255,0.8)"; g.fillRect(-0.2 * k, -hip - tor * 0.55, 0.4 * k, 0.035 * k);
  // helmet
  const hy = -hip - tor - 0.14 * k;
  g.fillStyle = "#16213F";
  g.beginPath(); g.arc(0, hy, 0.13 * k, Math.PI * 0.95, Math.PI * 2.05); g.fill();
  g.fillStyle = "#E7B48F"; g.beginPath(); g.arc(0, hy + 0.02 * k, 0.1 * k, 0, Math.PI); g.fill();
  g.strokeStyle = "#B9C2D9"; g.lineWidth = Math.max(0.8, 0.014 * k);
  for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-0.1 * k, hy + (0.02 + i * 0.035) * k); g.lineTo(0.1 * k, hy + (0.02 + i * 0.035) * k); g.stroke(); }
  g.fillStyle = "#00D4FF"; g.fillRect(-0.13 * k, hy - 0.015 * k, 0.26 * k, 0.025 * k);
  // hands + bat
  const hx = -0.06 * k, hyy = -hip - 0.08 * k - pose.lift * k;
  const sh = -hip - tor * 0.85;
  g.strokeStyle = "#1C8CC0"; g.lineWidth = 0.085 * k;
  g.beginPath(); g.moveTo(-0.17 * k, sh); g.lineTo(hx, hyy); g.moveTo(0.17 * k, sh); g.lineTo(hx + 0.03 * k, hyy); g.stroke();
  g.save();
  g.translate(hx, hyy);
  g.rotate(pose.ang);
  g.fillStyle = "#2A2F45"; g.fillRect(-0.022 * k, -0.04 * k, 0.044 * k, 0.26 * k);
  const bg = g.createLinearGradient(-0.06 * k, 0, 0.06 * k, 0);
  bg.addColorStop(0, "#F6DFAE"); bg.addColorStop(1, "#C99D5B");
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(-0.058 * k, 0.2 * k, 0.116 * k, 0.6 * k, 0.03 * k); g.fill();
  g.restore();
  g.fillStyle = "#F4F6FB";
  g.beginPath(); g.arc(hx + 0.015 * k, hyy, 0.055 * k, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** Bowler seen from behind during the run-up and delivery stride. */
function drawBowler(g: CanvasRenderingContext2D, s: S) {
  let z: number, x: number, alpha = 1, arm: number;
  if (s.phase === "runup") {
    const u = clamp(s.pt / s.cfg.sweep, 0, 1);
    z = lerp(-3.5, 2.6, ease(u * 1.05));
    x = lerp(-0.7, -0.35, u);
    arm = -0.4 + Math.sin(s.pt * 14) * 0.5;
  } else if (s.phase === "live" && s.bowlerT >= 0) {
    const t = s.now - s.bowlerT;
    z = lerp(2.7, 4.6, ease(t / 0.9));
    x = lerp(-0.35, -1.6, ease(t / 0.9));
    arm = Math.min(Math.PI * 1.6, Math.PI * 0.9 + t * 12);
    alpha = clamp(1 - (t - 0.35) / 0.5, 0, 1);
  } else return;
  if (alpha <= 0) return;
  const p = proj(x, 0, z);
  const k = p.s;
  const stride = s.phase === "runup" ? Math.sin(s.pt * 14) : 0.6;
  g.save();
  g.globalAlpha = alpha;
  g.translate(p.x, p.y);
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.beginPath(); g.ellipse(0, 0, 0.4 * k, 0.1 * k, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#ECEFF6"; g.lineCap = "round"; g.lineWidth = 0.15 * k;
  g.beginPath(); g.moveTo(-0.1 * k, -0.9 * k); g.lineTo(-0.14 * k, -0.05 * k + stride * 0.1 * k); g.moveTo(0.1 * k, -0.9 * k); g.lineTo(0.14 * k, -0.05 * k - stride * 0.1 * k); g.stroke();
  const tg = g.createLinearGradient(0, -1.5 * k, 0, -0.85 * k);
  tg.addColorStop(0, "#FF8A5C"); tg.addColorStop(1, "#B93A22");
  g.fillStyle = tg;
  g.beginPath(); g.roundRect(-0.23 * k, -1.5 * k, 0.46 * k, 0.66 * k, 0.1 * k); g.fill();
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.font = `900 ${Math.round(0.22 * k)}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("11", 0, -1.2 * k);
  g.fillStyle = "#7A1F12"; g.beginPath(); g.arc(0, -1.62 * k, 0.13 * k, 0, Math.PI * 2); g.fill();
  // bowling arm (right) windmills; front arm (left)
  g.strokeStyle = "#E06A45"; g.lineWidth = 0.1 * k;
  const sx = 0.2 * k, sy = -1.42 * k;
  const ex = sx + Math.sin(arm) * 0.62 * k, ey = sy - Math.cos(arm) * 0.62 * k;
  g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
  g.beginPath(); g.moveTo(-0.2 * k, sy); g.lineTo(-0.38 * k, sy - 0.4 * k * Math.cos(arm * 0.5)); g.stroke();
  if (s.phase === "runup") { g.fillStyle = "#F7F8FC"; g.beginPath(); g.arc(ex, ey, 0.05 * k, 0, Math.PI * 2); g.fill(); }
  g.restore();
}

function ballWorld(s: S): { x: number; y: number; z: number } | null {
  if (s.ballMode === "delivery" && s.path) { const b = ballAt(s.path, s.bz); return { x: b.x, y: b.y, z: s.bz }; }
  if (s.ballMode === "free") return { x: s.free.x, y: s.free.y, z: s.free.z };
  return null;
}

function drawBall(g: CanvasRenderingContext2D, s: S) {
  const b = ballWorld(s);
  if (!b) return;
  if (b.z - CAMZ < 1.5) return;
  const sh = proj(b.x, 0, b.z), p = proj(b.x, b.y, b.z);
  const r = Math.max(3.4, 0.085 * p.s);
  g.fillStyle = `rgba(0,0,0,${clamp(0.4 - b.y * 0.05, 0.08, 0.4)})`;
  g.beginPath(); g.ellipse(sh.x, sh.y, r * 1.1, r * 0.4, 0, 0, Math.PI * 2); g.fill();
  // trail
  if (s.trail.length > 1) {
    for (let i = 1; i < s.trail.length; i++) {
      const a = s.trail[i - 1], c = s.trail[i];
      g.strokeStyle = `rgba(255,236,200,${(i / s.trail.length) * 0.35})`;
      g.lineWidth = r * 1.4 * (i / s.trail.length);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(c.x, c.y); g.stroke();
    }
  }
  g.save();
  g.shadowColor = "rgba(255,240,210,0.9)"; g.shadowBlur = 10;
  const bg = g.createRadialGradient(p.x - r * 0.35, p.y - r * 0.35, 0, p.x, p.y, r);
  bg.addColorStop(0, "#FFFFFF"); bg.addColorStop(1, "#D9DCE6");
  g.fillStyle = bg;
  g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
  g.restore();
  g.strokeStyle = "rgba(200,60,50,0.7)"; g.lineWidth = Math.max(0.8, r * 0.2);
  g.beginPath(); g.arc(p.x, p.y, r * 0.7, -0.6 + s.now * 20, 1.2 + s.now * 20); g.stroke();
}

function drawParticles(g: CanvasRenderingContext2D, s: S) {
  for (const pt of s.particles) {
    const p = proj(pt.x, pt.y, pt.z);
    g.globalAlpha = clamp(pt.life / pt.max, 0, 1);
    g.fillStyle = pt.c;
    const r = Math.max(1, pt.size * p.s);
    g.fillRect(p.x - r / 2, p.y - r / 2, r, r);
  }
  g.globalAlpha = 1;
}

/* ---------------- HUD ---------------- */
function drawHud(g: CanvasRenderingContext2D, s: S) {
  // scoreboard
  panel(g, 14, 12, 286, 120);
  g.textBaseline = "alphabetic"; g.textAlign = "left";
  g.fillStyle = PALETTE.muted; g.font = "700 13px system-ui, sans-serif";
  g.fillText("CPU XI CHASING", 30, 36);
  g.textAlign = "right"; g.fillStyle = GOLD;
  g.fillText(`TARGET ${s.target}`, 284, 36);
  g.textAlign = "left"; g.fillStyle = PALETTE.text; g.font = "900 40px system-ui, sans-serif";
  g.fillText(`${s.runs}/${s.wkts}`, 28, 80);
  const tw = g.measureText(`${s.runs}/${s.wkts}`).width;
  g.font = "700 16px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  g.fillText(`(${oversText(s.legal)} / 3 ov)`, 36 + tw, 79);
  const need = Math.max(0, s.target - s.runs), left = TOTAL_BALLS - s.legal;
  g.font = "800 15px system-ui, sans-serif";
  g.fillStyle = need > left * 1.5 ? PALETTE.green : need < left * 0.8 ? PALETTE.red : PALETTE.amber;
  g.fillText(s.phase === "end" ? (s.won ? "Total defended" : "Target reached") : `Need ${need} off ${left} ball${left === 1 ? "" : "s"}`, 30, 112);
  // wickets pips
  for (let i = 0; i < TOTAL_WICKETS; i++) {
    const x = 270 - i * 20, y = 106;
    g.fillStyle = i < s.wkts ? GOLD : "rgba(255,255,255,0.14)";
    g.beginPath(); g.roundRect(x - 3, y - 13, 6, 18, 2); g.fill();
  }

  // right panel: this spell strip + score
  const rx = W - 14 - 286;
  panel(g, rx, 12, 286, 120);
  g.fillStyle = PALETTE.muted; g.font = "700 13px system-ui, sans-serif"; g.textAlign = "left";
  g.fillText("LAST 6 BALLS", rx + 16, 36);
  g.textAlign = "right"; g.fillStyle = PALETTE.text; g.font = "800 13px system-ui, sans-serif";
  g.fillText(`SCORE ${s.score}`, rx + 270, 36);
  for (let i = 0; i < 6; i++) {
    const v = s.strip[i];
    const cx = rx + 32 + i * 44, cy = 68;
    g.beginPath(); g.arc(cx, cy, 17, 0, Math.PI * 2);
    let fill = "rgba(255,255,255,0.06)";
    let txt: string = PALETTE.text;
    if (v === "W") { fill = GOLD; txt = "#2A1A00"; }
    else if (v === "4" || v === "6") { fill = PALETTE.red; }
    else if (v === "Wd") { fill = "#6E3FA8"; }
    else if (v === "•") { fill = "rgba(0,212,255,0.18)"; txt = PALETTE.cyan; }
    else if (v) fill = "rgba(255,255,255,0.16)";
    g.fillStyle = fill; g.fill();
    if (!v) { g.strokeStyle = "rgba(255,255,255,0.12)"; g.lineWidth = 1.5; g.stroke(); }
    g.fillStyle = txt; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `900 ${v === "Wd" ? 13 : 17}px system-ui, sans-serif`;
    if (v) g.fillText(v, cx, cy + 1);
  }
  g.textBaseline = "alphabetic"; g.textAlign = "left"; g.font = "700 13px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  const lb = s.lastBall;
  const info = s.phase === "live" || s.phase === "result"
    ? `${TYPE_INFO[s.type].label} · ${s.kmh} km/h · ${s.accLabel}`
    : lb ? `Last: ${TYPE_INFO[lb.type].label} · ${lb.kmh} km/h · ${lb.label}` : "Points: Wicket +150 · Dot ball +20";
  g.fillText(info, rx + 16, 114);

  // delivery buttons
  TYPES.forEach((t, i) => {
    const b = TYPE_BTNS[i];
    const sel = s.type === t;
    const info2 = TYPE_INFO[t];
    const active = s.phase === "plan";
    g.save();
    g.globalAlpha = active || sel ? 1 : 0.45;
    if (sel) { g.shadowColor = info2.color; g.shadowBlur = 16; }
    const gr = g.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    gr.addColorStop(0, sel ? info2.color + "40" : "rgba(28,34,56,0.9)"); gr.addColorStop(1, sel ? "rgba(20,24,40,0.95)" : "rgba(14,18,32,0.9)");
    g.fillStyle = gr;
    g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 12); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = sel ? info2.color : "rgba(255,255,255,0.1)"; g.lineWidth = sel ? 2.5 : 1.5; g.stroke();
    g.fillStyle = info2.color; g.beginPath(); g.roundRect(b.x + 10, b.y + 12, 26, 34, 7); g.fill();
    g.fillStyle = "#0B0E18"; g.font = "900 17px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(i + 1), b.x + 23, b.y + 30);
    g.textAlign = "left"; g.fillStyle = PALETTE.text; g.font = "900 17px system-ui, sans-serif";
    g.fillText(info2.label, b.x + 46, b.y + 22);
    g.fillStyle = PALETTE.muted; g.font = "600 12px system-ui, sans-serif";
    let sub = `${info2.kmh[0]}–${info2.kmh[1]} km/h`;
    if (t === "swing") sub = s.dirs.swing === -1 ? "Outswing ←" : "Inswing →";
    if (t === "spin") sub = s.dirs.spin === 1 ? "Off-spin →" : "Leg-spin ←";
    g.fillText(sub, b.x + 46, b.y + 41);
    g.restore();
  });

  // bowl button
  const bb = BOWL_BTN;
  const can = s.phase === "plan";
  g.save();
  g.globalAlpha = can ? 1 : 0.35;
  const pulse = can ? 0.5 + 0.5 * Math.sin(s.now * 4) : 0;
  g.shadowColor = ACCENT; g.shadowBlur = 10 + pulse * 14;
  const bgr = g.createLinearGradient(0, bb.y, 0, bb.y + bb.h);
  bgr.addColorStop(0, "#FF8A5C"); bgr.addColorStop(1, "#D93A2B");
  g.fillStyle = bgr; g.beginPath(); g.roundRect(bb.x, bb.y, bb.w, bb.h, 16); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "#FFFFFF"; g.font = "900 24px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("BOWL", bb.x + bb.w / 2, bb.y + 30);
  g.font = "700 12px system-ui, sans-serif"; g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillText("Space / tap", bb.x + bb.w / 2, bb.y + 54);
  g.restore();

  // bottom strip: meter / hint
  const m = METER;
  if (s.phase === "runup" || (s.phase === "live" && s.now - s.accT < 1.2)) {
    panel(g, m.x - 16, m.y - 50, m.w + 32, 80, 14);
    const gr = g.createLinearGradient(m.x, 0, m.x + m.w, 0);
    gr.addColorStop(0, "#5A1E2C"); gr.addColorStop(METER_SWEET - 0.2, "#B85C2A"); gr.addColorStop(METER_SWEET, "#2FD18F"); gr.addColorStop(METER_SWEET + 0.2, "#B85C2A"); gr.addColorStop(1, "#5A1E2C");
    g.fillStyle = gr; g.beginPath(); g.roundRect(m.x, m.y, m.w, m.h, 8); g.fill();
    const pz = s.cfg.perfect;
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.fillRect(m.x + (METER_SWEET - pz) * m.w, m.y - 3, 2, m.h + 6);
    g.fillRect(m.x + (METER_SWEET + pz) * m.w - 2, m.y - 3, 2, m.h + 6);
    const nx = m.x + clamp(s.needle, 0, 1) * m.w;
    g.save(); g.shadowColor = "#FFFFFF"; g.shadowBlur = 12; g.fillStyle = "#FFFFFF";
    g.beginPath(); g.moveTo(nx, m.y - 6); g.lineTo(nx - 7, m.y - 16); g.lineTo(nx + 7, m.y - 16); g.closePath(); g.fill();
    g.fillRect(nx - 1.5, m.y - 6, 3, m.h + 10);
    g.restore();
    g.textAlign = "center"; g.textBaseline = "alphabetic"; g.font = "900 15px system-ui, sans-serif";
    if (s.phase === "runup") { g.fillStyle = PALETTE.text; g.fillText("RELEASE IN THE GREEN – Space / tap", W / 2, m.y - 26); }
    else {
      const c = s.accLabel === "PERFECT" ? PALETTE.green : s.accLabel === "GOOD" ? PALETTE.cyan : PALETTE.amber;
      g.fillStyle = c; g.font = "900 18px system-ui, sans-serif"; g.fillText(s.accLabel === "PERFECT" ? "PERFECT RELEASE!" : `${s.accLabel} RELEASE`, W / 2, m.y - 26);
    }
  } else if (s.phase === "plan") {
    panel(g, HINT.x - 60, HINT.y - 30, HINT.w + 120, 58, 14);
    const info3 = TYPE_INFO[s.type];
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = info3.color; g.font = "900 15px system-ui, sans-serif";
    g.fillText(`${info3.label} – ${info3.blurb}`, W / 2, HINT.y - 8);
    g.fillStyle = PALETTE.muted; g.font = "600 13px system-ui, sans-serif";
    g.fillText("Drag on the pitch or use arrows to set the mark · 1–5 change type (again = flip)", W / 2, HINT.y + 14);
  }

  // phase label
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  if (s.phase === "plan") {
    g.font = "900 15px system-ui, sans-serif"; g.fillStyle = GOLD;
    g.fillText(`YOUR DELIVERY · BALL ${Math.min(TOTAL_BALLS, s.legal + 1)} OF ${TOTAL_BALLS}`, W / 2, 40);
  }
  if (s.notice && s.phase === "plan") {
    const a = clamp(3.5 - (s.now - s.notice.t), 0, 1);
    if (a > 0) {
      g.globalAlpha = a;
      g.font = "800 16px system-ui, sans-serif";
      const w = g.measureText(s.notice.text).width + 36;
      g.fillStyle = "rgba(10,12,22,0.8)"; g.beginPath(); g.roundRect(W / 2 - w / 2, 492, w, 34, 17); g.fill();
      g.fillStyle = PALETTE.text; g.fillText(s.notice.text, W / 2, 515);
      g.globalAlpha = 1;
    }
  }
}

function drawBanner(g: CanvasRenderingContext2D, s: S) {
  const b = s.banner;
  if (!b) return;
  const t = s.now - b.t;
  const k = ease(Math.min(1, t / 0.25));
  const sc = 0.6 + 0.4 * k + (t < 0.35 ? Math.sin(t * 18) * 0.04 * (1 - t / 0.35) : 0);
  g.save();
  g.globalAlpha = k;
  const cy = s.phase === "end" ? 340 : 372;
  const bw = 520, bh = 112;
  const gr = g.createLinearGradient(CX - bw / 2, 0, CX + bw / 2, 0);
  gr.addColorStop(0, "rgba(8,10,20,0)"); gr.addColorStop(0.2, "rgba(8,10,20,0.86)"); gr.addColorStop(0.8, "rgba(8,10,20,0.86)"); gr.addColorStop(1, "rgba(8,10,20,0)");
  g.fillStyle = gr; g.fillRect(CX - bw / 2 - 60, cy - bh / 2, bw + 120, bh);
  g.fillStyle = b.color; g.fillRect(CX - 140 * k, cy - bh / 2, 280 * k, 3); g.fillRect(CX - 140 * k, cy + bh / 2 - 3, 280 * k, 3);
  g.translate(CX, cy - 10);
  g.scale(sc, sc);
  g.shadowColor = b.color; g.shadowBlur = 24;
  g.fillStyle = b.color; g.font = "900 54px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(b.text, 0, 0);
  g.restore();
  g.save();
  g.globalAlpha = clamp((t - 0.15) / 0.3, 0, 1);
  g.fillStyle = PALETTE.text; g.font = "700 18px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(b.sub, CX, cy + 34);
  g.restore();
}

/* ---------------- update ---------------- */
function updateLive(s: S, dt: number, api: CanvasApi) {
  const o = s.outcome!;
  const p = s.path!;
  if (s.ballMode === "delivery") {
    s.bt += dt;
    const prevZ = s.bz;
    s.bz = zAtTime(p, s.bt);
    if (!s.bounced && s.bz >= p.pz && p.pz < KEEPER_Z) {
      s.bounced = true;
      sfx.bounce(api);
      burst(s, p.px, 0.02, p.pz, "#D9C08A", 8, 1.2);
    }
    // contact with the bat
    if (!s.contactDone && s.bz >= BAT_Z) {
      contact(s, api);
      if (s.ballMode !== "delivery") return;
    }
    if (o.dismissal === "lbw" && s.bz >= PAD_Z && prevZ < PAD_Z) {
      const b = ballAt(p, PAD_Z);
      sfx.pad(api);
      launchFree(s, b.x, Math.max(0.2, b.y), PAD_Z - 0.05, rand(-0.6, 0.6), 0.6, -1.6);
      later(s, 0.3, () => { s.appeal = s.now; sfx.appeal(api); });
      later(s, 1.3, () => { sfx.wicket(api); });
      showResult(s, 1.25);
      return;
    }
    if (o.dismissal === "bowled" && s.bz >= STUMPS_Z - 0.05) {
      const b = ballAt(p, STUMPS_Z);
      stumpsSmash(s, api, b.x);
      launchFree(s, b.x, Math.max(0.1, b.y), STUMPS_Z, rand(-1, 1), 1.2, 2.5);
      showResult(s, 0.6);
      return;
    }
    if (s.bz >= KEEPER_Z) {
      s.ballMode = "held";
      sfx.gloves(api);
      const kp = s.fielders[0];
      kp.pose = "catch"; kp.poseT = s.now;
      if (o.kind === "wide") api.ctx.sound.play("error");
      showResult(s, 0.25);
    }
  } else if (s.ballMode === "free") {
    const f = s.free;
    f.vy -= GRAV_FREE * dt;
    f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
    if (f.y <= 0) {
      f.y = 0;
      if (Math.abs(f.vy) > 1.5) { f.vy = -f.vy * 0.35; f.bounce++; if (f.bounce < 3) sfx.bounce(api); } else f.vy = 0;
      f.vx *= 0.8; f.vz *= 0.8;
    }
    if (f.y === 0 && f.vy === 0) { const fr = Math.pow(0.35, dt); f.vx *= fr; f.vz *= fr; }
  }
}

export type BowlingState = S;

function drawAppeal(g: CanvasRenderingContext2D, s: S) {
  if (s.appeal >= 0 && s.now - s.appeal < 1.1 && s.phase !== "result") {
    const t = s.now - s.appeal;
    g.save();
    g.globalAlpha = clamp(1.4 - t, 0, 1);
    g.translate(CX - 120, 380);
    g.rotate(-0.08);
    g.scale(0.8 + ease(t / 0.2) * 0.3, 0.8 + ease(t / 0.2) * 0.3);
    g.font = "900 40px system-ui, sans-serif"; g.textAlign = "center";
    g.lineWidth = 6; g.strokeStyle = "#1A0E06"; g.strokeText("HOWZAT?!", 0, 0);
    g.fillStyle = GOLD; g.fillText("HOWZAT?!", 0, 0);
    g.restore();
  }
}

function drawLoading3d(g: CanvasRenderingContext2D) {
  g.fillStyle = "#070A14"; g.fillRect(0, 0, W, H);
  g.font = "700 22px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "rgba(247,248,252,0.8)"; g.fillText("Setting up the stadium…", W / 2, H / 2);
}

const game = canvasGame<S>({
  width: W,
  height: H,
  background: "#070A14",
  init,
  onKeyDown(s, key, api) {
    if (s.phase === "plan") {
      if (/^[1-5]$/.test(key)) { selectType(s, Number(key) - 1, api); return; }
      if (key === " " || key === "Enter") { startRunup(s, api); return; }
    } else if (s.phase === "runup") {
      if (key === " " || key === "Enter") release(s, api, s.needle);
    }
  },
  onPointerDown(s, p, api) {
    const gfx = gfxOf<S>(api.ctx);
    if (gfx?.mode === "3d") {
      // 3D HUD controls first (same actions as the 2D buttons / keys); anywhere else on the pitch sets the mark.
      const hit = gfx.hit(p, W, H);
      if (hit === "help") { gfx.ui.helpOff = true; return; }
      if (s.phase === "plan") {
        if (hit?.startsWith("type:")) { selectType(s, Number(hit.slice(5)), api); return; }
        if (hit === "bowl") { startRunup(s, api); return; }
        if (!hit) { s.dragging = true; setMarkerFromPointer(s, p, api); }
      } else if (s.phase === "runup") release(s, api, s.needle);
      return;
    }
    if (s.phase === "plan") {
      const i = TYPE_BTNS.findIndex((b) => inBtn(b, p));
      if (i >= 0) { selectType(s, i, api); return; }
      if (inBtn(BOWL_BTN, p)) { startRunup(s, api); return; }
      if (p.y > 150 || (p.x > 310 && p.x < 650)) { s.dragging = true; setMarkerFromPointer(s, p, api); }
    } else if (s.phase === "runup") {
      release(s, api, s.needle);
    }
  },
  onPointerMove(s, p, api) {
    if (s.phase === "plan" && s.dragging && p.down) setMarkerFromPointer(s, p, api);
  },
  onPointerUp(s) { s.dragging = false; },
  update(s, dt, api) {
    s.now += dt;
    s.pt += dt;
    // sound / event queue
    if (s.queue.length) {
      const due = s.queue.filter((q) => q.at <= s.now);
      if (due.length) { s.queue = s.queue.filter((q) => q.at > s.now); due.forEach((q) => q.fn()); }
    }
    s.shake = Math.max(0, s.shake - dt * 1.6);
    s.flash = Math.max(0, s.flash - dt * 3);
    for (const pt of s.particles) { pt.vy -= 6 * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt; if (pt.y < 0) { pt.y = 0; pt.vy *= -0.3; } pt.life -= dt; }
    s.particles = s.particles.filter((pt) => pt.life > 0);
    for (const st of s.stumps) {
      if (st.vang === 0 && st.vy === 0) continue;
      st.ang += st.vang * dt; st.dx += st.vx * dt; st.dy = Math.max(0, st.dy + st.vy * dt); st.vy -= 5 * dt;
      st.vang *= Math.pow(0.3, dt);
      st.ang = clamp(st.ang, -1.45, 1.45);
    }
    for (const f of s.fielders) {
      if (f.pose === "run" || f.pose === "dive") {
        const dx = f.tx - f.x, dz = f.tz - f.z, d = Math.hypot(dx, dz);
        if (d > 0.05) { const sp = Math.min(d, 7 * dt); f.x += (dx / d) * sp; f.z += (dz / d) * sp; }
      }
    }

    if (s.phase === "plan") {
      const sx = (api.held("ArrowLeft", "a", "A") ? -1 : 0) + (api.held("ArrowRight", "d", "D") ? 1 : 0);
      const sl = (api.held("ArrowUp", "w", "W") ? -1 : 0) + (api.held("ArrowDown", "s", "S") ? 1 : 0);
      if (sx || sl) {
        s.marker.x = clamp(s.marker.x + sx * 0.75 * dt, -MARKER_X, MARKER_X);
        s.marker.L = clamp(s.marker.L + sl * 4.5 * dt, MARKER_L_MIN, MARKER_L_MAX);
        if (s.now - s.moveSnd > 0.14) { s.moveSnd = s.now; api.ctx.sound.play("move"); }
      }
    } else if (s.phase === "runup") {
      s.needle = s.pt / s.cfg.sweep;
      s.footT -= dt;
      if (s.footT <= 0) { s.footT = 0.19 - Math.min(0.07, s.pt * 0.05); sfx.foot(api); }
      if (s.needle >= 1) release(s, api, 1);
    } else if (s.phase === "live") {
      updateLive(s, dt, api);
    } else if (s.phase === "result") {
      if (s.ballMode === "free" || s.ballMode === "delivery") updateLive(s, dt, api);
      const o = s.outcome!;
      const hold = o.kind === "out" ? 2.3 : o.runs >= 4 ? 2.0 : 1.5;
      if (s.pt >= hold) settle(s, api);
    } else if (s.phase === "end") {
      if (s.ballMode === "free") updateLive(s, dt, api);
      if (s.now - s.endT > 2.4) api.end({ score: s.score, won: s.won });
    }

    // trail in screen space
    const b = ballWorld(s);
    if (b) {
      const p = proj(b.x, b.y, b.z);
      s.trail.push({ x: p.x, y: p.y });
      if (s.trail.length > 9) s.trail.shift();
    } else if (s.trail.length) s.trail.shift();
  },
  render(s, g, api) {
    const gfx = gfxOf<S>(api.ctx);
    if (gfx && gfx.mode !== "2d") {
      // 3D stage underneath; this canvas is a transparent input surface, the HUD has its own layer (hud3d.ts).
      g.clearRect(0, 0, W, H);
      if (gfx.mode === "loading" || !gfx.view) { drawLoading3d(g); return; }
      gfx.view.frame(s, api.time);
      gfx.drawHud((hg, w, h) => drawBowlHud(s, hg, w, h, gfx.ui, coarse()));
      return;
    }
    g.save();
    if (s.shake > 0) g.translate(Math.sin(s.now * 70) * s.shake * 4, Math.cos(s.now * 55) * s.shake * 3);
    drawBackground(g, s);
    drawPitch(g);
    drawZones(g, s);
    drawMarker(g, s);
    // depth-sorted actors at the far end
    const items: { z: number; draw: () => void }[] = [];
    s.fielders.forEach((f, i) => items.push({ z: f.z, draw: () => drawFielder(g, f, i === 0, s.now) }));
    items.push({ z: STUMPS_Z, draw: () => drawStumpSet(g, 0, STUMPS_Z, s.stumps) });
    items.push({ z: PAD_Z, draw: () => drawBatter(g, s) });
    const bw = ballWorld(s);
    items.push({ z: bw ? bw.z : 0, draw: () => drawBall(g, s) });
    items.push({ z: STUMPS_Z + 0.01, draw: () => drawParticles(g, s) });
    items.sort((a, b) => b.z - a.z);
    for (const it of items) it.draw();
    drawBowler(g, s);
    drawAppeal(g, s);
    g.restore();
    if (s.flash > 0) { g.fillStyle = `rgba(255,240,200,${s.flash * 0.25})`; g.fillRect(0, 0, W, H); }
    drawHud(g, s);
    drawBanner(g, s);
  },
});

export default with3d<S>(game, () => import("./view3d").then((m) => m.createBowlingView));
