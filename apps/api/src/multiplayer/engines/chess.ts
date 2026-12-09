import {
  clonePosition, fromFen, make, moveFlags, moveFrom, movePromo, moveTo, START_FEN, status, toSan, typeOf, colorOf,
  F_CAPTURE, F_EP, type Position, type Status,
} from "./chess-rules";
import type { TurnEngine } from "./types";

/** Seat 0 plays White, seat 1 plays Black (seats rotate on rematch, so colours alternate). */
interface S {
  pos: Position;
  status: Status;
  san: string[];
  lastMove: { from: number; to: number } | null;
  /** Captured piece codes, by the colour that captured them. */
  captured: [number[], number[]];
}

interface Move { from: number; to: number; promo: number }

const PROMOS = new Set([0, 2, 3, 4, 5]); // none, knight, bishop, rook, queen
const isSquare = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 64;

export const chess: TurnEngine<S, Move> = {
  key: "chess",
  seats: 2,
  turnTimeMs: 120_000,
  init() {
    const pos = fromFen(START_FEN);
    return { pos, status: status(pos), san: [], lastMove: null, captured: [[], []] };
  },
  parseMove(raw) {
    if (!raw || typeof raw !== "object") return null;
    const { from, to, promo = 0 } = raw as Record<string, unknown>;
    if (!isSquare(from) || !isSquare(to) || from === to) return null;
    if (!Number.isInteger(promo) || !PROMOS.has(promo as number)) return null;
    return { from, to, promo: promo as number };
  },
  apply(state, seat, mv) {
    if (state.status.over) return { error: "Game is over" };
    if (seat !== state.pos.side) return { error: "Not your turn" };
    const candidates = state.status.moves.filter((m) => moveFrom(m) === mv.from && moveTo(m) === mv.to);
    if (!candidates.length) return { error: "Illegal move" };
    const promoting = candidates.some((m) => movePromo(m));
    const m = promoting ? candidates.find((c) => movePromo(c) === (mv.promo || 5)) : candidates[0];
    if (m === undefined) return { error: "Choose a promotion piece" };

    const pos = clonePosition(state.pos);
    const san = toSan(pos, m, state.status.moves);
    const fl = moveFlags(m);
    const captured: [number[], number[]] = [[...state.captured[0]], [...state.captured[1]]];
    if (fl & F_EP) captured[seat].push((seat ^ 1) * 8 + 1);
    else if (fl & F_CAPTURE) captured[seat].push(pos.board[mv.to]);
    make(pos, m);
    pos.undo = []; // nothing ever unmakes a played move; don't let the stack grow
    return { state: { pos, status: status(pos), san: [...state.san, san], lastMove: { from: mv.from, to: mv.to }, captured } };
  },
  outcome(state) {
    if (!state.status.over) return null;
    return state.status.winner === null ? { winnerSeat: null, reason: "draw" } : { winnerSeat: state.status.winner, reason: "win" };
  },
  currentSeat: (s) => s.pos.side,
  view(s) {
    return {
      board: Array.from(s.pos.board),
      side: s.pos.side,
      check: s.status.check,
      lastMove: s.lastMove,
      san: s.san,
      result: s.status.outcome,
      captured: s.captured,
      // [from, to, isPromotion] – lets the client highlight targets without its own rules engine.
      legal: s.status.over ? [] : s.status.moves.map((m) => [moveFrom(m), moveTo(m), movePromo(m) ? 1 : 0]),
      kingInCheck: s.status.check ? s.pos.kings[s.pos.side] : null,
      material: materialBalance(s.pos),
    };
  },
};

const VALUE = [0, 1, 3, 3, 5, 9, 0];
function materialBalance(pos: Position) {
  let white = 0;
  for (const p of pos.board) if (p) white += colorOf(p) === 0 ? VALUE[typeOf(p)] : -VALUE[typeOf(p)];
  return white;
}
