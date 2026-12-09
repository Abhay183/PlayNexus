import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";
import { aiMove, isFull, winner, type Cell } from "./rules";

/**
 * Tic-Tac-Toe vs CPU – best of 5 rounds. Player is X and alternates who starts.
 * Score: 100 per round won, 30 per draw, +200 for winning the match.
 */
const W = 480, H = 560, SIZE = 360, OX = 60, OY = 150, CELL = SIZE / 3;
const ROUNDS_TO_WIN = 3;

interface S {
  board: Cell[];
  turn: "X" | "O";
  starter: "X" | "O";
  cursor: number;
  wins: number; losses: number; draws: number;
  score: number;
  aiTimer: number;
  roundOver: number; // seconds left showing result, 0 = playing
  line: readonly number[] | null;
  anim: number[]; // per-cell placement animation 0..1
  message: string;
}

const skillFor = (d: string) => (d === "EASY" ? 0.35 : d === "HARD" ? 1 : 0.75);

function newRound(s: S) {
  s.board = Array(9).fill(null);
  s.anim = Array(9).fill(0);
  s.turn = s.starter;
  s.line = null;
  s.roundOver = 0;
  s.aiTimer = 0.5;
  s.message = s.turn === "X" ? "Your move" : "CPU is thinking…";
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init() {
    const s = { board: [], turn: "X", starter: "X", cursor: 4, wins: 0, losses: 0, draws: 0, score: 0, aiTimer: 0, roundOver: 0, line: null, anim: [], message: "" } as unknown as S;
    newRound(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (s.roundOver || s.turn !== "X") return;
    const r = Math.floor(s.cursor / 3), c = s.cursor % 3;
    const prev = s.cursor;
    if (key === "ArrowUp" || key === "w") s.cursor = ((r + 2) % 3) * 3 + c;
    else if (key === "ArrowDown" || key === "s") s.cursor = ((r + 1) % 3) * 3 + c;
    else if (key === "ArrowLeft" || key === "a") s.cursor = r * 3 + ((c + 2) % 3);
    else if (key === "ArrowRight" || key === "d") s.cursor = r * 3 + ((c + 1) % 3);
    else if (key === " " || key === "Enter") play(s, s.cursor, api);
    else if (/^[1-9]$/.test(key)) play(s, Number(key) - 1, api);
    if (s.cursor !== prev) api.ctx.sound.play("tick");
  },
  onPointerDown(s, p, api) {
    if (s.roundOver || s.turn !== "X") return;
    const c = Math.floor((p.x - OX) / CELL), r = Math.floor((p.y - OY) / CELL);
    if (c < 0 || c > 2 || r < 0 || r > 2) return;
    s.cursor = r * 3 + c;
    play(s, s.cursor, api);
  },
  update(s, dt, api) {
    s.anim = s.anim.map((a, i) => (s.board[i] ? Math.min(1, a + dt * 6) : 0));
    if (s.roundOver) {
      s.roundOver -= dt;
      if (s.roundOver <= 0) {
        if (s.wins >= ROUNDS_TO_WIN || s.losses >= ROUNDS_TO_WIN) {
          const won = s.wins > s.losses;
          if (won) s.score += 200;
          api.setScore(s.score);
          api.ctx.sound.play(won ? "win" : "lose");
          api.end({ score: s.score, won });
          return;
        }
        s.starter = s.starter === "X" ? "O" : "X";
        newRound(s);
        api.ctx.sound.play("select");
      }
      return;
    }
    if (s.turn === "O") {
      s.aiTimer -= dt;
      if (s.aiTimer <= 0) {
        const i = aiMove([...s.board], "O", skillFor(api.ctx.difficulty));
        place(s, i, "O", api);
      }
    }
  },
  render(s, g, api) {
    // Header / scoreboard
    g.textAlign = "center";
    g.fillStyle = PALETTE.text;
    g.font = "700 26px system-ui, sans-serif";
    g.fillText(`You ${s.wins}  ·  ${s.draws}  ·  ${s.losses} CPU`, W / 2, 52);
    g.font = "500 15px system-ui, sans-serif";
    g.fillStyle = PALETTE.muted;
    g.fillText(`First to ${ROUNDS_TO_WIN} rounds · CPU: ${api.ctx.difficulty === "EASY" ? "Easy" : api.ctx.difficulty === "HARD" ? "Unbeatable" : "Medium"}`, W / 2, 80);
    g.fillStyle = s.roundOver ? PALETTE.amber : s.turn === "X" ? PALETTE.cyan : PALETTE.violet;
    g.font = "600 18px system-ui, sans-serif";
    g.fillText(s.message, W / 2, 120);

    // Board
    g.fillStyle = PALETTE.card;
    g.beginPath(); g.roundRect(OX - 10, OY - 10, SIZE + 20, SIZE + 20, 18); g.fill();
    if (!s.roundOver && s.turn === "X") {
      const cx = OX + (s.cursor % 3) * CELL, cy = OY + Math.floor(s.cursor / 3) * CELL;
      g.fillStyle = "rgba(0,212,255,0.08)";
      g.beginPath(); g.roundRect(cx + 6, cy + 6, CELL - 12, CELL - 12, 12); g.fill();
    }
    g.strokeStyle = "rgba(150,158,179,0.35)";
    g.lineWidth = 4;
    g.lineCap = "round";
    for (let i = 1; i < 3; i++) {
      g.beginPath(); g.moveTo(OX + i * CELL, OY + 14); g.lineTo(OX + i * CELL, OY + SIZE - 14); g.stroke();
      g.beginPath(); g.moveTo(OX + 14, OY + i * CELL); g.lineTo(OX + SIZE - 14, OY + i * CELL); g.stroke();
    }
    // Marks
    g.lineWidth = 12;
    s.board.forEach((m, i) => {
      if (!m) return;
      const t = s.anim[i];
      const cx = OX + (i % 3) * CELL + CELL / 2, cy = OY + Math.floor(i / 3) * CELL + CELL / 2, r = CELL * 0.28;
      g.shadowBlur = 16;
      if (m === "X") {
        g.strokeStyle = PALETTE.cyan; g.shadowColor = PALETTE.cyan;
        const a = Math.min(1, t * 2), b = Math.max(0, t * 2 - 1);
        g.beginPath(); g.moveTo(cx - r, cy - r); g.lineTo(cx - r + 2 * r * a, cy - r + 2 * r * a); g.stroke();
        if (b > 0) { g.beginPath(); g.moveTo(cx + r, cy - r); g.lineTo(cx + r - 2 * r * b, cy - r + 2 * r * b); g.stroke(); }
      } else {
        g.strokeStyle = PALETTE.violet; g.shadowColor = PALETTE.violet;
        g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t); g.stroke();
      }
      g.shadowBlur = 0;
    });
    if (s.line) {
      const p = (i: number) => [OX + (i % 3) * CELL + CELL / 2, OY + Math.floor(i / 3) * CELL + CELL / 2];
      const [x1, y1] = p(s.line[0]), [x2, y2] = p(s.line[2]);
      g.strokeStyle = PALETTE.amber; g.shadowColor = PALETTE.amber; g.shadowBlur = 20; g.lineWidth = 8;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.shadowBlur = 0;
    }
    g.textAlign = "start";
  },
});

function play(s: S, i: number, api: CanvasApi) {
  if (s.board[i]) { api.ctx.sound.play("error"); return; }
  place(s, i, "X", api);
}

function place(s: S, i: number, mark: "X" | "O", api: CanvasApi) {
  s.board[i] = mark;
  // Player's X is a crisp tap; the CPU's O a softer, lower one so turns are easy to tell apart by ear.
  if (mark === "X") api.ctx.sound.play("place");
  else api.ctx.sound.tone(392, 90, { type: "sine", volume: 0.4, slideTo: 330 });
  const w = winner(s.board);
  if (w) {
    s.line = w.line;
    s.roundOver = 1.6;
    if (w.mark === "X") { s.wins++; s.score += 100; s.message = "You win the round!"; api.ctx.sound.play("score"); }
    else { s.losses++; s.message = "CPU wins the round"; api.ctx.sound.tone(392, 280, { type: "triangle", volume: 0.4, slideTo: 247 }); }
    api.setScore(s.score);
    return;
  }
  if (isFull(s.board)) {
    s.draws++; s.score += 30; s.roundOver = 1.4; s.message = "Draw!";
    api.ctx.sound.tone(523, 200, { type: "sine", volume: 0.35 });
    api.setScore(s.score);
    // Guard against endless draws on "Unbeatable": the match ends after 9 rounds.
    if (s.wins + s.losses + s.draws >= 9 && s.wins < ROUNDS_TO_WIN && s.losses < ROUNDS_TO_WIN) forceEnd(s);
    return;
  }
  s.turn = mark === "X" ? "O" : "X";
  s.aiTimer = 0.45 + Math.random() * 0.4;
  s.message = s.turn === "X" ? "Your move" : "CPU is thinking…";
}

/** After 9 rounds, the side with more round wins takes the match (tie = loss). */
function forceEnd(s: S) {
  if (s.wins > s.losses) s.wins = ROUNDS_TO_WIN; else s.losses = ROUNDS_TO_WIN;
}
