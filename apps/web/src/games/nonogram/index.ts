import { canvasGame, clamp, PALETTE, type CanvasApi } from "../engine/canvas-game";
import type { Difficulty } from "../types";
import { buildPuzzle, PUZZLES, type Puzzle } from "./puzzles";

/**
 * Pixel Logic – nonogram (paint-by-numbers) puzzles that reveal an original pixel picture.
 * A run is 3 random puzzles of the chosen difficulty (5×5 / 10×10 / 15×15). Every puzzle
 * is uniquely solvable by line logic (verified offline with a line solver).
 *
 * Scoring per solved puzzle: base + timeBonus − 50 × mistakes (floored at 0), where
 *   timeBonus = bonusMax × max(0, 1 − t / par)   (t = seconds spent on that puzzle)
 *   EASY   base 200,  bonusMax 300,  par 90 s   → at most  500 per puzzle,  1500 per run
 *   NORMAL base 500,  bonusMax 700,  par 300 s  → at most 1200 per puzzle,  3600 per run
 *   HARD   base 1000, bonusMax 1500, par 720 s  → at most 2500 per puzzle,  7500 per run
 * Lives: EASY unlimited (each mistake only costs 50); NORMAL/HARD 3 lives per puzzle and
 * losing them all ends the run (score = puzzles solved so far, won = false).
 *
 * Anti-cheat derivation (meta.json):
 *  - maxScore 7500 = the HARD run ceiling (3 × 2500); no run on any difficulty can exceed it.
 *  - maxScorePerSecond 280: every filled cell of the picture must be painted, and even a
 *    superhuman who already knows the answer cannot sustain more than ~12 cells/s (dragging
 *    and reading clues). The smallest pictures have 11 (EASY), 29 (NORMAL) and 81 (HARD)
 *    filled cells, and each solve plays a 2.4 s reveal during which input is locked (3 per run).
 *    Fastest conceivable runs: EASY 3·11/12 + 7.2 ≈ 10 s for ≤1500 (150/s), NORMAL
 *    3·29/12 + 7.2 ≈ 14.5 s for ≤3600 (≈248/s), HARD 3·81/12 + 7.2 ≈ 27.5 s for ≤7500 (≈273/s).
 *    Real expert runs take minutes (≈20–60/s), so 280/s never rejects a legit run.
 *  - minSessionSec 3: the quickest legitimate run is a NORMAL/HARD loss (three instant wrong
 *    clicks ≈ 0.5 s + the 2.6 s "out of lives" reveal) ≈ 3 s.
 */

const W = 1280;
const H = 800;
const BOARD = { x: 24, y: 24, w: 812, h: 752 };
const PANEL = { x: 860, y: 24, w: 396, h: 752 };
const REVEAL_TIME = 2.4;
const LOSE_TIME = 2.6;
const MISTAKE_COST = 50;

const CFG: Record<Difficulty, { base: number; bonus: number; par: number; lives: number }> = {
  EASY: { base: 200, bonus: 300, par: 90, lives: Infinity },
  NORMAL: { base: 500, bonus: 700, par: 300, lives: 3 },
  HARD: { base: 1000, bonus: 1500, par: 720, lives: 3 },
};

const EMPTY = 0, FILLED = 1, MARKED = 2, WRONG = 3;
type Action = "fill" | "mark" | "erase";

interface Layout { n: number; cell: number; slot: number; gx: number; gy: number; clueW: number; clueH: number; font: number }
interface Change { i: number; prev: number; next: number }
interface Drag { r0: number; c0: number; action: Action; axis: "row" | "col" | null; group: Change[] }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Floater { x: number; y: number; text: string; color: string; life: number }
interface Rect { x: number; y: number; w: number; h: number }

interface S {
  cfg: (typeof CFG)[Difficulty];
  diff: Difficulty;
  order: Puzzle[];
  idx: number;
  p: Puzzle;
  L: Layout;
  cells: number[];
  pop: number[];
  errFlash: number[];
  rowDone: boolean[];
  colDone: boolean[];
  lineFlash: { row: number[]; col: number[] };
  mistakes: number;
  totalMistakes: number;
  lives: number;
  score: number;
  results: { name: string; points: number; solved: boolean }[];
  last: { points: number; bonus: number; penalty: number } | null;
  t: number;
  status: "play" | "solved" | "lost";
  timer: number;
  mode: "fill" | "mark";
  cur: { r: number; c: number };
  showCursor: boolean;
  drag: Drag | null;
  kb: { action: Action; key: string; group: Change[] } | null;
  rep: { key: string; t: number } | null;
  undo: Change[][];
  parts: Particle[];
  floats: Floater[];
  shake: number;
  sfx: Record<string, number>;
  strokeCount: number;
  clock: number;
}

/* ---------------- input plumbing (right button / context menu) ---------------- */

/**
 * The engine's Pointer carries no button info, so a capture-phase listener on the container
 * (fires before the canvas handler) records whether a press was a right-click and suppresses
 * the context menu. Registered once per container.
 */
const inputInfo = new WeakMap<HTMLElement, { button: number }>();
function hookInput(container: HTMLElement) {
  let info = inputInfo.get(container);
  if (info) return info;
  const created = { button: 0 };
  info = created;
  inputInfo.set(container, created);
  container.addEventListener("pointerdown", (e) => { created.button = e.button; }, { capture: true });
  container.addEventListener("contextmenu", (e) => e.preventDefault());
  return created;
}

/* ---------------- helpers ---------------- */

const shuffle = <T,>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60), sec = Math.floor(t % 60);
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};
const fmtNum = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const inRect = (x: number, y: number, r: Rect) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const easeOutBack = (t: number) => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

function hexRgb(h: string): [number, number, number] {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mix(a: string, b: string, t: number) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

function layoutFor(p: Puzzle): Layout {
  const n = p.size;
  const mr = Math.max(1, ...p.rowClues.map((c) => c.length));
  const mc = Math.max(1, ...p.colClues.map((c) => c.length));
  let cell = 60, slot = 30, clueW = 0, clueH = 0;
  for (let k = 0; k < 3; k++) {
    slot = clamp(cell * 0.6, 22, 44);
    clueW = mr * slot + 16;
    clueH = mc * slot + 14;
    cell = Math.floor(Math.min((BOARD.w - 24 - clueW) / n, (BOARD.h - 24 - clueH) / n, 116));
  }
  const totalW = clueW + n * cell, totalH = clueH + n * cell;
  const gx = Math.round(BOARD.x + (BOARD.w - totalW) / 2 + clueW);
  const gy = Math.round(BOARD.y + (BOARD.h - totalH) / 2 + clueH);
  return { n, cell, slot, gx, gy, clueW, clueH, font: Math.round(clamp(slot * 0.62, 14, 26)) };
}

function loadPuzzle(s: S, idx: number) {
  s.idx = idx;
  s.p = s.order[idx];
  s.L = layoutFor(s.p);
  const nn = s.p.size * s.p.size;
  s.cells = new Array<number>(nn).fill(EMPTY);
  s.pop = new Array<number>(nn).fill(0);
  s.errFlash = new Array<number>(nn).fill(0);
  s.rowDone = s.p.rowClues.map((c) => c.length === 0);
  s.colDone = s.p.colClues.map((c) => c.length === 0);
  s.lineFlash = { row: new Array<number>(s.p.size).fill(0), col: new Array<number>(s.p.size).fill(0) };
  s.mistakes = 0;
  s.lives = s.cfg.lives;
  s.t = 0;
  s.status = "play";
  s.timer = 0;
  s.drag = null;
  s.kb = null;
  s.undo = [];
  s.last = null;
  s.cur = { r: Math.floor(s.p.size / 2), c: Math.floor(s.p.size / 2) };
}

function sfx(s: S, key: string, gap: number, play: () => void) {
  const now = s.clock;
  if (now - (s.sfx[key] ?? -1) < gap) return;
  s.sfx[key] = now;
  play();
}

function cellCenter(s: S, r: number, c: number) {
  return { x: s.L.gx + (c + 0.5) * s.L.cell, y: s.L.gy + (r + 0.5) * s.L.cell };
}

function burst(s: S, x: number, y: number, count: number, colors: string[], speed = 160) {
  for (let k = 0; k < count; k++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
    const life = 0.5 + Math.random() * 0.6;
    s.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life, max: life, color: colors[k % colors.length], size: 2 + Math.random() * 3 });
  }
  if (s.parts.length > 600) s.parts.splice(0, s.parts.length - 600);
}

/* ---------------- game logic ---------------- */

function lineComplete(s: S, kind: "row" | "col", k: number) {
  const n = s.p.size;
  for (let j = 0; j < n; j++) {
    const i = kind === "row" ? k * n + j : j * n + k;
    if (s.p.solution[i] && s.cells[i] !== FILLED) return false;
  }
  return true;
}

function refreshDone(s: S) {
  for (let k = 0; k < s.p.size; k++) {
    s.rowDone[k] = lineComplete(s, "row", k);
    s.colDone[k] = lineComplete(s, "col", k);
  }
}

function checkLines(s: S, i: number, api: CanvasApi) {
  const n = s.p.size, r = Math.floor(i / n), c = i % n;
  let gained = 0;
  if (!s.rowDone[r] && lineComplete(s, "row", r)) {
    s.rowDone[r] = true; s.lineFlash.row[r] = 1; gained++;
    for (let j = 0; j < n; j++) if (s.p.solution[r * n + j]) { const p = cellCenter(s, r, j); burst(s, p.x, p.y, 2, [PALETTE.cyan, "#FFFFFF"], 90); }
  }
  if (!s.colDone[c] && lineComplete(s, "col", c)) {
    s.colDone[c] = true; s.lineFlash.col[c] = 1; gained++;
    for (let j = 0; j < n; j++) if (s.p.solution[j * n + c]) { const p = cellCenter(s, j, c); burst(s, p.x, p.y, 2, [PALETTE.violet, "#FFFFFF"], 90); }
  }
  if (gained >= 2) sfx(s, "line", 0.12, () => api.ctx.sound.play("combo"));
  else if (gained === 1) sfx(s, "line", 0.12, () => api.ctx.sound.play("score"));
}

/** Apply an action to one cell. Returns "ok", "skip" (nothing to do) or "mistake". */
function applyCell(s: S, i: number, action: Action, group: Change[], api: CanvasApi): "ok" | "skip" | "mistake" {
  const v = s.cells[i];
  if (action === "fill") {
    if (v !== EMPTY) return "skip";
    if (s.p.solution[i]) {
      group.push({ i, prev: v, next: FILLED });
      s.cells[i] = FILLED;
      s.pop[i] = 1;
      s.strokeCount++;
      const step = Math.min(s.strokeCount, 14);
      sfx(s, "fill", 0.03, () => api.ctx.sound.tone(420 * Math.pow(2, step / 24), 55, { type: "triangle", volume: 0.16 }));
      checkLines(s, i, api);
      return "ok";
    }
    // Wrong fill: the cell is revealed as empty (red ✕) and costs a mistake. Not undoable.
    s.cells[i] = WRONG;
    s.errFlash[i] = 1;
    s.mistakes++;
    s.totalMistakes++;
    s.shake = 0.35;
    const c = cellCenter(s, Math.floor(i / s.p.size), i % s.p.size);
    burst(s, c.x, c.y, 14, [PALETTE.red, "#FF9AAE"], 150);
    if (s.cfg.lives !== Infinity) {
      s.lives--;
      s.floats.push({ x: c.x, y: c.y - 10, text: s.lives > 0 ? `${s.lives} ${s.lives === 1 ? "life" : "lives"} left` : "Out of lives", color: PALETTE.red, life: 1.2 });
    } else {
      s.floats.push({ x: c.x, y: c.y - 10, text: `−${MISTAKE_COST}`, color: PALETTE.red, life: 1.1 });
    }
    api.ctx.sound.play("error");
    if (s.lives <= 0) lose(s, api);
    return "mistake";
  }
  if (action === "mark") {
    if (v !== EMPTY) return "skip";
    group.push({ i, prev: v, next: MARKED });
    s.cells[i] = MARKED;
    s.pop[i] = 1;
    sfx(s, "mark", 0.03, () => api.ctx.sound.tone(300, 40, { type: "square", volume: 0.07, slideTo: 220 }));
    return "ok";
  }
  // erase
  if (v !== MARKED) return "skip";
  group.push({ i, prev: v, next: EMPTY });
  s.cells[i] = EMPTY;
  sfx(s, "erase", 0.03, () => api.ctx.sound.tone(520, 45, { type: "sine", volume: 0.12, slideTo: 320 }));
  return "ok";
}

function commitGroup(s: S, group: Change[]) {
  if (group.length) s.undo.push(group);
  if (s.undo.length > 300) s.undo.shift();
}

function checkSolved(s: S, api: CanvasApi) {
  if (s.status !== "play") return;
  if (!s.p.solution.every((f, i) => !f || s.cells[i] === FILLED)) return;
  const bonus = Math.round(s.cfg.bonus * Math.max(0, 1 - s.t / s.cfg.par));
  const penalty = s.mistakes * MISTAKE_COST;
  const points = Math.max(0, s.cfg.base + bonus - penalty);
  s.score += points;
  s.last = { points, bonus, penalty };
  s.results.push({ name: s.p.name, points, solved: true });
  api.setScore(s.score);
  s.status = "solved";
  s.timer = 0;
  s.drag = null;
  s.kb = null;
  // Remaining empty cells are certainly blank now: tidy them for the reveal.
  for (let i = 0; i < s.cells.length; i++) if (s.cells[i] === EMPTY) s.cells[i] = MARKED;
  const final = s.idx === s.order.length - 1;
  api.ctx.sound.play(final ? "win" : "levelup");
  const { gx, gy, cell, n } = s.L;
  for (let k = 0; k < 6; k++) burst(s, gx + Math.random() * n * cell, gy + Math.random() * n * cell, 10, [PALETTE.cyan, PALETTE.violet, PALETTE.amber, PALETTE.green, "#FFFFFF"], 220);
}

function lose(s: S, api: CanvasApi) {
  s.status = "lost";
  s.timer = 0;
  s.drag = null;
  s.kb = null;
  s.results.push({ name: s.p.name, points: 0, solved: false });
  api.ctx.sound.play("lose");
}

function doUndo(s: S, api: CanvasApi) {
  if (s.status !== "play") return;
  const g = s.undo.pop();
  if (!g) { api.ctx.sound.tone(150, 60, { type: "triangle", volume: 0.18 }); return; }
  for (let k = g.length - 1; k >= 0; k--) {
    const ch = g[k];
    if (s.cells[ch.i] === ch.next) { s.cells[ch.i] = ch.prev; s.pop[ch.i] = 0.6; }
  }
  refreshDone(s);
  api.ctx.sound.play("swipe");
}

function setMode(s: S, mode: "fill" | "mark", api: CanvasApi) {
  if (s.mode === mode) return;
  s.mode = mode;
  api.ctx.sound.play("select");
}

/** Cells covered by a drag from the start cell to (r, c), constrained to one row or column. */
function dragPath(s: S, d: Drag, r: number, c: number): number[] {
  const n = s.p.size;
  if (!d.axis) {
    if (r === d.r0 && c === d.c0) return [d.r0 * n + d.c0];
    d.axis = Math.abs(r - d.r0) > Math.abs(c - d.c0) ? "col" : "row";
  }
  const out: number[] = [];
  if (d.axis === "row") {
    const step = c >= d.c0 ? 1 : -1;
    for (let k = d.c0; k !== c + step; k += step) out.push(d.r0 * n + k);
  } else {
    const step = r >= d.r0 ? 1 : -1;
    for (let k = d.r0; k !== r + step; k += step) out.push(k * n + d.c0);
  }
  return out;
}

function paintPath(s: S, cells: number[], action: Action, group: Change[], api: CanvasApi): boolean {
  for (const i of cells) {
    const res = applyCell(s, i, action, group, api);
    if (res === "mistake") return false;
    if (s.status !== "play") return false;
  }
  return true;
}

function actionFor(s: S, i: number, kind: "fill" | "mark"): Action | null {
  const v = s.cells[i];
  if (kind === "fill") return v === EMPTY ? "fill" : null;
  if (v === EMPTY) return "mark";
  if (v === MARKED) return "erase";
  return null;
}

function cellAt(s: S, x: number, y: number) {
  const { gx, gy, cell, n } = s.L;
  const c = Math.floor((x - gx) / cell), r = Math.floor((y - gy) / cell);
  if (r < 0 || c < 0 || r >= n || c >= n) return null;
  return { r, c };
}

function moveCursor(s: S, dr: number, dc: number, api: CanvasApi) {
  const n = s.p.size;
  const r = clamp(s.cur.r + dr, 0, n - 1), c = clamp(s.cur.c + dc, 0, n - 1);
  s.showCursor = true;
  if (r === s.cur.r && c === s.cur.c) return;
  s.cur = { r, c };
  if (s.kb && api.keys.has(s.kb.key) && s.status === "play") {
    const res = applyCell(s, r * n + c, s.kb.action, s.kb.group, api);
    if (res === "mistake") { commitGroup(s, s.kb.group); s.kb = null; }
    checkSolved(s, api);
  } else {
    sfx(s, "cursor", 0.04, () => api.ctx.sound.tone(880, 18, { type: "sine", volume: 0.05 }));
  }
}

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/* ---------------- panel geometry ---------------- */

const PREVIEW: Rect = { x: PANEL.x + 98, y: PANEL.y + 92, w: 200, h: 200 };
const FILL_BTN: Rect = { x: PANEL.x + 20, y: PANEL.y + 536, w: 172, h: 64 };
const MARK_BTN: Rect = { x: PANEL.x + 204, y: PANEL.y + 536, w: 172, h: 64 };
const UNDO_BTN: Rect = { x: PANEL.x + 20, y: PANEL.y + 614, w: 356, h: 52 };

/* ---------------- rendering helpers ---------------- */

function card(g: CanvasRenderingContext2D, r: Rect, radius: number, fill: string | CanvasGradient, stroke?: string) {
  g.beginPath();
  g.roundRect(r.x, r.y, r.w, r.h, radius);
  g.fillStyle = fill;
  g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 2;
  g.beginPath();
  g.moveTo(x, y + s * 0.9);
  g.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.7, y - s * 1.2, x, y - s * 0.45);
  g.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  g.closePath();
}

function drawX(g: CanvasRenderingContext2D, cx: number, cy: number, half: number, color: string, width: number) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx - half, cy - half); g.lineTo(cx + half, cy + half);
  g.moveTo(cx + half, cy - half); g.lineTo(cx - half, cy + half);
  g.stroke();
}

const FILL_TOP = "#9C83FF";
const FILL_BOT = "#5B3FE0";

function drawBoard(s: S, g: CanvasRenderingContext2D) {
  const { gx, gy, cell, n, slot, clueW, clueH, font } = s.L;
  const size = n * cell;
  const cur = s.status === "play" && s.showCursor ? s.cur : null;
  const revealT = s.status === "solved" ? s.timer : 0;
  const cluesAlpha = s.status === "solved" ? Math.max(0, 1 - revealT * 1.6) : 1;

  // board card
  g.save();
  g.shadowColor = "rgba(128,92,255,0.28)";
  g.shadowBlur = 30;
  card(g, { x: gx - clueW - 10, y: gy - clueH - 10, w: clueW + size + 20, h: clueH + size + 20 }, 16, "#11162A", "rgba(37,45,68,0.9)");
  g.restore();

  // clue strips
  g.globalAlpha = cluesAlpha;
  card(g, { x: gx - clueW, y: gy, w: clueW - 6, h: size }, 8, "#161C31");
  card(g, { x: gx, y: gy - clueH, w: size, h: clueH - 6 }, 8, "#161C31");
  if (cur) {
    g.fillStyle = "rgba(0,212,255,0.12)";
    g.fillRect(gx - clueW, gy + cur.r * cell, clueW - 6, cell);
    g.fillRect(gx + cur.c * cell, gy - clueH, cell, clueH - 6);
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let k = 0; k < n; k++) {
    // row clues
    const rc = s.p.rowClues[k].length ? s.p.rowClues[k] : [0];
    const rowFlash = s.lineFlash.row[k];
    for (let j = 0; j < rc.length; j++) {
      const x = gx - 14 - (rc.length - 1 - j) * slot - slot / 2 + 6;
      const y = gy + (k + 0.5) * cell + 1;
      const done = s.rowDone[k];
      g.font = `700 ${font}px system-ui, sans-serif`;
      g.fillStyle = rowFlash > 0 ? mix("#969EB3", "#00D4FF", rowFlash) : done ? "rgba(150,158,179,0.38)" : cur && cur.r === k ? "#FFFFFF" : "#E3E6F2";
      g.fillText(String(rc[j]), x, y);
    }
    // column clues
    const cc = s.p.colClues[k].length ? s.p.colClues[k] : [0];
    const colFlash = s.lineFlash.col[k];
    for (let j = 0; j < cc.length; j++) {
      const x = gx + (k + 0.5) * cell;
      const y = gy - 12 - (cc.length - 1 - j) * slot - slot / 2 + 4;
      const done = s.colDone[k];
      g.font = `700 ${font}px system-ui, sans-serif`;
      g.fillStyle = colFlash > 0 ? mix("#969EB3", "#805CFF", colFlash) : done ? "rgba(150,158,179,0.38)" : cur && cur.c === k ? "#FFFFFF" : "#E3E6F2";
      g.fillText(String(cc[j]), x, y);
    }
  }
  g.globalAlpha = 1;

  // grid background + highlights
  g.fillStyle = "#0C1020";
  g.fillRect(gx, gy, size, size);
  if (cur) {
    g.fillStyle = "rgba(0,212,255,0.07)";
    g.fillRect(gx, gy + cur.r * cell, size, cell);
    g.fillRect(gx + cur.c * cell, gy, cell, size);
  }
  for (let k = 0; k < n; k++) {
    if (s.lineFlash.row[k] > 0) { g.fillStyle = `rgba(0,212,255,${0.22 * s.lineFlash.row[k]})`; g.fillRect(gx, gy + k * cell, size, cell); }
    if (s.lineFlash.col[k] > 0) { g.fillStyle = `rgba(128,92,255,${0.25 * s.lineFlash.col[k]})`; g.fillRect(gx + k * cell, gy, cell, size); }
  }

  // cells
  const inset = Math.max(1.5, cell * 0.06);
  const radius = Math.max(2, cell * 0.14);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const v = s.cells[i];
      const x = gx + c * cell, y = gy + r * cell;
      const cx = x + cell / 2, cy = y + cell / 2;
      let pr = 0;
      if (s.status === "solved") {
        const delay = ((r + c) / Math.max(1, 2 * n - 2)) * 0.9;
        pr = clamp((revealT - delay) / 0.35, 0, 1);
      }
      if (v === FILLED) {
        const pop = s.pop[i];
        const sc = pr > 0 ? 1 + 0.18 * Math.sin(pr * Math.PI) : 1 - 0.25 * pop * pop + 0.12 * Math.sin(pop * Math.PI);
        const half = (cell / 2 - inset * (1 - pr)) * sc;
        if (pr > 0) {
          g.fillStyle = mix("#7B5CF2", s.p.colors[i], pr);
          g.fillRect(cx - half - 0.5 * pr, cy - half - 0.5 * pr, half * 2 + pr, half * 2 + pr);
        } else {
          const grad = g.createLinearGradient(x, y, x, y + cell);
          grad.addColorStop(0, FILL_TOP);
          grad.addColorStop(1, FILL_BOT);
          g.fillStyle = grad;
          g.beginPath(); g.roundRect(cx - half, cy - half, half * 2, half * 2, radius); g.fill();
          g.fillStyle = "rgba(255,255,255,0.16)";
          g.fillRect(cx - half + radius * 0.6, cy - half + 1.5, half * 2 - radius * 1.2, Math.max(1.5, cell * 0.07));
        }
      } else if (v === MARKED) {
        const a = s.status === "solved" ? 1 - pr : 1;
        if (a > 0) {
          g.globalAlpha = a;
          const sc = 1 - 0.35 * s.pop[i];
          drawX(g, cx, cy, cell * 0.2 * sc, "rgba(150,158,179,0.75)", Math.max(1.5, cell * 0.06));
          g.globalAlpha = 1;
        }
      } else if (v === WRONG) {
        const a = s.status === "solved" ? 1 - pr : 1;
        g.globalAlpha = a;
        g.fillStyle = `rgba(255,77,109,${0.14 + 0.5 * s.errFlash[i]})`;
        g.fillRect(x + inset, y + inset, cell - inset * 2, cell - inset * 2);
        drawX(g, cx, cy, cell * 0.22, PALETTE.red, Math.max(2, cell * 0.08));
        g.globalAlpha = 1;
      } else if (s.status === "play" && (s.rowDone[r] || s.colDone[c])) {
        g.fillStyle = "rgba(150,158,179,0.28)";
        g.beginPath(); g.arc(cx, cy, Math.max(1.5, cell * 0.05), 0, Math.PI * 2); g.fill();
      }
      if (s.status === "lost" && s.p.solution[i] && v !== FILLED) {
        const a = clamp(s.timer * 1.5 - ((r + c) / (2 * n)) * 0.8, 0, 1);
        g.fillStyle = `rgba(255,77,109,${0.32 * a})`;
        g.fillRect(x + inset, y + inset, cell - inset * 2, cell - inset * 2);
      }
    }
  }

  // grid lines
  const gridA = s.status === "solved" ? Math.max(0, 1 - revealT * 1.2) : 1;
  if (gridA > 0) {
    g.globalAlpha = gridA;
    for (let k = 0; k <= n; k++) {
      const major = k % 5 === 0;
      g.strokeStyle = major ? "rgba(128,92,255,0.55)" : "rgba(150,158,179,0.16)";
      g.lineWidth = major ? 2 : 1;
      g.beginPath(); g.moveTo(gx + k * cell, gy); g.lineTo(gx + k * cell, gy + size); g.stroke();
      g.beginPath(); g.moveTo(gx, gy + k * cell); g.lineTo(gx + size, gy + k * cell); g.stroke();
    }
    g.globalAlpha = 1;
  }

  // cursor
  if (cur) {
    g.save();
    g.strokeStyle = PALETTE.cyan;
    g.shadowColor = PALETTE.cyan;
    g.shadowBlur = 12;
    g.lineWidth = 2.5;
    g.beginPath(); g.roundRect(gx + cur.c * cell + 1.5, gy + cur.r * cell + 1.5, cell - 3, cell - 3, radius); g.stroke();
    g.restore();
  }

  // solve glow frame
  if (s.status === "solved") {
    const a = Math.min(1, revealT * 2) * (0.5 + 0.2 * Math.sin(revealT * 6));
    g.save();
    g.strokeStyle = `rgba(34,201,138,${a})`;
    g.shadowColor = PALETTE.green;
    g.shadowBlur = 24;
    g.lineWidth = 3;
    g.beginPath(); g.roundRect(gx - 4, gy - 4, size + 8, size + 8, 10); g.stroke();
    g.restore();
  }
}

function drawBanner(s: S, g: CanvasRenderingContext2D) {
  const { gx, gy, cell, n, clueH } = s.L;
  const cx = gx + (n * cell) / 2;
  const t = s.status === "solved" ? s.timer - 0.85 : s.timer - 0.5;
  if (t <= 0) return;
  const k = easeOutBack(clamp(t / 0.45, 0, 1));
  const final = s.status === "solved" && s.idx === s.order.length - 1;
  const w = 460, h = final ? 128 : 104;
  // Solved: sit over the (faded-out) column clues so the revealed picture stays visible.
  const y = s.status === "solved" ? Math.max(BOARD.y + h / 2 + 4, gy - clueH / 2 - 4) : gy + (n * cell) / 2;
  g.save();
  g.translate(cx, y);
  g.scale(k, k);
  const grad = g.createLinearGradient(-w / 2, 0, w / 2, 0);
  const won = s.status === "solved";
  grad.addColorStop(0, won ? "rgba(34,201,138,0.96)" : "rgba(255,77,109,0.96)");
  grad.addColorStop(1, won ? "rgba(0,212,255,0.96)" : "rgba(128,92,255,0.96)");
  g.shadowColor = won ? "rgba(34,201,138,0.6)" : "rgba(255,77,109,0.6)";
  g.shadowBlur = 30;
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 20); g.fillStyle = grad; g.fill();
  g.shadowBlur = 0;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#0A0D18";
  if (won && s.last) {
    const off = final ? -12 : 0;
    g.font = "800 40px system-ui, sans-serif";
    g.fillText(`${s.p.name}!`, 0, -16 + off);
    g.font = "700 17px system-ui, sans-serif";
    const parts = [`+${fmtNum(s.last.points)}`, `time +${fmtNum(s.last.bonus)}`];
    if (s.last.penalty) parts.push(`mistakes −${fmtNum(s.last.penalty)}`);
    g.fillText(parts.join("  ·  "), 0, 26 + off);
    if (final) {
      g.font = "800 15px system-ui, sans-serif";
      g.fillStyle = "rgba(10,13,24,0.75)";
      g.fillText(`All ${s.order.length} pictures revealed · run total ${fmtNum(s.score)}`, 0, 50);
    }
  } else {
    g.font = "800 34px system-ui, sans-serif";
    g.fillText("Out of lives", 0, -16);
    g.font = "700 17px system-ui, sans-serif";
    g.fillText(`The picture was: ${s.p.name}`, 0, 24);
  }
  g.restore();
}

function drawPanel(s: S, g: CanvasRenderingContext2D) {
  const P = PANEL;
  card(g, P, 20, "#121729", "rgba(37,45,68,0.9)");

  // header
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.font = "800 22px system-ui, sans-serif";
  const tg = g.createLinearGradient(P.x + 24, 0, P.x + 200, 0);
  tg.addColorStop(0, PALETTE.cyan);
  tg.addColorStop(1, PALETTE.violet);
  g.fillStyle = tg;
  g.fillText("PIXEL LOGIC", P.x + 24, P.y + 34);
  g.font = "700 13px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.fillText(`${s.diff} · ${s.p.size}×${s.p.size}`, P.x + 24, P.y + 60);
  // progress pips
  g.textAlign = "right";
  g.fillStyle = PALETTE.text;
  g.font = "700 14px system-ui, sans-serif";
  g.fillText(`PUZZLE ${s.idx + 1}/${s.order.length}`, P.x + P.w - 24, P.y + 34);
  for (let k = 0; k < s.order.length; k++) {
    const x = P.x + P.w - 24 - (s.order.length - 1 - k) * 26 - 18;
    const res = s.results[k];
    const color = res ? (res.solved ? PALETTE.green : PALETTE.red) : k === s.idx ? PALETTE.cyan : "rgba(150,158,179,0.25)";
    g.fillStyle = color;
    g.beginPath(); g.roundRect(x, P.y + 54, 18, 8, 4); g.fill();
  }

  // preview
  const pv = PREVIEW;
  card(g, { x: pv.x - 14, y: pv.y - 14, w: pv.w + 28, h: pv.h + 52 }, 16, "#0C1020", "rgba(37,45,68,0.9)");
  const n = s.p.size, pc = pv.w / n;
  const revealT = s.status === "solved" ? s.timer : 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const v = s.cells[i];
      const x = pv.x + c * pc, y = pv.y + r * pc;
      if (s.status === "solved" && s.p.solution[i]) {
        const pr = clamp((revealT - ((r + c) / Math.max(1, 2 * n - 2)) * 0.9) / 0.35, 0, 1);
        g.fillStyle = mix("#7B5CF2", s.p.colors[i], pr);
        g.fillRect(x, y, pc + 0.5, pc + 0.5);
      } else if (v === FILLED) {
        g.fillStyle = "#8A6CFA";
        g.fillRect(x, y, pc + 0.5, pc + 0.5);
      } else if (v === WRONG) {
        g.fillStyle = "rgba(255,77,109,0.45)";
        g.fillRect(x + pc * 0.2, y + pc * 0.2, pc * 0.6, pc * 0.6);
      } else if (s.status === "lost" && s.p.solution[i]) {
        g.fillStyle = "rgba(255,77,109,0.35)";
        g.fillRect(x, y, pc + 0.5, pc + 0.5);
      } else {
        g.fillStyle = (r + c) % 2 ? "#141A2E" : "#11162A";
        g.fillRect(x, y, pc + 0.5, pc + 0.5);
      }
    }
  }
  g.textAlign = "center";
  g.font = "700 15px system-ui, sans-serif";
  if (s.status === "solved") {
    g.fillStyle = PALETTE.green;
    g.fillText(s.p.name, pv.x + pv.w / 2, pv.y + pv.h + 20);
  } else if (s.status === "lost") {
    g.fillStyle = PALETTE.red;
    g.fillText(s.p.name, pv.x + pv.w / 2, pv.y + pv.h + 20);
  } else {
    g.fillStyle = PALETTE.muted;
    g.fillText("Mystery picture", pv.x + pv.w / 2, pv.y + pv.h + 20);
  }

  // stats
  const statY = P.y + 362;
  const stat = (x: number, w: number, label: string, value: string, color: string) => {
    card(g, { x, y: statY, w, h: 66 }, 12, "#171D2E", "rgba(37,45,68,0.9)");
    g.textAlign = "left";
    g.font = "700 11px system-ui, sans-serif";
    g.fillStyle = PALETTE.muted;
    g.fillText(label, x + 14, statY + 18);
    g.font = "800 24px system-ui, sans-serif";
    g.fillStyle = color;
    g.fillText(value, x + 14, statY + 45);
  };
  stat(P.x + 20, 112, "TIME", fmtTime(s.t), PALETTE.text);
  stat(P.x + 142, 112, "SCORE", fmtNum(s.score), PALETTE.cyan);
  // lives / mistakes
  const lx = P.x + 264;
  card(g, { x: lx, y: statY, w: 112, h: 66 }, 12, "#171D2E", "rgba(37,45,68,0.9)");
  g.textAlign = "left";
  g.font = "700 11px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  if (s.cfg.lives === Infinity) {
    g.fillText("MISTAKES", lx + 14, statY + 18);
    g.font = "800 24px system-ui, sans-serif";
    g.fillStyle = s.mistakes ? PALETTE.red : PALETTE.text;
    g.fillText(String(s.mistakes), lx + 14, statY + 45);
    if (s.mistakes) {
      g.font = "700 12px system-ui, sans-serif";
      g.fillText(`−${s.mistakes * MISTAKE_COST}`, lx + 48, statY + 47);
    }
  } else {
    g.fillText("LIVES", lx + 14, statY + 18);
    for (let k = 0; k < s.cfg.lives; k++) {
      const alive = k < s.lives;
      g.save();
      if (alive) { g.shadowColor = PALETTE.red; g.shadowBlur = 10; }
      heart(g, lx + 26 + k * 30, statY + 44, 22);
      g.fillStyle = alive ? PALETTE.red : "rgba(150,158,179,0.22)";
      g.fill();
      g.restore();
    }
  }

  // time bonus meter
  const by = P.y + 448;
  const bonus = s.status === "play" ? Math.round(s.cfg.bonus * Math.max(0, 1 - s.t / s.cfg.par)) : s.last ? s.last.bonus : 0;
  g.textAlign = "left";
  g.font = "700 11px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.fillText("TIME BONUS", P.x + 20, by + 8);
  g.textAlign = "right";
  g.font = "800 15px system-ui, sans-serif";
  g.fillStyle = PALETTE.amber;
  g.fillText(`+${fmtNum(bonus)}`, P.x + P.w - 20, by + 8);
  card(g, { x: P.x + 20, y: by + 22, w: P.w - 40, h: 10 }, 5, "#1B2136");
  const frac = bonus / s.cfg.bonus;
  if (frac > 0) {
    const bg = g.createLinearGradient(P.x + 20, 0, P.x + P.w - 20, 0);
    bg.addColorStop(0, PALETTE.amber);
    bg.addColorStop(1, "#FF7A59");
    card(g, { x: P.x + 20, y: by + 22, w: Math.max(10, (P.w - 40) * frac), h: 10 }, 5, bg);
  }
  g.textAlign = "left";
  g.font = "600 12px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.fillText(`Base ${fmtNum(s.cfg.base)} · −${MISTAKE_COST} per mistake${s.cfg.lives === Infinity ? "" : " · 3 lives per puzzle"}`, P.x + 20, by + 52);

  // mode buttons
  const modeBtn = (r: Rect, label: string, active: boolean, color: string, icon: "fill" | "x") => {
    g.save();
    if (active) {
      g.shadowColor = color;
      g.shadowBlur = 18;
      const gr = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
      gr.addColorStop(0, color);
      gr.addColorStop(1, icon === "fill" ? "#5B3FE0" : "#0098C2");
      card(g, r, 14, gr);
    } else {
      card(g, r, 14, "#171D2E", "rgba(150,158,179,0.25)");
    }
    g.restore();
    const ix = r.x + 40, iy = r.y + r.h / 2;
    if (icon === "fill") {
      g.fillStyle = active ? "#FFFFFF" : FILL_TOP;
      g.beginPath(); g.roundRect(ix - 11, iy - 11, 22, 22, 5); g.fill();
    } else {
      drawX(g, ix, iy, 9, active ? "#FFFFFF" : PALETTE.muted, 3.5);
    }
    g.textAlign = "left";
    g.font = "800 18px system-ui, sans-serif";
    g.fillStyle = active ? "#FFFFFF" : PALETTE.text;
    g.fillText(label, ix + 24, iy + 1);
  };
  modeBtn(FILL_BTN, "FILL", s.mode === "fill", PALETTE.violet, "fill");
  modeBtn(MARK_BTN, "MARK", s.mode === "mark", PALETTE.cyan, "x");

  const canUndo = s.undo.length > 0 && s.status === "play";
  card(g, UNDO_BTN, 14, "#171D2E", canUndo ? "rgba(128,92,255,0.55)" : "rgba(150,158,179,0.18)");
  g.textAlign = "center";
  g.font = "700 16px system-ui, sans-serif";
  g.fillStyle = canUndo ? PALETTE.text : "rgba(150,158,179,0.5)";
  g.fillText("↶  Undo  (Z)", UNDO_BTN.x + UNDO_BTN.w / 2, UNDO_BTN.y + UNDO_BTN.h / 2 + 1);

  // tips
  g.font = "600 12.5px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.fillText("Right-click marks ✕ · drag to paint a line", P.x + P.w / 2, P.y + 696);
  g.fillText("Arrows move · Space fills · X marks · M switches mode", P.x + P.w / 2, P.y + 720);
}

/* ---------------- the game ---------------- */

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    hookInput(api.ctx.container);
    const diff = api.ctx.difficulty;
    const order = shuffle(PUZZLES[diff].slice()).slice(0, 3).map(buildPuzzle);
    const s = {
      cfg: CFG[diff],
      diff,
      order,
      score: 0,
      totalMistakes: 0,
      results: [],
      mode: "fill",
      showCursor: false,
      rep: null,
      parts: [],
      floats: [],
      shake: 0,
      sfx: {},
      strokeCount: 0,
      clock: 0,
    } as unknown as S;
    loadPuzzle(s, 0);
    return s;
  },
  onKeyDown(s, key, api) {
    if (s.status !== "play") return;
    if (ARROWS[key]) {
      const [dr, dc] = ARROWS[key];
      moveCursor(s, dr, dc, api);
      s.rep = { key, t: 0.32 };
      return;
    }
    const n = s.p.size;
    const i = s.cur.r * n + s.cur.c;
    if (key === " " || key === "Enter" || key === "x" || key === "X") {
      s.showCursor = true;
      const kind = key === "x" || key === "X" ? "mark" : s.mode;
      const action = actionFor(s, i, kind);
      if (s.kb) { commitGroup(s, s.kb.group); s.kb = null; }
      if (!action) { api.ctx.sound.tone(150, 50, { type: "triangle", volume: 0.15 }); return; }
      s.strokeCount = 0;
      const group: Change[] = [];
      const res = applyCell(s, i, action, group, api);
      if (res === "mistake") commitGroup(s, group);
      else s.kb = { action, key, group };
      checkSolved(s, api);
      return;
    }
    if (key === "z" || key === "Z" || key === "Backspace") {
      if (s.kb) { commitGroup(s, s.kb.group); s.kb = null; }
      doUndo(s, api);
      return;
    }
    if (key === "m" || key === "M") setMode(s, s.mode === "fill" ? "mark" : "fill", api);
    else if (key === "f" || key === "F") setMode(s, "fill", api);
  },
  onKeyUp(s, key) {
    if (s.kb && s.kb.key === key) { commitGroup(s, s.kb.group); s.kb = null; }
    if (s.rep && s.rep.key === key) s.rep = null;
  },
  onPointerDown(s, p, api) {
    if (s.status !== "play") return;
    if (inRect(p.x, p.y, FILL_BTN)) { setMode(s, "fill", api); return; }
    if (inRect(p.x, p.y, MARK_BTN)) { setMode(s, "mark", api); return; }
    if (inRect(p.x, p.y, UNDO_BTN)) { doUndo(s, api); return; }
    const hit = cellAt(s, p.x, p.y);
    if (!hit) return;
    s.cur = hit;
    s.showCursor = false;
    const right = inputInfo.get(api.ctx.container)?.button === 2;
    const i = hit.r * s.p.size + hit.c;
    const action = actionFor(s, i, right ? "mark" : s.mode);
    if (!action) { api.ctx.sound.tone(150, 50, { type: "triangle", volume: 0.15 }); return; }
    s.strokeCount = 0;
    const d: Drag = { r0: hit.r, c0: hit.c, action, axis: null, group: [] };
    const res = applyCell(s, i, action, d.group, api);
    if (res === "mistake") { commitGroup(s, d.group); s.drag = null; }
    else s.drag = d;
    checkSolved(s, api);
  },
  onPointerMove(s, p, api) {
    if (s.status !== "play") return;
    const d = s.drag;
    if (!d) {
      const hit = cellAt(s, p.x, p.y);
      if (hit) { s.cur = hit; s.showCursor = true; }
      return;
    }
    const n = s.p.size, { gx, gy, cell } = s.L;
    const r = clamp(Math.floor((p.y - gy) / cell), 0, n - 1);
    const c = clamp(Math.floor((p.x - gx) / cell), 0, n - 1);
    const path = dragPath(s, d, r, c);
    const end = path[path.length - 1];
    s.cur = { r: Math.floor(end / n), c: end % n };
    if (!paintPath(s, path, d.action, d.group, api)) { commitGroup(s, d.group); s.drag = null; }
    checkSolved(s, api);
  },
  onPointerUp(s) {
    if (s.drag) { commitGroup(s, s.drag.group); s.drag = null; }
  },
  update(s, dt, api) {
    s.clock += dt;
    // effects
    for (let i = 0; i < s.pop.length; i++) {
      if (s.pop[i] > 0) s.pop[i] = Math.max(0, s.pop[i] - dt * 5);
      if (s.errFlash[i] > 0) s.errFlash[i] = Math.max(0, s.errFlash[i] - dt * 1.8);
    }
    for (let k = 0; k < s.p.size; k++) {
      if (s.lineFlash.row[k] > 0) s.lineFlash.row[k] = Math.max(0, s.lineFlash.row[k] - dt * 1.6);
      if (s.lineFlash.col[k] > 0) s.lineFlash.col[k] = Math.max(0, s.lineFlash.col[k] - dt * 1.6);
    }
    for (const q of s.parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 260 * dt; q.vx *= 0.985; }
    s.parts = s.parts.filter((q) => q.life > 0);
    for (const f of s.floats) { f.life -= dt; f.y -= 34 * dt; }
    s.floats = s.floats.filter((f) => f.life > 0);
    s.shake = Math.max(0, s.shake - dt);

    if (s.status === "play") {
      s.t += dt;
      if (s.rep && api.keys.has(s.rep.key)) {
        s.rep.t -= dt;
        if (s.rep.t <= 0) {
          const [dr, dc] = ARROWS[s.rep.key];
          moveCursor(s, dr, dc, api);
          s.rep.t = 0.075;
        }
      }
      return;
    }
    const prev = s.timer;
    s.timer += dt;
    if (s.status === "solved") {
      if (prev < 0.85 && s.timer >= 0.85) api.ctx.sound.play("coin");
      if (s.timer >= REVEAL_TIME) {
        if (s.idx < s.order.length - 1) {
          loadPuzzle(s, s.idx + 1);
          api.ctx.sound.play("whoosh");
        } else {
          api.end({ score: s.score, won: true });
        }
      }
    } else if (s.timer >= LOSE_TIME) {
      api.end({ score: s.score, won: false });
    }
  },
  render(s, g) {
    // backdrop glow
    const bg = g.createRadialGradient(W * 0.32, H * 0.45, 40, W * 0.32, H * 0.45, 720);
    bg.addColorStop(0, "#151A33");
    bg.addColorStop(1, PALETTE.bg);
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W * 0.86, H * 0.1, 10, W * 0.86, H * 0.1, 420);
    glow.addColorStop(0, "rgba(0,212,255,0.08)");
    glow.addColorStop(1, "rgba(0,212,255,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    g.save();
    if (s.shake > 0) {
      const a = s.shake * 18;
      g.translate(Math.sin(s.clock * 90) * a, Math.cos(s.clock * 70) * a * 0.4);
    }
    drawBoard(s, g);
    g.restore();

    for (const q of s.parts) {
      g.globalAlpha = clamp(q.life / q.max, 0, 1);
      g.fillStyle = q.color;
      g.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    g.globalAlpha = 1;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const f of s.floats) {
      g.globalAlpha = clamp(f.life * 1.5, 0, 1);
      g.font = "800 20px system-ui, sans-serif";
      g.lineWidth = 4;
      g.strokeStyle = "rgba(9,11,20,0.85)";
      g.strokeText(f.text, f.x, f.y);
      g.fillStyle = f.color;
      g.fillText(f.text, f.x, f.y);
    }
    g.globalAlpha = 1;

    drawPanel(s, g);
    if (s.status !== "play") drawBanner(s, g);
  },
});
