import type { GameClientMeta, GameModule } from "./types";

/**
 * Static map of game module loaders. Each entry is code-split (dynamic import),
 * so a game's code is only downloaded when someone plays it.
 * The key is `Game.moduleKey` in the database.
 */
type Loader = () => Promise<{ default: GameModule }>;

export const GAME_LOADERS: Record<string, Loader> = {
  snake: () => import("./snake"),
  "brick-breaker": () => import("./brick-breaker"),
  "space-shooter": () => import("./space-shooter"),
  "sky-glide": () => import("./sky-glide"),
  "highway-racer": () => import("./highway-racer"),
  "endless-runner": () => import("./endless-runner"),
  "fruit-slash": () => import("./fruit-slash"),
  "merge-2048": () => import("./merge-2048"),
  minesweeper: () => import("./minesweeper"),
  "memory-match": () => import("./memory-match"),
  sudoku: () => import("./sudoku"),
  "penalty-shootout": () => import("./penalty-shootout"),
  basketball: () => import("./basketball"),
  "tic-tac-toe": () => import("./tic-tac-toe"),
  "cricket-batting": () => import("./cricket-batting"),
  "cricket-bowling": () => import("./cricket-bowling"),
  "table-tennis": () => import("./table-tennis"),
  "mini-golf": () => import("./mini-golf"),
  chess: () => import("./chess"),
  "pattern-mind": () => import("./pattern-mind"),
  "world-quiz": () => import("./world-quiz"),
  "word-forge": () => import("./word-forge"),
  nonogram: () => import("./nonogram"),
  "code-breaker": () => import("./code-breaker"),
  "power-link": () => import("./power-link"),
  "math-sprint": () => import("./math-sprint"),
  "trivia-quiz": () => import("./trivia-quiz"),
  "chroma-clash": () => import("./chroma-clash"),
  "connect-four": () => import("./connect-four"),
  "cricket-duel": () => import("./cricket-duel"),
  "penalty-duel": () => import("./penalty-duel"),
};

import snakeMeta from "./snake/meta.json";
import brickMeta from "./brick-breaker/meta.json";
import shooterMeta from "./space-shooter/meta.json";
import glideMeta from "./sky-glide/meta.json";
import racerMeta from "./highway-racer/meta.json";
import runnerMeta from "./endless-runner/meta.json";
import fruitMeta from "./fruit-slash/meta.json";
import mergeMeta from "./merge-2048/meta.json";
import minesMeta from "./minesweeper/meta.json";
import memoryMeta from "./memory-match/meta.json";
import sudokuMeta from "./sudoku/meta.json";
import penaltyMeta from "./penalty-shootout/meta.json";
import basketMeta from "./basketball/meta.json";
import tttMeta from "./tic-tac-toe/meta.json";
import boundaryBlitzMeta from "./cricket-batting/meta.json";
import wicketHunterMeta from "./cricket-bowling/meta.json";
import tableTennisMeta from "./table-tennis/meta.json";
import miniGolfMeta from "./mini-golf/meta.json";
import chessMeta from "./chess/meta.json";
import patternMindMeta from "./pattern-mind/meta.json";
import worldQuizMeta from "./world-quiz/meta.json";
import wordForgeMeta from "./word-forge/meta.json";
import nonogramMeta from "./nonogram/meta.json";
import cipherCrackMeta from "./code-breaker/meta.json";
import powerLinkMeta from "./power-link/meta.json";
import mathSprintMeta from "./math-sprint/meta.json";
import triviaQuizMeta from "./trivia-quiz/meta.json";
import chromaClashMeta from "./chroma-clash/meta.json";
import connectFourMeta from "./connect-four/meta.json";
import cricketDuelMeta from "./cricket-duel/meta.json";
import penaltyDuelMeta from "./penalty-duel/meta.json";

const metas = [
  snakeMeta, brickMeta, shooterMeta, glideMeta, racerMeta, runnerMeta, fruitMeta,
  mergeMeta, minesMeta, memoryMeta, sudokuMeta, penaltyMeta, basketMeta, tttMeta, boundaryBlitzMeta, wicketHunterMeta, tableTennisMeta, miniGolfMeta, chessMeta, patternMindMeta, worldQuizMeta, wordForgeMeta, nonogramMeta, cipherCrackMeta, powerLinkMeta, mathSprintMeta, triviaQuizMeta, chromaClashMeta,
  connectFourMeta, cricketDuelMeta, penaltyDuelMeta,
];

export const GAME_CLIENT_META: Record<string, GameClientMeta> = Object.fromEntries(
  metas.map((m) => [m.moduleKey, m.client as GameClientMeta]),
);

/** Own-property lookup so keys like "constructor" can never resolve to Object.prototype members. */
export function getLoader(key: string): Loader | undefined {
  return Object.hasOwn(GAME_LOADERS, key) ? GAME_LOADERS[key] : undefined;
}

export function getClientMeta(key: string): GameClientMeta | undefined {
  return Object.hasOwn(GAME_CLIENT_META, key) ? GAME_CLIENT_META[key] : undefined;
}
