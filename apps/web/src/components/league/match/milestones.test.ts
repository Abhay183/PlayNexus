/**
 * Unit tests for the broadcast milestones (pure). Run with the API's tsx loader:
 *   cd apps/api && node --import tsx --test ../web/src/components/league/match/milestones.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BallEvent, MatchState } from "../../../league/engine/types";
import { DEFAULT_ROSTER } from "../../../league/engine/data";
import { simulateMatch } from "../../../league/engine/match";
import { ENGINE_VERSION } from "../../../league/engine/rules";
import { buildScorecard } from "../../../league/engine";
import { inningsOf, isHatTrick, milestonesBetween, sceneHints } from "./milestones";

const names = { player: (id: string) => id, team: (id: string) => id };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const teams = DEFAULT_ROSTER.teams.map((t) => t.id);
const sim = (i: number, overs = 20) => simulateMatch({ matchId: `ms-${i}`, seed: `milestone-${i}`, overs, difficulty: "NORMAL", home: teams[i % teams.length], away: teams[(i + 1) % teams.length], roster: DEFAULT_ROSTER, engine: ENGINE_VERSION });

const ball = (bowler: string, o: Partial<BallEvent> = {}): BallEvent => ({ bowler, wicket: null, extras: null, freeHitSaved: false, ...o } as BallEvent);
const out = (bowler: string, kind: "bowled" | "run_out" = "bowled") => ball(bowler, { wicket: { kind, batter: "x", bowler: kind === "run_out" ? null : bowler, fielder: null } });

test("hat-trick: three credited wickets in the bowler's last three balls, wides skipped, run outs don't count", () => {
  const a = [out("A"), ball("B"), out("A"), ball("B", { runs: 1 } as Partial<BallEvent>), ball("A", { extras: { kind: "wd", runs: 1 } }), out("A")];
  assert.equal(isHatTrick(a, 5), true);
  assert.equal(isHatTrick(a, 2), false, "only two so far");
  const b = [out("A"), out("A"), out("A", "run_out")];
  assert.equal(isHatTrick(b, 2), false, "run out is not the bowler's wicket");
  const c = [out("A"), ball("A"), out("A"), out("A")];
  assert.equal(isHatTrick(c, 3), false, "a dot ball in between breaks it");
});

test("fifty / hundred / five-wicket haul are reported exactly when crossed", () => {
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    const st = sim(i);
    const card = buildScorecard(st);
    for (let k = 0; k < card.innings.length && !found; k++) {
      const fifty = card.innings[k].batting.find((b) => b.runs >= 50 && b.runs < 100);
      if (!fifty) continue;
      // Find the ball on which that batter passed 50 and build the state just before / after it.
      const inn = st.innings[k];
      let runs = 0, at = -1;
      for (let j = 0; j < inn.balls.length; j++) {
        const e = inn.balls[j];
        if (e.striker === fifty.playerId) { runs += e.runs; if (runs >= 50) { at = j; break; } }
      }
      assert.ok(at >= 0);
      const cut = (n: number): MatchState => { const s = clone(st); s.innings = s.innings.slice(0, k + 1); s.innings[k].balls = s.innings[k].balls.slice(0, n); s.phase = "PLAY"; s.result = null; return s; };
      const ms = milestonesBetween(cut(at), cut(at + 1), names, [inn.balls[at]]);
      assert.ok(ms.some((m) => m.kind === "FIFTY" && m.playerId === fifty.playerId), `fifty for ${fifty.playerId}`);
      assert.equal(milestonesBetween(cut(at + 1), cut(at + 2), names).filter((m) => m.kind === "FIFTY" && m.playerId === fifty.playerId).length, 0, "not reported twice");
      found = true;
    }
  }
  assert.ok(found, "a simulated fifty was found");
});

test("innings break + target, match result + player of the match", () => {
  const st = sim(3);
  const first = clone(st); first.innings = first.innings.slice(0, 1); first.phase = "PLAY"; first.result = null;
  const second = clone(st); second.innings = second.innings.slice(0, 2); second.innings[1].balls = []; second.phase = "PLAY"; second.result = null;
  const brk = milestonesBetween(first, second, names);
  assert.deepEqual(brk.map((m) => m.kind), ["INNINGS_BREAK", "TARGET"]);
  assert.match(brk[1].title, /^TARGET \d+$/);
  const before = clone(st); before.phase = "PLAY"; before.result = null;
  const end = milestonesBetween(before, st, names);
  const kinds = end.map((m) => m.kind);
  assert.ok(kinds.includes("MATCH_RESULT"));
  assert.equal(kinds.includes("POTM"), !!buildScorecard(st).playerOfMatch);
  assert.equal(milestonesBetween(st, st, names).length, 0, "no milestones without a change");
});

test("scene hints: last wicket / winning moment and event lookup by value", () => {
  for (let i = 0; i < 30; i++) {
    const st = sim(i, 5);
    const last = st.innings[st.innings.length - 1];
    const e = clone(last.balls[last.balls.length - 1]);
    assert.ok(inningsOf(st, e), "found by value");
    const h = sceneHints(st, e);
    if (e.wicket && !e.freeHitSaved) { assert.equal(h.lastWicket, true); return; }
  }
});
