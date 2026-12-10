import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  applyAction, autoShot, buildScorecard, createMatch, DEFAULT_ROSTER, dismissalKindV5, ENGINE_VERSION, footworkDelivery, overSummary, parseAction, parseBatInput,
  redactState, replayMatch, reviewsLeft, rngFromKey, shotFit, shotFitV5, simulateMatch, suggestXI, SUPPORTED_ENGINE_VERSIONS, TEAM_IDS,
  type BallEvent, type BatInput, type Direction, type Footwork, type MatchAction, type MatchConfig, type MatchState, type Review, type RunCall,
} from "../src/league/engine";

/**
 * Engine v5: footwork, running calls, stump-line bowling, third umpire + DRS (pending REVIEW with hidden truth),
 * over summaries. Contract: scratchpad V5_CONTRACT.md (mirrored in the comments of engine/review.ts / model5.ts).
 */
const R = DEFAULT_ROSTER;
const sim = (i: number, overs = 20) =>
  simulateMatch({ roster: R, matchId: `v5-${i}`, seed: `v5-seed-${i}`, overs, difficulty: "NORMAL", home: TEAM_IDS[i % 10], away: TEAM_IDS[(i + 3) % 10], engine: 5 });
const DIRS: Direction[] = ["off", "straight", "leg"];
const isSpinId = (st: MatchState, id: string) => ["off", "leg", "orthodox", "wrist"].includes(st.config.roster.players.find((p) => p.id === id)!.bowl);

type Drs = Extract<Review, { kind: "drs" }>;

/** Checks one v5 event for internal consistency (reviews, appeals, footwork fields). */
function checkV5Ball(e: BallEvent) {
  assert.ok("review" in e && "appeal" in e, `${e.label}: v5 event without review / appeal keys`);
  if (e.mode === "USER_BAT") assert.ok(e.foot && e.run, `${e.label}: user ball without foot / run`);
  else assert.ok(!("foot" in e) && !("run" in e));
  const r = e.review;
  if (e.appeal) {
    assert.equal(e.wicket, null, "a turned-down appeal is not out");
    assert.equal(r, null, "an appeal that was reviewed is recorded as a review");
  }
  if (!r) return;
  if (r.kind === "third_umpire") {
    if (r.out) {
      assert.equal(e.wicket?.kind, r.for, `${e.label}: third umpire OUT without the ${r.for}`);
      assert.equal(e.wicket?.batter, r.batter);
      assert.ok(r.margin > 0);
    } else {
      assert.equal(e.wicket, null);
      assert.ok(r.margin < 0);
    }
    assert.ok(r.end === 0 || r.end === 1);
    if (r.for === "stumped") assert.equal(r.end, 0);
    return;
  }
  // DRS
  assert.ok(r.reviewsLeft >= 0 && r.reviewsLeft <= 2);
  assert.equal(r.by, r.onField === "out" ? "batting" : "fielding");
  const outNow = !!e.wicket;
  if (r.result === "umpires_call") assert.equal(outNow, r.onField === "out", "umpire's call keeps the on-field decision");
  if (r.result === "upheld") assert.equal(outNow, r.onField === "out");
  if (r.result === "overturned") assert.equal(outNow, r.onField !== "out");
  if (outNow) { assert.equal(e.wicket!.kind, r.decision); assert.equal(e.wicket!.batter, r.batter); }
  if (r.decision === "lbw") {
    assert.ok(r.tracking && r.edge === null);
    const t = r.tracking!;
    if (t.pitching === "outside_leg") assert.ok(r.result !== "umpires_call" && (r.onField === "out" ? r.result === "overturned" : r.result === "upheld"), "pitching outside leg is never out");
    if (t.impact === "umpires_call" || t.wickets === "umpires_call") assert.equal(r.result, "umpires_call");
    if (r.result !== "umpires_call") {
      const techOut = t.pitching !== "outside_leg" && t.impact === "in_line" && t.wickets === "hitting";
      assert.equal(techOut, outNow, `${e.label}: tracking ${JSON.stringify(t)} vs wicket ${outNow}`);
    }
  } else {
    assert.ok(r.tracking === null && typeof r.edge === "boolean");
    assert.equal(r.edge, outNow);
  }
}

/** Unsuccessful reviews never exceed the allowance per side per innings, and `reviewsLeft` matches the log. */
function checkAllowance(st: MatchState) {
  for (const inn of st.innings) {
    const max = inn.superOver ? 1 : 2;
    for (const side of ["batting", "fielding"] as const) {
      let lost = 0;
      for (const b of inn.balls) {
        if (b.review?.kind !== "drs" || b.review.by !== side) continue;
        assert.ok(lost < max, `review taken with none left (${side}, innings ${inn.index})`);
        if (b.review.result === "upheld") lost++;
        assert.equal(b.review.reviewsLeft, max - lost);
      }
      assert.equal(reviewsLeft(st, inn.index, side), max - lost);
    }
  }
}

describe("engine v5 basics", () => {
  it("is the current engine version and v1–v4 stay supported", () => {
    assert.equal(ENGINE_VERSION, 5);
    assert.deepEqual([...SUPPORTED_ENGINE_VERSIONS], [1, 2, 3, 4, 5]);
  });

  it("parses footwork / running calls strictly", () => {
    assert.deepEqual(parseBatInput({ shot: "drive", direction: "off", timing: 10, foot: "advance", run: "push" }), { shot: "drive", direction: "off", timing: 10, foot: "advance", run: "push" });
    assert.deepEqual(parseBatInput({ shot: "drive", direction: "off", timing: 10, run: "none" }), { shot: "drive", direction: "off", timing: 10, run: "none" });
    assert.deepEqual(parseBatInput({ shot: "drive", direction: "off", timing: 10 }), { shot: "drive", direction: "off", timing: 10 });
    assert.equal(parseBatInput({ shot: "drive", direction: "off", timing: 10, foot: "jump" }), null);
    assert.equal(parseBatInput({ shot: "drive", direction: "off", timing: 10, run: "sprint" }), null);
    assert.equal(parseBatInput({ shot: "drive", direction: "off", timing: 10, extra: 1 }), null);
    assert.deepEqual(parseAction({ type: "REVIEW", take: true }), { type: "REVIEW", take: true });
    assert.equal(parseAction({ type: "REVIEW", take: "yes" }), null);
    assert.equal(parseAction({ type: "REVIEW" }), null);
  });

  it("engines < 5 reject footwork / running calls and have no REVIEW", () => {
    let st = start(4, "bat", (s) => s.pending?.kind === "BAT", "v4f");
    const r = applyAction(st, { type: "BAT", input: { shot: "drive", direction: "off", timing: 0, foot: "advance" } });
    assert.equal(r.ok, false);
    const r2 = applyAction(st, { type: "BAT", input: { shot: "drive", direction: "off", timing: 0, run: "none" } });
    assert.equal(r2.ok, false);
    assert.equal(applyAction(st, { type: "REVIEW", take: true }).ok, false);
    const ok = applyAction(st, { type: "BAT", input: { shot: "drive", direction: "off", timing: 0 } });
    assert.ok(ok.ok);
    st = ok.state;
    for (const b of st.innings[0].balls) assert.ok(!("review" in b) && !("foot" in b));
  });

  it("v1–v4 events and scorecards gain no v5 keys", () => {
    for (const engine of [3, 4]) {
      const st = simulateMatch({ roster: R, matchId: "nov5", seed: "nov5", overs: 5, difficulty: "NORMAL", home: TEAM_IDS[0], away: TEAM_IDS[1], engine });
      for (const inn of st.innings) for (const b of inn.balls) for (const k of ["review", "appeal", "foot", "run"]) assert.ok(!(k in b));
      assert.ok(!("drs" in st));
      for (const c of buildScorecard(st).innings) assert.ok(!("reviews" in c));
    }
  });
});

describe("engine v5 AI vs AI", () => {
  const matches = Array.from({ length: 60 }, (_, i) => sim(i));
  it("every event is consistent (third umpire, DRS, tracking, appeals) and the review allowance holds", () => {
    let tv = 0, tvNot = 0, drs = 0, overturned = 0, uc = 0, appeals = 0;
    for (const st of matches) {
      assert.ok(!("drs" in st), "an AI-only match never holds a review");
      for (const inn of st.innings) for (const e of inn.balls) {
        checkV5Ball(e);
        if (e.review?.kind === "third_umpire") { tv++; if (!e.review.out) tvNot++; }
        if (e.review?.kind === "drs") { drs++; if (e.review.result === "overturned") overturned++; if (e.review.result === "umpires_call") uc++; assert.equal(e.review.byUser, false); }
        if (e.appeal) appeals++;
      }
      checkAllowance(st);
    }
    const m = matches.length;
    assert.ok(tv / m > 0.8 && tv / m < 4, `third-umpire referrals per match ${tv / m}`);
    assert.ok(tvNot / m > 0.3 && tvNot / m < 2, `not-out referrals per match ${tvNot / m}`);
    assert.ok(drs / m > 1 && drs / m < 4, `DRS reviews per match ${drs / m}`);
    assert.ok(overturned > 0 && uc > 0 && appeals > 0);
  });

  it("most run outs and ~60% of stumpings go to the third umpire", () => {
    let ro = 0, roRef = 0, stp = 0, stRef = 0;
    for (const st of matches) for (const inn of st.innings) for (const e of inn.balls) {
      if (e.wicket?.kind === "run_out") { ro++; if (e.review?.kind === "third_umpire") roRef++; }
      if (e.wicket?.kind === "stumped") { stp++; if (e.review?.kind === "third_umpire") stRef++; }
    }
    assert.ok(roRef / ro > 0.65, `run outs referred ${roRef}/${ro}`);
    assert.ok(stp === 0 || (stRef / stp > 0.35 && stRef / stp < 0.85), `stumpings referred ${stRef}/${stp}`);
  });

  it("scoring is IPL-like: ≈ 1.35–1.45 runs / ball, bowled + LBW a real share of wickets", () => {
    let balls = 0, runs = 0, w = 0, bl = 0;
    for (const st of matches) for (const inn of st.innings.slice(0, 2)) for (const e of inn.balls) {
      if (e.extras?.kind === "wd") continue;
      balls++; runs += e.runs;
      if (e.wicket) { w++; if (e.wicket.kind === "bowled" || e.wicket.kind === "lbw") bl++; }
    }
    const rpb = runs / balls;
    assert.ok(rpb > 1.32 && rpb < 1.48, `runs / ball ${rpb.toFixed(3)}`);
    assert.ok(w / balls > 0.05 && w / balls < 0.07, `wickets / ball ${(w / balls).toFixed(3)}`);
    assert.ok(bl / w > 0.18 && bl / w < 0.38, `bowled + lbw share ${(bl / w).toFixed(3)}`);
  });

  it("commentary tells the review / appeal story", () => {
    let checked = 0;
    for (const st of matches) for (const inn of st.innings) for (const e of inn.balls) {
      if (e.review?.kind === "drs") { assert.match(e.commentary, /review|Not out on the field/i); assert.match(e.commentary, /Ball tracking|UltraEdge/); checked++; }
      if (e.review?.kind === "third_umpire") { assert.match(e.commentary, /third umpire|upstairs|Third umpire/i); checked++; }
      if (e.appeal) { assert.match(e.commentary, /appeal|shout|go up/i); checked++; }
    }
    assert.ok(checked > 50);
  });

  it("scorecards count reviews per side (v5 only)", () => {
    for (const st of matches.slice(0, 20)) {
      const card = buildScorecard(st);
      for (const c of [...card.innings, ...card.superOvers]) {
        assert.ok(c.reviews, "v5 innings card without reviews");
        const inn = st.innings[c.index];
        let taken = 0;
        for (const b of inn.balls) if (b.review?.kind === "drs") taken++;
        assert.equal(c.reviews!.batting.taken + c.reviews!.fielding.taken, taken);
        assert.equal(c.reviews!.batting.left, reviewsLeft(st, c.index, "batting"));
      }
    }
  });
});

describe("overSummary", () => {
  it("summarises every over consistently with the ball log and the scorecard", () => {
    for (const st of [sim(1), sim(2, 5)]) {
      const card = buildScorecard(st);
      for (const inn of st.innings) {
        const c = card.innings.concat(card.superOvers).find((x) => x.index === inn.index)!;
        let total = 0;
        const overs = new Set(inn.balls.map((b) => b.over));
        for (const o of overs) {
          const s = overSummary(inn, o)!;
          assert.equal(s.over, o + 1);
          assert.ok(s.balls.length >= 1 && s.balls.every((b) => b.over === o));
          assert.ok(s.balls.filter((b) => b.legal).length <= 6);
          assert.equal(s.runs, s.balls.reduce((x, b) => x + b.total, 0));
          assert.deepEqual(s.score, s.balls[s.balls.length - 1].score);
          assert.equal(s.runs, c.overByOver.find((x) => x.over === o + 1)!.runs);
          assert.equal(s.bowler.id, s.balls[0].bowler);
          assert.ok(s.batters.length <= 2 && s.batters.every((b) => b.id));
          if (inn.target === null) { assert.equal(s.rrr, null); if (!inn.superOver) assert.ok(s.projected !== null && s.projected >= s.score[0]); }
          else assert.equal(s.projected, null);
          total += s.runs;
        }
        assert.equal(total, inn.runs);
        // The last over of each bowler: his figures equal the scorecard's.
        for (const bw of c.bowling) {
          const last = Math.max(...inn.balls.filter((b) => b.bowler === bw.playerId).map((b) => b.over));
          const s = overSummary(inn, last)!;
          assert.deepEqual(s.bowler, { id: bw.playerId, overs: bw.overs, runs: bw.runs, wickets: bw.wickets });
        }
      }
      assert.equal(overSummary(st.innings[0], 999), null);
    }
  });

  it("names the batters in after the over and the partnership", () => {
    const st = sim(3);
    const inn = st.innings[0];
    const s = overSummary(inn, 0)!;
    const next = inn.balls.find((b) => b.over === 1)!;
    assert.deepEqual(s.batters.map((b) => b.id), [next.striker, next.nonStriker]);
    const sinceWicket = s.balls.some((b) => b.wicket) ? null : s.balls.reduce((x, b) => x + b.total, 0);
    if (sinceWicket !== null) assert.equal(s.partnership.runs, sinceWicket);
  });
});

/* ------------------------------ user matches ------------------------------ */

/** A v5 (or older) user match played up to the first state accepted by `until` (AI fills the other side). */
function start(engine: number, choice: "bat" | "bowl", until: (s: MatchState) => boolean, id: string): MatchState {
  let st = createMatch({ roster: R, matchId: id, seed: `s-${id}`, overs: 5, difficulty: "NORMAL", home: TEAM_IDS[0], away: TEAM_IDS[1], userTeam: TEAM_IDS[0], engine });
  for (let g = 0; st.pending && g < 50 && !until(st); g++) {
    const p = st.pending;
    const a: MatchAction = p.kind === "TOSS" ? { type: "TOSS", call: "heads" } : p.kind === "DECIDE" ? { type: "DECIDE", choice } : p.kind === "XI" ? { type: "XI", players: suggestXI(R, TEAM_IDS[0]).players } : { type: "SIM_INNINGS" };
    const r = applyAction(st, a);
    assert.ok(r.ok, r.ok ? "" : r.error);
    st = r.state;
  }
  return st;
}

/** Plays user matches with `input` / bowling until `want` matches a pending REVIEW; returns the state holding it. */
function findReview(want: (p: Extract<NonNullable<MatchState["pending"]>, { kind: "REVIEW" }>, st: MatchState) => boolean, label: string, maxMatches = 300): MatchState {
  for (let m = 0; m < maxMatches; m++) {
    const cfg: MatchConfig = { roster: R, matchId: `rv-${label}-${m}`, seed: `rv-${m}`, overs: 5, difficulty: "HARD", home: TEAM_IDS[m % 10], away: TEAM_IDS[(m + 1) % 10], userTeam: TEAM_IDS[m % 10], engine: 5 };
    let st = createMatch(cfg);
    const r = rngFromKey(`rv-in-${label}-${m}`);
    for (let g = 0; st.pending && g < 600; g++) {
      const p = st.pending;
      if (p.kind === "REVIEW") {
        if (want(p, st)) return st;
        st = ok(applyAction(st, { type: "REVIEW", take: false }));
        continue;
      }
      st = ok(applyAction(st, botAction(st, r, m % 2 ? "bat" : "bowl")));
    }
  }
  throw new Error(`no REVIEW found for ${label}`);
}

function botAction(st: MatchState, r: ReturnType<typeof rngFromKey>, choice: "bat" | "bowl"): MatchAction {
  const p = st.pending!;
  const home = st.config.userTeam!;
  switch (p.kind) {
    case "TOSS": return { type: "TOSS", call: "heads" };
    case "DECIDE": return { type: "DECIDE", choice };
    case "XI": return { type: "XI", players: suggestXI(R, home).players };
    case "BOWLER": return { type: "BOWLER", playerId: p.eligible[r.int(p.eligible.length)] };
    case "BAT": return { type: "BAT", input: { shot: r.chance(0.5) ? "defend" : "drive", direction: "straight", timing: Math.round((r.next() - 0.5) * 500), foot: r.chance(0.5) ? "across" : "back" } };
    case "BOWL": return { type: "BOWL", input: { length: r.chance(0.5) ? "full" : "good", line: r.chance(0.5) ? "middle" : "off", pace: "stock", variation: "none", accuracy: 0.95 } };
    default: throw new Error(`unexpected ${p.kind}`);
  }
}

const ok = (r: ReturnType<typeof applyAction>): MatchState => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.ok ? r.state : (null as never);
};

describe("engine v5 DRS for the user's side", () => {
  it("holds the ball for the user (given out) – nothing is applied and the AI never answers", () => {
    const st = findReview((p) => p.side === "batting", "out");
    const p = st.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
    const inn = st.innings[p.innings];
    assert.equal(p.onField, "out");
    assert.ok(p.event.wicket && p.event.wicket.kind === p.decision);
    assert.equal(p.event.review, null);
    assert.equal(p.reviewsLeft, reviewsLeft(st, p.innings, "batting"));
    assert.ok(p.reviewsLeft > 0);
    // Not applied yet: the innings log ends before the provisional event.
    assert.equal(inn.balls.length, p.event.n);
    assert.equal(inn.deliveries, p.event.n);
    assert.ok(st.drs, "hidden truth kept in the full state");
    // BAT / BOWL are refused while the review is pending.
    assert.equal(applyAction(st, { type: "BAT", input: { shot: "defend", direction: "straight", timing: 0 } }).ok, false);
    assert.equal(applyAction(st, { type: "BOWL", input: { length: "good", line: "off", pace: "stock", variation: "none", accuracy: 1 } }).ok, false);
  });

  it("redactState hides the truth (no verdict / tracking / edge before the decision)", () => {
    const st = findReview((p) => p.decision === "lbw", "redact");
    const red = redactState(st);
    assert.ok(!("drs" in red));
    const wire = JSON.stringify(red);
    for (const k of ["verdict", "outWicket", "\"drs\":{"]) assert.ok(!wire.includes(k), `${k} leaked`);
    // The pending review itself carries the on-field decision only (earlier, finished reviews in the log may show tracking).
    const pend = JSON.stringify(red.pending);
    for (const k of ["tracking", "\"edge\"", "verdict", "result"]) assert.ok(!pend.includes(k), `${k} leaked in pending`);
    assert.equal(red.config.seed, "");
    assert.ok(st.drs, "redaction does not mutate the state");
  });

  it("decline: the on-field decision stands (out → wicket; not out → appeal recorded)", () => {
    for (const side of ["batting", "fielding"] as const) {
      const st = findReview((p) => p.side === side, `decline-${side}`);
      const p = st.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
      const res = applyAction(st, { type: "REVIEW", take: false });
      assert.ok(res.ok);
      if (!res.ok) return;
      const e = res.events[0];
      assert.equal(e.n, p.event.n);
      assert.equal(e.review, null);
      if (side === "batting") { assert.equal(e.wicket?.kind, p.decision); assert.equal(e.appeal, null); }
      else { assert.equal(e.wicket, null); assert.equal(e.appeal, p.decision); }
      assert.ok(!("drs" in res.state));
      assert.equal(reviewsLeft(res.state, p.innings, side), p.reviewsLeft);
      assert.ok(res.state.pending?.kind !== "REVIEW" || res.state.pending.event.n !== p.event.n);
    }
  });

  it("take: resolves with the hidden truth, records the review, and only an upheld decision costs a review", () => {
    const seen = new Set<string>();
    for (const [label, want] of [
      ["overturned", (s: MatchState) => s.drs!.verdict !== "umpires_call" && (s.drs!.verdict === "out") !== (s.drs!.onField === "out")],
      ["upheld", (s: MatchState) => s.drs!.verdict !== "umpires_call" && (s.drs!.verdict === "out") === (s.drs!.onField === "out")],
      ["umpires_call", (s: MatchState) => s.drs!.verdict === "umpires_call"],
    ] as const) {
      const st = findReview((_p, s) => want(s), `take-${label}`);
      const p = st.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
      const truth = st.drs!;
      const res = applyAction(st, { type: "REVIEW", take: true });
      assert.ok(res.ok);
      if (!res.ok) return;
      const e = res.events[0];
      const r = e.review as Drs;
      assert.equal(r.kind, "drs");
      assert.equal(r.byUser, true);
      assert.equal(r.by, p.side);
      assert.equal(r.result, label);
      assert.deepEqual(r.tracking, truth.tracking);
      assert.equal(r.edge, truth.edge);
      assert.equal(r.reviewsLeft, p.reviewsLeft - (label === "upheld" ? 1 : 0), "umpire's call / overturned retain the review");
      assert.equal(reviewsLeft(res.state, p.innings, p.side), r.reviewsLeft);
      checkV5Ball(e);
      seen.add(label);
    }
    assert.equal(seen.size, 3);
  });

  it("no reviews left: the decision stands at once (no REVIEW pending) for the rest of the innings", () => {
    // The user always reviews; whenever their side has none left, given-out / turned-down decisions are final at once.
    let exhausted = 0;
    for (let m = 0; m < 160 && exhausted < 2; m++) {
      const cfg: MatchConfig = { roster: R, matchId: `nl-${m}`, seed: `nl-${m}`, overs: 20, difficulty: "LEGEND", home: TEAM_IDS[m % 10], away: TEAM_IDS[(m + 2) % 10], userTeam: TEAM_IDS[m % 10], engine: 5 };
      let st = createMatch(cfg);
      const r = rngFromKey(`nl-in-${m}`);
      for (let g = 0; st.pending && g < 3000; g++) {
        const p = st.pending;
        if (p.kind === "REVIEW") {
          assert.ok(p.reviewsLeft > 0, "REVIEW offered with no reviews left");
          st = ok(applyAction(st, { type: "REVIEW", take: true }));
          continue;
        }
        st = ok(applyAction(st, botAction(st, r, m % 2 ? "bat" : "bowl")));
      }
      checkAllowance(st);
      for (const inn of st.innings) for (const side of ["batting", "fielding"] as const) {
        if (reviewsLeft(st, inn.index, side) > 0) continue;
        exhausted++;
        // After the second lost review: no more reviews by that side.
        let lost = 0;
        for (const b of inn.balls) {
          if (b.review?.kind === "drs" && b.review.by === side) { assert.ok(lost < 2); if (b.review.result === "upheld") lost++; }
        }
      }
    }
    assert.ok(exhausted > 0, "no innings ran out of reviews – widen the search");
  });

  it("SIM_INNINGS / SIM_MATCH answer a pending review with 'accept'", () => {
    for (const type of ["SIM_INNINGS", "SIM_MATCH"] as const) {
      const st = findReview((p) => p.side === "batting", `sim-${type}`);
      const p = st.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
      const res = applyAction(st, { type });
      assert.ok(res.ok);
      if (!res.ok) return;
      const e = res.events.find((x) => x.n === p.event.n && res.state.innings[p.innings].balls.includes(x))!;
      assert.ok(e);
      assert.equal(e.review, null);
      assert.equal(e.wicket?.kind, p.decision);
      assert.ok(!("drs" in res.state));
    }
  });

  it("replays exactly from the action log (REVIEW actions included) and survives JSON round trips", () => {
    let st = createMatch({ roster: R, matchId: "v5-replay", seed: "v5-r", overs: 10, difficulty: "HARD", home: TEAM_IDS[4], away: TEAM_IDS[7], userTeam: TEAM_IDS[4], engine: 5 });
    const r = rngFromKey("v5-replay-inputs");
    let reviews = 0;
    for (let g = 0; st.pending && g < 3000; g++) {
      const p = st.pending;
      let a: MatchAction;
      if (p.kind === "REVIEW") { a = { type: "REVIEW", take: r.chance(0.6) }; reviews++; }
      else if (p.kind === "BAT") {
        const foot = (["stay", "advance", "back", "across"] as Footwork[])[r.int(4)];
        const run = (["none", "normal", "push"] as RunCall[])[r.int(3)];
        const s = autoShot((["defend", "rotate", "attack", "loft"] as const)[r.int(4)], DIRS[r.int(3)], footworkDelivery(p.delivery, foot), isSpinId(st, p.bowler));
        a = { type: "BAT", input: { shot: s.shot, direction: s.direction, timing: Math.round((r.next() - 0.5) * 300), foot, run } };
      } else a = botAction(st, r, "bat");
      const res = applyAction(JSON.parse(JSON.stringify(st)) as MatchState, a);
      st = ok(res);
      if (res.ok) for (const e of res.events) checkV5Ball(e);
    }
    assert.equal(st.phase, "DONE");
    assert.ok(reviews >= 0);
    const again = replayMatch({ ...st.config, engine: st.v }, st.actions);
    assert.deepEqual(again, st);
    checkAllowance(st);
  });
});

describe("engine v5 footwork and running calls", () => {
  /** User-batting balls of `n` matches with a fixed footwork / running call (auto shot, σ ≈ 100 ms). */
  function userBalls(foot: Footwork, run: RunCall, n: number, tag: string): BallEvent[] {
    const out: BallEvent[] = [];
    for (let m = 0; m < n; m++) {
      let st = createMatch({ roster: R, matchId: `fw-${tag}-${m}`, seed: `fw-${m}`, overs: 20, difficulty: "NORMAL", home: TEAM_IDS[m % 10], away: TEAM_IDS[(m + 5) % 10], userTeam: TEAM_IDS[m % 10], engine: 5 });
      const r = rngFromKey(`fw-in-${tag}-${m}`);
      for (let g = 0; st.pending && g < 3000; g++) {
        const p = st.pending;
        let a: MatchAction;
        if (p.kind === "BAT") {
          const s = autoShot((["rotate", "attack", "attack", "loft"] as const)[r.int(4)], DIRS[r.int(3)], footworkDelivery(p.delivery, foot), isSpinId(st, p.bowler));
          const input: BatInput = { shot: s.shot, direction: s.direction, timing: Math.round((r.next() + r.next() + r.next() - 1.5) * 200), foot, run };
          a = { type: "BAT", input };
        } else if (p.kind === "REVIEW") a = { type: "REVIEW", take: false };
        else if (p.kind === "BOWLER" || p.kind === "BOWL") a = { type: "SIM_INNINGS" };
        else a = botAction(st, r, "bat");
        st = ok(applyAction(st, a));
      }
      for (const inn of st.innings) for (const b of inn.balls) if (b.mode === "USER_BAT") { out.push(b); assert.equal(b.foot, foot); assert.equal(b.run, run); }
    }
    return out;
  }
  const stat = (bs: BallEvent[]) => {
    const legal = bs.filter((b) => b.extras?.kind !== "wd");
    const runs = legal.reduce((s, b) => s + b.runs, 0);
    const w = legal.filter((b) => b.wicket);
    return { n: legal.length, rpb: runs / legal.length, out: w.length / legal.length, kinds: w.map((b) => b.wicket!.kind), legal };
  };
  const normal = stat(userBalls("stay", "normal", 12, "n"));

  it("'no run' never runs: no 1s / 2s / 3s off the bat, no byes short of the rope, no run outs", () => {
    const s = stat(userBalls("stay", "none", 10, "none"));
    for (const b of s.legal) {
      assert.ok(![1, 2, 3].includes(b.runs), `${b.label}: ${b.runs} runs with no run called`);
      assert.ok(!(b.extras && (b.extras.kind === "b" || b.extras.kind === "lb") && b.extras.runs < 4));
      assert.notEqual(b.wicket?.kind, "run_out");
    }
    assert.ok(s.rpb < normal.rpb * 0.8, `no-run ${s.rpb.toFixed(2)} vs normal ${normal.rpb.toFixed(2)}`);
  });

  it("'push' turns singles into twos with real run-out risk (third umpire attached when close)", () => {
    const s = stat(userBalls("stay", "push", 12, "push"));
    const twos = (x: typeof s) => x.legal.filter((b) => b.runs === 2 || b.runs === 3).length / x.n;
    assert.ok(twos(s) > twos(normal) * 1.5, `2s+3s ${twos(s).toFixed(3)} vs ${twos(normal).toFixed(3)}`);
    const ro = (x: typeof s) => x.kinds.filter((k) => k === "run_out").length / x.n;
    assert.ok(ro(s) > ro(normal), `run outs ${ro(s)} vs ${ro(normal)}`);
    const pushedRO = s.legal.filter((b) => b.wicket?.kind === "run_out");
    assert.ok(pushedRO.some((b) => b.review?.kind === "third_umpire"));
    assert.ok(s.legal.some((b) => /extra run|turning one into two|Pushed for the extra/.test(b.commentary)));
  });

  it("down the track: fuller for the shot, stumped risk against spin", () => {
    assert.deepEqual(footworkDelivery({ length: "short", line: "off" }, "advance"), { length: "good", line: "off" });
    assert.deepEqual(footworkDelivery({ length: "good", line: "off" }, "advance"), { length: "full", line: "off" });
    assert.ok(shotFitV5("drive", "off", { length: "good", line: "off" }, true, "advance").fit > shotFit("drive", "off", { length: "good", line: "off" }, true).fit);
    const s = stat(userBalls("advance", "normal", 12, "adv"));
    const stumped = (x: typeof s) => x.kinds.filter((k) => k === "stumped").length / Math.max(1, x.kinds.length);
    assert.ok(stumped(s) > stumped(normal) + 0.05, `stumped share ${stumped(s).toFixed(2)} vs ${stumped(normal).toFixed(2)}`);
  });

  it("back in the crease: shorter for the shot; across: the off line plays as middle, more LBW", () => {
    assert.deepEqual(footworkDelivery({ length: "full", line: "middle" }, "back"), { length: "good", line: "middle" });
    assert.deepEqual(footworkDelivery({ length: "good", line: "middle" }, "back"), { length: "short", line: "middle" });
    assert.deepEqual(footworkDelivery({ length: "good", line: "off" }, "across"), { length: "good", line: "middle" });
    assert.deepEqual(footworkDelivery({ length: "good", line: "wide-off" }, "across"), { length: "good", line: "wide-off" });
    assert.ok(shotFitV5("pull", "leg", { length: "good", line: "middle" }, false, "back").fit > shotFit("pull", "leg", { length: "good", line: "middle" }, false).fit);
    const s = stat(userBalls("across", "normal", 12, "across"));
    const lbw = (x: typeof s) => x.kinds.filter((k) => k === "lbw").length / Math.max(1, x.kinds.length);
    assert.ok(lbw(s) > lbw(normal), `lbw share ${lbw(s).toFixed(2)} vs ${lbw(normal).toFixed(2)}`);
  });
});

describe("engine v5 stump-line dismissals", () => {
  it("dismissal kind follows the line", () => {
    const count = (line: "middle" | "off" | "leg" | "wide-off", length: "full" | "yorker" | "good") => {
      const c: Record<string, number> = {};
      for (let i = 0; i < 4000; i++) { const k = dismissalKindV5("miss", { line, length }, false, rngFromKey(`dk-${line}-${length}-${i}`)); c[k] = (c[k] ?? 0) + 1; }
      return c;
    };
    const mid = count("middle", "full");
    assert.ok(Math.abs(mid.bowled / 4000 - 0.54) < 0.04 && Math.abs(mid.lbw / 4000 - 0.44) < 0.04, JSON.stringify(mid));
    const wide = count("wide-off", "full");
    assert.ok(!wide.bowled && !wide.lbw, JSON.stringify(wide));
    const leg = count("leg", "good");
    assert.ok(leg.lbw / 4000 > 0.6 && (leg.bowled ?? 0) / 4000 < 0.15, JSON.stringify(leg));
  });
});
