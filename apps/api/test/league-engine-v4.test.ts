import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  applyAction, autoShot, ballFielders, buildScorecard, BAT_INTENTS, createMatch, DEFAULT_ROSTER, DIFFICULTIES, DIFFICULTY_TUNING, DIFFICULTY_TUNING_V4, ENGINE_VERSION, INTENT_SHOTS,
  REGION_XY, replayMatch, rngFromKey, shotFit, simulateMatch, suggestXI, TEAM_IDS, tuningFor,
  type BallEvent, type Delivery, type Direction, type MatchAction, type MatchState,
} from "../src/league/engine";

/**
 * Engine v4: monotonic difficulty, the fielding layer (BallEvent.fielding) and auto-shot helpers.
 * Contract for the 3D scene: scratchpad FIELDING_CONTRACT.md (mirrored in the comments of engine/fielding.ts).
 */
const R = DEFAULT_ROSTER;
const sim = (i: number, engine = 4, overs = 20) =>
  simulateMatch({ roster: R, matchId: `v4-${i}`, seed: `v4-seed-${i}`, overs, difficulty: "NORMAL", home: TEAM_IDS[i % 10], away: TEAM_IDS[(i + 3) % 10], engine });
const mainBalls = (st: MatchState) => st.innings.filter((i) => i.superOver === 0).flatMap((i) => i.balls);

function checkBall(st: MatchState, innIdx: number, e: BallEvent) {
  const inn = st.innings[innIdx];
  const xi = st.xi[inn.bowlingTeam];
  assert.ok("fielding" in e, `${e.label}: v4 event without fielding key`);
  const f = e.fielding;
  if (!f) return;
  assert.ok(xi.players.includes(f.fielder), `${e.label}: fielder ${f.fielder} not in the fielding XI`);
  if (f.fielder !== xi.keeper && f.fielder !== e.bowler) {
    assert.ok(ballFielders(st, innIdx, e).some((s) => s.playerId === f.fielder), `${e.label}: ${f.kind} by ${f.fielder} who isn't placed on the field`);
  }
  assert.ok(e.extras?.kind !== "wd", "no fielding on a wide");
  switch (f.kind) {
    case "catch":
      assert.equal(e.wicket?.kind, "caught");
      assert.equal(e.wicket?.fielder, f.fielder);
      if (f.style === "keeper") assert.equal(f.fielder, xi.keeper);
      if (f.style === "caught_and_bowled") assert.equal(f.fielder, e.bowler);
      assert.ok(e.region && REGION_XY[e.region], `catch region ${e.region}`);
      break;
    case "dropped":
      assert.equal(e.wicket, null);
      assert.ok(e.runs >= 0 && e.runs <= 2 && e.boundary === null);
      break;
    case "boundary_save":
      assert.equal(e.wicket, null);
      assert.equal(e.boundary, null);
      assert.equal(e.runs, 4 - f.saved);
      assert.ok(f.saved === 1 || f.saved === 2);
      break;
    case "diving_stop":
      assert.equal(e.wicket, null);
      assert.ok(e.runs <= 1 && f.saved >= 1);
      break;
    case "misfield":
      assert.equal(e.wicket, null);
      assert.ok(f.extra >= 1 && e.runs >= 1 + f.extra - 1);
      break;
    case "run_out_chance":
      if (f.hit) { assert.equal(e.wicket?.kind, "run_out"); assert.equal(e.wicket?.fielder, f.fielder); }
      else { assert.equal(e.wicket, null); assert.ok(e.runs >= 1 && e.runs <= 2); }
      break;
    case "beaten":
      assert.equal(e.boundary, 4);
      break;
  }
  if (e.region) assert.ok(REGION_XY[e.region], `unknown region ${e.region}`);
}

describe("engine v4", () => {
  it("is still supported (current engine: v5 or later)", () => assert.ok(ENGINE_VERSION >= 4));

  it("difficulty risk / contact / timing windows are monotonic (Beginner → Legend); v2/v3 table unchanged", () => {
    const t = DIFFICULTIES.map((d) => DIFFICULTY_TUNING_V4[d]);
    for (let i = 1; i < t.length; i++) {
      assert.ok(t[i].riskMul > t[i - 1].riskMul, `riskMul ${DIFFICULTIES[i]}`);
      assert.ok(t[i].contactMul < t[i - 1].contactMul, `contactMul ${DIFFICULTIES[i]}`);
      assert.ok(t[i].perfect < t[i - 1].perfect && t[i].good < t[i - 1].good, `windows ${DIFFICULTIES[i]}`);
    }
    assert.equal(tuningFor("NORMAL", 4).riskMul, 1);
    assert.equal(tuningFor("NORMAL", 3).riskMul, DIFFICULTY_TUNING.NORMAL.riskMul);
    assert.equal(DIFFICULTY_TUNING.NORMAL.riskMul, 1.35, "v2/v3 tuning must not change");
  });

  it("v3 events carry no fielding key; v4 events always do, and every fielding play is consistent with the ball", () => {
    for (const e of mainBalls(sim(1, 3))) assert.ok(!("fielding" in e));
    for (let i = 0; i < 25; i++) {
      const st = sim(i);
      st.innings.forEach((inn, k) => inn.balls.forEach((e) => checkBall(st, k, e)));
    }
  });

  it("AI vs AI: fielding rates are believable and the par stays within ±5% of v3", () => {
    const tally = (engine: number) => {
      const t = { balls: 0, runs: 0, outs: 0, ro: 0, chances: 0, drops: 0, saves: 0, fours: 0, beaten: 0, roMiss: 0 };
      for (let i = 0; i < 120; i++) for (const e of mainBalls(sim(i, engine))) {
        if (e.extras?.kind === "wd") continue;
        t.balls++; t.runs += e.runs;
        if (e.wicket) { t.outs++; if (e.wicket.kind === "run_out") t.ro++; }
        if (e.boundary === 4) t.fours++;
        const f = e.fielding;
        if (f?.kind === "catch") t.chances++;
        if (f?.kind === "dropped") { t.chances++; t.drops++; }
        if (f?.kind === "boundary_save") { t.saves++; t.fours++; }
        if (f?.kind === "beaten") t.beaten++;
        if (f?.kind === "run_out_chance" && !f.hit) t.roMiss++;
      }
      return t;
    };
    const v3 = tally(3), v4 = tally(4);
    const rpb3 = v3.runs / v3.balls, rpb4 = v4.runs / v4.balls, out3 = v3.outs / v3.balls, out4 = v4.outs / v4.balls;
    console.log(`  [v4] rpb ${rpb3.toFixed(3)} → ${rpb4.toFixed(3)}, out ${(100 * out3).toFixed(2)}% → ${(100 * out4).toFixed(2)}%, drops ${(100 * v4.drops / v4.chances).toFixed(1)}%, run outs ${(100 * v4.ro / v4.outs).toFixed(1)}% of wkts, saves ${(100 * v4.saves / v4.fours).toFixed(1)}% of 4s, beaten ${(100 * v4.beaten / v4.fours).toFixed(1)}%`);
    assert.ok(Math.abs(rpb4 / rpb3 - 1) < 0.05, "runs per ball within 5%");
    assert.ok(Math.abs(out4 / out3 - 1) < 0.07, "wickets per ball within 7%");
    const drop = v4.drops / v4.chances;
    assert.ok(drop > 0.08 && drop < 0.18, `drop rate ${drop}`);
    const ro = v4.ro / v4.outs;
    assert.ok(ro > 0.025 && ro < 0.07, `run-out share ${ro}`);
    assert.ok(v4.roMiss > 0, "some run-out chances are missed");
    const save = v4.saves / v4.fours;
    assert.ok(save > 0.01 && save < 0.08, `boundary saves ${save}`);
    assert.ok(v4.beaten / v4.fours > 0.3, "fielders are seen chasing most fours");
  });

  it("commentary describes the fielding play", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) for (const e of mainBalls(sim(i))) {
      const f = e.fielding;
      if (!f) continue;
      if (f.kind === "dropped") { assert.match(e.commentary, /Dropped|DROPPED|Put down|Half a chance|spills/); seen.add("dropped"); }
      if (f.kind === "boundary_save") { assert.match(e.commentary, /save|Saved|keeps it to|palms/i); seen.add("save"); }
      if (f.kind === "run_out_chance" && f.hit && f.direct) { assert.match(e.commentary, /Direct hit|Bullseye/); seen.add("direct"); }
      if (f.kind === "beaten") { assert.match(e.commentary, /FOUR!/); seen.add("beaten"); }
    }
    assert.deepEqual([...seen].sort(), ["beaten", "direct", "dropped", "save"]);
  });

  it("scorecards record drops / missed run outs / saves only for v4", () => {
    let drops = 0, carded = 0;
    for (let i = 0; i < 10; i++) {
      const st = sim(i);
      drops += mainBalls(st).filter((e) => e.fielding?.kind === "dropped").length;
      const card = buildScorecard(st);
      for (const inn of card.innings.filter((x) => x.superOver === 0)) for (const f of Object.values(inn.fielding)) carded += f.drops ?? 0;
      const v3 = buildScorecard(sim(i, 3));
      for (const inn of v3.innings) for (const f of Object.values(inn.fielding)) assert.deepEqual(Object.keys(f).sort(), ["catches", "runOuts", "stumpings"]);
    }
    assert.ok(drops > 0);
    assert.equal(carded, drops);
  });

  it("user v4 matches replay exactly from the action log", () => {
    const home = TEAM_IDS[2], away = TEAM_IDS[5];
    let st = createMatch({ roster: R, matchId: "v4-user", seed: "v4-u", overs: 5, difficulty: "NORMAL", home, away, userTeam: home, engine: 4 });
    assert.equal(st.v, 4);
    const r = rngFromKey("v4-user-inputs");
    for (let g = 0; st.pending && g < 2000; g++) {
      const p = st.pending;
      let a: MatchAction;
      if (p.kind === "TOSS") a = { type: "TOSS", call: "heads" };
      else if (p.kind === "DECIDE") a = { type: "DECIDE", choice: "bat" };
      else if (p.kind === "XI") a = { type: "XI", players: suggestXI(R, home).players };
      else if (p.kind === "BOWLER") a = { type: "BOWLER", playerId: p.eligible[0] };
      else if (p.kind === "BAT") {
        const s = autoShot(BAT_INTENTS[r.int(4)], (["off", "straight", "leg"] as Direction[])[r.int(3)], p.delivery, false);
        a = { type: "BAT", input: { shot: s.shot, direction: s.direction, timing: Math.round((r.next() - 0.5) * 200) } };
      } else a = { type: "BOWL", input: { length: p.lengths![r.int(p.lengths!.length)], line: "off", pace: "stock", variation: "none", accuracy: r.next() } };
      const res = applyAction(st, a);
      assert.ok(res.ok, res.ok ? "" : res.error);
      for (const e of res.events) checkBall(res.state, res.state.innings.findIndex((i) => i.balls.includes(e)), e);
      st = res.state;
    }
    assert.equal(st.phase, "DONE");
    // MatchState.config doesn't store the engine version (st.v does) – replay with it, as the server does.
    const again = replayMatch({ ...st.config, engine: st.v }, st.actions);
    assert.deepEqual(again, st);
  });
});

describe("auto shot", () => {
  const d = (length: Delivery["length"], line: Delivery["line"]) => ({ length, line });
  it("only plays strokes of the chosen intent, and the best-fitting one", () => {
    for (const intent of BAT_INTENTS) for (const length of ["yorker", "full", "good", "short", "bouncer", "full_toss"] as const) for (const line of ["off", "middle", "leg", "wide-off", "down-leg"] as const) {
      for (const pref of ["off", "straight", "leg"] as const) {
        const s = autoShot(intent, pref, d(length, line), false);
        assert.ok(INTENT_SHOTS[intent].includes(s.shot), `${intent} → ${s.shot}`);
        // Never more than the direction-preference penalty below the best fit of the intent.
        const best = Math.max(...INTENT_SHOTS[intent].flatMap((sh) => (["off", "straight", "leg"] as const).map((dir) => shotFit(sh, dir, d(length, line), false).fit)));
        assert.ok(s.fit >= best - 0.121, `${intent} ${length} ${line}: ${s.fit} vs ${best}`);
      }
    }
  });
  it("picks the textbook stroke: pull / cut the short ball, drive the full one", () => {
    assert.equal(autoShot("attack", "straight", d("short", "middle"), false).shot, "pull");
    assert.equal(autoShot("attack", "off", d("short", "off"), false).shot, "cut");
    assert.equal(autoShot("attack", "off", d("full", "off"), false).shot, "drive");
    assert.equal(autoShot("loft", "straight", d("full", "middle"), false).shot, "loft");
    assert.equal(autoShot("loft", "leg", d("bouncer", "leg"), false).shot, "pull");
  });
});

describe("shot-choice feedback", () => {
  it("reads naturally", async () => {
    const { shotChoiceNote } = await import("../src/league/engine");
    assert.equal(shotChoiceNote("pull", 1, { length: "short", line: "middle" }), "Good pull for a short ball");
    assert.equal(shotChoiceNote("drive", 0.3, { length: "yorker", line: "middle" }), "Wrong shot – that was a yorker");
    assert.equal(shotChoiceNote("cut", 0.3, { length: "full", line: "middle" }), "Wrong shot – that was full");
  });
});
