/**
 * Fielding plays for the broadcast scene (pure – no DOM / three.js).
 *
 * Engine v4 may attach `BallEvent.fielding` (what the fielders did on the ball). Older events (v1–v3, most live
 * seasons) have none, so the choreographer derives an equivalent *visual* play from what the event does carry
 * (boundary, runs, wicket, region), seeded by the event so a replay is identical. A play never changes the
 * result: runs, out / not out and the fielder named in the wicket always come from the event.
 *
 * Also holds the running / diving model the choreographer uses to time every effort physically:
 * a standing-start sprint (constant acceleration up to a top speed) and fixed dive geometry, so a "beaten" dive
 * reaches full stretch exactly as the ball passes, a hand-width short of it, and a "save" gets there in time.
 */
import type { BallEvent, FieldingPlay } from "../../../../league/engine/types";
import { clamp, type V2, type V3 } from "./math";

/* ------------------------------------------------------------------ engine contract (v4) */

/** Engine v4 `BallEvent.fielding` (see FIELDING_CONTRACT.md). Absent on v1–v3 events, null = nothing notable. */
export type { FieldingPlay };
export type FieldingKind = FieldingPlay["kind"];
export type CatchStyle = Extract<FieldingPlay, { kind: "catch" }>["style"];

const KINDS = new Set<FieldingKind>(["catch", "dropped", "boundary_save", "diving_stop", "misfield", "run_out_chance", "beaten"]);
const STYLES = new Set<CatchStyle>(["regulation", "diving", "running", "boundary", "keeper", "caught_and_bowled"]);
const CHANCES = new Set(["hard", "regulation", "sitter"]);

/** Structural check of an unknown value against the contract (defensive: events come from storage / the wire). */
export function isFieldingPlay(x: unknown): x is FieldingPlay {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (typeof o.kind !== "string" || !KINDS.has(o.kind as FieldingKind) || typeof o.fielder !== "string") return false;
  switch (o.kind as FieldingKind) {
    case "catch": return STYLES.has(o.style as CatchStyle);
    case "dropped": return CHANCES.has(o.chance as string);
    case "boundary_save": case "diving_stop": return typeof o.saved === "number" && Number.isFinite(o.saved);
    case "misfield": return typeof o.extra === "number" && Number.isFinite(o.extra);
    case "run_out_chance": return typeof o.direct === "boolean" && typeof o.hit === "boolean";
    case "beaten": return true;
  }
}

/**
 * The engine's fielding play for this event, reconciled with the event's result (the result always wins):
 * a play that contradicts it is dropped (the scene then derives one), a run-out chance is forced to match the
 * wicket, and a catch is always credited to the fielder named in the wicket.
 */
/** v4 event (has the field, possibly null) – derived plays then only add routine, non-notable effort. */
export const isV4Fielding = (ev: BallEvent) => ev.fielding !== undefined;

export function eventFielding(ev: BallEvent): FieldingPlay | null {
  const raw: unknown = ev.fielding;
  if (!isFieldingPlay(raw)) return null;
  const wk = ev.wicket;
  const ex = ev.extras?.kind ?? null;
  if (ex === "wd" || ex === "b" || ex === "lb") return null; // extras keep their own choreography
  switch (raw.kind) {
    case "catch":
      if (wk?.kind !== "caught") return null;
      return { ...raw, fielder: wk.fielder ?? raw.fielder };
    case "dropped":
      return wk ? null : raw;
    case "boundary_save":
      return ev.boundary || wk ? null : raw;
    case "diving_stop":
      return ev.boundary || wk ? null : raw;
    case "misfield":
      return wk?.kind === "caught" || ev.boundary === 6 ? null : raw;
    case "run_out_chance": {
      const out = wk?.kind === "run_out";
      if (wk && !out) return null;
      return { ...raw, hit: out, fielder: out && wk.fielder ? wk.fielder : raw.fielder };
    }
    case "beaten":
      return wk ? null : raw;
  }
}

/** Dev / test helper: the same event carrying a v4 fielding play (never used for real results). */
export function withFielding(ev: BallEvent, play: FieldingPlay | null, patch: Partial<BallEvent> = {}): BallEvent {
  return { ...ev, ...patch, fielding: play };
}

/* ------------------------------------------------------------------ running model */

/** Fielder sprint: constant acceleration from a standing start up to top speed (m/s², m/s). Reaction in ms. */
export const SPRINT = { accel: 7.2, vmax: 8.3, react: 190 } as const;

/** Time (ms) to cover `d` metres from a standing start. */
export function sprintMs(d: number, accel: number = SPRINT.accel, vmax: number = SPRINT.vmax): number {
  if (d <= 0) return 0;
  const ta = vmax / accel, da = 0.5 * accel * ta * ta;
  return 1000 * (d <= da ? Math.sqrt((2 * d) / accel) : ta + (d - da) / vmax);
}

/** Distance (m) covered after `ms` of sprinting from a standing start. */
export function sprintDist(ms: number, accel: number = SPRINT.accel, vmax: number = SPRINT.vmax): number {
  const t = Math.max(0, ms) / 1000;
  const ta = vmax / accel;
  return t <= ta ? 0.5 * accel * t * t : 0.5 * accel * ta * ta + vmax * (t - ta);
}

/** Fraction of a sprint of `d` metres spent accelerating (the "run" ease parameter). */
export function sprintAccelFrac(d: number): number {
  const T = sprintMs(d);
  return T <= 0 ? 1 : clamp((SPRINT.vmax / SPRINT.accel) * 1000 / T, 0, 1);
}

/** Distance fraction of a "run" move at time fraction u (accelerating for fraction p, then constant speed). */
export function runEase(u: number, p: number): number {
  const k = clamp(u, 0, 1), q = clamp(p, 0, 1);
  if (q <= 1e-6) return k;
  const total = 1 - q / 2;
  return k < q ? (0.5 * k * k) / q / total : (k - q / 2) / total;
}

/* ------------------------------------------------------------------ dive geometry */

/**
 * Forward full-length dive ("diveFwd" clip, root lunge with the "dec" ease): the hands reach full stretch `mark`
 * ms after take-off, when the root has travelled `travelAtMark` m; the hands are then `reach` m ahead of the root.
 */
export const DIVE_FWD = { ms: 560, len: 2.2, mark: 300, reach: 1.05 } as const;
/** Leap at the rope ("leap" clip): fingertip height at the top of the jump (m) and when it is reached (ms). */
export const LEAP = { mark: 420, reach: 2.95 } as const;
/** Sideways dive ("diveRight" clip, mirrored for the left). */
export const DIVE_SIDE = { ms: 420, len: 1.35, mark: 380, reach: 0.75 } as const;

const easeOutQ = (u: number) => { const k = clamp(u, 0, 1); return 1 - (1 - k) * (1 - k); };
/** Root travel (m) of a dive at its full-stretch mark. */
export const diveTravelAtMark = (d: { ms: number; len: number; mark: number }) => d.len * easeOutQ(d.mark / d.ms);
/** Distance from the take-off point to the hands at full stretch. */
export const diveSpan = (d: { ms: number; len: number; mark: number; reach: number }) => diveTravelAtMark(d) + d.reach;

/* ------------------------------------------------------------------ intercepts */

/** Samples the ball's position (world, m) at timeline time t (ms). */
export type BallAt = (t: number, out: V3) => V3;

export interface DivePlan {
  /** The ball passes the dive (hands at full stretch) at this time. */
  tPass: number;
  /** Ball position at tPass. */
  ball: V3;
  /** Sprint start (≥ the earliest allowed start). */
  start: number;
  /** End of the sprint = take-off point. */
  takeoff: V2;
  /** Take-off time (= tPass − dive mark). */
  tTakeoff: number;
  /** Unit direction of the dive. */
  dir: V2;
  /** Hands at full stretch (ground point). */
  hands: V2;
  /** Hands → ball gap at tPass (m, horizontal). */
  margin: number;
  /** Sprint distance. */
  run: number;
}

/**
 * Plans a forward dive that misses the ball by `margin` metres ("beaten"): scans the ball path from `tLo` to
 * `tHi` for the first moment a fielder starting no earlier than `earliest` can sprint flat out and dive to within
 * `margin` of it. The plan puts the hands exactly `margin` short of the ball at full stretch. Returns null when he
 * cannot get there (the caller then picks another fielder / a chase to the rope).
 */
export function planBeatenDive(from: V2, ball: BallAt, earliest: number, tLo: number, tHi: number, margin: number, step = 20): DivePlan | null {
  const span = diveSpan(DIVE_FWD);
  const p: V3 = [0, 0, 0];
  for (let t = Math.max(tLo, earliest + DIVE_FWD.mark + 120); t <= tHi; t += step) {
    ball(t, p);
    if (p[2] > 0.7) continue; // only a ball on (or skimming) the ground can be dived at
    const dx = p[0] - from[0], dy = p[1] - from[1];
    const D = Math.hypot(dx, dy);
    const run = Math.max(0, D - span - margin);
    const tTakeoff = t - DIVE_FWD.mark;
    const need = sprintMs(run);
    if (tTakeoff - need < earliest) continue;
    const dir: V2 = D > 1e-6 ? [dx / D, dy / D] : [0, 1];
    // He could have got there earlier: start late (wrong-footed / reacting to the deflection) – never early.
    const start = tTakeoff - need;
    const takeoff: V2 = [from[0] + dir[0] * run, from[1] + dir[1] * run];
    const hands: V2 = [takeoff[0] + dir[0] * span, takeoff[1] + dir[1] * span];
    return { tPass: t, ball: [p[0], p[1], p[2]], start, takeoff, tTakeoff, dir, hands, margin: Math.hypot(p[0] - hands[0], p[1] - hands[1]), run };
  }
  return null;
}

/**
 * Honest reach: the fielder reacts at `earliest`, sprints flat out and (if it helps) dives forward. Returns the
 * smallest gap (m) between his hands at full stretch and the ball on the ground over [tLo, tHi], and when it occurs.
 * gap ≤ 0 means he could get a hand to it; a gap of a few metres means a dive would be pointless.
 */
export function chaseShortfall(from: V2, ball: BallAt, earliest: number, tLo: number, tHi: number, step = 20): { gap: number; t: number } {
  const span = diveSpan(DIVE_FWD);
  const p: V3 = [0, 0, 0];
  let best = { gap: Infinity, t: tHi };
  for (let t = Math.max(tLo, earliest + DIVE_FWD.mark); t <= tHi; t += step) {
    ball(t, p);
    if (p[2] > 0.7) continue;
    const gap = Math.hypot(p[0] - from[0], p[1] - from[1]) - sprintDist(t - DIVE_FWD.mark - earliest) - span;
    if (gap < best.gap) best = { gap, t };
  }
  return best;
}

/**
 * When a fielder commits to a full-length dive on a four: only when the ball is genuinely within a dive's reach.
 * Gaps (m) at full stretch; past these he chases (and slides only if he arrives at the rope with the ball).
 */
export const EFFORT = { diveGap: 0.6, diveGapCalled: 1.8, slideGap: 2.4, noChase: 28 } as const;

export interface StopPlan {
  /** The ball reaches the hands at this time. */
  tStop: number;
  /** Where the ball is stopped (ground point under the hands). */
  at: V2;
  start: number;
  takeoff: V2;
  tTakeoff: number;
  /** Lateral (side dive) or forward unit direction of the dive. */
  dir: V2;
  run: number;
  /** Slack (ms) between the earliest possible arrival and the take-off – ≥ 0 means he gets there in time. */
  slack: number;
}

/**
 * Plans a sideways diving stop at point `at` reached by the ball at `tStop`: the fielder (facing the batter)
 * shuffles / sprints to a take-off point `DIVE_SIDE` span short of `at` and dives so his hands meet the ball.
 */
export function planDivingStop(from: V2, at: V2, tStop: number, earliest: number): StopPlan {
  const span = diveSpan(DIVE_SIDE);
  const dx = at[0] - from[0], dy = at[1] - from[1];
  const D = Math.hypot(dx, dy);
  const dir: V2 = D > 1e-6 ? [dx / D, dy / D] : [1, 0];
  const run = Math.max(0, D - span);
  const takeoff: V2 = [from[0] + dir[0] * run, from[1] + dir[1] * run];
  const tTakeoff = tStop - DIVE_SIDE.mark;
  const need = sprintMs(run);
  const slack = tTakeoff - need - earliest;
  return { tStop, at: [at[0], at[1]], start: Math.max(earliest, tTakeoff - need), takeoff, tTakeoff, dir, run, slack };
}

/** Time at which a monotonic ball path is closest to the point (scan, ms). */
export function closestPass(ball: BallAt, x: number, y: number, tLo: number, tHi: number, step = 10): { t: number; d: number } {
  const p: V3 = [0, 0, 0];
  let best = { t: tLo, d: Infinity };
  for (let t = tLo; t <= tHi; t += step) {
    ball(t, p);
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d < best.d) best = { t, d };
  }
  return best;
}
