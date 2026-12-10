/**
 * Presentation moments (pure – no three.js / DOM, unit-tested): toss, walk-out, innings break, match win,
 * trophy and the pre-match establishing shot. Each builder returns a PresentScript: player tracks (same Track
 * format as the ball choreographer, evaluated by evaluate.ts), camera shots, crowd levels, cues and the props
 * a moment needs (coin, podium). The renderer (cricket-scene.ts) plays a script, resolves its promise at
 * `duration` (or on skip) and then holds the end state with a slow orbit (static with reduced motion).
 *
 * Nothing here decides anything: the toss result, the winner and every text come from the caller.
 */
import { Builder, buildIdle, type ActorId, type Face, type Timeline, type Track } from "./choreographer";
import { clamp, hash32, smooth, type V2, type V3 } from "./math";
import type {
  InningsBreakPresentation, MatchContext, MatchWinPresentation, OverlayKind, OverlayPayload, PresentationEvent, PresentationKind, PresentResult, PresentTeam, ScenePlayer,
  SceneTeams, TossPresentation, TrophyPresentationOptions, WalkoutPresentation,
} from "./types";
import { BOUNDARY_R, CENTRE_Y, PITCH_LEN, pavilionGate } from "./world";

export interface CamPose { eye: V3; look: V3; fov: number }
/** One camera shot: interpolates a → b over [t0, t1). Consecutive shots cut. "broadcast" = the live broadcast frame. */
export interface CamShot { t0: number; t1: number; a: CamPose | "broadcast"; b: CamPose | "broadcast"; ease?: "smooth" | "lin" | "out"; track?: "coin" }
/** Toss coin flight: thrown at t0 from `from`, lands at t1 on `to` showing `result` after `turns` flips. */
export interface CoinPlan { t0: number; t1: number; from: V3; to: V3; apex: number; turns: number; result: "heads" | "tails" }
export interface CoinState { x: number; y: number; z: number; rot: number }
export interface TrophyPlan {
  /** Stage centre (ground). */
  stage: V2;
  captain: ActorId;
  /** Cup on its pedestal until `pickAt`, then in the captain's hands. */
  pedestal: V3;
  pickAt: number;
  confettiAt: number;
  teamName: string;
}

export interface PresentScript {
  kind: PresentationKind;
  hudHidden: boolean;
  /** Scripted part (ms); the promise resolves here (0 = immediately). */
  duration: number;
  reducedMotion: boolean;
  timeline: Timeline;
  shots: CamShot[];
  /** Hold orbit speed after the last shot (rad/s around the last look point; 0 = static). */
  orbit: number;
  /** Kits for the two rig slots during the moment. */
  kits: SceneTeams;
  coin?: CoinPlan;
  trophy?: TrophyPlan;
  /** Big-screen line while the moment is on (null = leave it). */
  bigScreen?: string | null;
  /** v5: script ms → timeline ms knots (slow motion, freeze frames, jumps at cuts); default: identity. */
  clock?: [number, number][];
  /** v5: change of ends inside the moment – the stadium turns to `to` at script time `at` (hidden by a cut). */
  endSwitch?: { at: number; to: 0 | 1 };
  /** v5: big-screen lines over the moment (script ms; colour optional). */
  screens?: { t: number; text: string | null; color?: string }[];
  /** v5: players hidden over these script-time windows (the virtual ball-tracking view). */
  hideRigs?: [number, number][];
  /** v5: review graphics (ball tracking, UltraEdge, crease line, decision banner). */
  review?: ReviewGraphics;
  /** v5: overlays emitted at script times (WICKET / WALK_OFF / NEW_BATTER after a review). */
  overlays?: { t: number; kind: OverlayKind; payload: OverlayPayload }[];
}

/** A decision panel / banner colour: green (good for the reviewing side's case), red, amber (umpire's call). */
export type Verdict = "green" | "red" | "amber";

/**
 * Review graphics of a third-umpire / DRS moment (pure data; drawn by review3d.ts). Times are script ms.
 *  - tracking: the ball's path release → pitch → impact, then the projection to the stumps, three verdict panels.
 *  - edge: UltraEdge waveform panel swept across `sweep` with a spike at `spikeAt` when there was an edge.
 *  - crease: the popping crease highlighted at `end` (run outs / stumpings).
 */
export interface ReviewGraphics {
  title: string;
  tracking?: {
    release: V3; bounce: V3 | null; impact: V3; stumps: V3;
    /** Path drawn release → impact over [t0, t1], projection impact → stumps over [p0, p1]. */
    t0: number; t1: number; p0: number; p1: number;
    panels: { label: string; value: string; verdict: Verdict; at: number }[];
  };
  edge?: { sweep: [number, number]; spikeAt: number | null; panelAt: number };
  crease?: { end: 0 | 1; at: number };
  decision: { text: string; sub?: string; verdict: Verdict; at: number };
  /** Script time from which all review graphics are gone (the aftermath plays clean). */
  until?: number;
}

/** Timeline time of a script time (piecewise linear between knots; slope 1 outside them). */
export function mapClock(knots: readonly [number, number][] | undefined, t: number): number {
  if (!knots || !knots.length) return t;
  if (t <= knots[0][0]) return knots[0][1] + (t - knots[0][0]);
  for (let i = 1; i < knots.length; i++) {
    const [s0, v0] = knots[i - 1], [s1, v1] = knots[i];
    if (t <= s1) return s1 > s0 ? v0 + ((t - s0) / (s1 - s0)) * (v1 - v0) : v1;
  }
  const [sl, vl] = knots[knots.length - 1];
  return vl + (t - sl);
}

/* ------------------------------------------------------------------ helpers */

export const pose = (eye: V3, look: V3, fov: number): CamPose => ({ eye, look, fov });
const at = (x: number, y: number): Face => ({ k: "at", x, y });
const yawFace = (v: number): Face => ({ k: "yaw", v });
const lerp2 = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const DEFAULT_KITS: SceneTeams = { batting: { primary: "#4338CA", secondary: "#CBD5E1", accent: "#22D3EE" }, bowling: { primary: "#B91C1C", secondary: "#F1F5F9", accent: "#FACC15" } };

/** Up to 11 players of a side, padded with generic placeholders (ids `${prefix}-n`). */
export function xiOf(team: PresentTeam | undefined, prefix: string): ScenePlayer[] {
  const out = (team?.players ?? []).slice(0, 11);
  for (let i = out.length; i < 11; i++) out.push({ id: `${prefix}-${i + 1}`, name: `Player ${i + 1}` });
  return out;
}
const captainOf = (team: PresentTeam | undefined, xi: ScenePlayer[]) => xi.find((p) => p.id === team?.captainId) ?? xi[0];

/**
 * A full MatchContext from a partial one: missing parts come from the previous context, then from placeholders
 * (generic players, the balanced field). Never throws – used for the bowler-pick gap (P1-7) and pre-match shots.
 */
export function completeContext(p: Partial<MatchContext> | null | undefined, prev: MatchContext | null, teams?: Partial<SceneTeams>): MatchContext {
  const ph = (id: string, name: string, extra: Partial<ScenePlayer> = {}): ScenePlayer => ({ id, name, ...extra });
  const striker = p?.striker ?? prev?.striker ?? ph("bat-1", "Batter 1", { hand: "R", role: "BAT" });
  const nonStriker = p?.nonStriker ?? prev?.nonStriker ?? ph("bat-2", "Batter 2", { hand: "R", role: "BAT" });
  const bowler = p?.bowler ?? prev?.bowler ?? ph("bowl-1", "Bowler", { arm: "R", role: "BOWL" });
  const keeper = p?.keeper ?? prev?.keeper ?? ph("keep-1", "Keeper", { role: "WK" });
  const fielders = p?.fielders && p.fielders.length ? p.fielders : prev?.fielders?.length ? prev.fielders : Array.from({ length: 9 }, (_, i) => ph(`fld-${i + 1}`, `Fielder ${i + 1}`));
  const kits: SceneTeams | undefined = p?.teams ?? (teams?.batting && teams?.bowling ? { batting: teams.batting, bowling: teams.bowling } : prev?.teams);
  return {
    striker, nonStriker, bowler, keeper, fielders,
    bowlerType: p?.bowlerType ?? (p?.bowler ? (bowler.bowl && ["off", "leg", "orthodox", "wrist"].includes(bowler.bowl) ? "spin" : "pace") : prev?.bowlerType ?? "pace"),
    handedness: p?.handedness ?? (p?.striker ? striker.hand ?? "R" : prev?.handedness ?? striker.hand ?? "R"),
    field: p?.field ?? prev?.field,
    teams: kits,
    scoreText: p?.scoreText ?? prev?.scoreText,
    end: p?.end ?? prev?.end,
    over: p?.over ?? prev?.over,
  };
}

/** A timeline shell (idle tableau of `ctx`) whose tracks / cues / crowd the builders replace. */
export function shell(ctx: MatchContext, duration: number): Timeline {
  const tl = buildIdle(ctx);
  tl.ball = [{ k: "hidden", t0: 0, t1: 1e9 }];
  tl.cams = [{ t: 0, mode: "broadcast", cut: true }];
  tl.cues = []; tl.crowd = [{ t: 0, level: 0.2, wave: false }];
  tl.end = Math.max(duration, 1) + 1e9;
  tl.kind = "present";
  return tl;
}

/** Idle (pre-ball) tableau end state of every track: position, facing and resting clip. */
export function idleState(ctx: MatchContext): Map<ActorId, { track: Track; at: V2 }> {
  const out = new Map<ActorId, { track: Track; at: V2 }>();
  for (const tr of buildIdle(ctx).tracks) out.set(tr.id, { track: tr, at: [tr.actions[0].from[0], tr.actions[0].from[1]] });
  return out;
}

/** Ease used by the camera sampler. */
function ease(e: CamShot["ease"], u: number): number {
  const k = clamp(u, 0, 1);
  return e === "lin" ? k : e === "out" ? 1 - (1 - k) * (1 - k) : smooth(k);
}

/** Coin position / flip angle at time t (rot = 0 heads up, π tails up). */
export function coinState(c: CoinPlan, t: number, out: CoinState): CoinState {
  const finalRot = c.result === "heads" ? 0 : Math.PI;
  if (t <= c.t0 && c.t1 > c.t0) { out.x = c.from[0]; out.y = c.from[1]; out.z = c.from[2]; out.rot = Math.PI / 2; return out; }
  if (t >= c.t1) { out.x = c.to[0]; out.y = c.to[1]; out.z = c.to[2]; out.rot = finalRot; return out; }
  const u = (t - c.t0) / (c.t1 - c.t0);
  out.x = c.from[0] + (c.to[0] - c.from[0]) * u;
  out.y = c.from[1] + (c.to[1] - c.from[1]) * u;
  // Parabola through from.z → apex → to.z (apex at the time fraction that matches the two drop heights).
  const up = Math.sqrt(Math.max(0.01, c.apex - c.from[2])), down = Math.sqrt(Math.max(0.01, c.apex - c.to[2]));
  const ua = up / (up + down);
  out.z = u < ua ? c.apex - (c.apex - c.from[2]) * ((ua - u) / ua) ** 2 : c.apex - (c.apex - c.to[2]) * ((u - ua) / (1 - ua)) ** 2;
  // Fast spin out of the hand that slows to rest exactly on the result face.
  out.rot = finalRot - c.turns * Math.PI * 2 * Math.pow(1 - u, 1.6);
  return out;
}

/**
 * Samples the camera of `s` at time t. `broadcast` is the live broadcast frame (for "broadcast" poses).
 * Returns the shot index (−1 = hold after the last shot) so the renderer knows when a cut happens.
 */
export function sampleCam(s: PresentScript, t: number, broadcast: CamPose, out: CamPose): number {
  const res = (p: CamPose | "broadcast") => (p === "broadcast" ? broadcast : p);
  const shots = s.shots;
  if (!shots.length) { copyPose(out, broadcast); return -1; }
  let i = shots.findIndex((sh) => t >= sh.t0 && t < sh.t1);
  const last = shots[shots.length - 1];
  if (i < 0 && t < shots[0].t0) i = 0;
  if (i < 0) {
    // Hold: orbit the final pose about its look point.
    const b = res(last.b);
    const ang = s.reducedMotion ? 0 : s.orbit * Math.max(0, t - last.t1) / 1000;
    const dx = b.eye[0] - b.look[0], dy = b.eye[1] - b.look[1];
    const c = Math.cos(ang), sn = Math.sin(ang);
    out.eye = [b.look[0] + dx * c - dy * sn, b.look[1] + dx * sn + dy * c, b.eye[2]];
    out.look = [b.look[0], b.look[1], b.look[2]];
    out.fov = b.fov;
    return -1;
  }
  const sh = shots[i];
  const a = res(sh.a), b = res(sh.b);
  const k = s.reducedMotion ? 1 : ease(sh.ease, (t - sh.t0) / Math.max(1, sh.t1 - sh.t0));
  out.eye = [a.eye[0] + (b.eye[0] - a.eye[0]) * k, a.eye[1] + (b.eye[1] - a.eye[1]) * k, a.eye[2] + (b.eye[2] - a.eye[2]) * k];
  out.look = [a.look[0] + (b.look[0] - a.look[0]) * k, a.look[1] + (b.look[1] - a.look[1]) * k, a.look[2] + (b.look[2] - a.look[2]) * k];
  out.fov = a.fov + (b.fov - a.fov) * k;
  if (sh.track === "coin" && s.coin) {
    const c = coinState(s.coin, t, { x: 0, y: 0, z: 0, rot: 0 });
    out.look = [c.x, c.y, Math.max(0.3, c.z)];
  }
  return i;
}
function copyPose(o: CamPose, p: CamPose) { o.eye = [...p.eye] as V3; o.look = [...p.look] as V3; o.fov = p.fov; }

/** Shirt number for a player (deterministic, unique within `used`). */
export function shirtNumber(id: string, used: Set<number>): number {
  let n = (hash32(id) % 98) + 1;
  while (used.has(n)) n = (n % 99) + 1;
  used.add(n);
  return n;
}

/* ------------------------------------------------------------------ pre-match */

/** Establishing aerial sweep over the (partial) tableau, then a slow orbit. */
export function preMatchScript(ctx: MatchContext, rm: boolean, kits: SceneTeams): PresentScript {
  const duration = rm ? 0 : 3600;
  const tl = shell(ctx, duration);
  tl.crowd = [{ t: 0, level: 0.22, wave: false }];
  const a0 = -2.35;
  const p0 = pose([Math.sin(a0) * 150, CENTRE_Y + Math.cos(a0) * 150, 70], [0, CENTRE_Y, 0], 46);
  const a1 = a0 + 0.55;
  // Inside the roof's inner edge (r ≈ 94) and above the upper tier: the bowl, the far stands and the roof line.
  const p1 = pose([Math.sin(a1) * 80, CENTRE_Y + Math.cos(a1) * 80, 31], [0, CENTRE_Y - 4, 0], 50);
  return { kind: "prematch", hudHidden: false, duration, reducedMotion: rm, timeline: tl, shots: rm ? [{ t0: 0, t1: 1, a: p1, b: p1 }] : [{ t0: 0, t1: duration, a: p0, b: p1, ease: "smooth" }], orbit: 0.03, kits };
}

/* ------------------------------------------------------------------ toss */

export function tossScript(o: TossPresentation, rm: boolean, base: MatchContext): PresentScript {
  const A = xiOf(o.callerTeam, "ca"), B = xiOf(o.otherTeam, "cb");
  const capA = captainOf(o.callerTeam, A), capB = captainOf(o.otherTeam, B);
  const callerWins = o.call === o.result;
  const Cy = CENTRE_Y;
  const b = new Builder();
  // The caller (batting kit slot) and the flipper (bowling kit slot) meet at the middle with the match referee.
  const aEnd: V2 = [-0.3, Cy - 1.0], bEnd: V2 = [-0.3, Cy + 1.0];
  const front = -Math.PI / 2; // facing −x (the camera side)
  const winnerId: ActorId = callerWins ? "capA" : "capB", loserId: ActorId = callerWins ? "capB" : "capA";
  const coinTo: V3 = [-1.15, Cy + 0.1, 0.012];
  let coin: CoinPlan, duration: number, shots: CamShot[];
  b.add("referee", "umpire", "referee", "umpire", false, [0.55, Cy], "umpIdle", yawFace(front));
  if (rm) {
    b.add("capA", "fielder", capA.id, "batting", false, aEnd, "idle", yawFace(front));
    b.add("capB", "fielder", capB.id, "bowling", false, bEnd, "idle", yawFace(front));
    coin = { t0: 0, t1: 0, from: coinTo, to: coinTo, apex: 0, turns: 0, result: o.result };
    b.play(winnerId, 1300, o.winnerChoice === "bat" ? "batGesture" : o.winnerChoice === "bowl" ? "bowlGesture" : "wave", yawFace(front));
    b.play(loserId, 1300, "clap", yawFace(front));
    duration = 3000;
    const med = pose([-6.4, Cy - 0.6, 1.9], [-0.2, Cy, 1.15], 32);
    const close = pose([-1.75, Cy - 0.35, 0.8], [coinTo[0], coinTo[1], 0], 26);
    shots = [{ t0: 0, t1: 1200, a: close, b: close }, { t0: 1200, t1: duration, a: med, b: med }];
  } else {
    b.add("capA", "fielder", capA.id, "batting", false, [-0.3, Cy - 3.6], "idle", at(-0.3, Cy));
    b.add("capB", "fielder", capB.id, "bowling", false, [-0.3, Cy + 3.6], "idle", at(-0.3, Cy));
    b.move("capA", 0, [-0.3, Cy - 0.62], "walk", { ms: 1700, clip: "handshake", face: yawFace(0) });
    b.move("capB", 0, [-0.3, Cy + 0.62], "walk", { ms: 1700, clip: "handshake", face: yawFace(Math.PI) });
    b.move("capA", 2300, aEnd, "back", { ms: 350, clip: "idle", face: yawFace(front) });
    b.move("capB", 2300, bEnd, "back", { ms: 350, clip: "idle", face: yawFace(front) });
    b.play("capB", 2450, "coinFlip", yawFace(front));
    const t0 = 2450 + 300;
    coin = { t0, t1: t0 + 1530, from: [-0.55, Cy + 1.25, 1.4], to: coinTo, apex: 3.6, turns: 7, result: o.result };
    b.play("referee", 2300, "umpWatch", yawFace(front));
    b.play("referee", coin.t1 + 300, "umpIdle", yawFace(front));
    b.play(winnerId, coin.t1 + 900, "fistPump", yawFace(front));
    b.play(winnerId, coin.t1 + 2000, o.winnerChoice === "bat" ? "batGesture" : o.winnerChoice === "bowl" ? "bowlGesture" : "wave", yawFace(front));
    b.play(loserId, coin.t1 + 1000, "clap", yawFace(front));
    duration = coin.t1 + 3600;
    const wide0 = pose([-40, Cy - 30, 15], [0, Cy, 1], 30), wide1 = pose([-7.6, Cy - 2.8, 2.2], [0, Cy, 1.2], 30);
    const flip = pose([-4.6, Cy + 0.1, 1.6], [-0.3, Cy + 0.9, 1.35], 34);
    const track = pose([-5.6, Cy - 1.4, 1.25], [-0.6, Cy + 0.8, 2], 32);
    const close0 = pose([-1.85, Cy - 0.45, 0.95], [coinTo[0], coinTo[1], 0], 28), close1 = pose([-1.6, Cy - 0.3, 0.78], [coinTo[0], coinTo[1], 0], 24);
    const med0 = pose([-6.6, Cy - 1.8, 1.95], [-0.2, Cy, 1.15], 32), med1 = pose([-5.8, Cy + 1.3, 1.85], [-0.2, Cy, 1.15], 32);
    shots = [
      { t0: 0, t1: 2450, a: wide0, b: wide1, ease: "smooth" },
      { t0: 2450, t1: t0 + 40, a: flip, b: flip },
      { t0: t0 + 40, t1: coin.t1 + 60, a: track, b: track, track: "coin" },
      { t0: coin.t1 + 60, t1: coin.t1 + 1150, a: close0, b: close1, ease: "out" },
      { t0: coin.t1 + 1150, t1: duration, a: med0, b: med1, ease: "smooth" },
    ];
  }
  const tl = shell(base, duration);
  tl.tracks = [...b.tracks.values()];
  tl.crowd = [{ t: 0, level: 0.25, wave: false }, { t: coin.t1 + 200, level: 0.55, wave: false }];
  tl.cues = rm ? [] : [{ t: coin.t0, cue: "whoosh", v: 0.5 }, { t: coin.t1, cue: "pickup", v: 0.35 }, { t: coin.t1 + 300, cue: "crowd", v: 0.6 }];
  return { kind: "toss", hudHidden: true, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0.05, kits: { batting: o.callerTeam.kit, bowling: o.otherTeam.kit }, coin };
}

/* ------------------------------------------------------------------ walk-out */

export function walkoutScript(o: WalkoutPresentation, rm: boolean, ctx: MatchContext): PresentScript {
  const gate = pavilionGate(ctx.end);
  const toC: V2 = [-gate[0], CENTRE_Y - gate[1]];
  const n = Math.hypot(toC[0], toC[1]) || 1;
  const ux = toC[0] / n, uy = toC[1] / n; // unit vector gate → centre
  const gateOut: V2 = [gate[0] - ux * 2, gate[1] - uy * 2];
  const idle = idleState(ctx);
  const b = new Builder();
  const T1 = rm ? 0 : 3200, T2 = rm ? 0 : 6200;
  const duration = rm ? 3500 : 9800;
  const fielding = ["umpBowl", "umpLeg", "bowler", "keeper", ...Array.from({ length: 9 }, (_, i) => `f${i}`)];
  let k = 0;
  for (const id of fielding) {
    const st = idle.get(id); if (!st) continue;
    const tr = st.track, home = st.at, act = tr.actions[0];
    const ump = tr.kind === "umpire";
    if (rm) {
      b.add(id, tr.kind, tr.player, tr.side, tr.mirror, home, act.clip, act.face);
    } else {
      // Shot 1: a stream of players out of the gate (umpires first), jogging towards the camera.
      const lat = ((k % 3) - 1) * 1.4;
      const s0: V2 = [gateOut[0] + -uy * lat - ux * (ump ? -4 : k * 0.9), gateOut[1] + ux * lat - uy * (ump ? -4 : k * 0.9)];
      b.add(id, tr.kind, tr.player, tr.side, tr.mirror, s0, "idle", at(home[0], home[1]));
      const startT = ump ? 0 : 250 + k * 170;
      const mid: V2 = [s0[0] + ux * 9, s0[1] + uy * 9];
      b.move(id, startT, mid, ump ? "walk" : "jog", { ms: ump ? 3000 : Math.max(600, T1 - startT), ease: "lin", face: { k: "move" }, upper: ump ? undefined : "walkIn" });
      // Shot 2 (after the cut): the last stretch to the field positions, starting closer in (the cut hides the jump).
      const from = lerp2(home, gate, ump ? 0.14 : 0.3);
      b.pos.set(id, from);
      const dist = Math.hypot(home[0] - from[0], home[1] - from[1]);
      b.move(id, T1, home, ump ? "walk" : "jog", { ms: clamp((dist / (ump ? 2.4 : 5)) * 1000, 700, 3200), clip: act.clip, face: act.face, ease: "smooth", upper: ump ? undefined : "walkIn" });
      k++;
    }
  }
  // Openers: appear after the cut, jog in with bats, then take guard.
  for (const id of ["striker", "nonStriker"]) {
    const st = idle.get(id); if (!st) continue;
    const tr = st.track, home = st.at, act = tr.actions[0];
    const from = rm ? lerp2(home, gate, 0.08) : lerp2(home, gate, 0.21);
    b.add(id, tr.kind, tr.player, tr.side, tr.mirror, from, "batWalkIn", at(home[0], home[1]), !rm);
    const t0 = rm ? 0 : T1;
    if (!rm) b.play(id, t0, "batWalkIn", at(home[0], home[1]));
    b.move(id, t0 + 10, home, rm ? "walk" : "jog", { ms: rm ? 2600 : 4300, clip: act.clip, face: act.face, ease: "smooth", upper: "batWalkIn" });
  }
  const tl = shell(ctx, duration);
  tl.tracks = [...b.tracks.values()];
  tl.crowd = [{ t: 0, level: 0.65, wave: false }, { t: T2, level: 0.45, wave: false }];
  tl.cues = rm ? [] : [{ t: 200, cue: "crowdBig", v: 0.6 }, { t: T2, cue: "crowd", v: 0.5 }];
  let shots: CamShot[];
  const aerial0 = pose([-46, CENTRE_Y + 72, 46], [0, CENTRE_Y - 6, 0], 44), aerial1 = pose([-24, CENTRE_Y + 58, 30], [0, CENTRE_Y - 4, 0], 42);
  if (rm) shots = [{ t0: 0, t1: 1500, a: aerial1, b: aerial1 }, { t0: 1500, t1: duration, a: "broadcast", b: "broadcast" }];
  else {
    const g0: V3 = [gate[0] + ux * 13 + -uy * 4.5, gate[1] + uy * 13 + ux * 4.5, 1.8];
    const g1: V3 = [gate[0] + ux * 17 + -uy * 5.5, gate[1] + uy * 17 + ux * 5.5, 2.1];
    const gl: V3 = [gate[0] + ux * 2, gate[1] + uy * 2, 1.4];
    const sHome = idle.get("striker")?.at ?? [0, 1];
    const pA = lerp2(sHome, gate, 0.21), pB = lerp2(sHome, gate, 0.03);
    const eyeO: V3 = [sHome[0] + 5.5, sHome[1] + 7.5, 1.7];
    shots = [
      { t0: 0, t1: T1, a: pose(g0, gl, 36), b: pose(g1, [gl[0] + ux * 3, gl[1] + uy * 3, 1.4], 36), ease: "lin" },
      { t0: T1, t1: T2, a: aerial0, b: aerial1, ease: "smooth" },
      { t0: T2, t1: 8800, a: pose(eyeO, [pA[0] + (pB[0] - pA[0]) * 0.55, pA[1] + (pB[1] - pA[1]) * 0.55, 1.2], 30), b: pose(eyeO, [pB[0], pB[1], 1.1], 30), ease: "smooth" },
      { t0: 8800, t1: duration, a: pose(eyeO, [pB[0], pB[1], 1.1], 30), b: "broadcast", ease: "smooth" },
    ];
  }
  const kits = o.context?.teams ?? { batting: o.battingTeam.kit, bowling: o.bowlingTeam.kit };
  return { kind: "walkout", hudHidden: true, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0, kits };
}

/* ------------------------------------------------------------------ innings break */

export function inningsBreakScript(o: InningsBreakPresentation, rm: boolean, ctx: MatchContext): PresentScript {
  const gate = pavilionGate(ctx.end);
  const idle = idleState(ctx);
  const b = new Builder();
  const duration = rm ? 3000 : 7000;
  let k = 0;
  for (const [id, st] of idle) {
    const tr = st.track, home = st.at;
    const batter = tr.kind === "batter";
    const start: V2 = rm ? lerp2(home, gate, 0.12) : home;
    b.add(id, tr.kind, tr.player, tr.side, tr.mirror, start, batter ? "batWalkIn" : "idle", at(gate[0], gate[1]));
    const t0 = batter ? 0 : 200 + (k++ % 5) * 140;
    const target = lerp2(home, gate, 0.5);
    b.move(id, t0, target, "walk", { ms: 30000, ease: "lin", upper: batter ? "batRaise" : tr.kind === "umpire" ? undefined : "walkIn" });
  }
  const tl = shell(ctx, duration);
  tl.tracks = [...b.tracks.values()];
  tl.crowd = [{ t: 0, level: 0.55, wave: false }, { t: 3000, level: 0.3, wave: false }];
  tl.cues = rm ? [] : [{ t: 100, cue: "crowd", v: 0.7 }];
  // Batters' midpoint walking off (1.5 m/s towards the gate).
  const s = idle.get("striker")?.at ?? [0, 1], ns = idle.get("nonStriker")?.at ?? [0, PITCH_LEN];
  const mid: V2 = [(s[0] + ns[0]) / 2, (s[1] + ns[1]) / 2];
  const gd: V2 = [gate[0] - mid[0], gate[1] - mid[1]];
  const gn = Math.hypot(gd[0], gd[1]) || 1;
  const gx = gd[0] / gn, gy = gd[1] / gn;
  const walk = (ms: number): V2 => [mid[0] + gx * 1.5 * ms / 1000 * 0.5, mid[1] + gy * 1.5 * ms / 1000 * 0.5];
  const a0 = -2.2;
  const aer0 = pose([Math.sin(a0) * 62, CENTRE_Y + Math.cos(a0) * 62, 20], [0, CENTRE_Y, 0], 50);
  // Inside the roof ring (inner edge r ≈ 94) so the roof never fills the bottom of tall (phone) frames.
  const aer1 = pose([Math.sin(a0 + 0.65) * 82, CENTRE_Y + Math.cos(a0 + 0.65) * 82, 50], [0, CENTRE_Y, 0], 48);
  let shots: CamShot[];
  if (rm) shots = [{ t0: 0, t1: 1500, a: aer1, b: aer1 }, { t0: 1500, t1: duration, a: aer1, b: aer1 }];
  else {
    const e0: V3 = [walk(0)[0] + gx * 16 + -gy * 4, walk(0)[1] + gy * 16 + gx * 4, 2.2];
    shots = [
      { t0: 0, t1: 3200, a: pose(e0, [walk(0)[0], walk(0)[1], 1.3], 34), b: pose(e0, [walk(3200)[0], walk(3200)[1], 1.3], 30), ease: "smooth" },
      { t0: 3200, t1: duration, a: aer0, b: aer1, ease: "smooth" },
    ];
  }
  const kits = ctx.teams ?? { batting: o.battingTeam.kit, bowling: o.bowlingTeam.kit };
  return { kind: "inningsBreak", hudHidden: true, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0.035, kits, bigScreen: o.targetText ?? o.scoreText ?? null };
}

/* ------------------------------------------------------------------ match win */

export function matchWinScript(o: MatchWinPresentation, rm: boolean, ctx: MatchContext): PresentScript {
  const idle = idleState(ctx);
  const b = new Builder();
  const duration = rm ? 3000 : 7200;
  const gate = pavilionGate(ctx.end);
  const batWon = o.winner === "batting";
  const bowler = idle.get("bowler")?.at ?? [0.4, PITCH_LEN - 1];
  let focus: V2;
  let i = 0;
  const cheer = ["jumpPump", "celebrate", "armsUp", "jumpPump", "pointUp"];
  const sad = ["slump", "handsOnHead"];
  if (batWon) focus = [0.9, CENTRE_Y];
  else focus = [bowler[0] + 1.2, bowler[1] - 3];
  for (const [id, st] of idle) {
    const tr = st.track, home = st.at;
    const batter = tr.kind === "batter";
    b.add(id, tr.kind, tr.player, tr.side, tr.mirror, home, tr.actions[0].clip, tr.actions[0].face);
    if (tr.kind === "umpire") { b.play(id, 400, "umpIdle", at(focus[0], focus[1])); continue; }
    const winner = batWon ? batter : !batter;
    if (winner) {
      if (batWon) {
        // The batters run to each other mid-pitch and celebrate, bats raised.
        const meet: V2 = [focus[0], focus[1] + (id === "striker" ? -0.7 : 0.7)];
        const t = rm ? 0 : b.move(id, 150, meet, "run", { clip: "batRaise", face: at(focus[0], focus[1]) });
        if (!rm) b.play(id, t + 200, id === "striker" ? "jumpPump" : "batCelebrate", at(focus[0], focus[1]));
        else { b.pos.set(id, meet); b.tracks.get(id)!.actions[0] = { ...b.tracks.get(id)!.actions[0], from: meet, to: meet, clip: "batRaise", rate: 0, face: at(focus[0], focus[1]) }; }
      } else {
        // Fielders converge on the bowler and celebrate together.
        const ang = (i * 2.399) % (Math.PI * 2), r = id === "bowler" ? 0 : 1.1 + (i % 3) * 0.75;
        const spot: V2 = [focus[0] + Math.sin(ang) * r, focus[1] + Math.cos(ang) * r];
        if (rm) { b.pos.set(id, spot); const a0 = b.tracks.get(id)!.actions[0]; b.tracks.get(id)!.actions[0] = { ...a0, from: spot, to: spot, clip: cheer[i % cheer.length], rate: 0, face: at(focus[0], focus[1]) }; }
        else {
          const t = b.move(id, 100 + (i % 4) * 120, spot, "run", { clip: cheer[i % cheer.length], face: at(focus[0], focus[1]), ms: clamp(Math.hypot(spot[0] - home[0], spot[1] - home[1]) / 7 * 1000, 500, 3800) });
          void t;
        }
      }
    } else {
      const clip = batter ? "dismissed" : sad[i % 2];
      b.play(id, rm ? 0 : 250 + (i % 5) * 110, clip, batter ? at(gate[0], gate[1]) : at(focus[0], focus[1]), rm ? { rate: 0 } : {});
      if (!rm) {
        const away = lerp2(home, gate, 0.45);
        b.move(id, 4600 + (i % 4) * 200, away, "walk", { ms: 30000, ease: "lin", upper: batter ? "batTuck" : undefined });
      }
    }
    i++;
  }
  const tl = shell(ctx, duration);
  tl.tracks = [...b.tracks.values()];
  tl.crowd = [{ t: 0, level: 1, wave: !rm }, { t: 3500, level: 0.8, wave: !rm }];
  tl.cues = rm ? [{ t: 0, cue: "crowd", v: 0.8 }] : [{ t: 0, cue: "crowdBig", v: 1 }, { t: 2600, cue: "crowd", v: 0.7 }];
  const f3: V3 = [focus[0], focus[1], 1.2];
  const loser = batWon ? (idle.get("bowler")?.at ?? bowler) : (idle.get("striker")?.at ?? [0, 1]);
  let shots: CamShot[];
  const crane0 = pose([focus[0] - 14, focus[1] - 18, 4], f3, 40), crane1 = pose([focus[0] - 32, focus[1] - 44, 24], [focus[0], focus[1], 0.5], 42);
  if (rm) shots = [{ t0: 0, t1: 1500, a: pose([focus[0] - 5.5, focus[1] - 5, 2.2], f3, 36), b: pose([focus[0] - 5.5, focus[1] - 5, 2.2], f3, 36) }, { t0: 1500, t1: duration, a: crane1, b: crane1 }];
  else {
    const o0 = -2.6, o1 = -2.0;
    shots = [
      { t0: 0, t1: 2600, a: pose([focus[0] + Math.sin(o0) * 7.5, focus[1] + Math.cos(o0) * 7.5, 2.1], f3, 34), b: pose([focus[0] + Math.sin(o1) * 7.5, focus[1] + Math.cos(o1) * 7.5, 2.0], f3, 34), ease: "lin" },
      { t0: 2600, t1: 4800, a: pose([loser[0] - 5.5, loser[1] - 4.5, 1.8], [loser[0], loser[1], 1.0], 32), b: pose([loser[0] - 4.8, loser[1] - 5.2, 1.7], [loser[0], loser[1], 1.0], 30), ease: "smooth" },
      { t0: 4800, t1: duration, a: crane0, b: crane1, ease: "smooth" },
    ];
  }
  const kits = ctx.teams ?? { batting: o.battingTeam?.kit ?? DEFAULT_KITS.batting, bowling: o.bowlingTeam?.kit ?? DEFAULT_KITS.bowling };
  return { kind: "matchWin", hudHidden: true, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0.04, kits, bigScreen: o.resultText ?? null };
}

/* ------------------------------------------------------------------ trophy */

/** Stage centre of the trophy ceremony (in front of the pitch, square of the middle). */
export const TROPHY_STAGE: V2 = [0, CENTRE_Y + 5.2];

export function trophyScript(o: TrophyPresentationOptions, rm: boolean, base: MatchContext): PresentScript {
  const S = TROPHY_STAGE;
  const ids = o.playerIds.length ? o.playerIds.slice(0, 11) : (o.players ?? []).map((p) => p.id).slice(0, 11);
  while (ids.length < 11) ids.push(`w-${ids.length + 1}`);
  const capId = o.captainId && ids.includes(o.captainId) ? o.captainId : ids[0];
  const others = ids.filter((x) => x !== capId);
  const b = new Builder();
  const used = new Set<number>();
  const faceFront = at(S[0], S[1] - 16);
  const pedestal: V3 = [S[0], S[1] - 1.95, 1.02];
  // Captain in front of the stage, behind the pedestal.
  b.add("cap", "fielder", capId, "batting", false, [S[0], S[1] - 1.1], "clap", faceFront);
  const pickAt = rm ? 0 : 1700, liftAt = rm ? 0 : 2300, confettiAt = rm ? 0 : 2500;
  if (rm) b.play("cap", 0, "trophyLift", faceFront, { rate: 0 });
  else { b.play("cap", 1300, "trophyHold", faceFront); b.play("cap", liftAt, "trophyLift", faceFront); }
  const poses = ["jumpPump", "armsUp", "clap", "celebrate", "pointUp", "wave", "armsUp", "jumpPump", "clap", "celebrate"];
  others.forEach((id, i) => {
    const front = i < 5;
    const j = front ? i : i - 5;
    const phi = ((j - 2) / 2) * 1.15; // −66° … 66° behind the captain
    const r = front ? 2.3 : 4.25;
    const p: V2 = [S[0] + Math.sin(phi) * r * 1.15, S[1] + Math.cos(phi) * r * 0.82];
    const aid = `w${i}`;
    b.add(aid, "fielder", id, "batting", false, p, "clap", faceFront);
    const tr = b.tracks.get(aid)!;
    tr.z = front ? 0.3 : 0.62;
    tr.scale = 0.93 + (hash32(id) % 15) / 100;
    tr.number = shirtNumber(id, used);
    if (rm) b.play(aid, 0, poses[i % poses.length], faceFront, { rate: 0 });
    else b.play(aid, liftAt + 80 + (i * 97) % 520, poses[i % poses.length], faceFront);
  });
  const cap = b.tracks.get("cap")!;
  cap.number = shirtNumber(capId, used);
  cap.scale = 1;
  const duration = rm ? 3000 : 7200;
  const tl = shell(base, duration);
  tl.tracks = [...b.tracks.values()];
  tl.crowd = [{ t: 0, level: 0.6, wave: false }, { t: liftAt, level: 1, wave: !rm }];
  tl.cues = rm ? [{ t: 0, cue: "crowdBig", v: 0.8 }] : [{ t: 0, cue: "crowd", v: 0.6 }, { t: liftAt, cue: "crowdBig", v: 1 }];
  const L: V3 = [S[0], S[1] + 0.2, 1.55];
  const shots: CamShot[] = rm
    ? [{ t0: 0, t1: duration, a: pose([S[0] - 2.4, S[1] - 11.5, 2.6], L, 34), b: pose([S[0] - 2.4, S[1] - 11.5, 2.6], L, 34) }]
    : [
      { t0: 0, t1: 1800, a: pose([S[0] - 7, S[1] - 22, 5], L, 34), b: pose([S[0] - 2.5, S[1] - 12, 2.7], L, 34), ease: "smooth" },
      { t0: 1800, t1: 4300, a: pose([S[0] + 3.0, S[1] - 7.2, 2.35], [S[0], S[1] - 0.8, 2.0], 32), b: pose([S[0] - 2.7, S[1] - 6.8, 2.45], [S[0], S[1] - 0.8, 2.05], 30), ease: "smooth" },
      { t0: 4300, t1: duration, a: pose([S[0] - 4, S[1] - 12.5, 3], L, 34), b: pose([S[0] + 5.5, S[1] - 13, 5.5], L, 34), ease: "smooth" },
    ];
  return {
    kind: "trophy", hudHidden: true, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0.05, kits: { batting: o.kit, bowling: o.kit },
    trophy: { stage: S, captain: "cap", pedestal, pickAt, confettiAt, teamName: o.teamName ?? o.kit.name ?? o.kit.short ?? "" },
  };
}

/** Distance helper for tests. */
export const ringRadius = BOUNDARY_R;

/** A partial context from two sides (no live context yet): openers, a bowler, the keeper and nine fielders. */
export function ctxFromTeams(bat?: PresentTeam, bowl?: PresentTeam): Partial<MatchContext> {
  const B = xiOf(bat, "bt"), F = xiOf(bowl, "fd");
  const keeper = F.find((p) => p.id === bowl?.keeperId) ?? F.find((p) => p.role === "WK") ?? F[F.length - 1];
  const rest = F.filter((p) => p !== keeper);
  const bowler = [...rest].reverse().find((p) => p.role === "BOWL") ?? rest[rest.length - 1];
  return {
    striker: B[0], nonStriker: B[1], keeper, bowler,
    fielders: rest.filter((p) => p !== bowler).slice(0, 9),
    handedness: B[0].hand ?? "R",
    teams: bat && bowl ? { batting: bat.kit, bowling: bowl.kit } : undefined,
  };
}

/**
 * Promise / lifecycle bookkeeping of one presentation at a time (pure – no rendering, unit-tested).
 *  open()   → "start" event, returns the promise (never rejects).
 *  finish() → scripted part done or skipped: resolves {skipped, completed: true}, "hold" event. Idempotent.
 *  close()  → leaves the moment: a still-pending promise resolves {skipped: false, completed: false}; "exit" event.
 * Opening a new presentation closes the previous one first.
 */
export class PresentGate {
  kind: PresentationKind | null = null;
  hudHidden = false;
  playing = false;
  private res: ((r: PresentResult) => void) | null = null;
  constructor(private emit: (e: PresentationEvent) => void = () => {}) {}

  get active(): boolean { return this.kind !== null; }

  open(kind: PresentationKind, hudHidden: boolean): Promise<PresentResult> {
    this.close();
    this.kind = kind; this.hudHidden = hudHidden; this.playing = true;
    const promise = new Promise<PresentResult>((r) => { this.res = r; });
    this.emit({ kind, phase: "start", hudHidden });
    return promise;
  }

  /** Returns true when this call ended the scripted part. */
  finish(skipped: boolean): boolean {
    if (this.kind === null || !this.playing) return false;
    this.playing = false;
    const r = this.res; this.res = null;
    r?.({ skipped, completed: true });
    this.emit({ kind: this.kind, phase: "hold", hudHidden: this.hudHidden });
    return true;
  }

  /** Returns true when a presentation was open. `silent` skips the exit event (used on destroy). */
  close(silent = false): boolean {
    const kind = this.kind;
    if (kind === null) return false;
    this.kind = null; this.playing = false; this.hudHidden = false;
    const r = this.res; this.res = null;
    r?.({ skipped: false, completed: false });
    if (!silent) this.emit({ kind, phase: "exit", hudHidden: false });
    return true;
  }
}
