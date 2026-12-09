/**
 * Nexus Chess – full-rules chess against the CPU.
 *
 * Scoring (one game per run):
 *   win  = round((1000 + speedBonus) × difficultyFactor), speedBonus = clamp((60 − yourMoves) × 10, 0, 400)
 *          difficultyFactor: EASY 0.75, NORMAL 1, HARD 1.35  → best possible = 1400 × 1.35 = 1890
 *   draw = 300 (stalemate, insufficient material, 50-move rule, threefold repetition)
 *   loss = min(150, 10 × material you captured)  (P1 N3 B3 R5 Q9)
 *
 * Anti-cheat numbers (meta.json):
 *   maxScore = 1890 (the formula's ceiling above).
 *   minSessionSec = 5: the quickest legal win is a 2-move mate as Black (the CPU must blunder twice on EASY).
 *     Every CPU move waits ≥ 0.55s, a Black run holds the CPU for a 1.6s intro, each player move animates
 *     ≥ 0.1s, and the result is shown for 2.6s before the run ends → ≥ ~5.2s even with instant clicks.
 *   maxScorePerSecond = 370: the server accepts score ≤ rate × seconds + 50, so a maximum 1890 must pass at
 *     5s: (1890 − 50) / 5 = 368 → 370. Wins are capped by maxScore anyway, so this never rejects a legal game.
 */
import { canvasGame, clamp, difficultyFactor, PALETTE, type CanvasApi } from "../engine/canvas-game";
import type { GameInstance, GameModule } from "../types";
import { SearchJob } from "./ai";
import { drawPiece, PIECE_KEYS } from "./pieces";
import {
  BISHOP, BLACK, KING, KNIGHT, PIECE_VALUE, QUEEN, ROOK, START_FEN, WHITE,
  colorOf, fileOf, fromFen, make, moveFlags, moveFrom, movePromo, moveTo, rankOf, status, toSan, typeOf,
  F_CAPTURE, F_CASTLE, F_EP, type Outcome, type Position, type Status,
} from "./rules";

const W = 1000, H = 800;
const BX = 16, BY = 16, SQ = 96, BOARD = SQ * 8;
const PX = 800, PW = 184;
const ACCENT = "#7C6CFF", ACCENT2 = "#38C8FF";
const LIGHT = "#DCE1F5", DARK = "#7179BE";
const PROMO_ORDER = [QUEEN, KNIGHT, ROOK, BISHOP];
const END_HOLD = 2.6;
const MIN_THINK = 0.55;

interface Anim { piece: number; from: number; to: number; t: number; dur: number }
interface Ghost { piece: number; sq: number; t: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Drag { sq: number; x: number; y: number; sx: number; sy: number; moved: boolean; wasSelected: boolean }
interface Promo { from: number; to: number; choice: number }
interface Result { title: string; sub: string; won: boolean; draw: boolean; score: number }

interface S {
  pos: Position;
  player: number;
  st: Status;
  sel: number;
  cursor: number;
  showCursor: boolean;
  hover: number;
  drag: Drag | null;
  promo: Promo | null;
  lastMove: number;
  sans: string[];
  /** Pieces captured BY each colour. */
  captured: [number[], number[]];
  anims: Anim[];
  ghosts: Ghost[];
  particles: Particle[];
  job: SearchJob | null;
  think: number;
  intro: number;
  checkFlash: number;
  shake: number;
  end: number;
  result: Result | null;
  playerMoves: number;
  t: number;
  lastTick: number;
  /** Milliseconds of CPU search per frame. */
  slice: number;
}

let runIndex = 0;

/* ---------- geometry ---------- */

function sqXY(s: S, sq: number): [number, number] {
  const f = fileOf(sq), r = rankOf(sq);
  const col = s.player === WHITE ? f : 7 - f;
  const row = s.player === WHITE ? 7 - r : r;
  return [BX + col * SQ, BY + row * SQ];
}
function xySq(s: S, x: number, y: number): number {
  const col = Math.floor((x - BX) / SQ), row = Math.floor((y - BY) / SQ);
  if (col < 0 || col > 7 || row < 0 || row > 7) return -1;
  const f = s.player === WHITE ? col : 7 - col;
  const r = s.player === WHITE ? 7 - row : row;
  return r * 8 + f;
}
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/* ---------- state ---------- */

function newState(player: number): S {
  const pos = fromFen(START_FEN);
  const s: S = {
    pos, player, st: status(pos), sel: -1, cursor: player === WHITE ? 12 : 52, showCursor: false, hover: -1,
    drag: null, promo: null, lastMove: 0, sans: [], captured: [[], []], anims: [], ghosts: [], particles: [],
    job: null, think: 0, intro: 2.2, checkFlash: 0, shake: 0, end: 0, result: null, playerMoves: 0, t: 0, lastTick: 0, slice: 8,
  };
  return s;
}

const playerTurn = (s: S) => !s.result && s.pos.side === s.player && !s.st.over;
const movesFrom = (s: S, from: number) => s.st.moves.filter((m) => moveFrom(m) === from);
const materialOf = (list: number[]) => list.reduce((a, p) => a + PIECE_VALUE[typeOf(p)], 0);
const consolation = (s: S) => Math.min(150, materialOf(s.captured[s.player]) * 10);

/* ---------- moves ---------- */

function tryMove(s: S, from: number, to: number, api: CanvasApi, dragged: boolean): boolean {
  const cands = movesFrom(s, from).filter((m) => moveTo(m) === to);
  if (!cands.length) return false;
  if (cands.length > 1 || movePromo(cands[0])) {
    s.promo = { from, to, choice: 0 };
    s.sel = from;
    api.ctx.sound.play("select");
    return true;
  }
  applyMove(s, cands[0], api, dragged);
  return true;
}

function applyMove(s: S, m: number, api: CanvasApi, dragged = false) {
  const pos = s.pos;
  const byPlayer = pos.side === s.player;
  const san = toSan(pos, m, s.st.moves);
  const from = moveFrom(m), to = moveTo(m), fl = moveFlags(m);
  const mover = pos.board[from];
  const capSq = fl & F_EP ? to + (pos.side === WHITE ? -8 : 8) : to;
  const victim = fl & F_CAPTURE ? pos.board[capSq] : 0;
  make(pos, m);
  s.sans.push(san);
  s.lastMove = m;
  s.sel = -1; s.promo = null; s.drag = null;
  if (byPlayer) { s.playerMoves++; s.cursor = to; }
  const dur = dragged ? 0.08 : byPlayer ? 0.16 : 0.24;
  s.anims.push({ piece: pos.board[to], from, to, t: 0, dur });
  if (fl & F_CASTLE) {
    const [rf, rt] = to === 6 ? [7, 5] : to === 2 ? [0, 3] : to === 62 ? [63, 61] : [56, 59];
    s.anims.push({ piece: pos.board[rt], from: rf, to: rt, t: 0, dur: dur + 0.06 });
  }
  if (victim) {
    s.captured[colorOf(mover)].push(victim);
    s.ghosts.push({ piece: victim, sq: capSq, t: 0 });
    burst(s, capSq, colorOf(victim) === WHITE ? "#E9ECFF" : "#5A62A8", colorOf(mover) === WHITE ? ACCENT : ACCENT2);
  }
  s.st = status(pos);
  // Sounds: one primary cue per move, layered with check.
  const snd = api.ctx.sound;
  if (movePromo(m)) snd.play("powerup");
  else if (fl & F_CASTLE) { snd.play("swipe"); snd.tone(330, 70, { type: "triangle", volume: 0.3 }); }
  else if (victim) snd.play("hit");
  else if (byPlayer) snd.play("place");
  else snd.tone(240, 70, { type: "triangle", volume: 0.45, slideTo: 180 });
  if (s.st.check && !s.st.over) {
    s.checkFlash = 1;
    snd.tone(880, 160, { type: "square", volume: 0.18, slideTo: 660 });
  }
  if (!s.st.over) api.setScore(consolation(s));
  if (s.st.over) finish(s, api);
}

function finish(s: S, api: CanvasApi) {
  const st = s.st;
  const outcome = st.outcome as Outcome;
  const snd = api.ctx.sound;
  if (outcome === "checkmate") {
    const won = st.winner === s.player;
    if (won) {
      const bonus = clamp((60 - s.playerMoves) * 10, 0, 400);
      const score = Math.round((1000 + bonus) * difficultyFactor(api.ctx.difficulty));
      s.result = { title: "Checkmate!", sub: `You win in ${s.playerMoves} moves`, won: true, draw: false, score };
      snd.play("win");
      for (let i = 0; i < 4; i++) burst(s, s.pos.kings[s.player ^ 1], i % 2 ? ACCENT : ACCENT2, "#FFD36E");
    } else {
      s.result = { title: "Checkmate", sub: "The CPU wins this one", won: false, draw: false, score: consolation(s) };
      snd.play("lose");
    }
    s.shake = 0.35;
  } else {
    const why: Record<string, string> = {
      stalemate: "Stalemate", insufficient: "Insufficient material", fifty: "50-move rule", threefold: "Threefold repetition",
    };
    s.result = { title: "Draw", sub: why[outcome] ?? "Draw", won: false, draw: true, score: 300 };
    snd.play("levelup");
  }
  api.setScore(s.result.score);
  s.end = END_HOLD;
  s.job = null;
}

function burst(s: S, sq: number, c1: string, c2: string) {
  const [x, y] = sqXY(s, sq);
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 260;
    s.particles.push({
      x: x + SQ / 2, y: y + SQ / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
      life: 0, max: 0.45 + Math.random() * 0.4, color: i % 3 ? c1 : c2, size: 2 + Math.random() * 4,
    });
  }
}

/* ---------- input ---------- */

function pick(s: S, sq: number, api: CanvasApi) {
  // Click / Enter on a square: select, move or reselect.
  if (!playerTurn(s)) { if (!s.result) api.ctx.sound.play("tick"); return; }
  const p = s.pos.board[sq];
  if (s.sel >= 0 && sq !== s.sel) {
    if (tryMove(s, s.sel, sq, api, false)) return;
    if (p && colorOf(p) === s.player) { select(s, sq, api); return; }
    api.ctx.sound.play("error");
    s.sel = -1;
    return;
  }
  if (p && colorOf(p) === s.player) {
    if (s.sel === sq) { s.sel = -1; return; }
    select(s, sq, api);
  } else if (p || s.sel < 0) api.ctx.sound.play("error");
}

function select(s: S, sq: number, api: CanvasApi) {
  s.sel = sq;
  if (!movesFrom(s, sq).length) api.ctx.sound.play("error");
  else api.ctx.sound.play("select");
}

function promoTiles(s: S): { x: number; y: number; type: number }[] {
  if (!s.promo) return [];
  const [x, y0] = sqXY(s, s.promo.to);
  const down = y0 < BY + BOARD / 2;
  return PROMO_ORDER.map((type, i) => ({ x, y: y0 + (down ? i : -i) * SQ, type }));
}

function choosePromo(s: S, type: number, api: CanvasApi) {
  if (!s.promo) return;
  const m = s.st.moves.find((x) => moveFrom(x) === s.promo!.from && moveTo(x) === s.promo!.to && movePromo(x) === type);
  if (m) applyMove(s, m, api, true);
}

function cancelPromo(s: S, api: CanvasApi) {
  s.promo = null; s.sel = -1;
  api.ctx.sound.play("click");
}

/* ---------- game ---------- */

const game = canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init() {
    const player = runIndex % 2 === 0 ? WHITE : BLACK;
    runIndex++;
    return newState(player);
  },

  onKeyDown(s, key, api) {
    if (s.result) return;
    s.showCursor = true;
    const k = key.length === 1 ? key.toLowerCase() : key;
    if (s.promo) {
      if (k in PIECE_KEYS) choosePromo(s, PIECE_KEYS[k], api);
      else if (k === "ArrowUp" || k === "ArrowLeft") { s.promo.choice = (s.promo.choice + 3) % 4; api.ctx.sound.play("tick"); }
      else if (k === "ArrowDown" || k === "ArrowRight") { s.promo.choice = (s.promo.choice + 1) % 4; api.ctx.sound.play("tick"); }
      else if (k === "Enter" || k === " ") choosePromo(s, PROMO_ORDER[s.promo.choice], api);
      else if (k === "Backspace" || k === "x" || k === "Delete") cancelPromo(s, api);
      return;
    }
    const f = fileOf(s.cursor), r = rankOf(s.cursor);
    const up = s.player === WHITE ? 1 : -1, right = s.player === WHITE ? 1 : -1;
    let nf = f, nr = r;
    if (k === "ArrowUp" || k === "w") nr += up;
    else if (k === "ArrowDown" || k === "s") nr -= up;
    else if (k === "ArrowLeft" || k === "a") nf -= right;
    else if (k === "ArrowRight" || k === "d") nf += right;
    else if (k === "Enter" || k === " ") { pick(s, s.cursor, api); return; }
    else if (k === "Backspace" || k === "x" || k === "Delete") { if (s.sel >= 0) { s.sel = -1; api.ctx.sound.play("click"); } return; }
    else return;
    nf = clamp(nf, 0, 7); nr = clamp(nr, 0, 7);
    const next = nr * 8 + nf;
    if (next !== s.cursor) {
      s.cursor = next;
      if (s.t - s.lastTick > 0.04) { api.ctx.sound.play("tick"); s.lastTick = s.t; }
    }
  },

  onPointerDown(s, p, api) {
    s.showCursor = false;
    if (s.result) return;
    if (s.promo) {
      const tile = promoTiles(s).find((t) => p.x >= t.x && p.x < t.x + SQ && p.y >= t.y && p.y < t.y + SQ);
      if (tile) choosePromo(s, tile.type, api); else cancelPromo(s, api);
      return;
    }
    const sq = xySq(s, p.x, p.y);
    if (sq < 0) return;
    s.cursor = sq;
    const piece = s.pos.board[sq];
    if (playerTurn(s) && piece && colorOf(piece) === s.player && sq !== s.sel) {
      select(s, sq, api);
      s.drag = { sq, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, wasSelected: false };
      return;
    }
    if (playerTurn(s) && sq === s.sel) {
      s.drag = { sq, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, wasSelected: true };
      return;
    }
    pick(s, sq, api);
  },

  onPointerMove(s, p) {
    s.hover = xySq(s, p.x, p.y);
    const d = s.drag;
    if (!d) return;
    d.x = p.x; d.y = p.y;
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) > 8) d.moved = true;
  },

  onPointerUp(s, p, api) {
    const d = s.drag;
    if (!d) return;
    s.drag = null;
    if (!playerTurn(s)) return;
    const target = xySq(s, p.x, p.y);
    if (d.moved) {
      if (target === d.sq || target < 0) return; // dropped back: keep selection
      if (!tryMove(s, d.sq, target, api, true)) api.ctx.sound.play("error");
      return;
    }
    if (d.wasSelected) s.sel = -1; // second tap on the same piece deselects
  },

  update(s, dt, api) {
    s.t += dt;
    s.intro = Math.max(0, s.intro - dt);
    s.checkFlash = Math.max(0, s.checkFlash - dt * 1.4);
    s.shake = Math.max(0, s.shake - dt);
    for (const a of s.anims) a.t += dt;
    s.anims = s.anims.filter((a) => a.t < a.dur);
    for (const g of s.ghosts) g.t += dt;
    s.ghosts = s.ghosts.filter((g) => g.t < 0.35);
    for (const q of s.particles) { q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 520 * dt; q.vx *= 0.98; }
    s.particles = s.particles.filter((q) => q.life < q.max);

    if (s.result) {
      s.end -= dt;
      if (s.end <= 0) api.end({ score: s.result.score, won: s.result.won });
      return;
    }

    // CPU turn: think in ~10ms slices so the frame never stalls.
    if (s.pos.side !== s.player && !s.st.over) {
      if (s.player === BLACK && s.intro > 0.6) return;
      if (s.anims.length) return;
      if (!s.job) { s.job = new SearchJob(s.pos, api.ctx.difficulty); s.think = 0; }
      s.think += dt;
      // Adaptive slice: shrink when frames run long (slow device), grow back when there is headroom.
      if (dt > 0.021) s.slice = Math.max(3, s.slice - 1);
      else if (dt < 0.018) s.slice = Math.min(11, s.slice + 0.5);
      const done = s.job.step(s.slice);
      if (done && s.think >= MIN_THINK) {
        const m = s.job.result;
        s.job = null;
        applyMove(s, m, api);
      }
    }
  },

  render(s, g, api) {
    // Ambient background glow.
    const bg = g.createRadialGradient(BX + BOARD / 2, BY + BOARD / 2, 80, BX + BOARD / 2, BY + BOARD / 2, 760);
    bg.addColorStop(0, "#1A1840"); bg.addColorStop(1, PALETTE.bg);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);

    g.save();
    if (s.shake > 0) g.translate((Math.random() - 0.5) * s.shake * 14, (Math.random() - 0.5) * s.shake * 14);
    drawBoard(s, g);
    drawPieces(s, g);
    g.restore();
    // Narrow stages (phones) get a compact, large-type panel.
    if (api.ctx.container.clientWidth < 700) drawPanelCompact(s, g); else drawPanel(s, g);
    drawOverlays(s, g);
  },
});

/* ---------- rendering ---------- */

function drawBoard(s: S, g: CanvasRenderingContext2D) {
  // Frame with glow.
  g.save();
  g.shadowColor = "rgba(124,108,255,0.55)"; g.shadowBlur = 28;
  const frame = g.createLinearGradient(BX, BY, BX + BOARD, BY + BOARD);
  frame.addColorStop(0, ACCENT); frame.addColorStop(1, ACCENT2);
  g.fillStyle = frame;
  g.beginPath(); g.roundRect(BX - 7, BY - 7, BOARD + 14, BOARD + 14, 14); g.fill();
  g.restore();
  g.fillStyle = "#0E1124";
  g.beginPath(); g.roundRect(BX - 4, BY - 4, BOARD + 8, BOARD + 8, 11); g.fill();

  g.save();
  g.beginPath(); g.roundRect(BX, BY, BOARD, BOARD, 8); g.clip();
  for (let sq = 0; sq < 64; sq++) {
    const [x, y] = sqXY(s, sq);
    g.fillStyle = (fileOf(sq) + rankOf(sq)) % 2 ? LIGHT : DARK;
    g.fillRect(x, y, SQ, SQ);
  }
  // Soft sheen.
  const sheen = g.createLinearGradient(BX, BY, BX + BOARD, BY + BOARD);
  sheen.addColorStop(0, "rgba(255,255,255,0.10)"); sheen.addColorStop(0.5, "rgba(255,255,255,0)"); sheen.addColorStop(1, "rgba(20,10,60,0.12)");
  g.fillStyle = sheen; g.fillRect(BX, BY, BOARD, BOARD);

  // Last move.
  if (s.lastMove) {
    for (const sq of [moveFrom(s.lastMove), moveTo(s.lastMove)]) {
      const [x, y] = sqXY(s, sq);
      g.fillStyle = "rgba(255,196,84,0.42)";
      g.fillRect(x, y, SQ, SQ);
    }
  }
  // Selection.
  if (s.sel >= 0) {
    const [x, y] = sqXY(s, s.sel);
    g.fillStyle = "rgba(124,108,255,0.55)";
    g.fillRect(x, y, SQ, SQ);
  }
  // Hover over own movable piece (mouse).
  if (s.hover >= 0 && !s.drag && playerTurn(s) && s.hover !== s.sel) {
    const p = s.pos.board[s.hover];
    if (p && colorOf(p) === s.player) {
      const [x, y] = sqXY(s, s.hover);
      g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(x, y, SQ, SQ);
    }
  }
  // Check glow.
  if (s.st.check) {
    const k = s.pos.kings[s.pos.side];
    const [x, y] = sqXY(s, k);
    const pulse = 0.65 + 0.35 * Math.sin(s.t * 7) + s.checkFlash * 0.5;
    const rg = g.createRadialGradient(x + SQ / 2, y + SQ / 2, 4, x + SQ / 2, y + SQ / 2, SQ * 0.75);
    rg.addColorStop(0, `rgba(255,60,90,${0.85 * Math.min(1, pulse)})`);
    rg.addColorStop(0.55, `rgba(255,40,80,${0.45 * Math.min(1, pulse)})`);
    rg.addColorStop(1, "rgba(255,40,80,0)");
    g.fillStyle = rg; g.fillRect(x - SQ / 2, y - SQ / 2, SQ * 2, SQ * 2);
  }
  // Coordinates.
  g.font = "700 15px system-ui, sans-serif";
  for (let i = 0; i < 8; i++) {
    const bottomSq = xySq(s, BX + i * SQ + 1, BY + 7 * SQ + 1);
    g.fillStyle = (fileOf(bottomSq) + rankOf(bottomSq)) % 2 ? DARK : LIGHT;
    g.textAlign = "right"; g.textBaseline = "alphabetic";
    g.fillText(String.fromCharCode(97 + fileOf(bottomSq)), BX + i * SQ + SQ - 6, BY + BOARD - 6);
    const leftSq = xySq(s, BX + 1, BY + i * SQ + 1);
    g.fillStyle = (fileOf(leftSq) + rankOf(leftSq)) % 2 ? DARK : LIGHT;
    g.textAlign = "left"; g.textBaseline = "top";
    g.fillText(String(rankOf(leftSq) + 1), BX + 6, BY + i * SQ + 5);
  }
  g.textBaseline = "alphabetic";

  // Legal targets.
  if (s.sel >= 0 && playerTurn(s)) {
    const seen = new Set<number>();
    for (const m of movesFrom(s, s.sel)) {
      const to = moveTo(m);
      if (seen.has(to)) continue;
      seen.add(to);
      const [x, y] = sqXY(s, to);
      const hot = s.drag?.moved && xySq(s, s.drag.x, s.drag.y) === to;
      if (hot) { g.fillStyle = "rgba(124,108,255,0.35)"; g.fillRect(x, y, SQ, SQ); }
      if (moveFlags(m) & F_CAPTURE) {
        g.strokeStyle = "rgba(40,28,110,0.55)"; g.lineWidth = 7;
        g.beginPath(); g.arc(x + SQ / 2, y + SQ / 2, SQ / 2 - 6, 0, Math.PI * 2); g.stroke();
      } else {
        g.fillStyle = "rgba(40,28,110,0.42)";
        g.beginPath(); g.arc(x + SQ / 2, y + SQ / 2, SQ * 0.15, 0, Math.PI * 2); g.fill();
      }
    }
  }
  g.restore();

  // Keyboard cursor.
  if (s.showCursor && !s.result) {
    const [x, y] = sqXY(s, s.cursor);
    g.save();
    g.strokeStyle = ACCENT2; g.lineWidth = 4; g.shadowColor = ACCENT2; g.shadowBlur = 14;
    g.beginPath(); g.roundRect(x + 3, y + 3, SQ - 6, SQ - 6, 10); g.stroke();
    g.restore();
  }
}

function drawPieces(s: S, g: CanvasRenderingContext2D) {
  const animating = new Set(s.anims.map((a) => a.to));
  for (const gh of s.ghosts) {
    const [x, y] = sqXY(s, gh.sq);
    const k = gh.t / 0.35;
    drawPiece(g, typeOf(gh.piece), colorOf(gh.piece), x + SQ / 2, y + SQ / 2 + k * 8, SQ * (1 - k * 0.3), 1 - k, false);
  }
  for (let sq = 0; sq < 64; sq++) {
    const p = s.pos.board[sq];
    if (!p || animating.has(sq)) continue;
    if (s.drag?.moved && s.drag.sq === sq) {
      const [x, y] = sqXY(s, sq);
      drawPiece(g, typeOf(p), colorOf(p), x + SQ / 2, y + SQ / 2, SQ, 0.3, false);
      continue;
    }
    if (s.promo && s.promo.from === sq) continue;
    const [x, y] = sqXY(s, sq);
    drawPiece(g, typeOf(p), colorOf(p), x + SQ / 2, y + SQ / 2, SQ);
  }
  for (const a of s.anims) {
    const [x0, y0] = sqXY(s, a.from), [x1, y1] = sqXY(s, a.to);
    const k = ease(a.t / a.dur);
    const lift = Math.sin(k * Math.PI) * 6;
    drawPiece(g, typeOf(a.piece), colorOf(a.piece), x0 + (x1 - x0) * k + SQ / 2, y0 + (y1 - y0) * k + SQ / 2 - lift, SQ * (1 + lift / 100));
  }
  for (const q of s.particles) {
    const k = 1 - q.life / q.max;
    g.globalAlpha = k;
    g.fillStyle = q.color;
    g.beginPath(); g.arc(q.x, q.y, q.size * (0.5 + k * 0.5), 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  if (s.drag?.moved) {
    const p = s.pos.board[s.drag.sq];
    if (p) {
      g.save();
      g.shadowColor = "rgba(0,0,0,0.45)"; g.shadowBlur = 18; g.shadowOffsetY = 10;
      drawPiece(g, typeOf(p), colorOf(p), s.drag.x, s.drag.y - 8, SQ * 1.15, 1, false);
      g.restore();
    }
  }
  // Promotion picker.
  if (s.promo) {
    g.fillStyle = "rgba(9,11,20,0.45)";
    g.fillRect(BX, BY, BOARD, BOARD);
    const tiles = promoTiles(s);
    tiles.forEach((t, i) => {
      const active = s.promo!.choice === i;
      g.save();
      g.shadowColor = active ? ACCENT2 : "rgba(0,0,0,0.5)"; g.shadowBlur = active ? 22 : 12;
      const tg = g.createLinearGradient(t.x, t.y, t.x, t.y + SQ);
      tg.addColorStop(0, active ? "#F2F0FF" : "#E3E6F7"); tg.addColorStop(1, active ? "#CFC6FF" : "#B9C0E0");
      g.fillStyle = tg;
      g.beginPath(); g.roundRect(t.x + 3, t.y + 3, SQ - 6, SQ - 6, 14); g.fill();
      g.restore();
      if (active) { g.strokeStyle = ACCENT; g.lineWidth = 3; g.beginPath(); g.roundRect(t.x + 3, t.y + 3, SQ - 6, SQ - 6, 14); g.stroke(); }
      drawPiece(g, t.type, s.player, t.x + SQ / 2, t.y + SQ / 2 + 2, SQ * 0.82, 1, false);
      g.fillStyle = "#3B3F66"; g.font = "800 13px system-ui, sans-serif"; g.textAlign = "right";
      g.fillText("QNRB"[i], t.x + SQ - 10, t.y + SQ - 9);
    });
    g.textAlign = "left";
  }
}

function card(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, glow: string | null) {
  g.save();
  if (glow) { g.shadowColor = glow; g.shadowBlur = 20; }
  g.fillStyle = PALETTE.card;
  g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
  g.restore();
  g.strokeStyle = glow ?? "rgba(150,158,179,0.16)";
  g.lineWidth = glow ? 2 : 1;
  g.beginPath(); g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 14); g.stroke();
}

function drawTray(g: CanvasRenderingContext2D, pieces: number[], x: number, y: number, maxW: number, diff: number) {
  const sorted = [...pieces].sort((a, b) => PIECE_VALUE[typeOf(b)] - PIECE_VALUE[typeOf(a)] || typeOf(b) - typeOf(a));
  const n = sorted.length;
  let groups = 0;
  for (let i = 1; i < n; i++) if (typeOf(sorted[i]) !== typeOf(sorted[i - 1])) groups++;
  const ICON = 22, GAP = 4, LABEL = diff > 0 ? 30 : 0;
  // Spread icons over the space left of the "+N" label, overlapping when there are many.
  const step = n > 1 ? Math.min(16, (maxW - LABEL - ICON - groups * GAP) / (n - 1)) : 0;
  let cx = x;
  for (let i = 0; i < n; i++) {
    if (i > 0) cx += step + (typeOf(sorted[i]) !== typeOf(sorted[i - 1]) ? GAP : 0);
    drawPiece(g, typeOf(sorted[i]), colorOf(sorted[i]), cx + ICON / 2, y - 2, 36, 1, false);
  }
  if (diff > 0) {
    g.fillStyle = PALETTE.green; g.font = "800 15px system-ui, sans-serif"; g.textAlign = "left";
    g.fillText(`+${diff}`, n ? cx + ICON + 4 : x, y + 5);
  }
  if (!n) {
    g.fillStyle = "rgba(150,158,179,0.5)"; g.font = "500 12px system-ui, sans-serif"; g.textAlign = "left";
    g.fillText("No captures yet", x, y + 4);
  }
}

function avatar(g: CanvasRenderingContext2D, x: number, y: number, color: number, cpu: boolean) {
  const ring = g.createLinearGradient(x - 20, y - 20, x + 20, y + 20);
  ring.addColorStop(0, ACCENT); ring.addColorStop(1, ACCENT2);
  g.fillStyle = ring;
  g.beginPath(); g.arc(x, y, 21, 0, Math.PI * 2); g.fill();
  g.fillStyle = color === WHITE ? "#EEF0FF" : "#1A1D33";
  g.beginPath(); g.arc(x, y, 18, 0, Math.PI * 2); g.fill();
  drawPiece(g, cpu ? KNIGHT : KING, color, x, y + 1, 30, 1, false);
}

function statusText(s: S): [string, string, string] {
  const youTurn = !s.result && s.pos.side === s.player;
  if (s.result) return [s.result.title, s.result.sub, s.result.won ? PALETTE.green : s.result.draw ? PALETTE.amber : PALETTE.red];
  if (s.promo) return ["Choose a piece", "Q · R · B · N", ACCENT2];
  if (youTurn) return s.st.check ? ["Check! Defend", "Your king is attacked", PALETTE.red] : ["Your move", "", ACCENT2];
  return s.st.check ? ["CPU in check", "", PALETTE.amber] : ["CPU thinking…", "", PALETTE.muted];
}

/** Phone-sized stage: fewer, much larger elements so the panel stays readable. */
function drawPanelCompact(s: S, g: CanvasRenderingContext2D) {
  const cpu = s.player ^ 1;
  const cpuTurn = !s.result && s.pos.side === cpu;
  const youTurn = !s.result && s.pos.side === s.player;
  const matYou = materialOf(s.captured[s.player]), matCpu = materialOf(s.captured[cpu]);
  const diffLine = (d: number, y: number) => {
    g.textAlign = "left";
    g.font = "900 34px system-ui, sans-serif";
    g.fillStyle = d > 0 ? PALETTE.green : "rgba(150,158,179,0.6)";
    g.fillText(d > 0 ? `+${d}` : "=", PX + 18, y);
  };
  const who = (y: number, color: number, isCpu: boolean, glow: string | null, label: string, diff: number) => {
    card(g, PX, y, PW, 176, glow);
    g.save(); g.translate(PX + 46, y + 50); g.scale(1.45, 1.45); avatar(g, 0, 0, color, isCpu); g.restore();
    g.textAlign = "left"; g.fillStyle = PALETTE.text; g.font = "900 32px system-ui, sans-serif";
    g.fillText(label, PX + 86, y + 62);
    g.fillStyle = color === WHITE ? "#EEF0FF" : "#1A1D33";
    g.strokeStyle = color === WHITE ? "#EEF0FF" : ACCENT2; g.lineWidth = 2;
    g.beginPath(); g.roundRect(PX + 14, y + 96, PW - 28, 30, 15); g.fill(); g.stroke();
    g.fillStyle = color === WHITE ? "#1A1D33" : "#EEF0FF"; g.font = "900 20px system-ui, sans-serif"; g.textAlign = "center";
    g.fillText(color === WHITE ? "WHITE" : "BLACK", PX + PW / 2, y + 118);
    diffLine(diff, y + 160);
  };
  who(16, cpu, true, cpuTurn ? "rgba(56,200,255,0.7)" : null, "CPU", matCpu - matYou);
  if (cpuTurn) {
    for (let i = 0; i < 3; i++) {
      const a = 0.3 + 0.7 * Math.max(0, Math.sin(s.t * 6 - i * 0.8));
      g.fillStyle = `rgba(56,200,255,${a})`;
      g.beginPath(); g.arc(PX + PW - 60 + i * 20, 168, 6, 0, Math.PI * 2); g.fill();
    }
  }
  const [msg, , col] = statusText(s);
  card(g, PX, 204, PW, 190, null);
  g.textAlign = "center"; g.fillStyle = col; g.font = "900 34px system-ui, sans-serif";
  const words = msg.split(" ");
  const l1 = words.slice(0, Math.ceil(words.length / 2)).join(" "), l2 = words.slice(Math.ceil(words.length / 2)).join(" ");
  g.fillText(l1, PX + PW / 2, l2 ? 290 : 308);
  if (l2) g.fillText(l2, PX + PW / 2, 330);
  card(g, PX, 402, PW, 190, null);
  g.fillStyle = PALETTE.muted; g.font = "800 20px system-ui, sans-serif";
  g.fillText("LAST MOVE", PX + PW / 2, 446);
  if (s.sans.length) {
    const i = s.sans.length - 1;
    g.fillStyle = PALETTE.text; g.font = "900 40px system-ui, sans-serif";
    g.fillText(s.sans[i], PX + PW / 2, 512);
    g.fillStyle = PALETTE.muted; g.font = "700 22px system-ui, sans-serif";
    g.fillText(`${Math.floor(i / 2) + 1}${i % 2 ? "…" : "."} ${(i % 2 ? BLACK : WHITE) === s.player ? "You" : "CPU"}`, PX + PW / 2, 558);
  } else {
    g.fillStyle = PALETTE.muted; g.font = "800 30px system-ui, sans-serif";
    g.fillText("—", PX + PW / 2, 512);
  }
  who(600, s.player, false, youTurn ? "rgba(124,108,255,0.8)" : null, "You", matYou - matCpu);
  g.textAlign = "left";
}

function drawPanel(s: S, g: CanvasRenderingContext2D) {
  const cpu = s.player ^ 1;
  const cpuTurn = !s.result && s.pos.side === cpu;
  const youTurn = !s.result && s.pos.side === s.player;
  const matYou = materialOf(s.captured[s.player]), matCpu = materialOf(s.captured[cpu]);
  const colorName = (c: number) => (c === WHITE ? "White" : "Black");
  const diffName = (d: string) => (d === "EASY" ? "Easy" : d === "HARD" ? "Hard" : "Medium");

  // CPU card.
  card(g, PX, 16, PW, 118, cpuTurn ? "rgba(56,200,255,0.7)" : null);
  avatar(g, PX + 32, 52, cpu, true);
  g.textAlign = "left";
  g.fillStyle = PALETTE.text; g.font = "800 17px system-ui, sans-serif";
  g.fillText("Nexus CPU", PX + 60, 48);
  g.fillStyle = PALETTE.muted; g.font = "600 13px system-ui, sans-serif";
  g.fillText(`${diffName(gameDifficulty)} · ${colorName(cpu)}`, PX + 60, 67);
  if (cpuTurn) {
    for (let i = 0; i < 3; i++) {
      const a = 0.3 + 0.7 * Math.max(0, Math.sin(s.t * 6 - i * 0.8));
      g.fillStyle = `rgba(56,200,255,${a})`;
      g.beginPath(); g.arc(PX + PW - 36 + i * 10, 30, 3.2, 0, Math.PI * 2); g.fill();
    }
  }
  drawTray(g, s.captured[cpu], PX + 14, 106, PW - 28, matCpu - matYou);

  // Status.
  const [msg, , col] = statusText(s);
  card(g, PX, 146, PW, 64, null);
  g.textAlign = "center";
  g.fillStyle = col; g.font = "800 19px system-ui, sans-serif";
  g.fillText(msg, PX + PW / 2, 175);
  g.fillStyle = PALETTE.muted; g.font = "600 12px system-ui, sans-serif";
  const moveNo = Math.ceil(Math.max(1, s.sans.length) / 2);
  g.fillText(s.result ? s.result.sub : `Move ${moveNo} · ${colorName(s.pos.side)} to play`, PX + PW / 2, 196);

  // Move list.
  const LY = 222, LH = 424;
  card(g, PX, LY, PW, LH, null);
  g.textAlign = "left";
  g.fillStyle = PALETTE.muted; g.font = "800 11px system-ui, sans-serif";
  g.fillText("M O V E S", PX + 14, LY + 22);
  const rows = Math.ceil(s.sans.length / 2);
  const ROW = 23, maxRows = Math.floor((LH - 40) / ROW);
  const first = Math.max(0, rows - maxRows);
  for (let r = first; r < rows; r++) {
    const y = LY + 46 + (r - first) * ROW;
    if (r % 2 === 0) { g.fillStyle = "rgba(255,255,255,0.03)"; g.fillRect(PX + 6, y - 16, PW - 12, ROW); }
    g.fillStyle = "rgba(150,158,179,0.7)"; g.font = "600 13px system-ui, sans-serif";
    g.fillText(`${r + 1}.`, PX + 12, y);
    for (let c = 0; c < 2; c++) {
      const i = r * 2 + c;
      if (i >= s.sans.length) break;
      const x = PX + 46 + c * 66;
      const last = i === s.sans.length - 1;
      if (last) {
        g.fillStyle = "rgba(124,108,255,0.35)";
        g.beginPath(); g.roundRect(x - 5, y - 15, 64, 20, 6); g.fill();
      }
      const mine = (i % 2 === 0 ? WHITE : BLACK) === s.player;
      g.fillStyle = last ? "#FFFFFF" : mine ? "#E4E7F5" : "#B4BBD3";
      g.font = `${last ? 800 : 600} 14px system-ui, sans-serif`;
      g.fillText(s.sans[i], x, y);
    }
  }
  if (!s.sans.length) {
    g.fillStyle = "rgba(150,158,179,0.55)"; g.font = "500 13px system-ui, sans-serif";
    g.fillText(s.player === WHITE ? "You open the game." : "The CPU opens.", PX + 14, LY + 50);
  }

  // Player card.
  const YY = 658;
  card(g, PX, YY, PW, 126, youTurn ? "rgba(124,108,255,0.8)" : null);
  avatar(g, PX + 32, YY + 36, s.player, false);
  g.textAlign = "left";
  g.fillStyle = PALETTE.text; g.font = "800 17px system-ui, sans-serif";
  g.fillText("You", PX + 60, YY + 32);
  // Colour chip.
  g.fillStyle = s.player === WHITE ? "#EEF0FF" : "#1A1D33";
  g.strokeStyle = s.player === WHITE ? "#EEF0FF" : ACCENT2; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(PX + 60, YY + 40, 62, 20, 10); g.fill(); g.stroke();
  g.fillStyle = s.player === WHITE ? "#1A1D33" : "#EEF0FF"; g.font = "800 11px system-ui, sans-serif"; g.textAlign = "center";
  g.fillText(colorName(s.player).toUpperCase(), PX + 91, YY + 54);
  g.textAlign = "left";
  drawTray(g, s.captured[s.player], PX + 14, YY + 92, PW - 28, matYou - matCpu);
  g.fillStyle = "rgba(150,158,179,0.6)"; g.font = "600 11px system-ui, sans-serif";
  g.fillText(`Moves played: ${s.playerMoves}`, PX + 14, YY + 117);
}

function drawOverlays(s: S, g: CanvasRenderingContext2D) {
  const cx = BX + BOARD / 2, cy = BY + BOARD / 2;
  if (s.intro > 0 && !s.result) {
    const a = Math.min(1, s.intro / 0.4);
    g.save();
    g.globalAlpha = a;
    g.fillStyle = "rgba(9,11,20,0.72)";
    g.beginPath(); g.roundRect(cx - 190, cy - 62, 380, 124, 20); g.fill();
    g.strokeStyle = s.player === WHITE ? "#EEF0FF" : ACCENT2; g.lineWidth = 2; g.stroke();
    drawPiece(g, KING, s.player, cx - 130, cy, 84, 1, false);
    g.textAlign = "left";
    g.fillStyle = PALETTE.muted; g.font = "700 15px system-ui, sans-serif";
    g.fillText("THIS GAME", cx - 70, cy - 16);
    g.fillStyle = PALETTE.text; g.font = "800 32px system-ui, sans-serif";
    g.fillText(`You play ${s.player === WHITE ? "White" : "Black"}`, cx - 70, cy + 22);
    g.restore();
  }
  if (s.result) {
    const k = ease((END_HOLD - s.end) / 0.4);
    g.save();
    g.globalAlpha = k;
    g.fillStyle = "rgba(9,11,20,0.55)";
    g.fillRect(BX, BY, BOARD, BOARD);
    const col = s.result.won ? PALETTE.green : s.result.draw ? PALETTE.amber : PALETTE.red;
    g.shadowColor = col; g.shadowBlur = 30;
    g.fillStyle = "rgba(16,19,38,0.94)";
    g.beginPath(); g.roundRect(cx - 220, cy - 90 + (1 - k) * 30, 440, 180, 24); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = col; g.lineWidth = 2.5; g.stroke();
    g.textAlign = "center";
    g.fillStyle = col; g.font = "900 44px system-ui, sans-serif";
    g.fillText(s.result.title, cx, cy - 22 + (1 - k) * 30);
    g.fillStyle = PALETTE.text; g.font = "700 20px system-ui, sans-serif";
    g.fillText(s.result.sub, cx, cy + 14 + (1 - k) * 30);
    g.fillStyle = PALETTE.muted; g.font = "700 17px system-ui, sans-serif";
    g.fillText(`Score ${s.result.score}`, cx, cy + 50 + (1 - k) * 30);
    g.restore();
  }
  g.textAlign = "left";
}

// The difficulty label is needed while rendering; captured at create time.
let gameDifficulty = "NORMAL";

const chess: GameModule = {
  create(ctx): GameInstance {
    runIndex = 0; // first game of a session: player has White; colours alternate on each restart
    gameDifficulty = ctx.difficulty;
    return game.create(ctx);
  },
};

export default chess;
