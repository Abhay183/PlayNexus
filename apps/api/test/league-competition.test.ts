import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  assignGroups, bracketOrder, buildCompetition, competitionBracket, competitionFinish, competitionMatchCount, competitionStageLabel, competitionTable,
  computeTable, DEFAULT_ROSTER, groupTables, initialCompetitionFixtures, knockoutRoundName, knockoutSlots, nextPowerOfTwo, progressCompetition,
  resolveBracket, seedTeams, simulateMatch, subRoster, TEAM_IDS, teamStrength, validateCompetitionOptions,
  type CompetitionOptions, type CompetitionStructure, type MatchResult, type PlayedFixture,
} from "../src/league/engine";

const R = DEFAULT_ROSTER;

/** A synthetic result: `winner` scores `wr`/`ww` in 120 balls, loser `lr`/`lw`. */
function res(winner: string, loser: string, wr = 160, lr = 140, superOvers = 0): MatchResult {
  const line = (runs: number) => ({ runs, wickets: 5, balls: 120, allOut: false, nrrBalls: 120, boundaries: 0 });
  return { winner, loser, type: superOvers ? "super_over" : "runs", margin: wr - lr, ballsLeft: 0, superOvers, text: "", teams: { [winner]: line(wr), [loser]: line(lr) } };
}

/** Runs a competition to the end with a deterministic "decide" function (stored fixtures + results, as the service does). */
function runToEnd(st: CompetitionStructure, seed: string, decide: (home: string, away: string) => MatchResult) {
  const fixtures: PlayedFixture[] = initialCompetitionFixtures(st, seed).map((f) => ({ ...f, result: null }));
  for (let guard = 0; guard < 200; guard++) {
    for (const f of fixtures) if (!f.result) f.result = decide(f.home, f.away);
    const p = progressCompetition(st, fixtures);
    if (p.champion && !p.create.length) return { fixtures, champion: p.champion };
    if (!p.create.length) throw new Error("stuck");
    fixtures.push(...p.create.map((f) => ({ ...f, result: null })));
  }
  throw new Error("did not finish");
}
const byOrder = (order: readonly string[]) => (h: string, a: string) => (order.indexOf(h) < order.indexOf(a) ? res(h, a) : res(a, h));
const opts = (over: Partial<CompetitionOptions>): CompetitionOptions => ({ format: "KNOCKOUT", teamIds: TEAM_IDS.slice(0, 6), seeding: "STRENGTH", rounds: 1, finish: "NONE", ...over });

describe("competition: validation", () => {
  it("accepts valid options and rejects bad ones with a clear message", () => {
    assert.equal(validateCompetitionOptions(opts({}), TEAM_IDS), null);
    assert.equal(validateCompetitionOptions(opts({ format: "GROUPS", teamIds: TEAM_IDS.slice(0, 6) }), TEAM_IDS), null);
    assert.equal(validateCompetitionOptions(opts({ format: "ROUND_ROBIN", rounds: 2, finish: "PLAYOFFS", teamIds: TEAM_IDS.slice(0, 4) }), TEAM_IDS), null);
    assert.match(validateCompetitionOptions(opts({ teamIds: TEAM_IDS.slice(0, 2) }), TEAM_IDS)!, /3 to 12/);
    assert.match(validateCompetitionOptions(opts({ teamIds: [...TEAM_IDS, "x", "y", "z"] }), [...TEAM_IDS, "x", "y", "z"])!, /3 to 12/);
    assert.match(validateCompetitionOptions(opts({ teamIds: [TEAM_IDS[0], TEAM_IDS[0], TEAM_IDS[1]] }), TEAM_IDS)!, /once/);
    assert.match(validateCompetitionOptions(opts({ teamIds: [TEAM_IDS[0], TEAM_IDS[1], "nope"] }), TEAM_IDS)!, /Unknown team/);
    assert.match(validateCompetitionOptions(opts({ format: "GROUPS", teamIds: TEAM_IDS.slice(0, 5) }), TEAM_IDS)!, /at least 6/);
    assert.match(validateCompetitionOptions(opts({ format: "ROUND_ROBIN", finish: "PLAYOFFS", teamIds: TEAM_IDS.slice(0, 3) }), TEAM_IDS)!, /at least 4/);
    assert.match(validateCompetitionOptions(opts({ rounds: 2 }), TEAM_IDS)!, /single round/);
    assert.match(validateCompetitionOptions(opts({ finish: "FINAL" }), TEAM_IDS)!, /Only a round robin/);
    assert.match(validateCompetitionOptions(opts({ format: "LEAGUE" as never }), TEAM_IDS)!, /format/);
  });
});

describe("competition: seeding", () => {
  it("strength seeding orders by squad strength (ties by id) and ignores input order", () => {
    const s = seedTeams([...TEAM_IDS].reverse(), "STRENGTH", R, "x");
    for (let i = 1; i < s.length; i++) assert.ok(teamStrength(R, s[i - 1]) >= teamStrength(R, s[i]));
    assert.deepEqual(s, seedTeams(TEAM_IDS, "STRENGTH", R, "other-seed"));
  });
  it("random seeding is a deterministic permutation per seed", () => {
    const a = seedTeams(TEAM_IDS, "RANDOM", R, "s1");
    assert.deepEqual(a, seedTeams([...TEAM_IDS].reverse(), "RANDOM", R, "s1"));
    assert.deepEqual([...a].sort(), [...TEAM_IDS].sort());
    const others = ["s2", "s3", "s4", "s5"].map((k) => seedTeams(TEAM_IDS, "RANDOM", R, k).join());
    assert.ok(others.some((o) => o !== a.join()), "different seeds give different orders");
  });
});

describe("competition: knockout brackets and byes", () => {
  it("bracket order keeps 1 and 2 apart and pairs seeds to sum to size + 1", () => {
    assert.deepEqual(bracketOrder(2), [1, 2]);
    assert.deepEqual(bracketOrder(4), [1, 4, 2, 3]);
    assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
    for (const n of [4, 8, 16]) {
      const o = bracketOrder(n);
      assert.deepEqual([...o].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i + 1));
      for (let k = 0; k < n / 2; k++) assert.equal(o[2 * k] + o[2 * k + 1], n + 1);
      assert.ok(o.indexOf(1) < n / 2 && o.indexOf(2) >= n / 2);
    }
  });
  it("names rounds by teams left", () => {
    assert.deepEqual([2, 4, 8, 16].map(knockoutRoundName), ["Final", "Semi-final", "Quarter-final", "Round of 16"]);
  });
  for (let n = 3; n <= 12; n++) {
    it(`${n} teams: ${nextPowerOfTwo(n) - n} byes to the top seeds, ${n - 1} matches, champion = best seed when the better seed always wins`, () => {
      const teams = TEAM_IDS.length >= n ? TEAM_IDS.slice(0, n) : [...TEAM_IDS, ...Array.from({ length: n - TEAM_IDS.length }, (_, i) => `x${i}`)];
      const seeds = [...teams];
      const slots = knockoutSlots(seeds);
      const P = nextPowerOfTwo(n);
      assert.equal(slots.length, P);
      const byeTeams = [];
      for (let k = 0; k < P / 2; k++) {
        const a = slots[2 * k], b = slots[2 * k + 1];
        assert.ok(a || b, "never two byes in one pairing");
        if (!a || !b) byeTeams.push(a ?? b);
      }
      assert.equal(byeTeams.length, P - n);
      assert.deepEqual([...byeTeams].sort(), seeds.slice(0, P - n).sort(), "byes go to the top seeds");
      const st: CompetitionStructure = { v: 1, format: "KNOCKOUT", seeding: "STRENGTH", rounds: 1, finish: "NONE", seeds, groups: [], bracket: slots };
      const { fixtures, champion } = runToEnd(st, "k", byOrder(seeds));
      assert.equal(fixtures.length, n - 1, "every match eliminates exactly one team");
      assert.equal(champion, seeds[0]);
      assert.equal(fixtures.filter((f) => f.stage === "FINAL").length, 1);
      // nobody plays after losing; the higher seed hosts
      const out = new Set<string>();
      for (const f of [...fixtures].sort((a, b) => a.matchday - b.matchday)) {
        assert.ok(!out.has(f.home) && !out.has(f.away), "eliminated team played again");
        out.add(f.result!.loser);
        assert.ok(seeds.indexOf(f.home) < seeds.indexOf(f.away), "higher seed hosts");
      }
      // round numbers increase towards the final, labels match
      const fin = fixtures.find((f) => f.stage === "FINAL")!;
      assert.equal(fin.round, Math.log2(P));
      assert.equal(competitionStageLabel(st, fin), "Final");
      if (P >= 4) assert.equal(competitionStageLabel(st, { stage: "KO", round: Math.log2(P) - 1, group: null }), "Semi-final");
    });
  }
  it("upsets propagate: the lowest seed can win from round 1", () => {
    const seeds = TEAM_IDS.slice(0, 5);
    const st = buildCompetition(opts({ teamIds: seeds, seeding: "RANDOM" }), R, "upset");
    const reverse = [...st.seeds].reverse();
    const { champion, fixtures } = runToEnd(st, "upset", byOrder(reverse));
    assert.equal(champion, st.seeds[4]);
    assert.equal(fixtures.length, 4);
    const fin = competitionFinish(st, fixtures, st.seeds[0], champion);
    assert.notEqual(fin.reached, "Champions");
  });
  it("progression is idempotent and waits for results", () => {
    const st = buildCompetition(opts({ teamIds: TEAM_IDS.slice(0, 8) }), R, "idem");
    const fx: PlayedFixture[] = initialCompetitionFixtures(st, "idem").map((f) => ({ ...f, result: null }));
    assert.equal(fx.length, 4);
    assert.deepEqual(progressCompetition(st, fx).create, [], "nothing new until a quarter-final pair is done");
    fx[0].result = res(fx[0].home, fx[0].away);
    assert.deepEqual(progressCompetition(st, fx).create, []);
    fx[1].result = res(fx[1].home, fx[1].away);
    const p = progressCompetition(st, fx);
    assert.equal(p.create.length, 1);
    assert.equal(p.create[0].stage, "KO");
    assert.equal(competitionStageLabel(st, p.create[0]), "Semi-final");
    fx.push({ ...p.create[0], result: null });
    assert.deepEqual(progressCompetition(st, fx).create, [], "an existing fixture is never recreated");
  });
  it("resolveBracket ignores winners that are not in the match", () => {
    const r = resolveBracket(["a", "b", "c", "d"], { "1:0": "z" }, (t) => "abcd".indexOf(t));
    assert.equal(r[0].matches[0].winner, null);
  });
});

describe("competition: groups → knockout", () => {
  it("snake-seeds two groups", () => {
    assert.deepEqual(assignGroups(["1", "2", "3", "4", "5", "6", "7"]), [{ id: "A", teams: ["1", "4", "5"] }, { id: "B", teams: ["2", "3", "6", "7"] }]);
    for (let n = 6; n <= 12; n++) {
      const g = assignGroups(Array.from({ length: n }, (_, i) => String(i)));
      assert.ok(Math.abs(g[0].teams.length - g[1].teams.length) <= 1);
    }
  });
  for (const n of [6, 7, 9, 12]) for (const rounds of [1, 2] as const) {
    it(`${n} teams, ${rounds === 1 ? "single" : "double"} round: group fixture counts, semis A1vB2 / B1vA2, final`, () => {
      const st = buildCompetition(opts({ format: "GROUPS", teamIds: TEAM_IDS.length >= n ? TEAM_IDS.slice(0, n) : [...TEAM_IDS, "x1", "x2"].slice(0, n), rounds, seeding: n > 10 ? "RANDOM" : "STRENGTH" }), { ...R, teams: [...R.teams, { ...R.teams[0], id: "x1" }, { ...R.teams[0], id: "x2" }] }, `g${n}`);
      const init = initialCompetitionFixtures(st, `g${n}`);
      const [a, b] = st.groups.map((g) => g.teams.length);
      assert.equal(init.length, ((a * (a - 1)) / 2 + (b * (b - 1)) / 2) * rounds);
      for (const f of init) {
        const g = st.groups.find((x) => x.id === f.group)!;
        assert.ok(g.teams.includes(f.home) && g.teams.includes(f.away), "group matches stay inside the group");
      }
      const { fixtures, champion } = runToEnd(st, `g${n}`, byOrder(st.seeds));
      assert.equal(fixtures.length, init.length + 3);
      assert.equal(fixtures.length, competitionMatchCount("GROUPS", n, rounds, "NONE").total);
      const [A, B] = groupTables(st, fixtures).map((g) => g.table.map((r) => r.teamId));
      const semis = fixtures.filter((f) => f.stage === "KO").sort((x, y) => x.slot! - y.slot!);
      assert.equal(semis.length, 2);
      assert.deepEqual([semis[0].home, semis[0].away], [A[0], B[1]]);
      assert.deepEqual([semis[1].home, semis[1].away], [B[0], A[1]]);
      assert.equal(competitionStageLabel(st, semis[0]), "Semi-final");
      assert.equal(champion, st.seeds[0]);
      assert.equal(competitionFinish(st, fixtures, st.seeds[0], champion).reached, "Champions");
      assert.equal(competitionFinish(st, fixtures, st.seeds[1], champion).reached, "Runner-up");
      const last = st.groups[0].teams[st.groups[0].teams.length - 1];
      const f = competitionFinish(st, fixtures, last, champion);
      assert.equal(f.reached, "Group stage");
      assert.equal(f.group, "A");
    });
  }
  it("knockout waits for the whole group stage", () => {
    const st = buildCompetition(opts({ format: "GROUPS", teamIds: TEAM_IDS.slice(0, 6) }), R, "w");
    const fx: PlayedFixture[] = initialCompetitionFixtures(st, "w").map((f) => ({ ...f, result: res(f.home, f.away) }));
    fx[fx.length - 1].result = null;
    assert.deepEqual(progressCompetition(st, fx), { create: [], champion: null });
    assert.equal(competitionBracket(st, fx), null);
  });
  it("group tables break ties on points by NRR, then head-to-head", () => {
    // Three teams all 1-1: NRR splits them.
    const t = ["p", "q", "r"];
    const fx: PlayedFixture[] = [
      { stage: "LEAGUE", matchday: 1, home: "p", away: "q", group: "A", result: res("p", "q", 200, 100) },
      { stage: "LEAGUE", matchday: 2, home: "q", away: "r", group: "A", result: res("q", "r", 150, 140) },
      { stage: "LEAGUE", matchday: 3, home: "r", away: "p", group: "A", result: res("r", "p", 150, 145) },
    ];
    const st: CompetitionStructure = { v: 1, format: "GROUPS", seeding: "RANDOM", rounds: 1, finish: "NONE", seeds: t, groups: [{ id: "A", teams: t }, { id: "B", teams: [] }], bracket: [] };
    const A = groupTables(st, fx)[0].table;
    assert.deepEqual(A.map((r) => r.points), [2, 2, 2]);
    assert.deepEqual(A.map((r) => r.teamId), ["p", "r", "q"], "NRR order: p +95, r −5, q −90 (runs per 20 overs)");
    // Level on points AND NRR: head-to-head decides (u beat v).
    const h2h = computeTable(["v", "u"], [{ home: "v", away: "u", result: res("u", "v", 150, 150) }]);
    assert.equal(h2h[0].teamId, "u");
  });
});

describe("competition: round robin", () => {
  for (const n of [3, 4, 5, 7, 8, 11]) for (const rounds of [1, 2] as const) {
    it(`${n} teams ${rounds === 1 ? "single" : "double"}: ${(n * (n - 1)) / 2 * rounds} league fixtures, each pair ${rounds}×, nobody double-booked`, () => {
      const teams = TEAM_IDS.length >= n ? TEAM_IDS.slice(0, n) : [...TEAM_IDS, "x1"].slice(0, n);
      const st = buildCompetition(opts({ format: "ROUND_ROBIN", teamIds: teams, rounds, finish: "NONE", seeding: n > 10 ? "RANDOM" : "STRENGTH" }), { ...R, teams: [...R.teams, { ...R.teams[0], id: "x1" }] }, `rr${n}`);
      const fx = initialCompetitionFixtures(st, `rr${n}`);
      assert.equal(fx.length, (n * (n - 1)) / 2 * rounds);
      const pairs = new Map<string, number>();
      for (const f of fx) { const k = [f.home, f.away].sort().join(); pairs.set(k, (pairs.get(k) ?? 0) + 1); }
      assert.equal(pairs.size, (n * (n - 1)) / 2);
      for (const c of pairs.values()) assert.equal(c, rounds);
      for (const d of new Set(fx.map((f) => f.matchday))) {
        const playing = fx.filter((f) => f.matchday === d).flatMap((f) => [f.home, f.away]);
        assert.equal(new Set(playing).size, playing.length);
        if (n % 2 === 1) assert.equal(playing.length, n - 1, "odd team count: exactly one bye per matchday");
      }
      const { champion } = runToEnd(st, `rr${n}`, byOrder(st.seeds));
      assert.equal(champion, competitionTable(st, runToEnd(st, `rr${n}`, byOrder(st.seeds)).fixtures)[0].teamId, "no final: the table winner is champion");
    });
  }
  it("final option: 1st v 2nd after the league", () => {
    const st = buildCompetition(opts({ format: "ROUND_ROBIN", teamIds: TEAM_IDS.slice(0, 3), finish: "FINAL" }), R, "f");
    const reverse = [...st.seeds].reverse();
    const { fixtures, champion } = runToEnd(st, "f", byOrder(reverse));
    const fin = fixtures.find((f) => f.stage === "FINAL")!;
    const table = competitionTable(st, fixtures);
    assert.deepEqual([fin.home, fin.away], [table[0].teamId, table[1].teamId]);
    assert.equal(champion, reverse[0]);
    assert.equal(fixtures.length, competitionMatchCount("ROUND_ROBIN", 3, 1, "FINAL").total);
  });
  it("playoffs option: Q1 1v2, Eliminator 3v4, Q2 = Q1 loser v Elim winner, Final = Q1 winner v Q2 winner", () => {
    const st = buildCompetition(opts({ format: "ROUND_ROBIN", teamIds: TEAM_IDS.slice(0, 6), rounds: 2, finish: "PLAYOFFS" }), R, "po");
    // League: seed order wins; playoffs: the LOWER seed wins every playoff (so Q2 / Final pairings are non-trivial).
    const order = st.seeds;
    const decide = (h: string, a: string) => (order.indexOf(h) < order.indexOf(a) ? res(h, a) : res(a, h));
    const fixtures: PlayedFixture[] = initialCompetitionFixtures(st, "po").map((f) => ({ ...f, result: decide(f.home, f.away) }));
    assert.equal(fixtures.length, 30);
    const p1 = progressCompetition(st, fixtures);
    assert.deepEqual(p1.create.map((f) => [f.stage, f.home, f.away]), [["Q1", order[0], order[1]], ["ELIM", order[2], order[3]]]);
    const up = (h: string, a: string) => (order.indexOf(h) < order.indexOf(a) ? res(a, h) : res(h, a));
    fixtures.push(...p1.create.map((f) => ({ ...f, result: up(f.home, f.away) })));
    const p2 = progressCompetition(st, fixtures);
    assert.deepEqual(p2.create.map((f) => [f.stage, f.home, f.away]), [["Q2", order[0], order[3]]]);
    fixtures.push(...p2.create.map((f) => ({ ...f, result: up(f.home, f.away) })));
    const p3 = progressCompetition(st, fixtures);
    assert.deepEqual(p3.create.map((f) => [f.stage, f.home, f.away]), [["FINAL", order[1], order[3]]]);
    fixtures.push(...p3.create.map((f) => ({ ...f, result: up(f.home, f.away) })));
    const p4 = progressCompetition(st, fixtures);
    assert.deepEqual(p4, { create: [], champion: order[3] });
    assert.equal(fixtures.length, competitionMatchCount("ROUND_ROBIN", 6, 2, "PLAYOFFS").total);
    assert.equal(competitionFinish(st, fixtures, order[0], order[3]).reached, "Qualifier 2");
    assert.equal(competitionStageLabel(st, { stage: "ELIM", group: null, round: null }), "Eliminator");
  });
});

describe("competition: with the real match engine", () => {
  it("a 5-team knockout plays out with simulated matches (Super Overs always decide)", () => {
    const teams = TEAM_IDS.slice(0, 5);
    const st = buildCompetition(opts({ teamIds: teams, seeding: "STRENGTH" }), R, "real");
    let n = 0;
    const { champion, fixtures } = runToEnd(st, "real", (home, away) => {
      const s = simulateMatch({ matchId: `m${n++}`, seed: "real", overs: 2, difficulty: "NORMAL", home, away, userTeam: null, roster: subRoster(R, [home, away]), engine: 3, tie: "super_over" });
      return s.result!;
    });
    assert.equal(fixtures.length, 4);
    assert.ok(teams.includes(champion));
    for (const f of fixtures) assert.ok(f.result!.winner === f.home || f.result!.winner === f.away);
  });
});
