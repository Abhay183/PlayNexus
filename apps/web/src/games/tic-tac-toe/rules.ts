/** Pure tic-tac-toe rules, shared by the single-player AI and (mirrored) by the server for multiplayer. */
export type Cell = "X" | "O" | null;
export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]] as const;

export function winner(b: Cell[]): { mark: "X" | "O"; line: readonly number[] } | null {
  for (const line of LINES) {
    const [a, c, d] = line;
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return { mark: b[a]!, line };
  }
  return null;
}

export const isFull = (b: Cell[]) => b.every(Boolean);

function minimax(b: Cell[], turn: "X" | "O", me: "X" | "O", depth: number): number {
  const w = winner(b);
  if (w) return w.mark === me ? 10 - depth : depth - 10;
  if (isFull(b)) return 0;
  let best = turn === me ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const v = minimax(b, turn === "X" ? "O" : "X", me, depth + 1);
    b[i] = null;
    best = turn === me ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}

/** AI move. `skill` 0..1 = probability of playing the perfect move (otherwise random). */
export function aiMove(b: Cell[], me: "X" | "O", skill: number): number {
  const free = b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  if (Math.random() > skill) return free[Math.floor(Math.random() * free.length)];
  let bestScore = -Infinity;
  let moves: number[] = [];
  for (const i of free) {
    b[i] = me;
    const v = minimax(b, me === "X" ? "O" : "X", me, 1);
    b[i] = null;
    if (v > bestScore) { bestScore = v; moves = [i]; } else if (v === bestScore) moves.push(i);
  }
  return moves[Math.floor(Math.random() * moves.length)];
}
