import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  aggregateStats, buildScorecard, computeAwards, computeTable, finalFixture, generateFixtures, netRunRate, playoffStart, qualifier2, simulateMatch,
  DEFAULT_ROSTER, TEAM_IDS, type MatchResult, type ResultRecord,
} from "../src/league/engine";

const R = DEFAULT_ROSTER;

/* ------------------------------ fixtures ------------------------------ */

describe("fixtures", () => {
  for (const length of ["QUICK", "FULL"] as const) {
    it(`${length}: each pair ${length === "QUICK" ? "once" : "twice"}, one game per team per matchday, balanced home/away`, () => {
      for (const seed of ["a", "b", "c", "d"]) {
        const fx = generateFixtures(TEAM_IDS, length, seed);
        const times = length === "QUICK" ? 1 : 2;
        assert.equal(fx.length, 45 * times);
        const pairs = new Map<string, number>();
        for (const f of fx) {
          assert.notEqual(f.home, f.away);
          const k = [f.home, f.away].sort().join("-");
          pairs.set(k, (pairs.get(k) ?? 0) + 1);
        }
        assert.equal(pairs.size, 45);
        for (const n of pairs.values()) assert.equal(n, times);
        const days = new Set(fx.map((f) => f.matchday));
        assert.equal(days.size, 9 * times);
        for (const d of days) {
          const teams = fx.filter((f) => f.matchday === d).flatMap((f) => [f.home, f.away]);
          assert.equal(teams.length, 10);
          assert.equal(new Set(teams).size, 10, `double-booked on matchday ${d}`);
        }
        for (const t of TEAM_IDS) {
          const home = fx.filter((f) => f.home === t).length;
          if (length === "QUICK") assert.ok(home === 4 || home === 5, `${t} has ${home} home games`);
          else assert.equal(home, 9);
        }
        if (length === "FULL") {
          for (const f of fx.filter((x) => x.matchday <= 9)) assert.ok(fx.some((g) => g.matchday > 9 && g.home === f.away && g.away === f.home), "return fixture reverses venue");
        }
      }
    });
  }
  it("is deterministic per seed", () => assert.deepEqual(generateFixtures(TEAM_IDS, "QUICK", "x"), generateFixtures(TEAM_IDS, "QUICK", "x")));
});

/* ------------------------------ NRR / table ------------------------------ */

const line = (runs: number, wickets: number, balls: number, quota = 120) => ({ runs, wickets, balls, allOut: wickets === 10, nrrBalls: wickets === 10 ? quota : balls, boundaries: 0 });
function result(winner: string, loser: string, w: ReturnType<typeof line>, l: ReturnType<typeof line>): MatchResult {
  return { winner, loser, type: "runs", margin: 0, ballsLeft: 0, superOvers: 0, text: "", teams: { [winner]: w, [loser]: l } };
}

describe("net run rate (official method)", () => {
  it("hand-computed example incl. a side bowled out (counts as full 20 overs)", () => {
    // A 180/5 (20) beat B 150 all out (18.2 → counted as 20 overs).
    // A 161/3 (17.4) beat C 160/6 (20).
    const results: ResultRecord[] = [
      { home: "A", away: "B", result: result("A", "B", line(180, 5, 120), line(150, 10, 110)) },
      { home: "C", away: "A", result: result("A", "C", line(161, 3, 106), line(160, 6, 120)) },
    ];
    const table = computeTable(["A", "B", "C"], results);
    const a = table.find((r) => r.teamId === "A")!;
    assert.equal(a.runsFor, 341);
    assert.equal(a.ballsFaced, 226);
    assert.equal(a.runsAgainst, 310);
    assert.equal(a.ballsBowled, 240);
    // 341 / (226/6) − 310 / 40 = 9.053097… − 7.75 = 1.303097…
    assert.ok(Math.abs(a.nrr - 1.3030973) < 1e-6, String(a.nrr));
    const b = table.find((r) => r.teamId === "B")!;
    // B: 150 / 20 − 180 / 20 = −1.5
    assert.ok(Math.abs(b.nrr - -1.5) < 1e-9);
    const c = table.find((r) => r.teamId === "C")!;
    // C: 160 / 20 − 161 / (106/6) = 8 − 9.113207… = −1.113207…
    assert.ok(Math.abs(c.nrr - (8 - 161 / (106 / 6))) < 1e-9);
    assert.deepEqual(table.map((r) => r.teamId), ["A", "C", "B"]);
    assert.equal(a.points, 4);
    assert.equal(netRunRate(0, 0, 0, 0), 0);
  });

  it("sorts by points, then NRR, then head-to-head", () => {
    const r = (w: string, l: string) => ({ home: w, away: l, result: result(w, l, line(150, 5, 120), line(140, 5, 120)) });
    // A beat B, C beat A, B beat D → A and B: 2 pts, NRR 0.000 each; A won the head-to-head.
    const table = computeTable(["A", "B", "C", "D"], [r("B", "D"), r("C", "A"), r("A", "B")]);
    assert.deepEqual(table.map((x) => x.teamId), ["C", "A", "B", "D"]);
    assert.equal(table[1].nrr, table[2].nrr);
    assert.deepEqual(table.map((x) => x.position), [1, 2, 3, 4]);
  });
});

/* ------------------------------ playoffs ------------------------------ */

describe("playoffs", () => {
  it("Q1 1v2, Eliminator 3v4, Q2 loser Q1 v winner Elim, Final winner Q1 v winner Q2", () => {
    const table = computeTable(["A", "B", "C", "D", "E"], [
      { home: "A", away: "E", result: result("A", "E", line(100, 1, 120), line(10, 10, 30)) },
      { home: "B", away: "E", result: result("B", "E", line(100, 1, 120), line(20, 10, 30)) },
      { home: "C", away: "E", result: result("C", "E", line(100, 1, 120), line(30, 10, 30)) },
      { home: "D", away: "E", result: result("D", "E", line(100, 1, 120), line(40, 10, 30)) },
    ]);
    assert.deepEqual(table.slice(0, 4).map((r) => r.teamId), ["A", "B", "C", "D"]);
    const [q1, elim] = playoffStart(table);
    assert.deepEqual([q1.stage, q1.home, q1.away, elim.stage, elim.home, elim.away], ["Q1", "A", "B", "ELIM", "C", "D"]);
    const q1r = result("B", "A", line(1, 0, 1), line(0, 0, 1));
    const er = result("D", "C", line(1, 0, 1), line(0, 0, 1));
    const q2 = qualifier2(q1r, er);
    assert.deepEqual([q2.stage, q2.home, q2.away], ["Q2", "A", "D"]);
    const fin = finalFixture(q1r, result("D", "A", line(1, 0, 1), line(0, 0, 1)));
    assert.deepEqual([fin.stage, fin.home, fin.away], ["FINAL", "B", "D"]);
  });
});

/* ------------------------------ stats & awards ------------------------------ */

describe("season stats aggregation", () => {
  const cards = Array.from({ length: 30 }, (_, i) => buildScorecard(simulateMatch({ roster: R, matchId: `s${i}`, seed: "stats", overs: 20, difficulty: "NORMAL", home: TEAM_IDS[i % 10], away: TEAM_IDS[(i + 3) % 10] })));
  const stats = aggregateStats(cards, R);

  it("runs, wickets and matches add up to the scorecards", () => {
    const batRuns = cards.reduce((s, c) => s + c.innings.reduce((t, inn) => t + inn.runs - inn.extras.total, 0), 0);
    assert.equal(stats.reduce((s, p) => s + p.runs, 0), batRuns);
    const bowlWkts = cards.reduce((s, c) => s + c.innings.reduce((t, inn) => t + inn.batting.filter((b) => b.out && b.kind !== "run_out").length, 0), 0);
    assert.equal(stats.reduce((s, p) => s + p.wickets, 0), bowlWkts);
    assert.equal(stats.reduce((s, p) => s + p.matches, 0), cards.length * 22);
    const catches = cards.reduce((s, c) => s + c.innings.reduce((t, inn) => t + inn.batting.filter((b) => b.kind === "caught").length, 0), 0);
    assert.equal(stats.reduce((s, p) => s + p.catches, 0), catches);
  });

  it("derived figures are consistent", () => {
    for (const s of stats) {
      if (s.balls) assert.equal(s.strikeRate, Math.round((s.runs * 10000) / s.balls) / 100);
      if (s.innings - s.notOuts > 0) assert.equal(s.average, Math.round((s.runs / (s.innings - s.notOuts)) * 100) / 100);
      if (s.bowlBalls) assert.equal(s.economy, Math.round((s.runsConceded * 600) / s.bowlBalls) / 100);
      assert.ok(s.innings <= s.matches);
      assert.ok(s.fifties + s.hundreds <= s.innings);
    }
  });

  it("awards: run leader = most runs, wicket leader = most wickets (economy tiebreak), MVP = most points", () => {
    const a = computeAwards(stats, R);
    assert.equal(a.goldBat!.value, Math.max(...stats.map((s) => s.runs)));
    const maxW = Math.max(...stats.map((s) => s.wickets));
    assert.equal(a.goldBall!.value, maxW);
    const bestEcon = Math.min(...stats.filter((s) => s.wickets === maxW).map((s) => s.economy!));
    assert.equal(stats.find((s) => s.playerId === a.goldBall!.playerId)!.economy, bestEcon);
    assert.equal(a.mvp!.value, Math.max(...stats.map((s) => s.mvp)));
    if (a.emerging) assert.ok(a.emerging.value <= a.mvp!.value);
  });

  it("super overs are excluded from player stats", () => {
    for (const c of cards) for (const so of c.superOvers) assert.ok(so.superOver > 0);
    const withSo = cards.filter((c) => c.superOvers.length);
    if (withSo.length) {
      const s1 = aggregateStats(withSo, R);
      const s2 = aggregateStats(withSo.map((c) => ({ ...c, superOvers: [] })), R);
      assert.deepEqual(s1, s2);
    }
  });
});
