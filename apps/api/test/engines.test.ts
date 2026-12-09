import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { chess } from "../src/multiplayer/engines/chess";
import { connectFour } from "../src/multiplayer/engines/connect-four";
import { cricketDuel } from "../src/multiplayer/engines/cricket-duel";
import { penaltyDuel } from "../src/multiplayer/engines/penalty-duel";
import { actingSeats, type TurnEngine } from "../src/multiplayer/engines/types";

/** Plays [seat, move] pairs; returns the final state or the first error. */
function play<S, M>(engine: TurnEngine<S, M>, moves: [number, unknown][]) {
  let s = engine.init();
  for (const [seat, raw] of moves) {
    const m = engine.parseMove(raw);
    if (m === null) return { s, error: "unparseable" };
    const r = engine.apply(s, seat, m);
    if ("error" in r) return { s, error: r.error };
    s = r.state;
  }
  return { s, error: null as string | null };
}

describe("chess engine", () => {
  it("keeps the server rules identical to the web copy", () => {
    const web = readFileSync(join(__dirname, "../../web/src/games/chess/rules.ts"), "utf8");
    const api = readFileSync(join(__dirname, "../src/multiplayer/engines/chess-rules.ts"), "utf8");
    assert.equal(api.slice(api.indexOf("*/\n") + 3), web);
  });
  it("enforces turn order and legality", () => {
    assert.equal(play(chess, [[1, { from: 52, to: 36 }]]).error, "Not your turn");
    assert.equal(play(chess, [[0, { from: 12, to: 36 }]]).error, "Illegal move");
  });
  it("finds checkmate (fool's mate) and records SAN", () => {
    const { s, error } = play(chess, [[0, { from: 13, to: 21 }], [1, { from: 52, to: 36 }], [0, { from: 14, to: 30 }], [1, { from: 59, to: 31 }]]);
    assert.equal(error, null);
    assert.deepEqual(chess.outcome(s), { winnerSeat: 1, reason: "win" });
    assert.deepEqual(s.san, ["f3", "e5", "g4", "Qh4#"]);
    assert.equal(play(chess, [[0, { from: 13, to: 21 }], [1, { from: 52, to: 36 }], [0, { from: 14, to: 30 }], [1, { from: 59, to: 31 }], [0, { from: 12, to: 20 }]]).error, "Game is over");
  });
  it("does not mutate the previous state", () => {
    const s0 = chess.init();
    const r = chess.apply(s0, 0, { from: 12, to: 28, promo: 0 });
    assert.ok(!("error" in r));
    assert.equal(s0.pos.board[12], 1);
    assert.equal(s0.pos.side, 0);
  });
  it("rejects malformed input", () => {
    for (const bad of [null, 5, "e2e4", { from: 64, to: 1 }, { from: 1, to: 1 }, { from: 1, to: 2, promo: 6 }, { from: 1.5, to: 2 }]) assert.equal(chess.parseMove(bad), null);
  });
});

describe("connect four engine", () => {
  it("stacks pieces and detects a vertical win", () => {
    const { s } = play(connectFour, [[0, 3], [1, 4], [0, 3], [1, 4], [0, 3], [1, 4], [0, 3]]);
    assert.deepEqual(connectFour.outcome(s), { winnerSeat: 0, reason: "win" });
    assert.equal(s.winLine?.length, 4);
  });
  it("detects a diagonal win", () => {
    const { s } = play(connectFour, [[0, 0], [1, 1], [0, 1], [1, 2], [0, 2], [1, 3], [0, 2], [1, 3], [0, 3], [1, 6], [0, 3]]);
    assert.deepEqual(connectFour.outcome(s), { winnerSeat: 0, reason: "win" });
  });
  it("refuses a full column and the wrong player", () => {
    assert.equal(play(connectFour, [[1, 0]]).error, "Not your turn");
    const fill: [number, number][] = [0, 1, 0, 1, 0, 1].map((seat) => [seat, 0]);
    assert.equal(play(connectFour, [...fill, [0, 0]]).error, "That column is full");
  });
});

describe("cricket duel engine", () => {
  it("keeps picks secret until both are in", () => {
    const { s } = play(cricketDuel, [[0, 4]]);
    const v = cricketDuel.view(s) as { locked: boolean[]; runs: number[] };
    assert.deepEqual(v.locked, [true, false]);
    assert.ok(!JSON.stringify(v).includes('"pending"'));
    assert.deepEqual(actingSeats(cricketDuel, s), [1]);
    assert.equal(play(cricketDuel, [[0, 4], [0, 6]]).error, "Already locked in – waiting for your opponent");
  });
  it("scores runs on a misread and a wicket on a correct read", () => {
    const { s } = play(cricketDuel, [[0, 6], [1, 2], [0, 4], [1, 4]]);
    assert.deepEqual(s.runs, [6, 0]);
    assert.deepEqual(s.wickets, [1, 0]);
    assert.deepEqual(s.balls, [2, 0]);
  });
  it("switches innings after three wickets and the chaser wins by passing the target", () => {
    const out: [number, number][] = [[0, 1], [1, 1], [0, 1], [1, 1], [0, 1], [1, 1]];
    const { s } = play(cricketDuel, [[0, 6], [1, 1], ...out, [1, 4], [0, 1], [1, 3], [0, 1]]);
    assert.equal(s.done, true);
    assert.deepEqual(s.runs, [6, 7]);
    assert.deepEqual(cricketDuel.outcome(s), { winnerSeat: 1, reason: "win" });
  });
  it("only accepts real shots", () => {
    for (const bad of [0, 5, 7, "4", null]) assert.equal(cricketDuel.parseMove(bad), null);
  });
});

describe("penalty duel engine", () => {
  it("saves when the keeper reads the aim, scores otherwise", () => {
    const { s } = play(penaltyDuel, [[0, 0], [1, 0], [1, 2], [0, 1]]);
    assert.deepEqual(s.goals, [0, 1]);
    assert.equal(s.kicks[0].goal, false);
  });
  it("ends early when one side can't catch up", () => {
    // Seat 0 scores three, seat 1 misses three: 3-0 with two kicks each left.
    const kick = (shooter: number, goal: boolean): [number, number][] => [[shooter, 0], [1 - shooter, goal ? 2 : 0]];
    const { s } = play(penaltyDuel, [...kick(0, true), ...kick(1, false), ...kick(0, true), ...kick(1, false), ...kick(0, true), ...kick(1, false)]);
    assert.equal(s.done, true);
    assert.deepEqual(penaltyDuel.outcome(s), { winnerSeat: 0, reason: "win" });
  });
  it("goes to sudden death when level after five each", () => {
    const moves: [number, number][] = [];
    for (let k = 0; k < 10; k++) moves.push([k % 2, 0], [1 - (k % 2), 1]);
    const { s } = play(penaltyDuel, moves);
    assert.equal(s.done, false);
    assert.deepEqual(s.goals, [5, 5]);
    const after = play(penaltyDuel, [...moves, [0, 0], [1, 1], [1, 0], [0, 0]]);
    assert.deepEqual(penaltyDuel.outcome(after.s), { winnerSeat: 0, reason: "win" });
  });
});
