/**
 * Real engine-generated sample balls for the dev preview and tests: simulates AI-vs-AI matches with
 * fixed seeds (deterministic) and picks one BallEvent of every kind the scene must choreograph.
 */
import type { BallEvent, Roster } from "../../../../league/engine/types";
import { DEFAULT_ROSTER } from "../../../../league/engine/data";
import { simulateMatch } from "../../../../league/engine/match";
import { ENGINE_VERSION } from "../../../../league/engine/rules";
import { buildTimeline } from "./choreographer";
import { sceneContextFor } from "./context";
import type { MatchContext } from "./types";

export interface SampleBall { key: string; label: string; event: BallEvent; ctx: MatchContext; next: MatchContext | null; seed: string }

export const SAMPLE_KEYS: { key: string; label: string }[] = [
  { key: "dot-defend", label: "Dot (defended)" }, { key: "dot-beaten", label: "Dot (beaten)" }, { key: "runs-1", label: "1 run" }, { key: "runs-2", label: "2 runs" },
  { key: "runs-3", label: "3 runs" }, { key: "four", label: "Four" }, { key: "six", label: "Six" }, { key: "wide", label: "Wide" }, { key: "noball", label: "No-ball" },
  { key: "byes", label: "Byes" }, { key: "leg-byes", label: "Leg-byes" }, { key: "bowled", label: "Bowled" }, { key: "caught-deep", label: "Caught (deep)" },
  { key: "caught-dive", label: "Caught (diving)" }, { key: "caught", label: "Caught (infield)" }, { key: "caught-keeper", label: "Caught behind" },
  { key: "caught-bowler", label: "Caught & bowled" }, { key: "four-chase", label: "Four (chased, eases up)" }, { key: "four-watch", label: "Four (no chance, watches)" }, { key: "lbw", label: "LBW" }, { key: "stumped", label: "Stumped" }, { key: "run-out", label: "Run out" }, { key: "hit-wicket", label: "Hit wicket" },
];

/** Engine v4 fielding plays (real engine events carrying `BallEvent.fielding`) – one sample of each. */
export const FIELDING_KEYS: { key: string; label: string }[] = [
  { key: "fp-beaten", label: "Four – beaten dive" }, { key: "fp-boundary_save", label: "Boundary save" }, { key: "fp-diving_stop", label: "Diving stop" },
  { key: "fp-misfield", label: "Misfield" }, { key: "fp-dropped", label: "Dropped catch" }, { key: "fp-run_out_chance-hit", label: "Run out (engine)" },
  { key: "fp-run_out_chance-miss", label: "Run-out chance missed" }, { key: "fp-catch-running", label: "Running catch" }, { key: "fp-catch-boundary", label: "Boundary catch" },
  { key: "fp-catch-diving", label: "Diving catch" }, { key: "fp-catch-regulation", label: "Regulation catch" }, { key: "fp-catch-keeper", label: "Keeper catch" },
];

/** Sample key of an event's fielding play (null when it has none). */
export function fieldingKey(ev: BallEvent): string | null {
  const f = ev.fielding;
  if (!f) return null;
  if (f.kind === "catch") return `fp-catch-${f.style}`;
  if (f.kind === "run_out_chance") return `fp-run_out_chance-${f.hit ? "hit" : "miss"}`;
  return `fp-${f.kind}`;
}

export function findSamples(maxMatches = 60, roster: Roster = DEFAULT_ROSTER, withFielding = false): SampleBall[] {
  const found = new Map<string, SampleBall>();
  const teams = roster.teams.map((t) => t.id);
  const keys = withFielding ? [...SAMPLE_KEYS, ...FIELDING_KEYS] : SAMPLE_KEYS;
  for (let i = 0; i < maxMatches && found.size < keys.length; i++) {
    const seed = `pn-scene-${i}`;
    const st = simulateMatch({ matchId: `scene-dev-${i}`, seed, overs: 20, difficulty: "NORMAL", home: teams[i % teams.length], away: teams[(i + 3) % teams.length], roster, engine: ENGINE_VERSION });
    for (const inn of st.innings) {
      for (let k = 0; k < inn.balls.length; k++) {
        const ev = inn.balls[k];
        const ctx = sceneContextFor(st, inn, ev);
        if (!ctx) continue;
        let key: string;
        let pk: string | null = null;
        if (ev.extras?.kind === "nb") key = "noball";
        else if (ev.extras?.kind === "wd") key = "wide";
        else {
          const tl = buildTimeline({ delivery: ev.delivery, ctx, event: ev });
          key = tl.kind;
          if (key === "four") pk = tl.play === "chase-ease" ? "four-chase" : tl.play === "watch-four" ? "four-watch" : null;
        }
        const fk = withFielding ? fieldingKey(ev) : null;
        for (const kk of [key, fk, pk]) {
          if (!kk || found.has(kk) || !keys.some((s) => s.key === kk)) continue;
          const nx = inn.balls[k + 1];
          const next = nx ? sceneContextFor(st, inn, nx) : null;
          found.set(kk, { key: kk, label: keys.find((s) => s.key === kk)!.label, event: ev, ctx, next, seed });
        }
      }
    }
  }
  return keys.map((s) => found.get(s.key)).filter((x): x is SampleBall => !!x);
}
