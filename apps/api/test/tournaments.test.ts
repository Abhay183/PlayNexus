import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  buildRoundRobin, buildSingleElimination, computeStandings, eliminationRank, eliminationRounds, placeWinner,
  roundLabel, secureShuffle, seedOrder, type PlannedMatch,
} from "../src/tournaments/bracket";

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** Plays a planned bracket to the end with the given pick function, using only the pure helpers. */
function playOut(plan: PlannedMatch[], pick: (m: PlannedMatch) => string) {
  const ms = plan.map((m) => ({ ...m }));
  const at = (r: number, p: number) => ms.find((m) => m.round === r && m.position === p)!;
  let played = 0;
  let champion: string | null = null;
  for (let guard = 0; guard < 1000; guard++) {
    const ready = ms.find((m) => m.status === "READY");
    if (!ready) break;
    const w = pick(ready);
    assert.ok(w === ready.playerA || w === ready.playerB);
    ready.winner = w;
    (ready as { status: string }).status = "COMPLETED";
    played++;
    if (ready.next) {
      const nx = at(ready.next.round, ready.next.position);
      Object.assign(nx, placeWinner(nx, ready.next.slot, w));
    } else champion = w;
  }
  return { ms, played, champion };
}

describe("tournament: seeding helpers", () => {
  it("seedOrder pairs top vs bottom seeds", () => {
    assert.deepEqual(seedOrder(2), [1, 2]);
    assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
    assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
    assert.throws(() => seedOrder(6));
  });
  it("secureShuffle is a permutation", () => {
    const xs = players(13);
    const s = secureShuffle(xs);
    assert.equal(s.length, 13);
    assert.deepEqual([...s].sort(), [...xs].sort());
  });
  it("round labels and ranks", () => {
    assert.equal(roundLabel(3, 3), "Final");
    assert.equal(roundLabel(2, 3), "Semi-finals");
    assert.equal(roundLabel(1, 3), "Quarter-finals");
    assert.equal(roundLabel(1, 4), "Round 1");
    assert.equal(eliminationRank(3, 3), 2);
    assert.equal(eliminationRank(2, 3), 3);
    assert.equal(eliminationRank(1, 3), 5);
    assert.equal(eliminationRounds(5), 3);
  });
});

describe("tournament: single elimination", () => {
  for (const n of [2, 3, 5, 8, 13]) {
    it(`${n} players: valid bracket, byes, plays out to one champion`, () => {
      const plan = buildSingleElimination(players(n));
      const size = 2 ** Math.ceil(Math.log2(n));
      assert.equal(plan.length, size - 1, "a bracket of size P has P-1 matches");
      const byes = plan.filter((m) => m.status === "BYE");
      assert.equal(byes.length, size - n, "one bye per missing player");
      for (const b of byes) {
        assert.equal(b.round, 1);
        assert.ok(b.winner && (b.playerA === null) !== (b.playerB === null), "a bye has exactly one real player");
      }
      // Every real player appears exactly once in round 1.
      const r1 = plan.filter((m) => m.round === 1).flatMap((m) => [m.playerA, m.playerB]).filter(Boolean);
      assert.deepEqual([...r1].sort(), players(n).sort());
      // Bye winners were moved into round 2 already.
      for (const b of byes) {
        const nx = plan.find((m) => m.round === b.next!.round && m.position === b.next!.position)!;
        assert.equal(b.next!.slot === 0 ? nx.playerA : nx.playerB, b.winner);
      }
      // Top seeds get the byes.
      assert.deepEqual(byes.map((b) => b.winner).sort(), players(n).slice(0, size - n).sort());
      // Exactly one final.
      assert.equal(plan.filter((m) => m.next === null).length, 1);
      const { played, champion, ms } = playOut(plan, (m) => (m.playerA! < m.playerB! ? m.playerA! : m.playerB!));
      assert.equal(played, n - 1, "n-1 real games eliminate n-1 players");
      assert.ok(champion);
      assert.ok(ms.every((m) => m.status === "COMPLETED" || m.status === "BYE"));
    });
  }

  it("3 players: seed 1 gets the bye and meets the 2v3 winner in the final", () => {
    const plan = buildSingleElimination(["a", "b", "c"]);
    const bye = plan.find((m) => m.status === "BYE")!;
    assert.equal(bye.winner, "a");
    const semi = plan.find((m) => m.round === 1 && m.status === "READY")!;
    assert.deepEqual([semi.playerA, semi.playerB].sort(), ["b", "c"]);
    const final = plan.find((m) => m.round === 2)!;
    assert.equal(final.status, "PENDING");
    assert.equal(final.playerA, "a");
    assert.equal(final.playerB, null);
  });

  it("2 players: a single ready final", () => {
    const plan = buildSingleElimination(["a", "b"]);
    assert.equal(plan.length, 1);
    assert.equal(plan[0].status, "READY");
    assert.equal(plan[0].next, null);
  });

  it("advancement fills the right slot and only becomes ready with both players", () => {
    let nx = { playerA: null as string | null, playerB: null as string | null };
    const one = placeWinner(nx, 1, "x");
    assert.deepEqual(one, { playerA: null, playerB: "x", status: "PENDING" });
    nx = one;
    assert.deepEqual(placeWinner(nx, 0, "y"), { playerA: "y", playerB: "x", status: "READY" });
  });

  it("the expected favourite wins when lower ids always win", () => {
    const { champion } = playOut(buildSingleElimination(players(8)), (m) => (m.playerA! < m.playerB! ? m.playerA! : m.playerB!));
    assert.equal(champion, "p1");
  });

  it("rejects fewer than 2 or duplicate players", () => {
    assert.throws(() => buildSingleElimination(["a"]));
    assert.throws(() => buildSingleElimination(["a", "a"]));
  });
});

describe("tournament: round robin", () => {
  for (const n of [2, 3, 4, 5, 8, 13]) {
    it(`${n} players: every pair exactly once, nobody twice per round`, () => {
      const ps = players(n);
      const plan = buildRoundRobin(ps);
      assert.equal(plan.length, (n * (n - 1)) / 2);
      const pairs = new Set<string>();
      for (const m of plan) {
        assert.notEqual(m.playerA, m.playerB);
        const k = [m.playerA, m.playerB].sort().join("|");
        assert.ok(!pairs.has(k), `pair ${k} scheduled twice`);
        pairs.add(k);
        assert.equal(m.status, "READY");
      }
      const rounds = new Set(plan.map((m) => m.round));
      for (const r of rounds) {
        const inRound = plan.filter((m) => m.round === r).flatMap((m) => [m.playerA, m.playerB]);
        assert.equal(new Set(inRound).size, inRound.length, `someone plays twice in round ${r}`);
        // unique (round, position)
        const pos = plan.filter((m) => m.round === r).map((m) => m.position);
        assert.equal(new Set(pos).size, pos.length);
      }
      assert.equal(rounds.size, n % 2 ? n : n - 1);
    });
  }

  it("standings: 3/1/0 points and ordering", () => {
    const ps = [{ userId: "a", seed: 1 }, { userId: "b", seed: 2 }, { userId: "c", seed: 3 }];
    const t = computeStandings(ps, [
      { playerA: "a", playerB: "b", winner: "b", completed: true },
      { playerA: "b", playerB: "c", winner: null, completed: true },
      { playerA: "a", playerB: "c", winner: "a", completed: true },
    ]);
    assert.deepEqual(t.map((r) => [r.userId, r.points, r.played, r.wins, r.draws, r.losses, r.rank]), [
      ["b", 4, 2, 1, 1, 0, 1],
      ["a", 3, 2, 1, 0, 1, 2],
      ["c", 1, 2, 0, 1, 1, 3],
    ]);
  });

  it("standings: ignores unfinished games", () => {
    const t = computeStandings([{ userId: "a", seed: 2 }, { userId: "b", seed: 1 }], [{ playerA: "a", playerB: "b", winner: "a", completed: false }]);
    assert.deepEqual(t.map((r) => [r.userId, r.points, r.played]), [["b", 0, 0], ["a", 0, 0]]);
  });

  it("tiebreak: head-to-head beats seed", () => {
    // a and b both on 3 points; b beat a head-to-head.
    const ps = [{ userId: "a", seed: 1 }, { userId: "b", seed: 2 }, { userId: "c", seed: 3 }, { userId: "d", seed: 4 }];
    const t = computeStandings(ps, [
      { playerA: "a", playerB: "b", winner: "b", completed: true },
      { playerA: "a", playerB: "c", winner: "a", completed: true },
      { playerA: "b", playerB: "d", winner: "d", completed: true },
    ]);
    const order = t.map((r) => r.userId);
    assert.ok(order.indexOf("b") < order.indexOf("a"));
  });

  it("tiebreak: three-way circular tie falls back to wins, then seed", () => {
    const ps = [{ userId: "a", seed: 3 }, { userId: "b", seed: 1 }, { userId: "c", seed: 2 }];
    const t = computeStandings(ps, [
      { playerA: "a", playerB: "b", winner: "a", completed: true },
      { playerA: "b", playerB: "c", winner: "b", completed: true },
      { playerA: "c", playerB: "a", winner: "c", completed: true },
    ]);
    assert.deepEqual(t.map((r) => r.userId), ["b", "c", "a"]);
  });
});
