import type { TurnEngine } from "./types";

export const C4_COLS = 7;
export const C4_ROWS = 6;

type Cell = 0 | 1 | null;
/** board[row * 7 + col], row 0 is the top. */
interface S { board: Cell[]; turn: 0 | 1; lastMove: number | null; winLine: number[] | null }

function findWin(b: Cell[], at: number): number[] | null {
  const who = b[at];
  if (who === null) return null;
  const r0 = Math.floor(at / C4_COLS), c0 = at % C4_COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [at];
    for (const sign of [1, -1]) {
      for (let k = 1; k < 4; k++) {
        const r = r0 + dr * k * sign, c = c0 + dc * k * sign;
        if (r < 0 || r >= C4_ROWS || c < 0 || c >= C4_COLS || b[r * C4_COLS + c] !== who) break;
        line.push(r * C4_COLS + c);
      }
    }
    if (line.length >= 4) return line.sort((a, z) => a - z);
  }
  return null;
}

export const connectFour: TurnEngine<S, number> = {
  key: "connect-four",
  seats: 2,
  turnTimeMs: 30_000,
  init: () => ({ board: Array(C4_COLS * C4_ROWS).fill(null), turn: 0, lastMove: null, winLine: null }),
  parseMove: (raw) => (Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) < C4_COLS ? (raw as number) : null),
  apply(state, seat, col) {
    if (state.winLine || state.board.every((c) => c !== null)) return { error: "Game is over" };
    if (seat !== state.turn) return { error: "Not your turn" };
    let row = C4_ROWS - 1;
    while (row >= 0 && state.board[row * C4_COLS + col] !== null) row--;
    if (row < 0) return { error: "That column is full" };
    const at = row * C4_COLS + col;
    const board = [...state.board];
    board[at] = seat as 0 | 1;
    return { state: { board, turn: (1 - seat) as 0 | 1, lastMove: at, winLine: findWin(board, at) } };
  },
  outcome(state) {
    if (state.winLine) return { winnerSeat: state.board[state.winLine[0]] as number, reason: "win" };
    if (state.board.every((c) => c !== null)) return { winnerSeat: null, reason: "draw" };
    return null;
  },
  currentSeat: (s) => s.turn,
  view: (s) => ({ board: s.board, turn: s.turn, lastMove: s.lastMove, winLine: s.winLine, cols: C4_COLS, rows: C4_ROWS }),
};
