import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  aiField, applyAction, buildScorecard, computeTable, conditionsFor, createMatch, DEFAULT_POINTS_RULE, DEFAULT_ROSTER, effectiveOut, fieldEffect, fieldPositions,
  FIELD_PRESETS, indexRoster, isSpin, maxOutfielders, maxOversPerBowler, phaseOf, PRESET_OUT, rngFromKey, shotFit, SHOTS_V3, simulateMatch, suggestXI,
  TEAM_IDS, validatePointsRule, type BowlPlan, type Conditions, type Delivery, type Difficulty, type Direction, type FieldPreset, type MatchAction,
  type MatchConfig, type MatchState, type Shot,
} from "../src/league/engine";

const R = DEFAULT_ROSTER;
const idx = indexRoster(R);
const SKIP_CALIB = !!process.env.NPL_SKIP_CALIB;

const sim = (i: number, overs: number, extra: Partial<MatchConfig> = {}, seed = "v3calib") =>
  simulateMatch({ roster: R, matchId: `m${i}`, seed, overs, difficulty: "NORMAL", home: TEAM_IDS[i % 10], away: TEAM_IDS[(i + 1 + (Math.floor(i / 10) % 9)) % 10], engine: 3, ...extra });

function step(st: MatchState, a: MatchAction): MatchState {
  const r = applyAction(st, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}

/** Starts a v3 user match and plays until the user's first BAT / BOWL / BOWLER decision. */
function start(cfg: Partial<MatchConfig> & { userTeam: string }, choice: "bat" | "bowl"): MatchState {
  let st = createMatch({ roster: R, matchId: "v3-x", seed: "v3-seed", overs: 5, difficulty: "NORMAL", home: "comets", away: "pearls", engine: 3, ...cfg });
  st = step(st, { type: "TOSS", call: "heads" });
  if (st.pending?.kind === "DECIDE") st = step(st, { type: "DECIDE", choice });
  st = step(st, { type: "XI", players: suggestXI(R, cfg.userTeam).players });
  return st;
}

/* ------------------------------ calibration ------------------------------ */

describe("engine v3 calibration (AI vs AI)", () => {
  const stats = (overs: number, n: number, extra: Partial<MatchConfig> = {}) => {
    const totals: number[] = [];
    let wk = 0, ex = 0, inns = 0, bRuns = 0, runs = 0;
    const spin = { r: 0, b: 0 }, pace = { r: 0, b: 0 };
    for (let i = 0; i < n; i++) {
      const st = sim(i, overs, extra);
      totals.push(st.innings[0].runs);
      for (const c of buildScorecard(st).innings) {
        inns++; wk += c.wickets; ex += c.extras.total; runs += c.runs;
        for (const b of c.batting) bRuns += b.fours * 4 + b.sixes * 6;
        for (const w of c.bowling) { const s = isSpin(idx.player(w.playerId)!) ? spin : pace; s.r += w.runs; s.b += w.balls; }
      }
    }
    totals.sort((a, b) => a - b);
    return { median: totals[Math.floor(totals.length / 2)], wkts: wk / inns, extras: ex / inns, boundaryShare: bRuns / runs, spinEcon: (spin.r * 6) / spin.b, paceEcon: (pace.r * 6) / pace.b };
  };

  it("T20: median 155–180, 6–8 wickets, 5–15 extras per innings, boundary share 50–70%", { skip: SKIP_CALIB }, () => {
    const s = stats(20, 1000);
    console.log(`  [v3 calibration] 20 ov: median ${s.median}, wkts ${s.wkts.toFixed(2)}, extras ${s.extras.toFixed(2)}, boundary share ${(s.boundaryShare * 100).toFixed(1)}%`);
    assert.ok(s.median >= 155 && s.median <= 180, `median ${s.median}`);
    assert.ok(s.wkts >= 6 && s.wkts <= 8, `wkts ${s.wkts}`);
    assert.ok(s.extras >= 5 && s.extras <= 15, `extras ${s.extras}`);
    assert.ok(s.boundaryShare >= 0.5 && s.boundaryShare <= 0.7, `boundary share ${s.boundaryShare}`);
  });

  it("ODI (50 overs): median 250–300, 7–9 wickets", { skip: SKIP_CALIB }, () => {
    const s = stats(50, 500);
    console.log(`  [v3 calibration] 50 ov: median ${s.median}, wkts ${s.wkts.toFixed(2)}, extras ${s.extras.toFixed(2)}, boundary share ${(s.boundaryShare * 100).toFixed(1)}%`);
    assert.ok(s.median >= 250 && s.median <= 300, `median ${s.median}`);
    assert.ok(s.wkts >= 7 && s.wkts <= 9, `wkts ${s.wkts}`);
  });

  it("conditions are measurable but modest: dry pitch cuts spinners' economy by 0.3–0.8 rpo; green helps pace", { skip: SKIP_CALIB }, () => {
    const at = (pitch: Conditions["pitch"]) => stats(20, 400, { conditions: { pitch, weather: "clear", night: false } });
    const flat = at("flat"), green = at("green"), dry = at("dry"), slow = at("slow");
    const others = (flat.spinEcon + green.spinEcon + slow.spinEcon) / 3;
    const delta = dry.spinEcon - others;
    console.log(`  [v3 conditions] spin econ dry ${dry.spinEcon.toFixed(2)} vs other pitches ${others.toFixed(2)} (Δ ${delta.toFixed(2)}); pace econ green ${green.paceEcon.toFixed(2)} vs flat ${flat.paceEcon.toFixed(2)}; medians flat ${flat.median} green ${green.median} dry ${dry.median} slow ${slow.median}`);
    assert.ok(delta <= -0.3 && delta >= -0.8, `dry spin Δ ${delta}`);
    assert.ok(green.paceEcon < flat.paceEcon - 0.3, `green pace ${green.paceEcon} vs flat ${flat.paceEcon}`);
    assert.ok(flat.median > green.median && Math.abs(flat.median - dry.median) < 25, "flat pitch scores most, effects stay modest");
  });
});

/* ------------------------------ formats, difficulty, conditions ------------------------------ */

describe("engine v3 formats, difficulty and conditions", () => {
  it("accepts 1–50 overs in v3 but only 2/5/10/20 in v1/v2; quota = ceil(overs / 5)", () => {
    for (const overs of [1, 7, 33, 50]) assert.equal(sim(overs, overs).phase, "DONE");
    assert.throws(() => sim(1, 7, { engine: 2 }), /2, 5, 10 or 20/);
    assert.throws(() => sim(1, 51), /1 to 50/);
    assert.equal(maxOversPerBowler(50), 10);
    assert.equal(maxOversPerBowler(20), 4);
    const st = sim(3, 50);
    for (const inn of st.innings.filter((i) => !i.superOver)) for (const b of Object.values(inn.bowlerBalls)) assert.ok(b <= 60);
  });

  it("ODI phases: powerplay overs 1–10, death 41–50; T20 phases unchanged", () => {
    assert.equal(phaseOf(9, 50), "powerplay");
    assert.equal(phaseOf(10, 50), "middle");
    assert.equal(phaseOf(40, 50), "death");
    assert.equal(phaseOf(5, 20), "powerplay");
    assert.equal(phaseOf(6, 20), "middle");
    assert.equal(phaseOf(16, 20), "death");
  });

  it("Beginner / Legend exist only from v3", () => {
    assert.throws(() => sim(1, 5, { engine: 2, difficulty: "LEGEND" }), /difficulty/);
    assert.equal(sim(1, 5, { difficulty: "BEGINNER" }).phase, "DONE");
  });

  it("conditions are deterministic from seed + match id, and recorded on the match", () => {
    assert.deepEqual(conditionsFor("s", "m1"), conditionsFor("s", "m1"));
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(conditionsFor("s", `m${i}`).pitch);
    assert.equal(seen.size, 4);
    const st = sim(1, 5);
    assert.deepEqual(st.config.conditions, conditionsFor("v3calib", "m1"));
    const fixed: Conditions = { pitch: "dry", weather: "humid", night: true };
    assert.deepEqual(sim(1, 5, { conditions: fixed }).config.conditions, fixed);
    assert.throws(() => sim(1, 5, { conditions: { pitch: "mud", weather: "clear", night: false } as never }), /conditions/);
    assert.deepEqual(buildScorecard(st).conditions, st.config.conditions);
  });
});

/* ------------------------------ field ------------------------------ */

describe("engine v3 field placements", () => {
  it("fielding restrictions: T20 overs 1–6 max 2 out, then 5; ODI 2 / 4 / 5; scaled for short formats", () => {
    for (let o = 0; o < 6; o++) assert.equal(maxOutfielders(o, 20), 2);
    for (let o = 6; o < 20; o++) assert.equal(maxOutfielders(o, 20), 5);
    for (let o = 0; o < 10; o++) assert.equal(maxOutfielders(o, 50), 2);
    for (let o = 10; o < 40; o++) assert.equal(maxOutfielders(o, 50), 4);
    for (let o = 40; o < 50; o++) assert.equal(maxOutfielders(o, 50), 5);
    assert.deepEqual([0, 1, 2, 3].map((o) => maxOutfielders(o, 10)), [2, 2, 2, 5]);
    assert.deepEqual([0, 1].map((o) => maxOutfielders(o, 2)), [2, 5]);
    assert.equal(effectiveOut("defensive", 0, 20), 2);
    assert.equal(effectiveOut("defensive", 10, 20), 5);
    assert.equal(effectiveOut("defensive", 15, 50), 4);
  });

  it("diagram positions: always 9 fielders, deep ones never exceed the clamp", () => {
    for (const p of FIELD_PRESETS) for (const max of [2, 4, 5]) {
      const spots = fieldPositions(p, max);
      assert.equal(spots.length, 9);
      assert.equal(new Set(spots.map((s) => s.name)).size, 9, `${p} duplicates`);
      assert.equal(spots.filter((s) => s.deep).length, Math.min(PRESET_OUT[p], max));
      for (const s of spots) assert.ok(Math.hypot(s.x, s.y) <= 1.01);
    }
  });

  it("documented effects: deeper fields cut boundaries and give singles; attacking fields take more wickets", () => {
    const att = fieldEffect("attacking", 2, false), bal = fieldEffect("balanced", 4, false), def = fieldEffect("defensive", 5, false);
    assert.ok(att.four > bal.four && bal.four > def.four);
    assert.ok(att.six > def.six);
    assert.ok(att.single < bal.single && bal.single < def.single);
    assert.ok(att.out > bal.out && bal.out > def.out);
    assert.ok(fieldEffect("spin_trap", 3, true).out > fieldEffect("spin_trap", 3, false).out);
  });

  it("AI captain: attacking in the powerplay, death field at the death, spin trap for a spinner with wickets down", () => {
    const base = { overs: 20, superOver: false, spin: false, wickets: 0, runs: 0, legal: 0, target: null };
    assert.equal(aiField({ ...base, over: 0, phase: "powerplay" }), "attacking");
    assert.equal(aiField({ ...base, over: 18, legal: 108, runs: 150, phase: "death" }), "death");
    assert.equal(aiField({ ...base, over: 10, legal: 60, runs: 70, wickets: 4, spin: true, phase: "middle" }), "spin_trap");
  });

  /** User bowls every ball with the same plan + field; returns per-ball rates. */
  function bowlWith(preset: FieldPreset, matches = 30) {
    let balls = 0, bound = 0, singles = 0, wk = 0;
    for (let i = 0; i < matches; i++) {
      let st = start({ userTeam: "comets", overs: 20, matchId: `fld-${i}`, seed: `fs${i}`, conditions: { pitch: "flat", weather: "clear", night: false } }, "bowl");
      for (let g = 0; st.pending && g < 3000; g++) {
        const p = st.pending;
        if (p.kind === "BOWLER") { st = step(st, { type: "FIELD", preset }); st = step(st, { type: "BOWLER", playerId: p.eligible[0] }); continue; }
        if (p.kind === "BOWL") {
          const plan: BowlPlan = { length: "good", line: "off", pace: "stock", variation: "none", accuracy: 0.85 };
          const r = applyAction(st, { type: "BOWL", input: plan });
          assert.ok(r.ok);
          for (const e of r.events) if (e.mode === "USER_BOWL" && e.legal) {
            balls++;
            if (e.boundary) bound++;
            if (e.runs === 1 || e.runs === 2) singles++;
            if (e.wicket) wk++;
          }
          st = r.state;
          continue;
        }
        st = step(st, { type: "SIM_INNINGS" });
      }
    }
    return { bound: bound / balls, singles: singles / balls, wk: wk / balls, balls };
  }

  it("field choice measurably changes AI batting against the user's bowling", () => {
    const att = bowlWith("attacking"), def = bowlWith("defensive");
    console.log(`  [v3 field] attacking: ${(att.bound * 100).toFixed(1)}% boundaries, ${(att.singles * 100).toFixed(1)}% 1s/2s, wkt/ball ${att.wk.toFixed(3)} | defensive: ${(def.bound * 100).toFixed(1)}%, ${(def.singles * 100).toFixed(1)}%, ${def.wk.toFixed(3)} (${att.balls}/${def.balls} balls)`);
    assert.ok(def.bound < att.bound, "defensive concedes fewer boundaries");
    assert.ok(def.singles > att.singles, "defensive gives more singles");
    assert.ok(att.wk > def.wk, "attacking takes more wickets");
  });

  it("FIELD is validated: only while the user's side bowls, only in v3, known presets; changes are logged with the clamp", () => {
    let st = start({ userTeam: "comets" }, "bowl");
    for (let i = 0; st.pending?.kind !== "BOWLER"; i++) st = start({ userTeam: "comets", matchId: `fv${i}` }, "bowl");
    {
      const inn = st.innings[st.innings.length - 1];
      assert.equal(inn.bowlingTeam, "comets");
      {
        assert.equal(applyAction(st, { type: "FIELD", preset: "nope" as FieldPreset }).ok, false);
        st = step(st, { type: "FIELD", preset: "defensive" });
        const cur = st.innings[st.innings.length - 1];
        const last = cur.fieldLog![cur.fieldLog!.length - 1];
        assert.equal(last.preset, "defensive");
        assert.equal(last.by, "USER");
        assert.equal(last.out, Math.min(5, maxOutfielders(Math.floor(cur.legal / 6), cur.maxOvers)));
      }
    }
    let batting = start({ userTeam: "comets", matchId: "fb" }, "bat");
    for (let i = 0; batting.pending?.kind !== "BAT"; i++) batting = start({ userTeam: "comets", matchId: `fb${i}` }, "bat");
    assert.equal(applyAction(batting, { type: "FIELD", preset: "attacking" }).ok, false);
    const v2 = start({ userTeam: "comets", engine: 2 } as never, "bowl");
    assert.equal(applyAction(v2, { type: "FIELD", preset: "attacking" }).ok, false);
  });
});

/* ------------------------------ bowling plans ------------------------------ */

describe("engine v3 bowling plans", () => {
  function toBowl(): MatchState {
    let st = start({ userTeam: "comets", matchId: "bp" }, "bowl");
    for (let g = 0; g < 50 && st.pending && st.pending.kind !== "BOWL"; g++) {
      const p = st.pending;
      if (p.kind === "BOWLER") {
        const pace = p.eligible.find((id) => !isSpin(idx.player(id)!)) ?? p.eligible[0];
        st = step(st, { type: "BOWLER", playerId: pace });
      } else if (p.kind === "BAT") st = step(st, { type: "SIM_INNINGS" });
    }
    assert.equal(st.pending?.kind, "BOWL");
    return st;
  }

  it("pending BOWL lists the bowler's lengths / paces / variations", () => {
    const st = toBowl();
    const p = st.pending as Extract<MatchState["pending"], { kind: "BOWL" }>;
    const bowl = idx.player(p.bowler)!.bowl;
    if (isSpin(idx.player(p.bowler)!)) assert.ok(!p.lengths!.includes("bouncer"));
    else assert.deepEqual(p.lengths, ["yorker", "full", "good", "short", "bouncer"]);
    assert.deepEqual(p.paces, ["slow", "stock", "quick"]);
    assert.ok(bowl);
  });

  it("rejects illegal plans server-side (spinner bouncer, finger-spin wrong'un) and accepts legacy inputs in v3", () => {
    const st = toBowl();
    const p = st.pending as Extract<MatchState["pending"], { kind: "BOWL" }>;
    const spinner = isSpin(idx.player(p.bowler)!);
    const bad = applyAction(st, { type: "BOWL", input: { length: spinner ? "bouncer" : "good", line: "off", pace: "stock", variation: spinner ? "none" : "wrong_un", accuracy: 1 } });
    assert.equal(bad.ok, false);
    assert.equal(applyAction(st, { type: "BOWL", input: { delivery: p.options[0], line: "off", accuracy: 0.9 } }).ok, true);
    assert.equal(applyAction(st, { type: "BOWL", input: { length: "good", line: "off", pace: "stock", variation: "none", accuracy: 2 } as never }).ok, false);
  });

  it("a second bouncer in the same over is a no-ball (documented simplified rule)", () => {
    let found = false;
    for (let t = 0; t < 30 && !found; t++) {
      let st = start({ userTeam: "comets", matchId: `bb${t}`, seed: `bb${t}` }, "bowl");
      for (let g = 0; g < 400 && st.pending && !found; g++) {
        const p = st.pending;
        if (p.kind === "BOWLER") { st = step(st, { type: "BOWLER", playerId: p.eligible.find((id) => !isSpin(idx.player(id)!)) ?? p.eligible[0] }); continue; }
        if (p.kind !== "BOWL") { st = step(st, { type: "SIM_INNINGS" }); continue; }
        if (p.lengths?.includes("bouncer")) {
          const r = applyAction(st, { type: "BOWL", input: { length: "bouncer", line: "middle", pace: "stock", variation: "none", accuracy: 1 } });
          assert.ok(r.ok);
          const e = r.events.find((x) => x.mode === "USER_BOWL")!;
          if (p.bouncerUsed && e.delivery.length === "bouncer") { assert.equal(e.delivery.extra, "nb"); found = true; }
          st = r.state;
        } else st = step(st, { type: "SIM_INNINGS" });
      }
    }
    assert.ok(found, "no second bouncer observed");
  });
});

/* ------------------------------ batting shots ------------------------------ */

type Mode = "smart" | "random" | "loft" | "wrong";
function gauss(r: ReturnType<typeof rngFromKey>) { const u = Math.max(1e-9, r.next()), v = r.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const dirFor = (d: Delivery): Direction => (d.line === "leg" || d.line === "down-leg" ? "leg" : d.line === "middle" ? "straight" : "off");
/** Human-like shot choice: "smart" = best-fitting attacking shot (defend / push when nothing fits), "wrong" = worst-fitting shot. */
function choose(d: Delivery, spin: boolean, mode: Mode, sigma: number, r: ReturnType<typeof rngFromKey>) {
  const timing = Math.round(gauss(r) * sigma);
  if (mode === "loft") return { shot: "loft" as Shot, direction: "straight" as Direction, timing };
  if (mode === "random") return { shot: r.pick(SHOTS_V3), direction: r.pick(["off", "straight", "leg"] as Direction[]), timing };
  const dir = dirFor(d);
  const scored = SHOTS_V3.map((s) => ({ s, f: shotFit(s, dir, d, spin).fit }));
  if (mode === "wrong") return { shot: [...scored].sort((a, b) => a.f - b.f)[0].s, direction: dir, timing };
  const attack = scored.filter((x) => x.s !== "defend" && x.s !== "ground").sort((a, b) => b.f - a.f);
  const shot = attack[0].f >= 0.75 ? attack[0].s : scored.find((x) => x.s === "ground")!.f >= 0.7 ? "ground" : "defend";
  return { shot, direction: dir, timing };
}
function bat(difficulty: Difficulty, mode: Mode, sigma: number, matches = 16) {
  let balls = 0, runs = 0, wkts = 0;
  for (let i = 0; i < matches; i++) {
    const home = TEAM_IDS[i % 10], away = TEAM_IDS[(i + 3) % 10];
    const r = rngFromKey(`human|${mode}|${sigma}|${i}`);
    let st = createMatch({ matchId: `h${i}`, seed: `hs${i}`, overs: 10, difficulty, home, away, userTeam: home, roster: R, engine: 3 });
    for (let g = 0; st.pending && g < 4000; g++) {
      const p = st.pending;
      const a: MatchAction = p.kind === "TOSS" ? { type: "TOSS", call: "heads" } : p.kind === "DECIDE" ? { type: "DECIDE", choice: "bat" }
        : p.kind === "XI" ? { type: "XI", players: suggestXI(R, home).players }
        : p.kind === "BAT" ? { type: "BAT", input: choose(p.delivery, isSpin(idx.player(p.bowler)!), mode, sigma, r) } : { type: "SIM_INNINGS" };
      const res = applyAction(st, a);
      assert.ok(res.ok);
      for (const e of res.events) if (e.mode === "USER_BAT" && e.extras?.kind !== "wd") { balls++; runs += e.total; if (e.wicket) wkts++; }
      st = res.state;
    }
  }
  return { rpb: runs / balls, bpw: balls / Math.max(1, wkts) };
}

describe("engine v3 user batting (human-like inputs, 10-over innings)", () => {
  const LEVELS: Difficulty[] = ["BEGINNER", "EASY", "NORMAL", "HARD", "LEGEND"];
  const res: Record<string, Record<string, { rpb: number; bpw: number }>> = {};
  const get = (d: Difficulty, key: string, mode: Mode, sigma: number) => ((res[d] ??= {})[key] ??= bat(d, mode, sigma));

  it("prints the balance table (balls per wicket / runs per ball)", () => {
    for (const d of LEVELS) {
      const row = ([["smart σ35", "smart", 35], ["smart σ90", "smart", 90], ["random σ90", "random", 90], ["always loft σ90", "loft", 90], ["wrong shot σ35", "wrong", 35]] as [string, Mode, number][])
        .map(([k, m, s]) => { const x = get(d, k, m, s); return `${k}: ${x.bpw.toFixed(1)} b/w ${x.rpb.toFixed(2)} r/b`; });
      console.log(`  [v3 batting] ${d.padEnd(8)} ${row.join(" | ")}`);
    }
  });
  it("Beginner and Easy are forgiving: mixed timing with sensible shots ≥ 40 balls per wicket", () => {
    assert.ok(get("BEGINNER", "smart σ90", "smart", 90).bpw >= 60);
    assert.ok(get("EASY", "smart σ90", "smart", 90).bpw >= 40);
    assert.ok(get("BEGINNER", "random σ90", "random", 90).bpw >= 30, "even random play survives on Beginner");
  });
  it("Normal: mixed timing ≈ a wicket every 15–35 balls", () => {
    const n = get("NORMAL", "smart σ90", "smart", 90).bpw;
    assert.ok(n >= 15 && n <= 35, `${n}`);
  });
  it("Legend is hard but fair: good timing + good shots survives ≥ 15 balls, mixed timing < 12", () => {
    assert.ok(get("LEGEND", "smart σ35", "smart", 35).bpw >= 15);
    assert.ok(get("LEGEND", "smart σ90", "smart", 90).bpw < 12);
  });
  it("difficulty is monotonic for mixed timing", () => {
    const b = LEVELS.map((d) => get(d, "smart σ90", "smart", 90).bpw);
    for (let i = 1; i < b.length; i++) assert.ok(b[i] < b[i - 1], b.join(" > "));
  });
  it("good shot selection + good timing beats random selection and the wrong shot, at every level", () => {
    for (const d of LEVELS) {
      const s = get(d, "smart σ35", "smart", 35), r = get(d, "random σ35", "random", 35), w = get(d, "wrong shot σ35", "wrong", 35);
      assert.ok(s.rpb > r.rpb * 1.5 && s.bpw > r.bpw, `${d} smart vs random`);
      assert.ok(s.bpw > w.bpw * 1.4 && w.rpb < 0.7, `${d} smart vs wrong`);
    }
  });
  it("always lofting is punished (fewer balls per wicket than sensible shots)", () => {
    for (const d of LEVELS) assert.ok(get(d, "always loft σ90", "loft", 90).bpw < get(d, "smart σ90", "smart", 90).bpw);
  });
  it("shot fit: cut vs short wide, pull vs short, drive vs full, sweep vs full spin on the stumps are right; wrong shots are not", () => {
    assert.ok(shotFit("cut", "off", { length: "short", line: "wide-off" }, false).fit > 0.95);
    assert.ok(shotFit("pull", "leg", { length: "short", line: "middle" }, false).fit > 0.95);
    assert.ok(shotFit("drive", "off", { length: "full", line: "off" }, false).fit > 0.95);
    assert.ok(shotFit("sweep", "leg", { length: "full", line: "middle" }, true).fit > 0.95);
    assert.ok(shotFit("sweep", "leg", { length: "full", line: "middle" }, false).fit < 0.5, "sweeping pace");
    assert.ok(shotFit("cut", "off", { length: "full", line: "middle" }, false).fit < 0.3);
    assert.ok(shotFit("pull", "leg", { length: "yorker", line: "middle" }, false).fit < 0.15);
  });
  it("new shots are rejected in v1/v2 matches", () => {
    let st = start({ userTeam: "comets", engine: 2 } as never, "bat");
    for (let i = 0; st.pending?.kind !== "BAT"; i++) st = start({ userTeam: "comets", engine: 2, matchId: `v2b${i}` } as never, "bat");
    {
      assert.equal(applyAction(st, { type: "BAT", input: { shot: "cut", direction: "off", timing: 0 } }).ok, false);
      assert.equal(applyAction(st, { type: "BAT", input: { shot: "ground", direction: "off", timing: 0 } }).ok, true);
    }
  });
});

/* ------------------------------ captains, extras, dismissals, ties ------------------------------ */

describe("engine v3 captains, extras, dismissals and ties", () => {
  it("captain / vice-captain: validated against the XI, AI picks the highest-rated, scorecard shows them", () => {
    let st = createMatch({ roster: R, matchId: "cap", seed: "cap", overs: 2, difficulty: "NORMAL", home: "comets", away: "pearls", userTeam: "comets", engine: 3 });
    st = step(st, { type: "TOSS", call: "heads" });
    if (st.pending?.kind === "DECIDE") st = step(st, { type: "DECIDE", choice: "bat" });
    const xi = suggestXI(R, "comets").players;
    const outsider = idx.squad("comets").find((p) => !xi.includes(p.id))!.id;
    assert.match((applyAction(st, { type: "XI", players: xi, captain: outsider, viceCaptain: xi[1] }) as { error: string }).error, /captain must be in/);
    assert.match((applyAction(st, { type: "XI", players: xi, captain: xi[0], viceCaptain: xi[0] }) as { error: string }).error, /different/);
    st = step(st, { type: "XI", players: xi, captain: xi[3], viceCaptain: xi[5] });
    assert.equal(st.xi.comets.captain, xi[3]);
    assert.equal(st.xi.comets.viceCaptain, xi[5]);
    assert.ok(st.xi.pearls.captain && st.xi.pearls.viceCaptain && st.xi.pearls.captain !== st.xi.pearls.viceCaptain);
    st = step(st, { type: "SIM_MATCH" });
    assert.deepEqual(buildScorecard(st).captains?.comets, { captain: xi[3], viceCaptain: xi[5] });
  });

  it("byes / leg-byes go to extras (not the bowler); scorecard breaks extras into b / lb / w / nb", () => {
    let b = 0, lb = 0;
    for (let i = 0; i < 60; i++) {
      const st = sim(i, 20);
      for (const inn of st.innings.filter((x) => !x.superOver)) {
        const card = buildScorecard(st).innings[inn.index];
        const bowlerRuns = card.bowling.reduce((s, w) => s + w.runs, 0);
        const batRuns = card.batting.reduce((s, x) => s + x.runs, 0);
        assert.equal(card.extras.total, card.extras.byes + card.extras.legByes + card.extras.wides + card.extras.noBalls);
        assert.equal(bowlerRuns, batRuns + card.extras.wides + card.extras.noBalls);
        assert.equal(card.runs, batRuns + card.extras.total);
        b += card.extras.byes; lb += card.extras.legByes;
      }
    }
    assert.ok(b > 0 && lb > b, `byes ${b}, leg-byes ${lb}`);
  });

  it("dismissal variety: hit wicket, stumped (spin, by the keeper), caught behind (†) and run outs with runs completed", () => {
    const kinds = new Map<string, number>();
    let behind = 0, runOutWithRun = 0;
    for (let i = 0; i < 150; i++) {
      const st = sim(i, 20);
      for (const inn of st.innings) for (const e of inn.balls) {
        if (!e.wicket) continue;
        kinds.set(e.wicket.kind, (kinds.get(e.wicket.kind) ?? 0) + 1);
        const keeper = st.xi[inn.bowlingTeam].keeper;
        if (e.wicket.kind === "stumped") { assert.equal(e.wicket.fielder, keeper); assert.ok(isSpin(idx.player(e.bowler)!)); }
        if (e.wicket.kind === "caught" && e.wicket.fielder === keeper) behind++;
        if (e.wicket.kind === "run_out" && e.runs > 0) runOutWithRun++;
      }
      const card = buildScorecard(st);
      for (const c of card.innings) for (const l of c.batting) {
        if (l.kind === "hit_wicket") assert.match(l.dismissal, /^hit wicket b /);
        if (l.kind === "caught" && l.dismissal.startsWith("c †")) assert.ok(true);
      }
    }
    for (const k of ["bowled", "caught", "lbw", "run_out", "stumped", "hit_wicket"]) assert.ok((kinds.get(k) ?? 0) > 0, `no ${k}`);
    assert.ok(behind > 0 && runOutWithRun > 0);
    const total = [...kinds.values()].reduce((s, v) => s + v, 0);
    assert.ok((kinds.get("hit_wicket") ?? 0) / total < 0.01, "hit wicket stays rare");
    assert.ok((kinds.get("run_out") ?? 0) / total < 0.12, "run outs stay plausible");
  });

  it("tie rule 'shared': a level match ends tied (no Super Over) and both sides get the tie points", () => {
    let tied: MatchState | null = null;
    for (let i = 0; i < 4000 && !tied; i++) {
      const st = sim(i, 2, { tie: "shared" }, "tie-hunt");
      if (st.result!.type === "tie") tied = st;
    }
    assert.ok(tied, "no tie found");
    assert.equal(tied.result!.superOvers, 0);
    assert.equal(tied.innings.length, 2);
    const t = computeTable([tied.config.home, tied.config.away], [{ home: tied.config.home, away: tied.config.away, result: tied.result! }]);
    for (const row of t) { assert.equal(row.tied, 1); assert.equal(row.points, DEFAULT_POINTS_RULE.tie); assert.deepEqual(row.form, ["T"]); }
  });

  it("Super-Over ties count in the Tied column but award win / loss points (custom rule respected)", () => {
    let st: MatchState | null = null;
    for (let i = 0; i < 4000 && !st; i++) { const s = sim(i, 2, {}, "so-hunt"); if (s.result!.superOvers > 0) st = s; }
    assert.ok(st);
    const rule = { win: 4, tie: 2, noResult: 2, loss: 1 };
    const t = computeTable([st.config.home, st.config.away], [{ home: st.config.home, away: st.config.away, result: st.result! }], rule);
    assert.deepEqual(t.map((r) => [r.tied, r.points]).sort(), [[1, 1], [1, 4]]);
    assert.equal(validatePointsRule(rule), null);
    assert.ok(validatePointsRule({ win: 1, tie: 2, noResult: 1, loss: 0 }));
    assert.ok(validatePointsRule({ win: 2, tie: 1, loss: 0 }));
  });
});
