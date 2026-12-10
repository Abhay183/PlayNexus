import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { tossByVenue, tossForTeam, type TossMatch } from "../src/cricket-history/toss";

const m = (venue: string, team1: string, team2: string, tossWinner: string | null, tossDecision: string | null, winner: string | null): TossMatch => ({ venue, team1, team2, tossWinner, tossDecision, winner });

const MATCHES: TossMatch[] = [
  m("Ground A", "Alpha", "Bravo", "Alpha", "field", "Alpha"), // toss winner won
  m("Ground A", "Alpha", "Bravo", "Bravo", "bat", "Alpha"), // toss winner lost
  m("Ground A", "Bravo", "Charlie", "Charlie", "field", null), // no result / tie – not decided
  m("Ground B", "Alpha", "Charlie", "Alpha", "bat", "Alpha"),
  m("Ground B", "Bravo", "Charlie", null, null, "Bravo"), // no toss recorded – ignored
];

describe("toss statistics", () => {
  it("aggregates per venue", () => {
    const v = tossByVenue(MATCHES);
    assert.deepEqual(v.get("Ground A"), { tosses: 3, choseBat: 1, choseField: 2, decided: 2, tossWinnerWon: 1 });
    assert.deepEqual(v.get("Ground B"), { tosses: 1, choseBat: 1, choseField: 0, decided: 1, tossWinnerWon: 1 });
  });

  it("aggregates per team (exact name)", () => {
    const a = tossForTeam(MATCHES, "Alpha");
    assert.equal(a.matches, 3);
    assert.deepEqual(a.won, { tosses: 2, choseBat: 1, choseField: 1, decided: 2, tossWinnerWon: 2 });
    assert.equal(a.lostTossDecided, 1);
    assert.equal(a.lostTossWon, 1);
    const b = tossForTeam(MATCHES, "Bravo");
    assert.equal(b.matches, 3);
    assert.deepEqual(b.won, { tosses: 1, choseBat: 1, choseField: 0, decided: 1, tossWinnerWon: 0 });
    assert.equal(b.lostTossDecided, 1);
    assert.equal(b.lostTossWon, 0);
    assert.equal(tossForTeam(MATCHES, "alpha").matches, 0);
  });
});
