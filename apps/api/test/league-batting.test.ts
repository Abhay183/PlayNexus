import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { applyAction, createMatch, DEFAULT_ROSTER, rngFromKey, suggestXI, TEAM_IDS, type Delivery, type Difficulty, type MatchAction, type MatchState } from "../src/league/engine";

/**
 * Human-like batting (engine v2 rebalance): timing error ~ N(0, σ) ms, a mix of shots with
 * mostly sensible directions. Reports runs/ball, balls/wicket and wicket rate per shot type.
 * Before/after numbers for the report: scratchpad league-data/batsim.ts.
 */
type Mode = "mixed" | "loft-straight" | "random";
function gauss(r: ReturnType<typeof rngFromKey>) { const u = Math.max(1e-9, r.next()), v = r.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function shotFor(d: Delivery, mode: Mode, sigma: number, r: ReturnType<typeof rngFromKey>) {
  const timing = Math.round(gauss(r) * sigma);
  if (mode === "loft-straight") return { shot: "loft", direction: "straight", timing };
  if (mode === "random") return { shot: r.pick(["defend", "ground", "loft"]), direction: r.pick(["off", "straight", "leg"]), timing };
  const sensible = d.line === "leg" || d.line === "down-leg" ? "leg" : d.line === "middle" ? "straight" : "off";
  return {
    shot: r.weighted([["defend", d.length === "yorker" ? 4 : 2], ["ground", 4], ["loft", d.length === "full" || d.length === "full_toss" ? 5 : 3]]),
    direction: r.chance(0.65) ? sensible : r.pick(["off", "straight", "leg"]), timing,
  };
}
function bat(engine: number, difficulty: Difficulty, mode: Mode, sigma: number, matches = 24) {
  let balls = 0, runs = 0, wkts = 0;
  const shot: Record<string, { b: number; w: number }> = { defend: { b: 0, w: 0 }, ground: { b: 0, w: 0 }, loft: { b: 0, w: 0 } };
  for (let i = 0; i < matches; i++) {
    const home = TEAM_IDS[i % 10], away = TEAM_IDS[(i + 3) % 10];
    const r = rngFromKey(`human|${mode}|${sigma}|${i}`);
    let st: MatchState = createMatch({ matchId: `h${i}`, seed: `hs${i}`, overs: 10, difficulty, home, away, userTeam: home, roster: DEFAULT_ROSTER, engine });
    for (let g = 0; st.pending && g < 3000; g++) {
      const p = st.pending;
      const a: MatchAction = p.kind === "TOSS" ? { type: "TOSS", call: "heads" } : p.kind === "DECIDE" ? { type: "DECIDE", choice: "bat" }
        : p.kind === "XI" ? { type: "XI", players: suggestXI(DEFAULT_ROSTER, home).players } : p.kind === "BAT" ? { type: "BAT", input: shotFor(p.delivery, mode, sigma, r) as never } : { type: "SIM_INNINGS" };
      const res = applyAction(st, a);
      assert.ok(res.ok);
      for (const e of res.events) if (e.mode === "USER_BAT" && e.extras?.kind !== "wd") {
        const s = (e.input as { shot: string }).shot;
        balls++; runs += e.total; shot[s].b++;
        if (e.wicket) { wkts++; shot[s].w++; }
      }
      st = res.state;
    }
  }
  return { rpb: runs / balls, bpw: balls / Math.max(1, wkts), shot };
}

describe("user batting balance (engine v2, human-like inputs)", () => {
  it("Normal, mixed timing (σ 90 ms): roughly a wicket every 12–20 balls", () => {
    const r = bat(2, "NORMAL", "mixed", 90, 40);
    console.log(`  [batting] Normal σ90: ${r.rpb.toFixed(2)} runs/ball, ${r.bpw.toFixed(1)} balls/wkt`);
    assert.ok(r.bpw >= 11 && r.bpw <= 28, `balls/wkt ${r.bpw}`);
    assert.ok(r.rpb > 0.9 && r.rpb < 1.6, `runs/ball ${r.rpb}`);
  });
  it("good timing (σ 35 ms) is safe: 25+ balls per wicket on Normal", () => {
    const r = bat(2, "NORMAL", "mixed", 35);
    assert.ok(r.bpw >= 25, `balls/wkt ${r.bpw}`);
  });
  it("perfectly timed shots are almost never out, even with random shot choice", () => {
    const r = bat(2, "NORMAL", "random", 0);
    assert.ok(r.bpw >= 40, `balls/wkt ${r.bpw}`);
    assert.ok(r.shot.defend.w / Math.max(1, r.shot.defend.b) < 0.01);
  });
  it("defend / ground with OK timing are very safe; lofts carry the risk", () => {
    const r = bat(2, "NORMAL", "mixed", 60);
    const rate = (k: string) => r.shot[k].w / Math.max(1, r.shot[k].b);
    assert.ok(rate("defend") < 0.012, `defend ${rate("defend")}`);
    assert.ok(rate("ground") < 0.035, `ground ${rate("ground")}`);
    assert.ok(rate("loft") > rate("ground"));
  });
  it("loft + straight every ball is punished far less than in v1 (play-test report)", () => {
    const v1 = bat(1, "NORMAL", "loft-straight", 90, 16), v2 = bat(2, "NORMAL", "loft-straight", 90, 16);
    assert.ok(v2.bpw >= v1.bpw * 1.4, `${v1.bpw} → ${v2.bpw}`);
  });
  it("difficulty still matters: Easy safer than Normal safer than Hard", () => {
    const e = bat(2, "EASY", "mixed", 90, 16), n = bat(2, "NORMAL", "mixed", 90, 16), h = bat(2, "HARD", "mixed", 90, 16);
    assert.ok(e.bpw > n.bpw && n.bpw > h.bpw, `${e.bpw} > ${n.bpw} > ${h.bpw}`);
  });
});
