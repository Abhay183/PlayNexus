/**
 * DOM-free Sudoku generator: randomized backtracking fills a full grid, then
 * cells are removed one by one while the puzzle keeps a unique solution.
 * Grids are flat arrays of 81 numbers, 0 = empty.
 */

const BOX_OF: number[] = Array.from({ length: 81 }, (_, i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3));
const ALL = 0x3fe; // bits 1..9

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function popcount(n: number): number {
  let c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

/** Bitmask backtracking solver. Counts solutions up to `limit`; optionally randomizes digit order and writes the first solution into `out`. */
function search(grid: number[], limit: number, randomize: boolean, out?: number[]): number {
  const g = grid.slice();
  const rows = new Array<number>(9).fill(0);
  const cols = new Array<number>(9).fill(0);
  const boxes = new Array<number>(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const v = g[i];
    if (!v) continue;
    const bit = 1 << v;
    const r = Math.floor(i / 9), c = i % 9, b = BOX_OF[i];
    if (rows[r] & bit || cols[c] & bit || boxes[b] & bit) return 0; // invalid givens
    rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
  }
  let count = 0;
  const rec = (): boolean => {
    // pick the empty cell with the fewest candidates (MRV)
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const mask = ALL & ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[BOX_OF[i]]);
      const n = popcount(mask);
      if (n < bestCount) { best = i; bestMask = mask; bestCount = n; if (n <= 1) break; }
    }
    if (best === -1) {
      count++;
      if (out && count === 1) for (let i = 0; i < 81; i++) out[i] = g[i];
      return count >= limit;
    }
    if (bestCount === 0) return false;
    const digits: number[] = [];
    for (let d = 1; d <= 9; d++) if (bestMask & (1 << d)) digits.push(d);
    if (randomize) shuffle(digits);
    const r = Math.floor(best / 9), c = best % 9, b = BOX_OF[best];
    for (const d of digits) {
      const bit = 1 << d;
      g[best] = d; rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
      if (rec()) return true;
      g[best] = 0; rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit;
    }
    return false;
  };
  rec();
  return count;
}

/** Number of solutions, capped at `limit` (default 2 – enough to test uniqueness). */
export function countSolutions(grid: number[], limit = 2): number {
  return search(grid, limit, false);
}

export interface SudokuPuzzle { puzzle: number[]; solution: number[] }

/** Generate a puzzle with a unique solution and (at most) roughly `targetGivens` clues. */
export function generateSudoku(targetGivens: number): SudokuPuzzle {
  const solution = new Array<number>(81).fill(0);
  search(new Array<number>(81).fill(0), 1, true, solution);
  const puzzle = solution.slice();
  let givens = 81;
  const order = shuffle(Array.from({ length: 81 }, (_, i) => i));
  for (const i of order) {
    if (givens <= targetGivens) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    if (countSolutions(puzzle, 2) !== 1) puzzle[i] = keep;
    else givens--;
  }
  return { puzzle, solution };
}
