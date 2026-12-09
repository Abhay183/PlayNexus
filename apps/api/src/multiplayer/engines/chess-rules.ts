/**
 * Server copy of the chess rules engine. Keep byte-identical (below this banner)
 * with apps/web/src/games/chess/rules.ts – test/core.test.ts enforces it.
 */
/**
 * Nexus Chess – pure rules engine (no DOM, no rendering).
 *
 * Board: Int8Array(64), square = rank * 8 + file (a1 = 0, h8 = 63).
 * Piece code = colour * 8 + type (white 1..6, black 9..14), 0 = empty.
 * Moves are packed integers: from | to << 6 | promo << 12 | flags << 15.
 * Positions are mutated with make()/unmake() for speed; every make() pushes an
 * undo record so the engine can search without allocating board copies.
 */

export const WHITE = 0, BLACK = 1;
export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;

export const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;

export const moveFrom = (m: number) => m & 63;
export const moveTo = (m: number) => (m >> 6) & 63;
export const movePromo = (m: number) => (m >> 12) & 7;
export const moveFlags = (m: number) => m >> 15;
const mk = (from: number, to: number, promo: number, flags: number) => from | (to << 6) | (promo << 12) | (flags << 15);

export const colorOf = (p: number) => p >> 3;
export const typeOf = (p: number) => p & 7;
export const fileOf = (sq: number) => sq & 7;
export const rankOf = (sq: number) => sq >> 3;

/* ---------- precomputed attack tables ---------- */

const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;
const KNIGHT_T: number[][] = [];
const KING_T: number[][] = [];
/** PAWN_ATT[colour][sq] = squares a pawn of that colour on sq attacks. */
const PAWN_ATT: number[][][] = [[], []];
/** RAYS[sq][dir]: dirs 0-3 orthogonal, 4-7 diagonal, nearest square first. */
const RAYS: number[][][] = [];
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
for (let sq = 0; sq < 64; sq++) {
  const f = fileOf(sq), r = rankOf(sq);
  KNIGHT_T[sq] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
    .filter(([df, dr]) => onBoard(f + df, r + dr)).map(([df, dr]) => (r + dr) * 8 + f + df);
  KING_T[sq] = DIRS.filter(([df, dr]) => onBoard(f + df, r + dr)).map(([df, dr]) => (r + dr) * 8 + f + df);
  PAWN_ATT[WHITE][sq] = [-1, 1].filter((df) => onBoard(f + df, r + 1)).map((df) => (r + 1) * 8 + f + df);
  PAWN_ATT[BLACK][sq] = [-1, 1].filter((df) => onBoard(f + df, r - 1)).map((df) => (r - 1) * 8 + f + df);
  RAYS[sq] = DIRS.map(([df, dr]) => {
    const out: number[] = [];
    for (let k = 1; onBoard(f + df * k, r + dr * k); k++) out.push((r + dr * k) * 8 + f + df * k);
    return out;
  });
}

/** Castling-right masks: moving from / capturing on these squares clears rights (1 WK, 2 WQ, 4 BK, 8 BQ). */
const CR_MASK = new Int8Array(64).fill(15);
CR_MASK[4] = 15 & ~3; CR_MASK[7] = 15 & ~1; CR_MASK[0] = 15 & ~2;
CR_MASK[60] = 15 & ~12; CR_MASK[63] = 15 & ~4; CR_MASK[56] = 15 & ~8;

/* ---------- zobrist hashing (two independent 32-bit keys) ---------- */

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s | 0;
  };
}
const rngA = makeRng(0x9e3779b9), rngB = makeRng(0x85ebca6b);
const ZP1 = new Int32Array(16 * 64).map(() => rngA()), ZP2 = new Int32Array(16 * 64).map(() => rngB());
const ZC1 = new Int32Array(16).map(() => rngA()), ZC2 = new Int32Array(16).map(() => rngB());
const ZE1 = new Int32Array(8).map(() => rngA()), ZE2 = new Int32Array(8).map(() => rngB());
const ZS1 = rngA(), ZS2 = rngB();

/* ---------- position ---------- */

interface Undo { move: number; captured: number; castling: number; ep: number; halfmove: number; h1: number; h2: number }

export interface Position {
  board: Int8Array;
  side: number;
  castling: number;
  /** En-passant target square, only set when a capture there is actually possible (keeps repetition exact). */
  ep: number;
  halfmove: number;
  fullmove: number;
  kings: [number, number];
  h1: number;
  h2: number;
  /** Hash history of earlier positions (parallel arrays), for repetition detection. */
  hist1: number[];
  hist2: number[];
  undo: Undo[];
}

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const FEN_PIECES = " PNBRQK  pnbrqk";

export function fromFen(fen: string): Position {
  const [placement, side = "w", cast = "-", ep = "-", half = "0", full = "1"] = fen.trim().split(/\s+/);
  const board = new Int8Array(64);
  const rows = placement.split("/");
  if (rows.length !== 8) throw new Error("bad fen");
  for (let i = 0; i < 8; i++) {
    let f = 0;
    for (const ch of rows[i]) {
      if (/\d/.test(ch)) f += Number(ch);
      else {
        const code = FEN_PIECES.indexOf(ch);
        if (code <= 0) throw new Error("bad fen piece");
        board[(7 - i) * 8 + f] = code;
        f++;
      }
    }
  }
  let castling = 0;
  if (cast.includes("K")) castling |= 1;
  if (cast.includes("Q")) castling |= 2;
  if (cast.includes("k")) castling |= 4;
  if (cast.includes("q")) castling |= 8;
  const kings: [number, number] = [board.indexOf(KING), board.indexOf(8 + KING)];
  const pos: Position = {
    board, side: side === "b" ? BLACK : WHITE, castling, ep: -1,
    halfmove: Number(half) || 0, fullmove: Number(full) || 1, kings, h1: 0, h2: 0, hist1: [], hist2: [], undo: [],
  };
  if (ep !== "-") {
    const sq = (Number(ep[1]) - 1) * 8 + (ep.charCodeAt(0) - 97);
    if (epCapturable(pos, sq)) pos.ep = sq;
  }
  rehash(pos);
  return pos;
}

export function toFen(pos: Position): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = "", empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pos.board[r * 8 + f];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += FEN_PIECES[p];
    }
    rows.push(row + (empty || ""));
  }
  const c = pos.castling;
  const cast = (c & 1 ? "K" : "") + (c & 2 ? "Q" : "") + (c & 4 ? "k" : "") + (c & 8 ? "q" : "") || "-";
  return `${rows.join("/")} ${pos.side ? "b" : "w"} ${cast} ${pos.ep >= 0 ? squareName(pos.ep) : "-"} ${pos.halfmove} ${pos.fullmove}`;
}

export function clonePosition(p: Position): Position {
  return {
    board: p.board.slice(), side: p.side, castling: p.castling, ep: p.ep, halfmove: p.halfmove, fullmove: p.fullmove,
    kings: [p.kings[0], p.kings[1]], h1: p.h1, h2: p.h2, hist1: p.hist1.slice(), hist2: p.hist2.slice(), undo: [],
  };
}

function rehash(pos: Position) {
  let h1 = 0, h2 = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq];
    if (p) { h1 ^= ZP1[p * 64 + sq]; h2 ^= ZP2[p * 64 + sq]; }
  }
  h1 ^= ZC1[pos.castling]; h2 ^= ZC2[pos.castling];
  if (pos.ep >= 0) { h1 ^= ZE1[pos.ep & 7]; h2 ^= ZE2[pos.ep & 7]; }
  if (pos.side) { h1 ^= ZS1; h2 ^= ZS2; }
  pos.h1 = h1; pos.h2 = h2;
}

/** Is there a pawn of the side to move that could capture onto `epSq`? */
function epCapturable(pos: Position, epSq: number): boolean {
  const pawn = pos.side * 8 + PAWN;
  for (const s of PAWN_ATT[pos.side ^ 1][epSq]) if (pos.board[s] === pawn) return true;
  return false;
}

export const squareName = (sq: number) => String.fromCharCode(97 + fileOf(sq)) + (rankOf(sq) + 1);

/* ---------- attacks ---------- */

export function isAttacked(pos: Position, sq: number, by: number): boolean {
  const b = pos.board, base = by * 8;
  for (const s of PAWN_ATT[by ^ 1][sq]) if (b[s] === base + PAWN) return true;
  for (const s of KNIGHT_T[sq]) if (b[s] === base + KNIGHT) return true;
  for (const s of KING_T[sq]) if (b[s] === base + KING) return true;
  const rays = RAYS[sq];
  for (let d = 0; d < 8; d++) {
    const ray = rays[d];
    const a = d < 4 ? base + ROOK : base + BISHOP, q = base + QUEEN;
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (!p) continue;
      if (p === a || p === q) return true;
      break;
    }
  }
  return false;
}

export const inCheck = (pos: Position, side = pos.side) => isAttacked(pos, pos.kings[side], side ^ 1);

/* ---------- move generation ---------- */

const PROMOS = [QUEEN, KNIGHT, ROOK, BISHOP];

/** Pseudo-legal moves (may leave own king in check). capturesOnly also includes promotions. */
export function genPseudo(pos: Position, out: number[], capturesOnly = false): number[] {
  const b = pos.board, side = pos.side, opp = side ^ 1;
  for (let from = 0; from < 64; from++) {
    const p = b[from];
    if (!p || colorOf(p) !== side) continue;
    const t = typeOf(p);
    if (t === PAWN) {
      const dir = side === WHITE ? 8 : -8;
      const startRank = side === WHITE ? 1 : 6, lastRank = side === WHITE ? 7 : 0;
      const one = from + dir;
      if (!b[one]) {
        if (rankOf(one) === lastRank) for (const pr of PROMOS) out.push(mk(from, one, pr, 0));
        else if (!capturesOnly) {
          out.push(mk(from, one, 0, 0));
          const two = one + dir;
          if (rankOf(from) === startRank && !b[two]) out.push(mk(from, two, 0, F_DOUBLE));
        }
      }
      for (const to of PAWN_ATT[side][from]) {
        const q = b[to];
        if (q && colorOf(q) === opp) {
          if (rankOf(to) === lastRank) for (const pr of PROMOS) out.push(mk(from, to, pr, F_CAPTURE));
          else out.push(mk(from, to, 0, F_CAPTURE));
        } else if (to === pos.ep) out.push(mk(from, to, 0, F_CAPTURE | F_EP));
      }
    } else if (t === KNIGHT || t === KING) {
      const tbl = t === KNIGHT ? KNIGHT_T[from] : KING_T[from];
      for (const to of tbl) {
        const q = b[to];
        if (!q) { if (!capturesOnly) out.push(mk(from, to, 0, 0)); }
        else if (colorOf(q) === opp) out.push(mk(from, to, 0, F_CAPTURE));
      }
      if (t === KING && !capturesOnly) genCastles(pos, from, out);
    } else {
      const d0 = t === BISHOP ? 4 : 0, d1 = t === ROOK ? 4 : 8;
      const rays = RAYS[from];
      for (let d = d0; d < d1; d++) {
        const ray = rays[d];
        for (let i = 0; i < ray.length; i++) {
          const to = ray[i], q = b[to];
          if (!q) { if (!capturesOnly) out.push(mk(from, to, 0, 0)); continue; }
          if (colorOf(q) === opp) out.push(mk(from, to, 0, F_CAPTURE));
          break;
        }
      }
    }
  }
  return out;
}

function genCastles(pos: Position, from: number, out: number[]) {
  const b = pos.board, side = pos.side, opp = side ^ 1;
  const home = side === WHITE ? 4 : 60;
  if (from !== home) return;
  const kBit = side === WHITE ? 1 : 4, qBit = side === WHITE ? 2 : 8;
  const rook = side * 8 + ROOK;
  if (pos.castling & kBit && !b[home + 1] && !b[home + 2] && b[home + 3] === rook &&
      !isAttacked(pos, home, opp) && !isAttacked(pos, home + 1, opp) && !isAttacked(pos, home + 2, opp)) {
    out.push(mk(home, home + 2, 0, F_CASTLE));
  }
  if (pos.castling & qBit && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === rook &&
      !isAttacked(pos, home, opp) && !isAttacked(pos, home - 1, opp) && !isAttacked(pos, home - 2, opp)) {
    out.push(mk(home, home - 2, 0, F_CASTLE));
  }
}

/* ---------- make / unmake ---------- */

export function make(pos: Position, m: number) {
  const b = pos.board;
  const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, fl = m >> 15;
  const side = pos.side, p = b[from];
  let captured = b[to];
  pos.undo.push({ move: m, captured: 0, castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove, h1: pos.h1, h2: pos.h2 });
  pos.hist1.push(pos.h1); pos.hist2.push(pos.h2);
  let h1 = pos.h1, h2 = pos.h2;
  if (pos.ep >= 0) { h1 ^= ZE1[pos.ep & 7]; h2 ^= ZE2[pos.ep & 7]; }
  if (fl & F_EP) {
    const capSq = to + (side === WHITE ? -8 : 8);
    captured = b[capSq];
    b[capSq] = 0;
    h1 ^= ZP1[captured * 64 + capSq]; h2 ^= ZP2[captured * 64 + capSq];
  } else if (captured) {
    h1 ^= ZP1[captured * 64 + to]; h2 ^= ZP2[captured * 64 + to];
  }
  pos.undo[pos.undo.length - 1].captured = captured;
  b[from] = 0;
  h1 ^= ZP1[p * 64 + from]; h2 ^= ZP2[p * 64 + from];
  const placed = promo ? side * 8 + promo : p;
  b[to] = placed;
  h1 ^= ZP1[placed * 64 + to]; h2 ^= ZP2[placed * 64 + to];
  if (fl & F_CASTLE) {
    const [rf, rt] = castleRook(to);
    const rook = b[rf];
    b[rf] = 0; b[rt] = rook;
    h1 ^= ZP1[rook * 64 + rf] ^ ZP1[rook * 64 + rt]; h2 ^= ZP2[rook * 64 + rf] ^ ZP2[rook * 64 + rt];
  }
  if (typeOf(p) === KING) pos.kings[side] = to;
  const nc = pos.castling & CR_MASK[from] & CR_MASK[to];
  if (nc !== pos.castling) { h1 ^= ZC1[pos.castling] ^ ZC1[nc]; h2 ^= ZC2[pos.castling] ^ ZC2[nc]; pos.castling = nc; }
  pos.side = side ^ 1;
  pos.ep = -1;
  if (fl & F_DOUBLE) {
    const epSq = (from + to) >> 1;
    if (epCapturable(pos, epSq)) { pos.ep = epSq; h1 ^= ZE1[epSq & 7]; h2 ^= ZE2[epSq & 7]; }
  }
  pos.halfmove = typeOf(p) === PAWN || captured ? 0 : pos.halfmove + 1;
  if (side === BLACK) pos.fullmove++;
  h1 ^= ZS1; h2 ^= ZS2;
  pos.h1 = h1; pos.h2 = h2;
}

export function unmake(pos: Position) {
  const u = pos.undo.pop()!;
  pos.hist1.pop(); pos.hist2.pop();
  const b = pos.board, m = u.move;
  const from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, fl = m >> 15;
  const side = pos.side ^ 1;
  const moved = b[to];
  b[from] = promo ? side * 8 + PAWN : moved;
  if (fl & F_EP) {
    b[to] = 0;
    b[to + (side === WHITE ? -8 : 8)] = u.captured;
  } else b[to] = u.captured;
  if (fl & F_CASTLE) {
    const [rf, rt] = castleRook(to);
    b[rf] = b[rt]; b[rt] = 0;
  }
  if (typeOf(moved) === KING) pos.kings[side] = from;
  if (side === BLACK) pos.fullmove--;
  pos.side = side;
  pos.castling = u.castling; pos.ep = u.ep; pos.halfmove = u.halfmove; pos.h1 = u.h1; pos.h2 = u.h2;
}

function castleRook(kingTo: number): [number, number] {
  switch (kingTo) {
    case 6: return [7, 5];
    case 2: return [0, 3];
    case 62: return [63, 61];
    default: return [56, 59];
  }
}

/** Pass the move (used only by search for null-move pruning). */
export function makeNull(pos: Position) {
  pos.undo.push({ move: 0, captured: 0, castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove, h1: pos.h1, h2: pos.h2 });
  pos.hist1.push(pos.h1); pos.hist2.push(pos.h2);
  if (pos.ep >= 0) { pos.h1 ^= ZE1[pos.ep & 7]; pos.h2 ^= ZE2[pos.ep & 7]; pos.ep = -1; }
  pos.h1 ^= ZS1; pos.h2 ^= ZS2;
  pos.side ^= 1;
  pos.halfmove = 0; // a null move breaks repetition chains for search purposes
}
export function unmakeNull(pos: Position) {
  const u = pos.undo.pop()!;
  pos.hist1.pop(); pos.hist2.pop();
  pos.side ^= 1;
  pos.ep = u.ep; pos.halfmove = u.halfmove; pos.h1 = u.h1; pos.h2 = u.h2;
}

/** Fully legal moves for the side to move. */
export function legalMoves(pos: Position): number[] {
  const out: number[] = [];
  for (const m of genPseudo(pos, [])) {
    make(pos, m);
    if (!isAttacked(pos, pos.kings[pos.side ^ 1], pos.side)) out.push(m);
    unmake(pos);
  }
  return out;
}

/* ---------- draws & game status ---------- */

/** Number of earlier occurrences of the current position (same placement, side, castling and ep rights). */
export function repetitions(pos: Position): number {
  let n = 0;
  const len = pos.hist1.length;
  // Only positions since the last irreversible move can repeat; step 2 keeps the same side to move.
  for (let i = len - 2, k = 2; i >= 0 && k <= pos.halfmove; i -= 2, k += 2) {
    if (pos.hist1[i] === pos.h1 && pos.hist2[i] === pos.h2) n++;
  }
  return n;
}

export function insufficientMaterial(pos: Position): boolean {
  let minors = 0, bishopsLight = 0, bishopsDark = 0, knights = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq];
    if (!p) continue;
    const t = typeOf(p);
    if (t === KING) continue;
    if (t === PAWN || t === ROOK || t === QUEEN) return false;
    minors++;
    if (t === KNIGHT) knights++;
    else if ((fileOf(sq) + rankOf(sq)) % 2) bishopsLight++; else bishopsDark++;
  }
  if (minors <= 1) return true; // K v K, K+N v K, K+B v K
  // Only bishops, all on one square colour: no mate is possible.
  return knights === 0 && (bishopsLight === 0 || bishopsDark === 0);
}

export type Outcome = "checkmate" | "stalemate" | "insufficient" | "fifty" | "threefold";

export interface Status { over: boolean; outcome: Outcome | null; check: boolean; moves: number[]; winner: number | null }

export function status(pos: Position): Status {
  const moves = legalMoves(pos);
  const check = inCheck(pos);
  if (!moves.length) {
    return check
      ? { over: true, outcome: "checkmate", check, moves, winner: pos.side ^ 1 }
      : { over: true, outcome: "stalemate", check, moves, winner: null };
  }
  if (insufficientMaterial(pos)) return { over: true, outcome: "insufficient", check, moves, winner: null };
  if (pos.halfmove >= 100) return { over: true, outcome: "fifty", check, moves, winner: null };
  if (repetitions(pos) >= 2) return { over: true, outcome: "threefold", check, moves, winner: null };
  return { over: false, outcome: null, check, moves, winner: null };
}

/* ---------- SAN ---------- */

const SAN_LETTER = ["", "", "N", "B", "R", "Q", "K"];

/** Standard algebraic notation for a legal move in `pos` (computed before the move is made). */
export function toSan(pos: Position, m: number, legal = legalMoves(pos)): string {
  const from = moveFrom(m), to = moveTo(m), fl = moveFlags(m), promo = movePromo(m);
  const p = pos.board[from], t = typeOf(p);
  let san: string;
  if (fl & F_CASTLE) san = fileOf(to) === 6 ? "O-O" : "O-O-O";
  else {
    san = SAN_LETTER[t];
    if (t === PAWN) {
      if (fl & F_CAPTURE) san += String.fromCharCode(97 + fileOf(from));
    } else {
      const rivals = legal.filter((o) => o !== m && moveTo(o) === to && pos.board[moveFrom(o)] === p);
      if (rivals.length) {
        const sameFile = rivals.some((o) => fileOf(moveFrom(o)) === fileOf(from));
        const sameRank = rivals.some((o) => rankOf(moveFrom(o)) === rankOf(from));
        if (!sameFile) san += String.fromCharCode(97 + fileOf(from));
        else if (!sameRank) san += String(rankOf(from) + 1);
        else san += squareName(from);
      }
    }
    if (fl & F_CAPTURE) san += "x";
    san += squareName(to);
    if (promo) san += "=" + SAN_LETTER[promo];
  }
  make(pos, m);
  if (inCheck(pos)) san += legalMoves(pos).length ? "+" : "#";
  unmake(pos);
  return san;
}

/* ---------- perft (testing) ---------- */

export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of genPseudo(pos, [])) {
    make(pos, m);
    if (!isAttacked(pos, pos.kings[pos.side ^ 1], pos.side)) n += depth === 1 ? 1 : perft(pos, depth - 1);
    unmake(pos);
  }
  return n;
}

export const PIECE_VALUE = [0, 1, 3, 3, 5, 9, 0];
