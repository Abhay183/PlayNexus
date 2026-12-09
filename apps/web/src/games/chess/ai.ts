/**
 * Nexus Chess – CPU opponent.
 *
 * Negamax alpha-beta with a transposition table, PVS, null-move pruning, check
 * extension, MVV-LVA / killer / history move ordering and a captures-only
 * quiescence search over a tapered material + piece-square evaluation.
 *
 * The search runs on the main thread in short time slices: `SearchJob.step(ms)`
 * works for at most ~ms and returns, so the game loop keeps rendering at 60fps.
 * A slice that runs out of time aborts the current root move; the next slice
 * re-searches it, finishing quickly thanks to the transposition table. Only time
 * actually spent searching counts against the budget, so pausing (no update()
 * calls) freezes the CPU's thinking as well.
 */
import {
  BISHOP, BLACK, KING, KNIGHT, PAWN, QUEEN, ROOK, WHITE,
  clonePosition, colorOf, fileOf, genPseudo, inCheck, isAttacked, legalMoves, make, makeNull,
  moveFlags, moveFrom, movePromo, moveTo, rankOf, typeOf, unmake, unmakeNull,
  F_CAPTURE, type Position,
} from "./rules";

export type Level = "EASY" | "NORMAL" | "HARD";

/* ---------- evaluation ---------- */

const MG_VAL = [0, 100, 320, 335, 490, 940, 0];
const EG_VAL = [0, 120, 300, 320, 520, 920, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];

// Piece-square tables built from simple geometric rules, white's perspective, index = square (a1 = 0).
const PST_MG: Int16Array[] = [], PST_EG: Int16Array[] = [];
{
  const centre = (f: number, r: number) => Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); // 0.5 .. 3.5
  for (let t = 0; t <= 6; t++) { PST_MG[t] = new Int16Array(64); PST_EG[t] = new Int16Array(64); }
  for (let sq = 0; sq < 64; sq++) {
    const f = fileOf(sq), r = rankOf(sq), c = centre(f, r);
    const centralFile = f === 3 || f === 4;
    // Pawns: reward advancing (more in the endgame), the centre, and keeping the king's shield.
    const pawnAdv = [0, 0, 4, 10, 20, 34, 58, 0][r];
    PST_MG[PAWN][sq] = r === 0 || r === 7 ? 0 : pawnAdv + (centralFile ? (r === 1 ? -14 : r <= 4 ? 14 : 8) : 0) + (f >= 5 && r === 1 ? 6 : 0) + (f === 2 || f === 5 ? (r === 3 ? 6 : 0) : 0);
    PST_EG[PAWN][sq] = r === 0 || r === 7 ? 0 : [0, 0, 6, 16, 32, 56, 90, 0][r];
    // Knights love the centre and hate the rim.
    PST_MG[KNIGHT][sq] = [28, 14, -6, -36][Math.floor(c)] + (r === 0 ? -10 : 0);
    PST_EG[KNIGHT][sq] = [20, 10, -6, -30][Math.floor(c)];
    // Bishops: mild centralisation plus the long diagonals.
    PST_MG[BISHOP][sq] = [12, 8, 0, -12][Math.floor(c)] + (f === r || f === 7 - r ? 6 : 0) + (r === 0 ? -6 : 0);
    PST_EG[BISHOP][sq] = [10, 6, 0, -10][Math.floor(c)];
    // Rooks: the seventh rank and the central files from home.
    PST_MG[ROOK][sq] = (r === 6 ? 18 : 0) + (r === 0 && (f === 3 || f === 4) ? 8 : 0) + (f === 0 || f === 7 ? -4 : 0);
    PST_EG[ROOK][sq] = r === 6 ? 12 : 0;
    // Queen: gentle centralisation, avoid early adventures down the board.
    PST_MG[QUEEN][sq] = [6, 4, 0, -8][Math.floor(c)] + (r >= 5 ? -6 : 0);
    PST_EG[QUEEN][sq] = [14, 8, 0, -12][Math.floor(c)];
    // King: tucked away in the middlegame, active in the endgame.
    PST_MG[KING][sq] = r === 0 ? [18, 30, 8, -6, -6, 8, 30, 18][f] : r === 1 ? [6, 6, -10, -20, -20, -10, 6, 6][f] : -28 - 10 * (r - 2);
    PST_EG[KING][sq] = [32, 18, 0, -24][Math.floor(c)];
  }
}

/** Static evaluation from the side to move's point of view (centipawns). */
export function evaluate(pos: Position): number {
  const b = pos.board;
  let mg = 0, eg = 0, phase = 0, bishopsW = 0, bishopsB = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq];
    if (!p) continue;
    const t = typeOf(p);
    if (colorOf(p) === WHITE) {
      mg += MG_VAL[t] + PST_MG[t][sq]; eg += EG_VAL[t] + PST_EG[t][sq];
      if (t === BISHOP) bishopsW++;
    } else {
      const m = sq ^ 56;
      mg -= MG_VAL[t] + PST_MG[t][m]; eg -= EG_VAL[t] + PST_EG[t][m];
      if (t === BISHOP) bishopsB++;
    }
    phase += PHASE_W[t];
  }
  if (bishopsW >= 2) { mg += 30; eg += 45; }
  if (bishopsB >= 2) { mg -= 30; eg -= 45; }
  if (phase > 24) phase = 24;
  let score = (mg * phase + eg * (24 - phase)) / 24;
  // Mop-up: in won endgames, drive the enemy king to the edge and bring ours closer.
  if (phase <= 6 && Math.abs(score) > 300) {
    const strong = score > 0 ? WHITE : BLACK;
    const wk = pos.kings[strong], lk = pos.kings[strong ^ 1];
    const edge = Math.max(Math.abs(fileOf(lk) - 3.5), Math.abs(rankOf(lk) - 3.5));
    const dist = Math.max(Math.abs(fileOf(wk) - fileOf(lk)), Math.abs(rankOf(wk) - rankOf(lk)));
    const bonus = edge * 14 + (7 - dist) * 6;
    score += strong === WHITE ? bonus : -bonus;
  }
  score += pos.side === WHITE ? 12 : -12; // tempo
  return Math.round(pos.side === WHITE ? score : -score);
}

/* ---------- search ---------- */

const INF = 1_000_000;
export const MATE = 100_000;
const MAX_PLY = 96;
const TT_BITS = 18, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;

class Abort extends Error {}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface LevelConfig { maxDepth: number; budgetMs: number; noise: number; blunder: number }
export const LEVELS: Record<Level, LevelConfig> = {
  // Shallow, noisy and occasionally careless.
  EASY: { maxDepth: 2, budgetMs: 120, noise: 70, blunder: 0.18 },
  // Solid club-style play with a little variety.
  NORMAL: { maxDepth: 4, budgetMs: 450, noise: 14, blunder: 0 },
  // Iterative deepening to ~1s of search time.
  HARD: { maxDepth: 40, budgetMs: 1000, noise: 0, blunder: 0 },
};

let TT: { key: Int32Array; move: Int32Array; score: Int32Array; depth: Int8Array; flag: Int8Array } | null = null;

export class SearchJob {
  private pos: Position;
  private cfg: LevelConfig;
  // Shared transposition table (reused across moves: entries are keyed by position, so they stay valid).
  private ttKey: Int32Array;
  private ttMove: Int32Array;
  private ttScore: Int32Array;
  private ttDepth: Int8Array;
  private ttFlag: Int8Array;
  private killers = new Int32Array(MAX_PLY * 2);
  private history = new Int32Array(64 * 64);
  private root: { move: number; score: number }[];
  private depth = 1;
  private index = 0;
  private alpha = -INF;
  private iterBest = 0;
  private iterBestScore = -INF;
  private used = 0;
  private deadline = 0;
  private stepStart = 0;
  private nodes = 0;
  private exactRoot: boolean;
  /** Best move from the last fully completed iteration. */
  bestMove = 0;
  bestScore = 0;
  completedDepth = 0;
  done = false;

  constructor(pos: Position, level: Level) {
    TT ??= { key: new Int32Array(TT_SIZE), move: new Int32Array(TT_SIZE), score: new Int32Array(TT_SIZE), depth: new Int8Array(TT_SIZE), flag: new Int8Array(TT_SIZE) };
    this.ttKey = TT.key; this.ttMove = TT.move; this.ttScore = TT.score; this.ttDepth = TT.depth; this.ttFlag = TT.flag;
    this.pos = clonePosition(pos);
    this.cfg = LEVELS[level];
    this.exactRoot = this.cfg.noise > 0; // noisy levels need real scores for every root move
    const moves = legalMoves(this.pos);
    // Shuffle so equal moves vary from game to game.
    for (let i = moves.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [moves[i], moves[j]] = [moves[j], moves[i]]; }
    this.root = moves.map((move) => ({ move, score: -INF }));
    this.bestMove = moves[0] ?? 0;
    if (moves.length <= 1) this.done = true;
  }

  /** Search for at most ~sliceMs. Returns true when the move is decided (read `result`). */
  step(sliceMs: number): boolean {
    if (this.done) return true;
    const t0 = now();
    this.stepStart = t0;
    this.deadline = t0 + Math.min(sliceMs, Math.max(1, this.cfg.budgetMs - this.used));
    try {
      while (!this.done) {
        if (this.index === 0) { this.alpha = -INF; this.iterBestScore = -INF; }
        const entry = this.root[this.index];
        const a = this.exactRoot ? -INF : this.alpha;
        make(this.pos, entry.move);
        let score: number;
        try {
          if (this.index > 0 && !this.exactRoot) {
            score = -this.negamax(this.depth - 1, -a - 1, -a, 1, true);
            if (score > a) score = -this.negamax(this.depth - 1, -INF, -a, 1, true);
          } else score = -this.negamax(this.depth - 1, -INF, -a, 1, true);
        } finally {
          unmake(this.pos);
        }
        entry.score = score;
        if (score > this.iterBestScore) { this.iterBestScore = score; this.iterBest = entry.move; }
        if (score > this.alpha) this.alpha = score;
        this.index++;
        if (this.index >= this.root.length) this.finishIteration();
      }
    } catch (e) {
      if (!(e instanceof Abort)) throw e;
    }
    this.used += now() - t0;
    if (!this.done && this.used >= this.cfg.budgetMs) this.finishEarly();
    return this.done;
  }

  private finishIteration() {
    this.bestMove = this.iterBest;
    this.bestScore = this.iterBestScore;
    this.completedDepth = this.depth;
    // Best first for the next iteration (stable sort keeps the shuffle among equals).
    this.root.sort((x, y) => y.score - x.score);
    this.index = 0;
    this.depth++;
    const mateFound = Math.abs(this.bestScore) > MATE - 200;
    if (this.depth > this.cfg.maxDepth || mateFound || this.used + (now() - this.stepStart) > this.cfg.budgetMs * 0.55) {
      this.done = true;
    }
  }

  private finishEarly() {
    // Partial iteration: the previous best was searched first, so anything that beat it is trustworthy.
    if (this.index > 0 && this.iterBestScore > -INF) { this.bestMove = this.iterBest; this.bestScore = this.iterBestScore; }
    this.done = true;
  }

  /** The chosen move, with difficulty-based noise / blunders applied. */
  get result(): number {
    const { noise, blunder } = this.cfg;
    if (!noise || this.completedDepth === 0 || this.root.length < 2) return this.bestMove;
    const scored = this.root.filter((r) => r.score > -INF);
    if (!scored.length) return this.bestMove;
    const best = Math.max(...scored.map((r) => r.score));
    if (best > MATE - 200) return this.bestMove; // never miss a forced mate it has seen
    if (Math.random() < blunder) {
      // Careless move: anything that doesn't lose more than ~a minor piece.
      const sloppy = scored.filter((r) => r.score > best - 260);
      return sloppy[Math.floor(Math.random() * sloppy.length)].move;
    }
    let pick = this.bestMove, top = -INF;
    for (const r of scored) {
      const v = r.score + (Math.random() * 2 - 1) * noise;
      if (v > top) { top = v; pick = r.move; }
    }
    return pick;
  }

  private checkTime() {
    if ((++this.nodes & 1023) === 0 && now() > this.deadline) throw new Abort();
  }

  private negamax(depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    const pos = this.pos;
    this.checkTime();
    // Draws by rule inside the tree.
    if (pos.halfmove >= 100 || this.repeated()) return 0;
    if (ply >= MAX_PLY - 2) return evaluate(pos);
    // Mate-distance pruning.
    alpha = Math.max(alpha, -MATE + ply);
    beta = Math.min(beta, MATE - ply - 1);
    if (alpha >= beta) return alpha;

    const checked = inCheck(pos);
    if (checked) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);

    const idx = pos.h1 & TT_MASK;
    let ttMove = 0;
    if (this.ttKey[idx] === pos.h2) {
      ttMove = this.ttMove[idx];
      if (this.ttDepth[idx] >= depth) {
        let s = this.ttScore[idx];
        if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const fl = this.ttFlag[idx];
        if (fl === EXACT || (fl === LOWER && s >= beta) || (fl === UPPER && s <= alpha)) return s;
      }
    }

    // Null-move pruning (not in check, not in pawn endings where zugzwang is common).
    if (allowNull && !checked && depth >= 3 && beta - alpha === 1 && this.hasPieces(pos.side) && evaluate(pos) >= beta) {
      makeNull(pos);
      let s: number;
      try { s = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false); } finally { unmakeNull(pos); }
      if (s >= beta) return beta;
    }

    const moves = genPseudo(pos, []);
    const scores = this.orderScores(moves, ttMove, ply);
    const alpha0 = alpha;
    let best = -INF, bestMove = 0, legal = 0;
    for (let i = 0; i < moves.length; i++) {
      // Selection sort step: pick the highest-scored remaining move.
      let bi = i;
      for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[bi]) bi = j;
      if (bi !== i) { [moves[i], moves[bi]] = [moves[bi], moves[i]]; [scores[i], scores[bi]] = [scores[bi], scores[i]]; }
      const m = moves[i];
      make(pos, m);
      if (isAttacked(pos, pos.kings[pos.side ^ 1], pos.side)) { unmake(pos); continue; }
      legal++;
      let s: number;
      try {
        if (legal === 1) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        else {
          // Late-move reduction for quiet moves searched late.
          const quiet = !(moveFlags(m) & F_CAPTURE) && !movePromo(m);
          const r = quiet && depth >= 3 && legal > 4 && !checked ? 1 : 0;
          s = -this.negamax(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
          if (s > alpha && (r || s < beta)) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        }
      } finally {
        unmake(pos);
      }
      if (s > best) { best = s; bestMove = m; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (!(moveFlags(m) & F_CAPTURE)) {
          const k = ply * 2;
          if (this.killers[k] !== m) { this.killers[k + 1] = this.killers[k]; this.killers[k] = m; }
          this.history[moveFrom(m) * 64 + moveTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (!legal) return checked ? -MATE + ply : 0;

    // Store (mate scores relative to this node).
    let store = best;
    if (store > MATE - 500) store += ply; else if (store < -MATE + 500) store -= ply;
    if (this.ttKey[idx] !== pos.h2 || this.ttDepth[idx] <= depth) {
      this.ttKey[idx] = pos.h2; this.ttMove[idx] = bestMove; this.ttScore[idx] = store; this.ttDepth[idx] = depth;
      this.ttFlag[idx] = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT;
    }
    return best;
  }

  private quiesce(alpha: number, beta: number, ply: number): number {
    const pos = this.pos;
    this.checkTime();
    const stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply >= MAX_PLY - 2) return stand;
    const moves = genPseudo(pos, [], true);
    const scores = this.orderScores(moves, 0, ply);
    for (let i = 0; i < moves.length; i++) {
      let bi = i;
      for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[bi]) bi = j;
      if (bi !== i) { [moves[i], moves[bi]] = [moves[bi], moves[i]]; [scores[i], scores[bi]] = [scores[bi], scores[i]]; }
      const m = moves[i];
      // Delta pruning: even winning this piece can't lift us to alpha.
      const victim = pos.board[moveTo(m)];
      if (!movePromo(m) && victim && stand + MG_VAL[typeOf(victim)] + 200 < alpha) continue;
      make(pos, m);
      if (isAttacked(pos, pos.kings[pos.side ^ 1], pos.side)) { unmake(pos); continue; }
      let s: number;
      try { s = -this.quiesce(-beta, -alpha, ply + 1); } finally { unmake(pos); }
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }

  private orderScores(moves: number[], ttMove: number, ply: number): Int32Array {
    const b = this.pos.board;
    const out = new Int32Array(moves.length);
    const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (m === ttMove) { out[i] = 2_000_000; continue; }
      const fl = moveFlags(m), promo = movePromo(m);
      if (fl & F_CAPTURE) {
        const victim = typeOf(b[moveTo(m)]) || PAWN;
        out[i] = 1_000_000 + MG_VAL[victim] * 10 - MG_VAL[typeOf(b[moveFrom(m)])] / 10 + (promo === QUEEN ? 9000 : 0);
      } else if (promo) out[i] = promo === QUEEN ? 950_000 : 100;
      else if (m === k1) out[i] = 900_000;
      else if (m === k2) out[i] = 850_000;
      else out[i] = Math.min(800_000, this.history[moveFrom(m) * 64 + moveTo(m)]);
    }
    return out;
  }

  private hasPieces(side: number): boolean {
    const b = this.pos.board;
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq];
      if (p && colorOf(p) === side) { const t = typeOf(p); if (t !== PAWN && t !== KING) return true; }
    }
    return false;
  }

  /** Any earlier occurrence of this position since the last irreversible move counts as a draw in search. */
  private repeated(): boolean {
    const pos = this.pos;
    const len = pos.hist1.length;
    for (let i = len - 2, k = 2; i >= 0 && k <= pos.halfmove; i -= 2, k += 2) {
      if (pos.hist1[i] === pos.h1 && pos.hist2[i] === pos.h2) return true;
    }
    return false;
  }
}

/** Synchronous helper (tests / tools only): run a full search without yielding. */
export function searchBlocking(pos: Position, level: Level): number {
  const job = new SearchJob(pos, level);
  while (!job.step(50)) { /* keep going */ }
  return job.result;
}

