/** Field presets beyond v3's five, and user-set custom fields (engine field.ts / match.ts). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyAction, ballFielders, createMatch, customEffect, DEFAULT_ROSTER, effectiveOut, fieldEffect, fieldPositions, FIELD_PRESETS, isBehindSquareLeg, isDeepSpot,
  maxOutfielders, parseAction, PRESET_OUT, SPOT_XY, suggestXI, validateCustomField, type MatchAction, type MatchState,
} from "../src/league/engine";

const R = DEFAULT_ROSTER;
const CUSTOM = ["Slip", "Gully", "Point", "Cover", "Mid-off", "Mid-on", "Long-on", "Deep midwicket", "Fine leg"];

function step(st: MatchState, a: MatchAction): MatchState {
  const r = applyAction(st, a);
  assert.ok(r.ok, `${a.type} failed: ${r.ok ? "" : r.error}`);
  return r.state;
}

/** A v5 match with the user's side about to pick a bowler (so the field can be set). */
function bowlingStart(): MatchState {
  for (let i = 0; i < 40; i++) {
    let st = createMatch({ roster: R, matchId: `cf-${i}`, seed: `cf${i}`, overs: 5, difficulty: "NORMAL", home: "comets", away: "pearls", userTeam: "comets" });
    st = step(st, { type: "TOSS", call: "heads" });
    if (st.pending?.kind === "DECIDE") st = step(st, { type: "DECIDE", choice: "bowl" });
    st = step(st, { type: "XI", players: suggestXI(R, "comets").players });
    if (st.pending?.kind === "BOWLER") return st;
  }
  throw new Error("no bowling start found");
}

describe("field presets", () => {
  it("every preset: nine distinct spots, deep count follows the clamp, and its own spots pass the custom rules", () => {
    for (const p of FIELD_PRESETS) for (const max of [2, 4, 5]) {
      const spots = fieldPositions(p, max);
      assert.equal(spots.length, 9);
      assert.equal(new Set(spots.map((s) => s.name)).size, 9, `${p} duplicates`);
      assert.equal(spots.filter((s) => s.deep).length, Math.min(PRESET_OUT[p], max), p);
      assert.ok(validateCustomField(fieldPositions(p, 5).map((s) => s.name)).ok, `${p} breaks the custom rules`);
    }
  });

  it("custom effect of a preset's own spots stays close to the preset's documented effect", () => {
    for (const p of FIELD_PRESETS) {
      const names = fieldPositions(p, 5).map((s) => s.name);
      for (const spin of [false, true]) {
        const a = fieldEffect(p, PRESET_OUT[p], spin), b = customEffect(names, PRESET_OUT[p], spin);
        assert.equal(a.four, b.four);
        assert.ok(Math.abs(a.single - b.single) <= 0.08 && Math.abs(a.out - b.out) <= 0.05 && Math.abs(a.edgeCatch - b.edgeCatch) <= 0.11, `${p} ${spin}`);
      }
    }
  });
});

describe("custom fields", () => {
  it("validation: nine different known spots, two behind square on the leg side, five out", () => {
    assert.ok(validateCustomField(CUSTOM).ok);
    assert.equal(validateCustomField(CUSTOM.slice(0, 8)).ok, false);
    assert.equal(validateCustomField([...CUSTOM.slice(0, 8), "Slip"]).ok, false, "duplicate");
    assert.equal(validateCustomField([...CUSTOM.slice(0, 8), "Silly mid-on"]).ok, false, "unknown");
    assert.equal(validateCustomField("Slip").ok, false);
    const legTrap = ["Leg slip", "Short fine leg", "Fine leg", "Point", "Cover", "Mid-off", "Mid-on", "Midwicket", "Square leg"];
    assert.equal(legTrap.filter(isBehindSquareLeg).length, 3);
    assert.equal(validateCustomField(legTrap).ok, false, "three behind square leg");
    const sixOut = ["Slip", "Point", "Mid-off", "Long-on", "Long-off", "Deep point", "Deep cover", "Fine leg", "Third man"];
    assert.equal(sixOut.filter(isDeepSpot).length, 6);
    assert.equal(validateCustomField(sixOut).ok, false, "six out");
    for (const n of Object.keys(SPOT_XY)) assert.ok(Math.hypot(...SPOT_XY[n]) <= 1.01, n);
  });

  it("restriction: deep fielders past the limit come up inside the circle on the same line", () => {
    const spots = fieldPositions("custom", 2, false, CUSTOM);
    assert.equal(spots.filter((s) => s.deep).length, 2);
    const up = spots[8];
    assert.equal(up.deep, false);
    assert.equal(up.name, "Short fine leg");
    assert.ok(Math.hypot(up.x, up.y) < 0.6);
    const [fx, fy] = SPOT_XY["Fine leg"];
    assert.ok(Math.abs(Math.atan2(up.x, up.y) - Math.atan2(fx, fy)) < 1e-9, "same line");
    assert.equal(fieldPositions("custom", 2, true, CUSTOM)[0].x, -SPOT_XY.Slip[0], "mirrored for a left-hander");
    assert.equal(effectiveOut("custom", 0, 20, false, CUSTOM), 2);
    assert.equal(effectiveOut("custom", 10, 20, false, CUSTOM), 3);
    assert.deepEqual(fieldPositions("custom", 4).map((s) => s.name), fieldPositions("balanced", 4).map((s) => s.name), "no spots → balanced");
  });

  it("FIELD custom: parsed, applied, logged, carried on the ball events, and the fielders stand there", () => {
    assert.deepEqual(parseAction({ type: "FIELD", preset: "custom", spots: CUSTOM }), { type: "FIELD", preset: "custom", spots: CUSTOM });
    assert.equal(parseAction({ type: "FIELD", preset: "custom" }), null);
    assert.equal(parseAction({ type: "FIELD", preset: "custom", spots: [...CUSTOM.slice(0, 8), "Slip"] }), null);
    assert.deepEqual(parseAction({ type: "FIELD", preset: "off_side" }), { type: "FIELD", preset: "off_side" });

    let st = bowlingStart();
    const bad = applyAction(st, { type: "FIELD", preset: "custom", spots: CUSTOM.slice(0, 8) });
    assert.equal(bad.ok, false);
    st = step(st, { type: "FIELD", preset: "custom", spots: CUSTOM });
    let inn = st.innings[st.innings.length - 1];
    assert.equal(inn.field, "custom");
    assert.deepEqual(inn.fieldSpots, CUSTOM);
    const log = inn.fieldLog![inn.fieldLog!.length - 1];
    assert.equal(log.preset, "custom");
    assert.deepEqual(log.spots, CUSTOM);
    assert.equal(log.out, Math.min(3, maxOutfielders(0, inn.maxOvers)));
    const n = inn.fieldLog!.length;
    st = step(st, { type: "FIELD", preset: "custom", spots: [...CUSTOM] });
    assert.equal(st.innings[st.innings.length - 1].fieldLog!.length, n, "same field again is a no-op");

    st = step(st, { type: "BOWLER", playerId: (st.pending as { eligible: string[] }).eligible[0] });
    const r = applyAction(st, { type: "BOWL", input: { length: "good", line: "off", pace: "stock", variation: "none", accuracy: 0.8 } });
    assert.ok(r.ok);
    const ev = r.events.find((e) => e.mode === "USER_BOWL")!;
    assert.equal(ev.field, "custom");
    assert.deepEqual(ev.fieldSpots, CUSTOM);
    inn = r.state.innings[r.state.innings.length - 1];
    const placed = ballFielders(r.state, inn.index, ev);
    const want = fieldPositions("custom", effectiveOut("custom", ev.over, inn.maxOvers, false, CUSTOM), false, CUSTOM).map((s) => s.name).sort();
    assert.deepEqual(placed.map((p) => p.spot.name).sort(), want);

    assert.ok(r.state.pending?.kind === "BOWL" || r.state.pending?.kind === "BOWLER", "still bowling after one ball");
    st = step(r.state, { type: "FIELD", preset: "leg_side" });
    inn = st.innings[st.innings.length - 1];
    assert.equal(inn.field, "leg_side");
    assert.equal(inn.fieldSpots, undefined, "a preset clears the custom spots");
  });

  it("replays deterministically with custom fields", () => {
    const run = () => {
      let st = bowlingStart();
      st = step(st, { type: "FIELD", preset: "custom", spots: CUSTOM });
      for (let g = 0; st.pending && g < 400; g++) {
        const p = st.pending;
        if (p.kind === "BOWLER") { st = step(st, { type: "BOWLER", playerId: p.eligible[0] }); continue; }
        if (p.kind === "BOWL") { st = step(st, { type: "BOWL", input: { length: "full", line: "off", pace: "stock", variation: "none", accuracy: 0.8 } }); continue; }
        st = step(st, { type: "SIM_MATCH" });
      }
      return st;
    };
    assert.deepEqual(run(), run());
  });
});
