/** Shapes of the multiplayer API / socket payloads (see apps/api/src/multiplayer). */

export interface MpGame {
  slug: string;
  title: string;
  shortDescription: string;
  thumbnailUrl: string | null;
  accentColor: string;
  moduleKey: string;
  seats: number;
  turnTimeMs: number | null;
  openRooms: number;
  inQueue: number;
  liveMatches: number;
}

export interface OpenRoom {
  code: string;
  game: { slug: string; title: string };
  host: string;
  players: number;
  seats: number;
  createdAt: string;
}

export interface Player {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  seat: number;
  connected: boolean;
  rematch: boolean;
}

export interface MatchState {
  id: string;
  view: unknown;
  currentSeat: number | null;
  actingSeats: number[];
  turnRemainingMs: number | null;
  turnTimeMs: number | null;
  elapsedMs: number;
  outcome: { winnerSeat: number | null; reason: string } | null;
  endReason: string | null;
  finished: boolean;
  moveCount: number;
}

export interface RoomState {
  code: string;
  isPrivate: boolean;
  hostId: string;
  seats: number;
  game: { slug: string; title: string; moduleKey: string; accentColor: string; thumbnailUrl: string | null };
  players: Player[];
  /** True once this room's tournament match has a final result (no rematch). */
  tournamentDecided?: boolean;
  match: MatchState | null;
}

/** Props every live board receives. `view` is the engine's public view for that game. */
export interface BoardProps<V> {
  view: V;
  /** The viewer's seat, or null for a spectator. */
  mySeat: number | null;
  /** True when the viewer owes a move right now and the socket is connected. */
  canMove: boolean;
  finished: boolean;
  players: Player[];
  onMove: (move: unknown) => void;
}

export const nameForSeat = (players: Player[], seat: number, mySeat: number | null) =>
  seat === mySeat ? "You" : players.find((p) => p.seat === seat)?.displayName ?? "Opponent";
