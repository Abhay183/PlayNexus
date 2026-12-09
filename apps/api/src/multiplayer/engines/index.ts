import { chess } from "./chess";
import { connectFour } from "./connect-four";
import { cricketDuel } from "./cricket-duel";
import { penaltyDuel } from "./penalty-duel";
import { ticTacToe } from "./tic-tac-toe";
import type { TurnEngine } from "./types";

/** moduleKey -> engine. A game appears in the lobby when its meta.json sets `"multiplayer": true` and its moduleKey is here. */
export const ENGINES: Record<string, TurnEngine<any, any>> = Object.fromEntries(
  [ticTacToe, connectFour, chess, cricketDuel, penaltyDuel].map((e) => [e.key, e]),
);
