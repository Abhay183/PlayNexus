/** Four in a Row rules + CPU, mirroring the server engine (apps/api/src/multiplayer/engines/connect-four.ts). */
export const COLS = 7;
export const ROWS = 6;
export type Cell = 0 | 1 | null; // 0 = player, 1 = CPU
/** board[row * COLS + col], row 0 is the top. */
export type Board = Cell[];

export const emptyBoard = (): Board => Array(COLS * ROWS).fill(null);
export const isFull = (b: Board) => b.every((c) => c !== null);

/** Row a disc dropped in `col` lands on, or -1 when the column is full. */
export function landingRow(b: Board, col: number) {
  for (let r = ROWS - 1; r >= 0; r--) if (b[r * COLS + col] === null) return r;
  return -1;
}

/** The winning line through `at` (4+ cells, sorted), or null. */
export function findWin(b: Board, at: number): number[] | null {
  const who = b[at];
  if (who === null) return null;
  const r0 = Math.floor(at / COLS), c0 = at % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [at];
    for (const sign of [1, -1]) {
      for (let k = 1; k < 4; k++) {
        const r = r0 + dr * k * sign, c = c0 + dc * k * sign;
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS || b[r * COLS + c] !== who) break;
        line.push(r * COLS + c);
      }
    }
    if (line.length >= 4) return line.sort((a, z) => a - z);
  }
  return null;
}

/* ------------------------------------------------------------------ CPU */

const ORDER = [3, 2, 4, 1, 5, 0, 6]; // centre first: better pruning, stronger play

/** Heuristic: count open windows of four for `me` minus the opponent's. */
function evaluate(b: Board, me: 0 | 1) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) if (b[r * COLS + 3] === me) score += 3; // centre control
  const windows: number[][] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (c + 3 < COLS) windows.push([0, 1, 2, 3].map((k) => r * COLS + c + k));
    if (r + 3 < ROWS) windows.push([0, 1, 2, 3].map((k) => (r + k) * COLS + c));
    if (r + 3 < ROWS && c + 3 < COLS) windows.push([0, 1, 2, 3].map((k) => (r + k) * COLS + c + k));
    if (r + 3 < ROWS && c - 3 >= 0) windows.push([0, 1, 2, 3].map((k) => (r + k) * COLS + c - k));
  }
  for (const w of windows) {
    let mine = 0, theirs = 0;
    for (const i of w) { if (b[i] === me) mine++; else if (b[i] !== null) theirs++; }
    if (theirs === 0) score += mine === 3 ? 6 : mine === 2 ? 2 : 0;
    else if (mine === 0) score -= theirs === 3 ? 8 : theirs === 2 ? 2 : 0;
  }
  return score;
}

function negamax(b: Board, depth: number, alpha: number, beta: number, who: 0 | 1, moves: number): number {
  if (depth === 0 || moves === COLS * ROWS) return evaluate(b, who);
  let best = -Infinity;
  for (const c of ORDER) {
    const r = landingRow(b, c);
    if (r < 0) continue;
    const at = r * COLS + c;
    b[at] = who;
    const v = findWin(b, at) ? 10_000 + depth : -negamax(b, depth - 1, -beta, -alpha, (1 - who) as 0 | 1, moves + 1);
    b[at] = null;
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best === -Infinity ? 0 : best;
}

export type CpuLevel = "EASY" | "NORMAL" | "HARD";

/** Column for the CPU (seat 1). Easy blunders often; Hard searches six plies. */
export function cpuMove(board: Board, level: CpuLevel): number {
  const legal = ORDER.filter((c) => landingRow(board, c) >= 0);
  const b = [...board];
  const moves = b.filter((c) => c !== null).length;
  const winsFor = (who: 0 | 1) => legal.find((c) => { const at = landingRow(b, c) * COLS + c; b[at] = who; const w = !!findWin(b, at); b[at] = null; return w; });
  // Every level takes a win in one; Normal and Hard always block one.
  const win = winsFor(1);
  if (win !== undefined) return win;
  if (level === "EASY") {
    const block = winsFor(0);
    if (block !== undefined && Math.random() < 0.6) return block;
    return Math.random() < 0.55 ? legal[Math.floor(Math.random() * legal.length)] : legal[0];
  }
  const block = winsFor(0);
  if (block !== undefined) return block;
  const depth = level === "HARD" ? 6 : 3;
  let bestCol = legal[0], best = -Infinity;
  for (const c of legal) {
    const at = landingRow(b, c) * COLS + c;
    b[at] = 1;
    let v = -negamax(b, depth - 1, -Infinity, Infinity, 0, moves + 1);
    b[at] = null;
    if (level === "NORMAL") v += Math.random() * 6; // a little variety
    if (v > best) { best = v; bestCol = c; }
  }
  return bestCol;
}
