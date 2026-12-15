import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";
import { COLS, ROWS, cpuMove, emptyBoard, findWin, isFull, landingRow, type Board, type CpuLevel } from "./rules";

/**
 * Four in a Row vs CPU – first to 2 games (at most 5). You are amber, the CPU is red; the starter alternates.
 * Score per game won: 200 + 10 for every one of your 21 discs left unused. Draw: 60. Winning the match: +300.
 * Everything is multiplied by the difficulty (Easy ×0.6, Medium ×1, Hard ×1.5).
 */
const W = 560, H = 480, CELL = 56, OX = (W - COLS * CELL) / 2, OY = 112;
const GAMES_TO_WIN = 2, MAX_GAMES = 5;
const AMBER = PALETTE.amber, RED = PALETTE.red;

interface Falling { col: number; row: number; y: number; v: number; who: 0 | 1 }
interface S {
  board: Board;
  turn: 0 | 1;
  starter: 0 | 1;
  cursor: number;
  hover: number | null;
  falling: Falling | null;
  winLine: number[] | null;
  wins: number; losses: number; draws: number;
  myMoves: number;
  score: number;
  cpuTimer: number;
  roundOver: number;
  message: string;
  pulse: number;
}

const mult = (d: string) => (d === "EASY" ? 0.6 : d === "HARD" ? 1.5 : 1);
const levelName = (d: string) => (d === "EASY" ? "Easy" : d === "HARD" ? "Hard" : "Medium");

function newGame(s: S) {
  s.board = emptyBoard();
  s.turn = s.starter;
  s.falling = null;
  s.winLine = null;
  s.roundOver = 0;
  s.myMoves = 0;
  s.cpuTimer = 0.7;
  s.message = s.turn === 0 ? "Your move – drop a disc" : "CPU starts this game…";
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init() {
    const s = { starter: 0, cursor: 3, hover: null, wins: 0, losses: 0, draws: 0, score: 0, pulse: 0 } as unknown as S;
    newGame(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (!canPlay(s)) return;
    const prev = s.cursor;
    if (key === "ArrowLeft" || key === "a") s.cursor = (s.cursor + COLS - 1) % COLS;
    else if (key === "ArrowRight" || key === "d") s.cursor = (s.cursor + 1) % COLS;
    else if (key === " " || key === "Enter" || key === "ArrowDown" || key === "s") drop(s, s.cursor, 0, api);
    else if (/^[1-7]$/.test(key)) { s.cursor = Number(key) - 1; drop(s, s.cursor, 0, api); }
    if (s.cursor !== prev) { s.hover = null; api.ctx.sound.play("tick"); }
  },
  onPointerMove(s, p) {
    const c = Math.floor((p.x - OX) / CELL);
    s.hover = c >= 0 && c < COLS && p.y > OY - 60 && p.y < OY + ROWS * CELL ? c : null;
    if (s.hover !== null) s.cursor = s.hover;
  },
  onPointerDown(s, p, api) {
    const c = Math.floor((p.x - OX) / CELL);
    if (!canPlay(s) || c < 0 || c >= COLS || p.y < OY - 60 || p.y > OY + ROWS * CELL + 10) return;
    s.cursor = c;
    drop(s, c, 0, api);
  },
  update(s, dt, api) {
    s.pulse += dt;
    if (s.falling) {
      const f = s.falling;
      f.v += 2600 * dt;
      f.y += f.v * dt;
      const target = OY + f.row * CELL + CELL / 2;
      if (f.y >= target) land(s, api);
      return;
    }
    if (s.roundOver) {
      s.roundOver -= dt;
      if (s.roundOver <= 0) nextGame(s, api);
      return;
    }
    if (s.turn === 1) {
      s.cpuTimer -= dt;
      if (s.cpuTimer <= 0) drop(s, cpuMove(s.board, api.ctx.difficulty as CpuLevel), 1, api);
    }
  },
  render(s, g, api) {
    // Scoreboard
    g.font = "700 26px system-ui, sans-serif";
    g.fillStyle = PALETTE.text;
    g.textAlign = "right";
    g.fillText(`You ${s.wins}`, W / 2 - 50, 44);
    g.textAlign = "left";
    g.fillText(`${s.losses} CPU`, W / 2 + 50, 44);
    g.textAlign = "center";
    g.fillStyle = PALETTE.muted;
    g.font = "500 14px system-ui, sans-serif";
    g.fillText(`${s.draws} drawn`, W / 2, 41);
    g.fillText(`First to ${GAMES_TO_WIN} games · CPU: ${levelName(api.ctx.difficulty)}`, W / 2, 66);
    disc(g, W / 2 - 150, 36, 10, AMBER);
    disc(g, W / 2 + 150, 36, 10, RED);

    // Turn line / preview disc
    const playing = canPlay(s);
    g.font = "600 16px system-ui, sans-serif";
    g.fillStyle = s.roundOver ? AMBER : s.turn === 0 ? PALETTE.text : PALETTE.muted;
    if (!playing || s.falling) g.fillText(s.message, W / 2, 92);
    if (playing && !s.falling) {
      const x = OX + s.cursor * CELL + CELL / 2;
      disc(g, x, OY - 26, CELL * 0.38, AMBER, 0.55 + 0.25 * Math.sin(s.pulse * 5));
    }

    // Board body
    g.fillStyle = "#1f3fbf";
    g.beginPath(); g.roundRect(OX - 12, OY - 8, COLS * CELL + 24, ROWS * CELL + 16, 16); g.fill();
    if (playing && !s.falling) {
      g.fillStyle = "rgba(255,255,255,0.07)";
      g.fillRect(OX + s.cursor * CELL + 3, OY - 4, CELL - 6, ROWS * CELL + 8);
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c, x = OX + c * CELL + CELL / 2, y = OY + r * CELL + CELL / 2;
      g.fillStyle = "#070912";
      g.beginPath(); g.arc(x, y, CELL * 0.4, 0, Math.PI * 2); g.fill();
      const v = s.board[i];
      if (v !== null) disc(g, x, y, CELL * 0.36, v === 0 ? AMBER : RED);
      if (s.winLine?.includes(i)) {
        g.strokeStyle = "#ffffff"; g.lineWidth = 4;
        g.globalAlpha = 0.6 + 0.4 * Math.sin(s.pulse * 8);
        g.beginPath(); g.arc(x, y, CELL * 0.38, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
      }
    }
    if (s.falling) {
      const f = s.falling;
      g.save();
      g.beginPath(); g.rect(OX - 12, OY - 60, COLS * CELL + 24, ROWS * CELL + 70); g.clip();
      disc(g, OX + f.col * CELL + CELL / 2, f.y, CELL * 0.36, f.who === 0 ? AMBER : RED);
      g.restore();
    }
    // Column numbers (keyboard hint)
    g.font = "600 12px system-ui, sans-serif";
    g.fillStyle = "rgba(150,158,179,0.6)";
    for (let c = 0; c < COLS; c++) g.fillText(String(c + 1), OX + c * CELL + CELL / 2, OY + ROWS * CELL + 26);
    g.textAlign = "start";
  },
});

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1) {
  g.globalAlpha = alpha;
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.18, color);
  grad.addColorStop(1, shade(color));
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
}
const shade = (c: string) => (c === AMBER ? "#b8730f" : "#a51d38");

const canPlay = (s: S) => !s.roundOver && !s.falling && s.turn === 0;

function drop(s: S, col: number, who: 0 | 1, api: CanvasApi) {
  if (s.falling || s.roundOver || s.turn !== who) return;
  const row = landingRow(s.board, col);
  if (row < 0) { if (who === 0) api.ctx.sound.play("error"); return; }
  s.falling = { col, row, y: OY - 26, v: 0, who };
  if (who === 0) s.myMoves++;
  api.ctx.sound.play("whoosh");
}

function land(s: S, api: CanvasApi) {
  const f = s.falling!;
  s.falling = null;
  const at = f.row * COLS + f.col;
  s.board[at] = f.who;
  if (f.who === 0) api.ctx.sound.play("place");
  else api.ctx.sound.tone(330, 90, { type: "sine", volume: 0.4, slideTo: 262 });
  const m = mult(api.ctx.difficulty);
  const line = findWin(s.board, at);
  if (line) {
    s.winLine = line;
    s.roundOver = 2;
    if (f.who === 0) {
      s.wins++;
      s.score += Math.round((200 + 10 * (21 - s.myMoves)) * m);
      s.message = "Four in a row – you win the game!";
      api.ctx.sound.play("score");
    } else {
      s.losses++;
      s.message = "CPU connects four";
      api.ctx.sound.tone(330, 300, { type: "triangle", volume: 0.4, slideTo: 196 });
    }
    api.setScore(s.score);
    return;
  }
  if (isFull(s.board)) {
    s.draws++;
    s.score += Math.round(60 * m);
    s.roundOver = 1.8;
    s.message = "Board full – it's a draw";
    api.setScore(s.score);
    return;
  }
  s.turn = (1 - f.who) as 0 | 1;
  s.cpuTimer = 0.45 + Math.random() * 0.45;
  s.message = s.turn === 0 ? "Your move" : "CPU is thinking…";
}

function nextGame(s: S, api: CanvasApi) {
  const played = s.wins + s.losses + s.draws;
  if (s.wins >= GAMES_TO_WIN || s.losses >= GAMES_TO_WIN || played >= MAX_GAMES) {
    const won = s.wins > s.losses;
    if (won) s.score += Math.round(300 * mult(api.ctx.difficulty));
    api.setScore(s.score);
    api.ctx.sound.play(won ? "win" : "lose");
    api.end({
      score: s.score, won,
      breakdown: [
        { label: "Games won", value: String(s.wins) },
        { label: "Games lost", value: String(s.losses) },
        { label: "Draws", value: String(s.draws) },
      ],
    });
    return;
  }
  s.starter = (1 - s.starter) as 0 | 1;
  newGame(s);
  api.ctx.sound.play("select");
}
