import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";
import { generateSudoku } from "./generator";

/** Sudoku Zen – unique-solution puzzles generated at runtime, 3 mistakes allowed. */
const W = 560;
const H = 730;
const CELL = 56;
const BX = 28;
const BY = 64;
const BOARD = CELL * 9;
const PAD_Y = BY + BOARD + 22;
const PAD_W = 50;
const PAD_GAP = (BOARD - PAD_W * 9) / 8;
const PAD_H = 58;
const TOOL_Y = PAD_Y + PAD_H + 16;
const TOOL_W = 180;
const TOOL_H = 46;
const NOTES_X = W / 2 - TOOL_W - 10;
const ERASE_X = W / 2 + 10;
const MAX_MISTAKES = 3;

const CFG = {
  EASY: { givens: 40, base: 1000, par: 600, rate: 2 },
  NORMAL: { givens: 32, base: 2000, par: 900, rate: 3 },
  HARD: { givens: 26, base: 3000, par: 1200, rate: 4 },
} as const;

interface S {
  given: boolean[];
  values: number[];
  solution: number[];
  notes: number[];
  sel: number;
  notesMode: boolean;
  mistakes: number;
  t: number;
  status: "play" | "won" | "lost";
  endDelay: number;
  flash: number[];
  score: number;
  cfg: (typeof CFG)[keyof typeof CFG];
}

const rowOf = (i: number) => Math.floor(i / 9);
const colOf = (i: number) => i % 9;
const boxOf = (i: number) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);
const peers = (a: number, b: number) => a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));

function hasConflict(s: S, i: number): boolean {
  const v = s.values[i];
  if (!v) return false;
  for (let j = 0; j < 81; j++) if (s.values[j] === v && peers(i, j)) return true;
  return false;
}

/** Number of units (row, column, box) through cell i that are now completely and correctly filled. */
function unitsCompleted(s: S, i: number): number {
  const done = (pred: (j: number) => boolean) => {
    for (let j = 0; j < 81; j++) if (pred(j) && s.values[j] !== s.solution[j]) return false;
    return true;
  };
  return [done((j) => rowOf(j) === rowOf(i)), done((j) => colOf(j) === colOf(i)), done((j) => boxOf(j) === boxOf(i))].filter(Boolean).length;
}

function toggleNotesMode(s: S, api: CanvasApi) {
  s.notesMode = !s.notesMode;
  api.ctx.sound.play(s.notesMode ? "select" : "click");
}

function select(s: S, i: number, api: CanvasApi) {
  if (i !== s.sel) api.ctx.sound.play("tick");
  s.sel = i;
}

function finish(s: S, api: CanvasApi, won: boolean) {
  s.status = won ? "won" : "lost";
  s.endDelay = won ? 1.6 : 1.2;
  if (won) {
    s.score = Math.max(100, s.cfg.base + Math.max(0, Math.round((s.cfg.par - s.t) * s.cfg.rate)) - s.mistakes * 250);
    api.setScore(s.score);
    api.ctx.sound.play("win");
  } else {
    api.ctx.sound.play("lose");
  }
}

function enter(s: S, d: number, api: CanvasApi) {
  const i = s.sel;
  if (s.status !== "play" || i < 0) return;
  const knock = () => api.ctx.sound.tone(150, 60, { type: "triangle", volume: 0.2 });
  if (s.given[i]) { knock(); return; }
  if (s.values[i] && s.values[i] === s.solution[i]) { knock(); return; } // confirmed cells are locked
  if (s.notesMode && d > 0) {
    if (s.values[i]) { knock(); return; }
    s.notes[i] ^= 1 << d;
    // Pencil mark: a light high tick going on, a slightly lower one coming off.
    api.ctx.sound.tone(s.notes[i] & (1 << d) ? 1250 : 900, 30, { type: "sine", volume: 0.2 });
    return;
  }
  if (d === 0) {
    if (s.values[i] || s.notes[i]) api.ctx.sound.tone(500, 90, { type: "sine", volume: 0.25, slideTo: 260 });
    s.values[i] = 0;
    s.notes[i] = 0;
    return;
  }
  if (s.values[i] === d) return;
  s.values[i] = d;
  if (d === s.solution[i]) {
    s.notes[i] = 0;
    for (let j = 0; j < 81; j++) if (peers(i, j)) s.notes[j] &= ~(1 << d);
    if (s.values.every((v, j) => v === s.solution[j])) { finish(s, api, true); return; }
    const units = unitsCompleted(s, i);
    if (units >= 2) api.ctx.sound.play("combo");
    else if (units === 1) api.ctx.sound.play("score");
    else api.ctx.sound.play("place");
  } else {
    s.mistakes++;
    s.flash[i] = 0.6;
    if (s.mistakes >= MAX_MISTAKES) finish(s, api, false);
    else api.ctx.sound.play("error");
  }
}

function digitButton(d: number) {
  return { x: BX + (d - 1) * (PAD_W + PAD_GAP), y: PAD_Y, w: PAD_W, h: PAD_H };
}

const inRect = (x: number, y: number, r: { x: number; y: number; w: number; h: number }) =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

function fmtTime(t: number) {
  const m = Math.floor(t / 60), sec = Math.floor(t % 60);
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const cfg = CFG[api.ctx.difficulty];
    const { puzzle, solution } = generateSudoku(cfg.givens);
    return {
      given: puzzle.map((v) => v > 0),
      values: puzzle.slice(),
      solution,
      notes: new Array<number>(81).fill(0),
      sel: puzzle.findIndex((v) => v === 0),
      notesMode: false,
      mistakes: 0,
      t: 0,
      status: "play",
      endDelay: 0,
      flash: new Array<number>(81).fill(0),
      score: 0,
      cfg,
    };
  },
  onKeyDown(s, key, api) {
    if (s.status !== "play") return;
    const move: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    if (move[key]) {
      const [dr, dc] = move[key];
      const cur = s.sel < 0 ? 40 : s.sel;
      const r = (rowOf(cur) + dr + 9) % 9, c = (colOf(cur) + dc + 9) % 9;
      select(s, r * 9 + c, api);
      return;
    }
    if (/^[1-9]$/.test(key)) enter(s, Number(key), api);
    else if (key === "0" || key === "Backspace" || key === "Delete") enter(s, 0, api);
    else if (key === "n" || key === "N") toggleNotesMode(s, api);
  },
  onPointerDown(s, p, api) {
    if (s.status !== "play") return;
    if (p.x >= BX && p.x < BX + BOARD && p.y >= BY && p.y < BY + BOARD) {
      select(s, Math.floor((p.y - BY) / CELL) * 9 + Math.floor((p.x - BX) / CELL), api);
      return;
    }
    for (let d = 1; d <= 9; d++) if (inRect(p.x, p.y, digitButton(d))) { enter(s, d, api); return; }
    if (inRect(p.x, p.y, { x: NOTES_X, y: TOOL_Y, w: TOOL_W, h: TOOL_H })) toggleNotesMode(s, api);
    else if (inRect(p.x, p.y, { x: ERASE_X, y: TOOL_Y, w: TOOL_W, h: TOOL_H })) enter(s, 0, api);
  },
  update(s, dt, api) {
    for (let i = 0; i < 81; i++) if (s.flash[i] > 0) s.flash[i] = Math.max(0, s.flash[i] - dt);
    if (s.status === "play") { s.t += dt; return; }
    s.endDelay -= dt;
    if (s.endDelay <= 0) api.end({ score: s.status === "won" ? s.score : 0, won: s.status === "won" });
  },
  render(s, g) {
    // HUD
    g.font = "600 15px system-ui, sans-serif";
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillStyle = PALETTE.muted;
    g.fillText("MISTAKES", BX, 32);
    for (let k = 0; k < MAX_MISTAKES; k++) {
      const x = BX + 92 + k * 24;
      g.fillStyle = k < s.mistakes ? PALETTE.red : "rgba(150,158,179,0.25)";
      g.shadowColor = PALETTE.red;
      g.shadowBlur = k < s.mistakes ? 10 : 0;
      g.beginPath(); g.arc(x, 32, 7, 0, Math.PI * 2); g.fill();
    }
    g.shadowBlur = 0;
    g.textAlign = "right";
    g.fillStyle = PALETTE.text;
    g.font = "700 20px system-ui, sans-serif";
    g.fillText(fmtTime(s.t), BX + BOARD, 32);
    g.textAlign = "center";
    g.font = "600 13px system-ui, sans-serif";
    g.fillStyle = s.notesMode ? PALETTE.amber : PALETTE.muted;
    g.fillText(s.notesMode ? "NOTES ON" : "ZEN MODE", W / 2, 32);

    // board
    const grad = g.createLinearGradient(BX, BY, BX + BOARD, BY + BOARD);
    grad.addColorStop(0, "#151B30");
    grad.addColorStop(1, "#10152A");
    g.shadowColor = "rgba(128,92,255,0.35)";
    g.shadowBlur = 24;
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(BX - 4, BY - 4, BOARD + 8, BOARD + 8, 12); g.fill();
    g.shadowBlur = 0;

    const selV = s.sel >= 0 ? s.values[s.sel] : 0;
    for (let i = 0; i < 81; i++) {
      const x = BX + colOf(i) * CELL, y = BY + rowOf(i) * CELL;
      let fill = "";
      if (s.sel >= 0 && (rowOf(i) === rowOf(s.sel) || colOf(i) === colOf(s.sel) || boxOf(i) === boxOf(s.sel))) fill = "rgba(128,92,255,0.10)";
      if (selV && s.values[i] === selV) fill = "rgba(0,212,255,0.18)";
      if (i === s.sel) fill = "rgba(128,92,255,0.38)";
      if (fill) { g.fillStyle = fill; g.fillRect(x, y, CELL, CELL); }
      if (s.flash[i] > 0) { g.fillStyle = `rgba(255,77,109,${s.flash[i] * 0.6})`; g.fillRect(x, y, CELL, CELL); }
      const v = s.values[i];
      if (v) {
        const wrong = v !== s.solution[i] || hasConflict(s, i);
        g.font = s.given[i] ? "700 28px system-ui, sans-serif" : "600 28px system-ui, sans-serif";
        g.fillStyle = wrong ? PALETTE.red : s.given[i] ? PALETTE.text : PALETTE.cyan;
        g.textAlign = "center";
        g.fillText(String(v), x + CELL / 2, y + CELL / 2 + 1);
      } else if (s.notes[i]) {
        g.font = "600 13px system-ui, sans-serif";
        g.fillStyle = PALETTE.amber;
        g.textAlign = "center";
        for (let d = 1; d <= 9; d++) {
          if (!(s.notes[i] & (1 << d))) continue;
          g.fillText(String(d), x + 10 + ((d - 1) % 3) * 18, y + 10 + Math.floor((d - 1) / 3) * 18);
        }
      }
    }
    // grid lines
    for (let k = 0; k <= 9; k++) {
      const thick = k % 3 === 0;
      g.strokeStyle = thick ? "rgba(128,92,255,0.75)" : "rgba(150,158,179,0.18)";
      g.lineWidth = thick ? 2.5 : 1;
      g.beginPath(); g.moveTo(BX + k * CELL, BY); g.lineTo(BX + k * CELL, BY + BOARD); g.stroke();
      g.beginPath(); g.moveTo(BX, BY + k * CELL); g.lineTo(BX + BOARD, BY + k * CELL); g.stroke();
    }
    if (s.sel >= 0) {
      g.strokeStyle = PALETTE.cyan;
      g.lineWidth = 2.5;
      g.shadowColor = PALETTE.cyan;
      g.shadowBlur = 10;
      g.strokeRect(BX + colOf(s.sel) * CELL + 2, BY + rowOf(s.sel) * CELL + 2, CELL - 4, CELL - 4);
      g.shadowBlur = 0;
    }

    // number pad
    for (let d = 1; d <= 9; d++) {
      const r = digitButton(d);
      const left = 9 - s.values.filter((v, j) => v === d && v === s.solution[j]).length;
      const bg = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
      bg.addColorStop(0, left ? "#232B47" : "#161B2C");
      bg.addColorStop(1, left ? "#1A2038" : "#121626");
      g.fillStyle = bg;
      g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 10); g.fill();
      g.strokeStyle = s.notesMode ? "rgba(255,181,71,0.45)" : "rgba(128,92,255,0.4)";
      g.lineWidth = 1;
      g.stroke();
      g.textAlign = "center";
      g.font = "700 24px system-ui, sans-serif";
      g.fillStyle = left ? (s.notesMode ? PALETTE.amber : PALETTE.text) : "rgba(150,158,179,0.35)";
      g.fillText(String(d), r.x + r.w / 2, r.y + r.h / 2 - 5);
      g.font = "600 10px system-ui, sans-serif";
      g.fillStyle = PALETTE.muted;
      g.fillText(left ? String(left) : "", r.x + r.w / 2, r.y + r.h - 10);
    }
    const tool = (x: number, label: string, active: boolean, color: string) => {
      g.fillStyle = active ? color : "#1A2038";
      g.globalAlpha = active ? 0.9 : 1;
      g.beginPath(); g.roundRect(x, TOOL_Y, TOOL_W, TOOL_H, 12); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = color;
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = active ? PALETTE.bg : PALETTE.text;
      g.font = "700 15px system-ui, sans-serif";
      g.fillText(label, x + TOOL_W / 2, TOOL_Y + TOOL_H / 2 + 1);
    };
    tool(NOTES_X, s.notesMode ? "NOTES: ON  (N)" : "NOTES: OFF  (N)", s.notesMode, PALETTE.amber);
    tool(ERASE_X, "ERASE", false, PALETTE.violet);

    if (s.status === "won") {
      g.fillStyle = `rgba(34,201,138,${0.12 + 0.08 * Math.sin(performance.now() / 120)})`;
      g.fillRect(BX, BY, BOARD, BOARD);
    }
  },
});
