import { canvasGame, clamp, PALETTE, type CanvasApi } from "../engine/canvas-game";
import type { Difficulty, GameContext, GameInstance, GameModule } from "../types";
import {
  DIRS, DX, DY, RUN_SPECS, bitCount, computePower, generateBoard, isSolved, kindOf, neighbor, opposite, rotMask,
  type Board, type PowerInfo,
} from "./logic";

/**
 * Power Link – rotate circuit tiles so power flows from the central core to every bulb.
 * A run is 5 procedurally generated boards (random spanning tree from the core, so every board
 * is guaranteed solvable; verified by a node test over 1200 boards per spec per difficulty).
 *
 * SCORING (per board, B = base: EASY 150, NORMAL 300, HARD 500)
 *   base B
 * + time bonus  = round(B * clamp(1 - solveTime / parTime, 0, 1))   (max B; parTime = tiles * secPerTile)
 * + efficiency  = round(B * 0.5) if rotations used <= par (par = minimal rotations from the scrambled start)
 *   => at most 2.5 * B per board, 12.5 * B per run.
 *
 * ANTI-CHEAT (meta.json) derivation
 * - maxScore 6250 = HARD hard cap 12.5 * 500 (EASY max 1875, NORMAL 3750). Hard cap, cannot be exceeded.
 * - Every scramble needs >= 60% of the tile count in rotations (MIN_PAR_RATIO, enforced by the generator)
 *   and each solve is followed by a fixed, non-skippable 2.4 s "grid online" sequence (5 per run = 12 s).
 *   Tiles per run: EASY 103, NORMAL 179, HARD 237. Even at an inhuman 10 rotations/s with zero thinking:
 *     HARD   >= 12 + 0.6*237/10 = 26.2 s for at most 6250 -> 239 pts/s
 *     NORMAL >= 12 + 0.6*179/10 = 22.7 s for at most 3750 -> 165 pts/s
 *     EASY   >= 12 + 0.6*103/10 = 18.2 s for at most 1875 -> 103 pts/s
 *   => maxScorePerSecond 250 (never rejects a legit run; rejects instant / forged submissions).
 * - minSessionSec 15: fastest conceivable EASY run is ~18 s, plus the launcher countdown.
 */

const W = 960, H = 600;
const HUD_H = 76;
const AREA = { x: 24, y: HUD_H + 16, w: W - 48, h: H - HUD_H - 46 };
const MAX_TILE = 104;
const BOARDS = 5;
const INTRO_TIME = 0.65;
const SOLVED_TIME = 2.4;
const LONG_PRESS = 0.42;
const BASE: Record<Difficulty, number> = { EASY: 150, NORMAL: 300, HARD: 500 };
const SEC_PER_TILE: Record<Difficulty, number> = { EASY: 3.0, NORMAL: 2.6, HARD: 2.4 };
const WRAP_TIME_FACTOR = 1.25;

const C = {
  cyan: PALETTE.cyan, violet: PALETTE.violet, amber: PALETTE.amber, green: PALETTE.green, red: PALETTE.red,
  text: PALETTE.text, muted: PALETTE.muted, line: "#252D44", card: "#141a2c",
};
const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

type Phase = "intro" | "play" | "solved";
interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Trace { pts: number[]; alpha: number }
interface Summary { base: number; time: number; eff: number; total: number; moves: number; par: number; secs: number }
interface Press { i: number; t0: number; fired: boolean; touch: boolean }
interface Sfx { at: number; f: number; ms: number; type: OscillatorType; vol: number; slide?: number }

interface St {
  diff: Difficulty;
  idx: number;
  board: Board;
  turn: number[];
  vis: number[];
  power: PowerInfo;
  litT: number[];
  bulbs: number;
  lit: number;
  phase: Phase;
  phaseT: number;
  boardTime: number;
  parTime: number;
  moves: number;
  undo: { i: number; dir: number }[];
  score: number;
  summary: Summary | null;
  cursor: number;
  kbd: boolean;
  hover: number;
  press: Press | null;
  sparks: Spark[];
  traces: Trace[];
  sfx: Sfx[];
  clock: number;
  lastRotSnd: number;
  lastLitSnd: number;
  lastTick: number;
  ts: number; ox: number; oy: number;
}

interface InputInfo { button: number; type: string }

const mod4 = (v: number) => ((v % 4) + 4) % 4;
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

function loadBoard(s: St) {
  const spec = RUN_SPECS[s.diff][s.idx];
  const b = generateBoard(spec);
  s.board = b;
  s.turn = b.rot.slice();
  // Tiles spin into their scrambled orientation during the intro.
  s.vis = s.turn.map((t) => t - 1 - Math.floor(Math.random() * 2));
  s.power = computePower(b);
  s.bulbs = b.sol.filter((m, i) => i !== b.core && bitCount(m) === 1).length;
  s.litT = b.sol.map(() => 0);
  s.lit = countLit(s);
  s.phase = "intro";
  s.phaseT = 0;
  s.boardTime = 0;
  s.parTime = Math.round(b.sol.length * SEC_PER_TILE[s.diff] * (spec.wrap ? WRAP_TIME_FACTOR : 1));
  s.moves = 0;
  s.undo = [];
  s.summary = null;
  s.press = null;
  s.hover = -1;
  s.cursor = b.core;
  s.ts = Math.min(AREA.w / b.cols, AREA.h / b.rows, MAX_TILE);
  s.ox = AREA.x + (AREA.w - b.cols * s.ts) / 2;
  s.oy = AREA.y + (AREA.h - b.rows * s.ts) / 2;
  s.traces = makeTraces();
}

function makeTraces(): Trace[] {
  const out: Trace[] = [];
  for (let k = 0; k < 26; k++) {
    let x = Math.round(Math.random() * W / 24) * 24, y = HUD_H + Math.round(Math.random() * (H - HUD_H) / 24) * 24;
    const pts = [x, y];
    for (let seg = 0; seg < 3; seg++) {
      const len = 24 * (2 + Math.floor(Math.random() * 5));
      const dir = Math.floor(Math.random() * 8);
      const ang = (dir * Math.PI) / 4;
      x += Math.round(Math.cos(ang)) * len; y += Math.round(Math.sin(ang)) * len;
      pts.push(x, y);
    }
    out.push({ pts, alpha: 0.05 + Math.random() * 0.07 });
  }
  return out;
}

function countLit(s: St) {
  let n = 0;
  s.board.sol.forEach((m, i) => { if (i !== s.board.core && bitCount(m) === 1 && s.power.powered[i]) n++; });
  return n;
}

const tileCenter = (s: St, i: number) => ({
  x: s.ox + (i % s.board.cols) * s.ts + s.ts / 2,
  y: s.oy + Math.floor(i / s.board.cols) * s.ts + s.ts / 2,
});

function tileAt(s: St, px: number, py: number) {
  const c = Math.floor((px - s.ox) / s.ts), r = Math.floor((py - s.oy) / s.ts);
  if (c < 0 || r < 0 || c >= s.board.cols || r >= s.board.rows) return -1;
  return r * s.board.cols + c;
}

function burst(s: St, x: number, y: number, color: string, n: number, speed: number) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    const max = 0.45 + Math.random() * 0.5;
    s.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color, size: 1.5 + Math.random() * 2.2 });
  }
  if (s.sparks.length > 420) s.sparks.splice(0, s.sparks.length - 420);
}

function rotate(s: St, i: number, dir: number, api: CanvasApi, fromUndo = false) {
  if (s.phase !== "play" || i < 0) return;
  s.turn[i] += dir;
  s.board.rot[i] = mod4(s.turn[i]);
  if (!fromUndo) { s.moves++; s.undo.push({ i, dir }); if (s.undo.length > 400) s.undo.shift(); }
  if (s.clock - s.lastRotSnd > 0.045) {
    s.lastRotSnd = s.clock;
    api.ctx.sound.tone(dir > 0 ? 340 : 300, 45, { type: "triangle", volume: 0.22, slideTo: dir > 0 ? 470 : 230 });
  }
  const before = s.power.powered;
  s.power = computePower(s.board);
  const lit = countLit(s);
  // Newly lit bulbs: sparkle + rising chime.
  let fresh = 0;
  s.board.sol.forEach((m, j) => {
    if (j === s.board.core || bitCount(m) !== 1) return;
    if (s.power.powered[j] && !before[j]) {
      fresh++;
      s.litT[j] = 0;
      const c = tileCenter(s, j);
      burst(s, c.x, c.y, C.amber, 10, 140);
    }
  });
  if (fresh && s.clock - s.lastLitSnd > 0.06) {
    s.lastLitSnd = s.clock;
    api.ctx.sound.tone(520 + lit * 28, 120, { type: "sine", volume: 0.3, slideTo: 700 + lit * 28 });
  }
  s.lit = lit;
  if (isSolved(s.board)) solve(s, api);
}

function solve(s: St, api: CanvasApi) {
  const base = BASE[s.diff];
  const time = Math.round(base * clamp(1 - s.boardTime / s.parTime, 0, 1));
  const eff = s.moves <= s.board.par ? Math.round(base * 0.5) : 0;
  const total = base + time + eff;
  s.score += total;
  api.setScore(s.score);
  s.summary = { base, time, eff, total, moves: s.moves, par: s.board.par, secs: s.boardTime };
  s.phase = "solved";
  s.phaseT = 0;
  s.press = null;
  api.ctx.sound.play("levelup");
  // Short fanfare (scheduled in update, never from render).
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, k) => s.sfx.push({ at: s.clock + 0.12 + k * 0.09, f, ms: 150, type: "triangle", vol: 0.32 }));
  s.sfx.push({ at: s.clock + 0.52, f: 1046.5, ms: 420, type: "sine", vol: 0.28, slide: 1318.5 });
  s.sfx.push({ at: s.clock + 0.52, f: 659.25, ms: 420, type: "sine", vol: 0.2 });
  if (eff) s.sfx.push({ at: s.clock + 1.0, f: 0, ms: 0, type: "sine", vol: 0 }); // 0 Hz marks the "coin" preset
  const c = tileCenter(s, s.board.core);
  burst(s, c.x, c.y, C.cyan, 40, 320);
}

function undo(s: St, api: CanvasApi) {
  if (s.phase !== "play") return;
  const last = s.undo.pop();
  if (!last) { api.ctx.sound.play("error"); return; }
  s.cursor = last.i;
  rotate(s, last.i, -last.dir, api, true);
  api.ctx.sound.play("swipe");
}

function spec(input: InputInfo) {
  return canvasGame<St>({
    width: W,
    height: H,
    background: "#070912",
    init(api) {
      const s = {
        diff: api.ctx.difficulty, idx: 0, score: 0, sparks: [], sfx: [], clock: 0,
        lastRotSnd: -1, lastLitSnd: -1, lastTick: -1, kbd: false,
      } as unknown as St;
      loadBoard(s);
      return s;
    },
    onKeyDown(s, key, api) {
      if (s.phase !== "play") return;
      const b = s.board;
      const cx = s.cursor % b.cols, cy = Math.floor(s.cursor / b.cols);
      let nx = cx, ny = cy;
      if (key === "ArrowUp" || key === "w" || key === "W") ny--;
      else if (key === "ArrowDown" || key === "s" || key === "S") ny++;
      else if (key === "ArrowLeft" || key === "a" || key === "A") nx--;
      else if (key === "ArrowRight" || key === "d" || key === "D") nx++;
      else if (key === " " || key === "Spacebar" || key === "Enter") { s.kbd = true; rotate(s, s.cursor, api.held("Shift") ? -1 : 1, api); return; }
      else if (key === "z" || key === "Z") { undo(s, api); return; }
      else return;
      s.kbd = true;
      nx = clamp(nx, 0, b.cols - 1); ny = clamp(ny, 0, b.rows - 1);
      const next = ny * b.cols + nx;
      if (next !== s.cursor) {
        s.cursor = next;
        if (s.clock - s.lastTick > 0.04) { s.lastTick = s.clock; api.ctx.sound.play("tick"); }
      }
    },
    onPointerDown(s, p, api) {
      if (s.phase !== "play") return;
      const i = tileAt(s, p.x, p.y);
      if (i < 0) return;
      s.kbd = false;
      s.cursor = i;
      if (input.type === "mouse") {
        // Mouse: rotate immediately; right button (or middle) rotates counter-clockwise.
        rotate(s, i, input.button === 0 ? 1 : -1, api);
        s.press = null;
      } else {
        // Touch / pen: tap = clockwise on release, long-press = counter-clockwise.
        s.press = { i, t0: s.clock, fired: false, touch: true };
      }
    },
    onPointerMove(s, p) {
      s.hover = tileAt(s, p.x, p.y);
      if (s.press && s.hover !== s.press.i) s.press = null;
    },
    onPointerUp(s, p, api) {
      const pr = s.press;
      s.press = null;
      if (!pr || pr.fired || s.phase !== "play") return;
      if (tileAt(s, p.x, p.y) === pr.i) rotate(s, pr.i, 1, api);
    },
    update(s, dt, api) {
      s.clock += dt;
      s.phaseT += dt;
      // Scheduled sounds.
      for (let k = s.sfx.length - 1; k >= 0; k--) {
        const e = s.sfx[k];
        if (s.clock >= e.at) {
          if (e.f === 0) api.ctx.sound.play("coin");
          else api.ctx.sound.tone(e.f, e.ms, { type: e.type, volume: e.vol, slideTo: e.slide });
          s.sfx.splice(k, 1);
        }
      }
      // Smooth rotation (~120 ms to settle).
      const k = 1 - Math.exp(-dt * 30);
      for (let i = 0; i < s.vis.length; i++) {
        const d = s.turn[i] - s.vis[i];
        s.vis[i] = Math.abs(d) < 0.002 ? s.turn[i] : s.vis[i] + d * (s.phase === "intro" ? Math.min(1, k * 0.5) : k);
      }
      for (let i = 0; i < s.litT.length; i++) if (s.power.powered[i]) s.litT[i] = Math.min(1, s.litT[i] + dt * 3);
      for (const sp of s.sparks) { sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vx *= 0.94; sp.vy *= 0.94; sp.life -= dt; }
      s.sparks = s.sparks.filter((sp) => sp.life > 0);

      if (s.phase === "intro") {
        if (s.phaseT >= INTRO_TIME) {
          s.phase = "play"; s.phaseT = 0;
          for (let i = 0; i < s.vis.length; i++) s.vis[i] = s.turn[i];
        }
        return;
      }
      if (s.phase === "play") {
        s.boardTime += dt;
        if (s.press && !s.press.fired && s.clock - s.press.t0 >= LONG_PRESS) {
          s.press.fired = true;
          rotate(s, s.press.i, -1, api);
        }
        return;
      }
      // Solved: wave of light; bursts on bulbs as the wave reaches them.
      const waveDepth = s.phaseT * 14;
      const prevDepth = (s.phaseT - dt) * 14;
      s.board.sol.forEach((m, i) => {
        const d = s.power.depth[i];
        if (d >= 0 && d <= waveDepth && d > prevDepth && bitCount(m) === 1 && i !== s.board.core) {
          const c = tileCenter(s, i);
          burst(s, c.x, c.y, Math.random() < 0.5 ? C.amber : C.cyan, 8, 200);
        }
      });
      if (s.phaseT >= SOLVED_TIME) {
        if (s.idx >= BOARDS - 1) {
          api.ctx.sound.play("win");
          api.end({ score: s.score, won: true });
          return;
        }
        s.idx++;
        loadBoard(s);
        api.ctx.sound.play("powerup");
      }
    },
    render(s, g, api) {
      drawBackground(s, g);
      drawBoard(s, g);
      drawSparks(s, g);
      drawHud(s, g, api);
      if (s.phase === "intro") drawIntro(s, g);
      if (s.phase === "solved") drawSummary(s, g);
    },
  });
}

/* ------------------------------------------------------------------ rendering */

function drawBackground(s: St, g: CanvasRenderingContext2D) {
  const bg = g.createRadialGradient(W / 2, H * 0.55, 40, W / 2, H * 0.55, W * 0.75);
  bg.addColorStop(0, "#111a33");
  bg.addColorStop(0.55, "#0b1022");
  bg.addColorStop(1, "#06080f");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Faint PCB traces.
  g.lineCap = "round"; g.lineJoin = "round";
  for (const t of s.traces) {
    g.strokeStyle = `rgba(128,92,255,${t.alpha})`;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(t.pts[0], t.pts[1]);
    for (let k = 2; k < t.pts.length; k += 2) g.lineTo(t.pts[k], t.pts[k + 1]);
    g.stroke();
    g.fillStyle = `rgba(0,212,255,${t.alpha * 1.6})`;
    g.beginPath(); g.arc(t.pts[t.pts.length - 2], t.pts[t.pts.length - 1], 3, 0, Math.PI * 2); g.fill();
  }
}

function drawBoard(s: St, g: CanvasRenderingContext2D) {
  const b = s.board, ts = s.ts, t = s.clock;
  const bw = b.cols * ts, bh = b.rows * ts;
  // Board panel.
  g.save();
  g.shadowColor = "rgba(0,212,255,0.18)"; g.shadowBlur = 30;
  g.fillStyle = "#0b1020";
  g.beginPath(); g.roundRect(s.ox - 10, s.oy - 10, bw + 20, bh + 20, 16); g.fill();
  g.restore();
  g.lineWidth = 1.5;
  if (b.wrap) {
    g.setLineDash([10, 8]); g.lineDashOffset = -t * 30;
    g.strokeStyle = "rgba(0,212,255,0.6)";
  } else g.strokeStyle = "rgba(128,92,255,0.35)";
  g.beginPath(); g.roundRect(s.ox - 10, s.oy - 10, bw + 20, bh + 20, 16); g.stroke();
  g.setLineDash([]);

  const intro = s.phase === "intro" ? s.phaseT / INTRO_TIME : 1;
  const wave = s.phase === "solved" ? s.phaseT * 14 : -99;
  const coreC = tileCenter(s, b.core);
  const maxDist = Math.hypot(b.cols, b.rows) / 2 + 1;

  for (let i = 0; i < b.sol.length; i++) {
    const c = tileCenter(s, i);
    const col = i % b.cols, row = Math.floor(i / b.cols);
    // Intro: tiles pop in radially from the core.
    const dist = Math.hypot(c.x - coreC.x, c.y - coreC.y) / ts / maxDist;
    const appear = easeOut((intro - dist * 0.45) / 0.55);
    if (appear <= 0) continue;
    const powered = s.power.powered[i];
    const depth = s.power.depth[i];
    const flash = wave > -50 && depth >= 0 ? Math.exp(-((wave - depth) ** 2) / 3) : 0;

    g.save();
    g.translate(c.x, c.y);
    g.scale(appear, appear);
    // Tile plate.
    const inset = Math.max(2, ts * 0.04);
    const half = ts / 2 - inset;
    g.fillStyle = powered ? "#10203a" : C.card;
    g.beginPath(); g.roundRect(-half, -half, half * 2, half * 2, ts * 0.14); g.fill();
    g.strokeStyle = powered ? "rgba(0,212,255,0.22)" : "rgba(37,45,68,0.9)";
    g.lineWidth = 1;
    g.stroke();
    // Solder pads at the four edge midpoints.
    g.fillStyle = "rgba(150,158,179,0.10)";
    for (let d = 0; d < 4; d++) { g.beginPath(); g.arc(DX[d] * half * 0.82, DY[d] * half * 0.82, ts * 0.03, 0, Math.PI * 2); g.fill(); }
    // Selection highlights.
    const isCursor = s.phase === "play" && i === s.cursor && s.kbd;
    const isHover = s.phase === "play" && i === s.hover && !s.kbd;
    if (isCursor || isHover) {
      g.strokeStyle = isCursor ? C.cyan : "rgba(247,248,252,0.45)";
      g.lineWidth = isCursor ? 3 : 2;
      g.beginPath(); g.roundRect(-half + 1, -half + 1, half * 2 - 2, half * 2 - 2, ts * 0.13); g.stroke();
    }
    if (flash > 0.02) {
      g.fillStyle = `rgba(160,240,255,${0.35 * flash})`;
      g.beginPath(); g.roundRect(-half, -half, half * 2, half * 2, ts * 0.14); g.fill();
    }

    // Pipes, in the tile's rotating frame.
    g.rotate(s.vis[i] * Math.PI / 2);
    const m = b.sol[i];
    const pulse = powered ? 0.75 + 0.25 * Math.sin(t * 5 - depth * 0.8) : 0;
    const L = ts / 2;
    const pipe = (lw: number, color: string) => {
      g.strokeStyle = color; g.lineWidth = lw; g.lineCap = "round";
      g.beginPath();
      for (let d = 0; d < 4; d++) if (m & DIRS[d]) { g.moveTo(0, 0); g.lineTo(DX[d] * L, DY[d] * L); }
      g.stroke();
    };
    if (powered) {
      pipe(ts * 0.34, `rgba(0,212,255,${0.10 + 0.06 * pulse + 0.2 * flash})`);
      pipe(ts * 0.2, `rgba(0,212,255,${0.45 + 0.25 * pulse})`);
      pipe(ts * 0.075, flash > 0.3 ? "#ffffff" : "#dcfbff");
    } else {
      pipe(ts * 0.17, "#232b45");
      pipe(ts * 0.07, "#3d4870");
    }
    const kind = kindOf(m);
    if (i === b.core) drawCore(g, ts, t, s.power.count / b.sol.length, -s.vis[i] * Math.PI / 2);
    else if (kind === "bulb") drawBulb(g, ts, powered, s.litT[i], t, flash, -s.vis[i] * Math.PI / 2);
    else if (kind === "tee" || kind === "corner") {
      g.fillStyle = powered ? "#dcfbff" : "#3d4870";
      g.beginPath(); g.arc(0, 0, ts * (kind === "tee" ? 0.095 : 0.04), 0, Math.PI * 2); g.fill();
      if (kind === "tee") {
        g.fillStyle = powered ? C.cyan : "#232b45";
        g.beginPath(); g.arc(0, 0, ts * 0.05, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();

    // Long-press progress ring.
    if (s.press && s.press.i === i && !s.press.fired) {
      const p = clamp((s.clock - s.press.t0) / LONG_PRESS, 0, 1);
      if (p > 0.15) {
        g.strokeStyle = C.violet; g.lineWidth = 3;
        g.beginPath(); g.arc(c.x, c.y, ts * 0.42, -Math.PI / 2, -Math.PI / 2 - Math.PI * 2 * p, true); g.stroke();
      }
    }
    // Wrap portals on board edges.
    if (b.wrap && Math.abs(s.turn[i] - s.vis[i]) < 0.05) {
      const cur = rotMask(m, s.board.rot[i]);
      for (let d = 0; d < 4; d++) {
        if (!(cur & DIRS[d])) continue;
        const edge = (d === 0 && row === 0) || (d === 2 && row === b.rows - 1) || (d === 3 && col === 0) || (d === 1 && col === b.cols - 1);
        if (!edge) continue;
        const ex = c.x + DX[d] * (L + 6), ey = c.y + DY[d] * (L + 6);
        g.fillStyle = powered ? C.cyan : "rgba(150,158,179,0.5)";
        g.beginPath(); g.ellipse(ex, ey, DX[d] ? 2.5 : ts * 0.12, DX[d] ? ts * 0.12 : 2.5, 0, 0, Math.PI * 2); g.fill();
      }
    }
  }

  if (s.phase === "intro") return;
  // Flowing energy particles along powered connections, from the core outward.
  g.save();
  g.globalCompositeOperation = "lighter";
  const speed = s.phase === "solved" ? 2.6 : 1.4;
  for (let j = 0; j < b.sol.length; j++) {
    const pi = s.power.parent[j];
    if (pi < 0) continue;
    if (Math.abs(s.turn[j] - s.vis[j]) > 0.08 || Math.abs(s.turn[pi] - s.vis[pi]) > 0.08) continue;
    const d = s.power.parentDir[j];
    const a = tileCenter(s, pi), c = tileCenter(s, j);
    for (let k = 0; k < 2; k++) {
      const f = (t * speed + k * 0.5 + s.power.depth[j] * 0.13) % 1;
      let x: number, y: number;
      if (f < 0.5) { x = a.x + DX[d] * ts * f; y = a.y + DY[d] * ts * f; }
      else { const od = opposite(d); x = c.x + DX[od] * ts * (1 - f); y = c.y + DY[od] * ts * (1 - f); }
      const r = ts * 0.06;
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 3);
      gr.addColorStop(0, "rgba(255,255,255,0.95)");
      gr.addColorStop(0.35, "rgba(0,212,255,0.55)");
      gr.addColorStop(1, "rgba(0,212,255,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, r * 3, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();

  // Loose ends: powered connectors that lead nowhere get a small warning spark.
  if (s.phase === "play") {
    for (let i = 0; i < b.sol.length; i++) {
      if (!s.power.powered[i] || Math.abs(s.turn[i] - s.vis[i]) > 0.05) continue;
      const cur = rotMask(b.sol[i], b.rot[i]);
      for (let d = 0; d < 4; d++) {
        if (!(cur & DIRS[d])) continue;
        const j = neighbor(b, i, d);
        if (j >= 0 && rotMask(b.sol[j], b.rot[j]) & DIRS[opposite(d)]) continue;
        const c = tileCenter(s, i);
        const x = c.x + DX[d] * ts * 0.44, y = c.y + DY[d] * ts * 0.44;
        const a = 0.55 + 0.45 * Math.sin(t * 9 + i);
        g.fillStyle = `rgba(255,77,109,${0.25 * a})`;
        g.beginPath(); g.arc(x, y, ts * 0.1, 0, Math.PI * 2); g.fill();
        g.fillStyle = `rgba(255,140,160,${a})`;
        g.beginPath(); g.arc(x, y, ts * 0.035, 0, Math.PI * 2); g.fill();
      }
    }
  }
}

function drawCore(g: CanvasRenderingContext2D, ts: number, t: number, frac: number, upright: number) {
  g.save();
  g.rotate(upright); // keep the core art upright while its pipes rotate
  const r = ts * 0.3;
  const glow = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.1);
  glow.addColorStop(0, `rgba(128,92,255,${0.55 + 0.2 * Math.sin(t * 3)})`);
  glow.addColorStop(1, "rgba(128,92,255,0)");
  g.fillStyle = glow;
  g.beginPath(); g.arc(0, 0, r * 2.1, 0, Math.PI * 2); g.fill();
  // Hexagon body.
  const hex = (rad: number) => {
    g.beginPath();
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
    g.closePath();
  };
  const body = g.createLinearGradient(-r, -r, r, r);
  body.addColorStop(0, "#9b7bff"); body.addColorStop(1, "#3a1fa8");
  g.fillStyle = body; hex(r); g.fill();
  g.strokeStyle = "#cbbcff"; g.lineWidth = 2; hex(r); g.stroke();
  // Charge ring = share of the board powered.
  g.strokeStyle = C.cyan; g.lineWidth = 3; g.lineCap = "round";
  g.beginPath(); g.arc(0, 0, r * 1.28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke();
  // Lightning glyph.
  g.fillStyle = "#ffffff";
  const u = r * 0.62;
  g.beginPath();
  g.moveTo(u * 0.15, -u); g.lineTo(-u * 0.55, u * 0.12); g.lineTo(-u * 0.02, u * 0.12);
  g.lineTo(-u * 0.18, u); g.lineTo(u * 0.55, -u * 0.15); g.lineTo(u * 0.02, -u * 0.15); g.closePath();
  g.fill();
  g.restore();
}

function drawBulb(g: CanvasRenderingContext2D, ts: number, on: boolean, litT: number, t: number, flash: number, upright: number) {
  const r = ts * 0.2;
  g.rotate(upright); // glass and filament stay upright while the lead rotates
  if (on) {
    const k = easeOut(litT);
    const bloomR = r * (2.6 + 0.25 * Math.sin(t * 4)) * (0.6 + 0.4 * k) + flash * r;
    g.save();
    g.globalCompositeOperation = "lighter";
    const bloom = g.createRadialGradient(0, 0, r * 0.3, 0, 0, bloomR);
    bloom.addColorStop(0, `rgba(255,214,120,${0.55 * k})`);
    bloom.addColorStop(0.5, `rgba(255,181,71,${0.22 * k})`);
    bloom.addColorStop(1, "rgba(255,181,71,0)");
    g.fillStyle = bloom;
    g.beginPath(); g.arc(0, 0, bloomR, 0, Math.PI * 2); g.fill();
    g.restore();
    const body = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    body.addColorStop(0, "#ffffff"); body.addColorStop(0.45, "#ffe3a3"); body.addColorStop(1, C.amber);
    g.fillStyle = body;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#fff4d6"; g.lineWidth = 2; g.stroke();
  } else {
    g.fillStyle = "#151b2e";
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#4a5578"; g.lineWidth = 2; g.stroke();
    // Unlit filament.
    g.strokeStyle = "rgba(255,181,71,0.28)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-r * 0.45, r * 0.1); g.quadraticCurveTo(-r * 0.2, -r * 0.4, 0, r * 0.1); g.quadraticCurveTo(r * 0.2, -r * 0.4, r * 0.45, r * 0.1); g.stroke();
  }
}

function drawSparks(s: St, g: CanvasRenderingContext2D) {
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const sp of s.sparks) {
    const a = clamp(sp.life / sp.max, 0, 1);
    g.globalAlpha = a;
    g.fillStyle = sp.color;
    g.beginPath(); g.arc(sp.x, sp.y, sp.size * (0.5 + a * 0.5), 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

const fmtTime = (sec: number) => {
  const v = Math.max(0, Math.floor(sec));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
};

function chip(g: CanvasRenderingContext2D, x: number, y: number, w: number, label: string, value: string, color: string) {
  g.fillStyle = "rgba(23,29,46,0.92)";
  g.beginPath(); g.roundRect(x, y, w, 52, 12); g.fill();
  g.strokeStyle = "rgba(37,45,68,1)"; g.lineWidth = 1; g.stroke();
  g.textAlign = "left";
  g.fillStyle = C.muted; g.font = `600 12px ${FONT}`;
  g.fillText(label, x + 12, y + 19);
  g.fillStyle = color; g.font = `800 22px ${FONT}`;
  g.fillText(value, x + 12, y + 43);
}

function drawHud(s: St, g: CanvasRenderingContext2D, api: CanvasApi) {
  const hg = g.createLinearGradient(0, 0, 0, HUD_H);
  hg.addColorStop(0, "rgba(16,21,37,0.98)"); hg.addColorStop(1, "rgba(9,11,20,0.9)");
  g.fillStyle = hg;
  g.fillRect(0, 0, W, HUD_H);
  g.fillStyle = "rgba(128,92,255,0.35)";
  g.fillRect(0, HUD_H - 1, W, 1);

  g.textAlign = "left";
  g.fillStyle = C.violet; g.font = `800 12px ${FONT}`;
  g.fillText(`POWER LINK · ${api.ctx.difficulty}${s.board.wrap ? " · WRAP" : ""}`, 20, 26);
  g.fillStyle = C.text; g.font = `800 28px ${FONT}`;
  g.fillText(`Board ${s.idx + 1}/${BOARDS}`, 20, 58);
  // Board progress pips.
  for (let k = 0; k < BOARDS; k++) {
    const done = k < s.idx || (k === s.idx && s.phase === "solved");
    g.fillStyle = done ? C.green : k === s.idx ? C.cyan : "#252D44";
    g.beginPath(); g.roundRect(172 + k * 13, 49, 9, 9, 2); g.fill();
  }

  const timeLeft = s.parTime - s.boardTime;
  const x0 = 250, cw = 118, gap = 10;
  chip(g, x0, 12, cw, "MOVES", String(s.moves), s.moves <= s.board.par ? C.text : C.amber);
  chip(g, x0 + (cw + gap), 12, cw, "PAR", String(s.board.par), C.violet);
  chip(g, x0 + (cw + gap) * 2, 12, cw, "TIME", fmtTime(s.boardTime), timeLeft > 0 ? C.cyan : C.muted);
  // Time-bonus bar inside the time chip.
  const bx = x0 + (cw + gap) * 2 + 66, frac = clamp(timeLeft / s.parTime, 0, 1);
  g.fillStyle = "#252D44"; g.beginPath(); g.roundRect(bx, 36, 42, 5, 2.5); g.fill();
  if (frac > 0) { g.fillStyle = C.cyan; g.beginPath(); g.roundRect(bx, 36, 42 * frac, 5, 2.5); g.fill(); }
  chip(g, x0 + (cw + gap) * 3, 12, cw, "BULBS", `${s.lit}/${s.bulbs}`, s.lit === s.bulbs ? C.amber : C.text);

  g.textAlign = "right";
  g.fillStyle = C.muted; g.font = `600 12px ${FONT}`;
  g.fillText("SCORE", W - 20, 26);
  g.fillStyle = C.text; g.font = `800 30px ${FONT}`;
  g.fillText(String(s.score), W - 20, 58);

  // Footer hint.
  g.textAlign = "center";
  g.font = `500 12px ${FONT}`;
  g.fillStyle = "rgba(150,158,179,0.75)";
  const hint = s.phase === "solved" ? "Grid online!" :
    s.board.wrap ? "Edges wrap around: a pipe leaving one side enters the opposite side · Z to undo" :
      "Tap / click to rotate · right-click or hold to rotate back · Z to undo";
  g.fillText(hint, W / 2, H - 10);
  g.textAlign = "left";
}

function drawIntro(s: St, g: CanvasRenderingContext2D) {
  const a = clamp(1 - Math.abs(s.phaseT / INTRO_TIME - 0.45) * 1.6, 0, 1);
  if (a <= 0) return;
  g.save();
  g.globalAlpha = a;
  g.textAlign = "center";
  g.fillStyle = C.text;
  g.font = `800 34px ${FONT}`;
  g.shadowColor = C.cyan; g.shadowBlur = 18;
  g.fillText(`Board ${s.idx + 1}`, W / 2, AREA.y + AREA.h / 2 - 6);
  g.shadowBlur = 0;
  g.font = `600 15px ${FONT}`;
  g.fillStyle = C.muted;
  g.fillText(`${s.board.cols} × ${s.board.rows} grid · ${s.bulbs} bulbs${s.board.wrap ? " · edges wrap" : ""}`, W / 2, AREA.y + AREA.h / 2 + 22);
  g.restore();
}

function drawSummary(s: St, g: CanvasRenderingContext2D) {
  const sum = s.summary;
  if (!sum) return;
  const t = s.phaseT;
  const a = clamp((t - 0.45) / 0.3, 0, 1) * clamp((SOLVED_TIME - t) / 0.25, 0, 1);
  if (a <= 0) return;
  const w = 340, h = 196, x = W / 2 - w / 2, y = AREA.y + AREA.h / 2 - h / 2 + (1 - easeOut(a)) * 16;
  g.save();
  g.globalAlpha = a;
  g.fillStyle = "rgba(9,11,20,0.9)";
  g.shadowColor = "rgba(0,212,255,0.4)"; g.shadowBlur = 30;
  g.beginPath(); g.roundRect(x, y, w, h, 18); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = "rgba(0,212,255,0.5)"; g.lineWidth = 1.5; g.stroke();
  g.textAlign = "center";
  g.fillStyle = C.cyan; g.font = `800 13px ${FONT}`;
  g.fillText(s.idx >= BOARDS - 1 ? "ALL GRIDS ONLINE" : "GRID ONLINE", W / 2, y + 30);
  g.fillStyle = C.text; g.font = `800 34px ${FONT}`;
  g.fillText(`+${sum.total}`, W / 2, y + 68);
  const rows: [string, string, string][] = [
    ["Power restored", `+${sum.base}`, C.text],
    [`Speed (${fmtTime(sum.secs)} / ${fmtTime(s.parTime)})`, `+${sum.time}`, sum.time ? C.cyan : C.muted],
    [`Efficiency (${sum.moves} moves, par ${sum.par})`, sum.eff ? `+${sum.eff}` : "—", sum.eff ? C.green : C.muted],
  ];
  g.font = `600 14px ${FONT}`;
  rows.forEach(([l, v, col], k) => {
    const ry = y + 104 + k * 28;
    g.textAlign = "left"; g.fillStyle = C.muted; g.fillText(l, x + 26, ry);
    g.textAlign = "right"; g.fillStyle = col; g.fillText(v, x + w - 26, ry);
  });
  g.restore();
  g.textAlign = "left";
}

/* ------------------------------------------------------------------ module */

/** Wraps canvasGame to learn the mouse button / pointer type (for right-click and long-press). */
const PowerLink: GameModule = {
  create(ctx: GameContext): GameInstance {
    const input: InputInfo = { button: 0, type: "mouse" };
    const inner = spec(input).create(ctx);
    const onDown = (e: PointerEvent) => { input.button = e.button; input.type = e.pointerType || "mouse"; };
    const onMenu = (e: Event) => e.preventDefault();
    ctx.container.addEventListener("pointerdown", onDown, true);
    ctx.container.addEventListener("contextmenu", onMenu);
    return {
      start: () => inner.start(),
      pause: () => inner.pause(),
      resume: () => inner.resume(),
      restart: () => inner.restart(),
      destroy: () => {
        ctx.container.removeEventListener("pointerdown", onDown, true);
        ctx.container.removeEventListener("contextmenu", onMenu);
        inner.destroy();
      },
    };
  },
};

export default PowerLink;
