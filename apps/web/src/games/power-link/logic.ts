/**
 * Power Link – pure puzzle logic (no DOM). Shared by the game and the node verification test.
 *
 * A board is a random spanning tree over a cols x rows grid grown from the central power core.
 * Every tile's connector mask in the tree is its "solution" orientation, so rotating every tile
 * back to rotation 0 always solves the board (solvability is guaranteed by construction).
 * The tree touches every cell exactly once and has no loops; degree is capped at 3 so the
 * tile set is: bulb (1 connector), straight / corner (2), T-junction (3).
 */
import type { Difficulty } from "../types";

/** Direction bits: N=1, E=2, S=4, W=8 (clockwise order). */
export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [N, E, S, W] as const;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

/** Rotate a connector mask clockwise `k` quarter turns. */
export function rotMask(m: number, k: number): number {
  let r = m & 15;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) r = ((r << 1) | (r >> 3)) & 15;
  return r;
}

export const opposite = (d: number) => (d + 2) % 4; // index-based
export const bitCount = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);

export type TileKind = "bulb" | "straight" | "corner" | "tee";
export function kindOf(mask: number): TileKind {
  const c = bitCount(mask);
  if (c === 1) return "bulb";
  if (c === 3) return "tee";
  return mask === (N | S) || mask === (E | W) ? "straight" : "corner";
}

export interface Board {
  cols: number;
  rows: number;
  wrap: boolean;
  core: number;
  /** Solution connector masks (orientation 0). */
  sol: number[];
  /** Current rotation offset 0..3 (clockwise quarter turns from the solution). */
  rot: number[];
  /** Minimal number of single rotations (CW or CCW) to solve from the scrambled start. */
  par: number;
}

export interface BoardSpec { cols: number; rows: number; wrap: boolean; corridor: number }

/** Five boards per run, slightly larger/denser each time. `corridor` biases the tree towards long runs. */
export const RUN_SPECS: Record<Difficulty, BoardSpec[]> = {
  EASY: [
    { cols: 4, rows: 3, wrap: false, corridor: 0.5 },
    { cols: 4, rows: 4, wrap: false, corridor: 0.5 },
    { cols: 5, rows: 4, wrap: false, corridor: 0.45 },
    { cols: 5, rows: 5, wrap: false, corridor: 0.45 },
    { cols: 6, rows: 5, wrap: false, corridor: 0.4 },
  ],
  NORMAL: [
    { cols: 6, rows: 4, wrap: false, corridor: 0.4 },
    { cols: 6, rows: 5, wrap: false, corridor: 0.35 },
    { cols: 7, rows: 5, wrap: false, corridor: 0.35 },
    { cols: 7, rows: 6, wrap: false, corridor: 0.3 },
    { cols: 8, rows: 6, wrap: false, corridor: 0.3 },
  ],
  HARD: [
    { cols: 7, rows: 5, wrap: false, corridor: 0.25 },
    { cols: 8, rows: 5, wrap: false, corridor: 0.25 },
    { cols: 8, rows: 6, wrap: false, corridor: 0.2 },
    { cols: 9, rows: 6, wrap: true, corridor: 0.2 },
    { cols: 10, rows: 6, wrap: true, corridor: 0.2 },
  ],
};

/** The scramble must need at least this share of the tile count in rotations (anti-cheat floor). */
export const MIN_PAR_RATIO = 0.6;

/** Neighbour index in direction index d, or -1 if off-board (non-wrap). */
export function neighbor(b: { cols: number; rows: number; wrap: boolean }, i: number, d: number): number {
  let x = (i % b.cols) + DX[d], y = Math.floor(i / b.cols) + DY[d];
  if (b.wrap) {
    x = (x + b.cols) % b.cols;
    y = (y + b.rows) % b.rows;
  } else if (x < 0 || y < 0 || x >= b.cols || y >= b.rows) return -1;
  return y * b.cols + x;
}

export const maskAt = (b: Board, i: number) => rotMask(b.sol[i], b.rot[i]);

/** Grow a random spanning tree from the core. Returns solution masks. */
export function generateTree(spec: BoardSpec, rng: () => number = Math.random): { sol: number[]; core: number } {
  const { cols, rows } = spec;
  const n = cols * rows;
  const core = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
  for (let attempt = 0; attempt < 200; attempt++) {
    const sol = new Array<number>(n).fill(0);
    const inTree = new Array<boolean>(n).fill(false);
    inTree[core] = true;
    let count = 1;
    // Frontier of candidate edges (from in-tree cell, direction index).
    const frontier: [number, number][] = [];
    const pushEdges = (i: number) => {
      for (let d = 0; d < 4; d++) {
        const j = neighbor(spec, i, d);
        if (j >= 0 && !inTree[j]) frontier.push([i, d]);
      }
    };
    pushEdges(core);
    while (frontier.length && count < n) {
      // Corridor bias: take the newest edge (DFS-like long paths), otherwise a random one (branchy).
      const k = rng() < spec.corridor ? frontier.length - 1 : Math.floor(rng() * frontier.length);
      const [i, d] = frontier[k];
      frontier[k] = frontier[frontier.length - 1];
      frontier.pop();
      const j = neighbor(spec, i, d);
      if (j < 0 || inTree[j] || bitCount(sol[i]) >= 3) continue;
      sol[i] |= DIRS[d];
      sol[j] |= DIRS[opposite(d)];
      inTree[j] = true;
      count++;
      pushEdges(j);
    }
    if (count === n) return { sol, core };
  }
  throw new Error("power-link: tree generation failed");
}

/** Minimal rotations (either direction) for tile i to reach a solved orientation. */
export function tileCost(sol: number, rot: number): number {
  const cur = rotMask(sol, rot);
  let best = 4;
  for (let k = 0; k < 4; k++) {
    if (rotMask(cur, k) === sol) best = Math.min(best, k, (4 - k) % 4);
  }
  return best;
}

export function generateBoard(spec: BoardSpec, rng: () => number = Math.random): Board {
  const { sol, core } = generateTree(spec, rng);
  const n = sol.length;
  const b: Board = { cols: spec.cols, rows: spec.rows, wrap: spec.wrap, core, sol, rot: new Array<number>(n).fill(0), par: 0 };
  const minPar = Math.ceil(n * MIN_PAR_RATIO);
  for (let attempt = 0; attempt < 500; attempt++) {
    for (let i = 0; i < n; i++) b.rot[i] = Math.floor(rng() * 4);
    b.par = b.rot.reduce((acc, r, i) => acc + tileCost(sol[i], r), 0);
    if (b.par >= minPar && !isSolved(b)) return b;
  }
  // Practically unreachable fallback: rotate every tile one step (always changes a non-symmetric mask).
  for (let i = 0; i < n; i++) b.rot[i] = 1;
  b.par = b.rot.reduce((acc, r, i) => acc + tileCost(sol[i], r), 0);
  return b;
}

export interface PowerInfo {
  powered: boolean[];
  depth: number[];
  /** BFS parent and the direction index from the parent into this tile (-1 for the core / unpowered). */
  parent: number[];
  parentDir: number[];
  count: number;
}

/** Flood power from the core along mutually matched connectors. */
export function computePower(b: Board): PowerInfo {
  const n = b.sol.length;
  const powered = new Array<boolean>(n).fill(false);
  const depth = new Array<number>(n).fill(-1);
  const parent = new Array<number>(n).fill(-1);
  const parentDir = new Array<number>(n).fill(-1);
  const masks = b.sol.map((_, i) => maskAt(b, i));
  const q = [b.core];
  powered[b.core] = true;
  depth[b.core] = 0;
  let count = 1;
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (let d = 0; d < 4; d++) {
      if (!(masks[i] & DIRS[d])) continue;
      const j = neighbor(b, i, d);
      if (j < 0 || powered[j] || !(masks[j] & DIRS[opposite(d)])) continue;
      powered[j] = true;
      depth[j] = depth[i] + 1;
      parent[j] = i;
      parentDir[j] = d;
      count++;
      q.push(j);
    }
  }
  return { powered, depth, parent, parentDir, count };
}

/** Solved = every connector meets a matching connector AND every tile is powered from the core. */
export function isSolved(b: Board): boolean {
  const n = b.sol.length;
  for (let i = 0; i < n; i++) {
    const m = maskAt(b, i);
    for (let d = 0; d < 4; d++) {
      if (!(m & DIRS[d])) continue;
      const j = neighbor(b, i, d);
      if (j < 0 || !(maskAt(b, j) & DIRS[opposite(d)])) return false;
    }
  }
  return computePower(b).count === n;
}
