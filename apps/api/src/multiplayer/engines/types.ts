/**
 * Server-authoritative game engine contract.
 * Clients only send intents; the server validates and applies every move.
 */
export type Outcome = { winnerSeat: number | null; reason: "win" | "draw" } | null;

export interface TurnEngine<S = unknown, M = unknown> {
  key: string;
  seats: number;
  /**
   * How long a player has to act before the turn is forfeited. The room
   * re-arms the timer after every accepted move. Omit for no limit.
   */
  turnTimeMs?: number;
  init(): S;
  /** Parse untrusted client input into a move or return null. */
  parseMove(raw: unknown): M | null;
  /** Returns an error string if illegal, otherwise mutates nothing and returns the new state. */
  apply(state: S, seat: number, move: M): { state: S } | { error: string };
  outcome(state: S): Outcome;
  /** The seat the game is "about" right now (the player to move, or the batter/shooter). */
  currentSeat(state: S): number;
  /**
   * Seats that still owe a move. Turn-based games return `[currentSeat]`;
   * simultaneous-pick games (both players choose in secret) return every seat
   * that hasn't locked in yet. Defaults to `[currentSeat(state)]`.
   */
  actingSeats?(state: S): number[];
  /** Public view sent to every client. Must never leak a hidden pick. */
  view(state: S): unknown;
}

export function actingSeats<S>(engine: TurnEngine<S, unknown>, state: S): number[] {
  return engine.actingSeats ? engine.actingSeats(state) : [engine.currentSeat(state)];
}
