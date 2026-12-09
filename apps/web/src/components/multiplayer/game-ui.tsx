"use client";
import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/format";
import { ChessBoard, ChessCaptures, ChessMoveList, ChessPiece, type ChessView } from "./boards/chess-board";
import { ConnectFourBoard, DISC, type ConnectFourView } from "./boards/connect-four-board";
import { CricketBoard, CricketLog, type CricketView } from "./boards/cricket-board";
import { PenaltyBoard, type PenaltyView } from "./boards/penalty-board";
import { OMark, TicTacToeBoard, XMark, type TicTacToeView } from "./boards/ttt-board";
import type { BoardProps, Player } from "./types";

/**
 * Everything the room needs to know about one multiplayer game: its board,
 * how to label each seat, an optional side panel and the short rules.
 */
export interface GameUi<V = unknown> {
  Board: ComponentType<BoardProps<V>>;
  /** Small marker next to a player's name (X/O, disc colour, piece colour…). */
  seatBadge: (seat: number) => ReactNode;
  seatLabel: (seat: number) => string;
  /** Extra line under a player's name (e.g. chess captures). */
  playerExtra?: (view: V, seat: number) => ReactNode;
  panel?: { title: string; render: (view: V, players: Player[], mySeat: number | null) => ReactNode };
  rules: string[];
  /** Simultaneous-pick games show "Locked in" instead of "Your turn". */
  simultaneous?: boolean;
}

/**
 * Type-checks one game's UI against its own view type, then widens it for the
 * registry. The room only ever passes a game the view the server built for it.
 */
const defineUi = <V,>(ui: GameUi<V>) => ui as unknown as GameUi;

const dot = (cls: string) => <span className={cn("block h-6 w-6 rounded-full ring-2 ring-white/10", cls)} />;

export const GAME_UI: Record<string, GameUi> = {
  "tic-tac-toe": defineUi<TicTacToeView>({
    Board: TicTacToeBoard,
    seatBadge: (s) => (s === 0 ? <XMark className="h-7 w-7" /> : <OMark className="h-7 w-7" />),
    seatLabel: (s) => (s === 0 ? "Plays X" : "Plays O"),
    rules: ["Take turns placing your mark on the 3×3 grid.", "Three in a row – across, down or diagonal – wins.", "First move alternates on every rematch.", "30 seconds per move."],
  }),
  "connect-four": defineUi<ConnectFourView>({
    Board: ConnectFourBoard,
    seatBadge: (s) => dot(DISC[s]),
    seatLabel: (s) => (s === 0 ? "Amber discs" : "Red discs"),
    rules: ["Drop a disc into any column – it falls to the lowest free slot.", "Connect four of your discs in a line to win.", "Full board with no line is a draw.", "30 seconds per move."],
  }),
  chess: defineUi<ChessView>({
    Board: ChessBoard,
    seatBadge: (s) => <span className="block h-8 w-8"><ChessPiece code={s * 8 + 6} /></span>,
    seatLabel: (s) => (s === 0 ? "White" : "Black"),
    playerExtra: (view, seat) => <ChessCaptures view={view} seat={seat} />,
    panel: { title: "Moves", render: (view) => <ChessMoveList san={view.san} /> },
    rules: ["Full chess rules: castling, en passant and promotion.", "Checkmate wins. Stalemate, repetition, the 50-move rule and insufficient material are draws.", "Click a piece, then a highlighted square.", "2 minutes per move. Colours swap on rematch."],
  }),
  "cricket-duel": defineUi<CricketView>({
    Board: CricketBoard,
    seatBadge: () => <span className="grid h-7 w-7 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff8a9a,#e2384d_55%,#8d1628)] text-[10px] font-bold text-white/80">◐</span>,
    seatLabel: () => "Cricketer",
    panel: { title: "Scorecard", render: (view, players, mySeat) => <CricketLog view={view} players={players} mySeat={mySeat} /> },
    rules: ["Batter secretly picks a shot: 1, 2, 3, 4 or 6.", "Bowler secretly picks the shot they expect.", "A correct read is a wicket; otherwise the runs count.", "12 balls or 3 wickets per innings, then chase the target. 20 seconds per ball."],
    simultaneous: true,
  }),
  "penalty-duel": defineUi<PenaltyView>({
    Board: PenaltyBoard,
    seatBadge: () => <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-sm text-bg">⚽</span>,
    seatLabel: () => "Footballer",
    rules: ["Roles swap every kick: striker, then keeper.", "Striker aims left, centre or right; keeper dives – both in secret.", "Same zone = saved. Otherwise it's a goal.", "Five kicks each, then sudden death. 15 seconds per kick."],
    simultaneous: true,
  }),
};

export const getGameUi = (moduleKey: string): GameUi | undefined => (Object.hasOwn(GAME_UI, moduleKey) ? GAME_UI[moduleKey] : undefined);
