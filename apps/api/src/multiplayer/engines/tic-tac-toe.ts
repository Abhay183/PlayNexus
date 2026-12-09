import type { TurnEngine } from "./types";

type Cell = 0 | 1 | null; // seat index
interface S { board: Cell[]; turn: 0 | 1; lastMove: number | null; winLine: number[] | null }

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function winLine(b: Cell[]) {
  for (const l of LINES) if (b[l[0]] !== null && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return l;
  return null;
}

export const ticTacToe: TurnEngine<S, number> = {
  key: "tic-tac-toe",
  seats: 2,
  turnTimeMs: 30_000,
  init: () => ({ board: Array(9).fill(null), turn: 0, lastMove: null, winLine: null }),
  parseMove: (raw) => (Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) < 9 ? (raw as number) : null),
  apply(state, seat, cell) {
    if (state.winLine || state.board.every((c) => c !== null)) return { error: "Game is over" };
    if (seat !== state.turn) return { error: "Not your turn" };
    if (state.board[cell] !== null) return { error: "Cell is taken" };
    const board = [...state.board];
    board[cell] = seat as 0 | 1;
    return { state: { board, turn: (1 - seat) as 0 | 1, lastMove: cell, winLine: winLine(board) } };
  },
  outcome(state) {
    if (state.winLine) return { winnerSeat: state.board[state.winLine[0]] as number, reason: "win" };
    if (state.board.every((c) => c !== null)) return { winnerSeat: null, reason: "draw" };
    return null;
  },
  currentSeat: (s) => s.turn,
  view: (s) => ({ board: s.board, turn: s.turn, lastMove: s.lastMove, winLine: s.winLine }),
};
