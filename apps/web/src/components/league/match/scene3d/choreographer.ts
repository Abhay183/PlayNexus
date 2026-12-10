/**
 * Choreographer – turns a decided BallEvent (or just a Delivery while the batter is still to play)
 * into a deterministic Timeline: actor actions with root motion, the ball path, stumps, camera
 * directions, audio cues and HUD overlay hooks. Pure (no DOM / three.js) so it is unit-tested.
 *
 * It NEVER decides an outcome: runs, wicket kind, fielder, region all come from the event. The only
 * free choices are cosmetic (which side a catch is dived to, exact landing spot in the crowd…), drawn
 * from a seeded RNG keyed by the event, so a replay rebuilds the identical sequence.
 */
import type { BallEvent, Delivery, Direction, Footwork, Shot } from "../../../../league/engine/types";
import { fieldPositions } from "../../../../league/engine/field";
import { CLIPS, clipMark, type Gait, GAIT_SPEED } from "./anim";
import { clamp, dist2, hash32, mulberry, type V2, type V3, yawTo } from "./math";
import { arcMs, type BallSample, type BallSeg, flyTimeAtDistance, flyTo, planDelivery, rollTimeFraction, rollTo, routeAroundStumps, sampleBall, type DeliveryPlan } from "./physics";
import {
  type BallAt, type CatchStyle, chaseShortfall, DIVE_FWD, DIVE_SIDE, diveSpan, type DivePlan, EFFORT, eventFielding, type FieldingPlay, isV4Fielding, LEAP, planBeatenDive, planDivingStop, SPRINT, sprintAccelFrac, sprintDist, sprintMs,
} from "./fielding";
import type { CameraMode, MatchContext, OverlayKind, OverlayPayload, SceneCue, ScenePlayer } from "./types";
import {
  BOARD_R, BOUNDARY_R, CENTRE_Y, CONTACT_Y, PITCH_LEN, REGION_ANGLE, distToRing, fromCentre, homes, offSign, pavilionGate, regionDir, runupMs, spotToWorld, standHeightAt, type Homes,
} from "./world";

export type ActorId = string;
export type Face = { k: "yaw"; v: number } | { k: "at"; x: number; y: number } | { k: "move" };
/** "run": standing-start sprint (accelerates for `Action.acc` of the move, then top speed). */
export type Ease = "lin" | "dec" | "acc" | "smooth" | "run";

export interface Action {
  /** Clip start (ms). */
  t: number;
  clip: string;
  /** Gait used while the root is moving. */
  gait?: Gait;
  /** Upper-body overlay clip while moving (e.g. carrying the bat). */
  upper?: string;
  from: V2;
  to: V2;
  /** Root motion window (ms). */
  m0: number;
  m1: number;
  ease: Ease;
  face: Face;
  /** Shot follow-through direction −1 (leg) … 1 (off). */
  aim?: number;
  /** Mirror the clip left/right. */
  flip?: boolean;
  /** Clip playback rate. */
  rate?: number;
  /** Hidden (off camera / not in the match yet). */
  hide?: boolean;
  /** "run" ease: fraction of the move spent accelerating. */
  acc?: number;
}

export type ActorKind = "batter" | "bowler" | "keeper" | "fielder" | "umpire";
export interface Track {
  id: ActorId;
  kind: ActorKind;
  /** Player id (umpires: ""). */
  player: string;
  /** Kit: batting / bowling side / umpire. */
  side: "batting" | "bowling" | "umpire";
  /** Rig is mirrored (left-handed batter / left-arm bowler). */
  mirror: boolean;
  actions: Action[];
  /** Presentation extras: body height factor, standing height (podium) and shirt number. */
  scale?: number;
  z?: number;
  number?: number;
}

export interface CamDirective { t: number; mode: CameraMode; cut: boolean; focus?: ActorId | "ball" | "stumps0" | "stumps1" }
export interface StumpBreak { t: number; end: 0 | 1; struck: number; dirY: number }

export interface Timeline {
  seed: number;
  /** Ball release (ms from the run-up start). */
  release: number;
  /** Ball reaches the bat line (contact moment). */
  arrive: number;
  /** Bat-on-ball moment, null if the bat never touched it. */
  contact: number | null;
  /** The decisive moment (boundary crossed, stumps broken, catch, finger raised…), null for a delivery-only timeline. */
  outcome: number | null;
  /** Umpire signal time (if any). */
  signal: number | null;
  end: number;
  /** Delivery-only timeline: waits (slow motion) after arrival until the result is known. */
  pending: boolean;
  plan: DeliveryPlan;
  ball: BallSeg[];
  tracks: Track[];
  cues: { t: number; cue: SceneCue; v: number }[];
  overlays: { t: number; kind: OverlayKind; payload: OverlayPayload }[];
  cams: CamDirective[];
  stumps: StumpBreak[];
  crowd: { t: number; level: number; wave: boolean }[];
  /** Fielder sent after the ball (or making the catch). */
  chaser: ActorId | null;
  /** Short description of the sequence ("four", "caught-dive", …) – tests / dev tools. */
  kind: string;
  walkOff: number | null;
  newBatter: number | null;
  /** Fielding play shown on this ball (engine v4 play, or the one derived from a v1–v3 event), null if none. */
  fielding: FieldingPlay | null;
  /** Where `fielding` came from. */
  fieldingSource: "engine" | "derived" | null;
  /** Visual play ("beaten-dive", "chase-slide", "leap", "rope-save", "diving-stop", "misfield", "drop", "relay-catch", "direct-hit", …). */
  play: string;
  /** The decisive fielding effort (tests / dev tools): who, when, hands vs ball and the gap between them (m). */
  effort: { actor: ActorId; t: number; hands: V3; ball: V3; margin: number } | null;
  /** Wicket celebration variant ("run-away", "catch-toss", "run-out-stumps", "keeper-whoop", "hat-trick", "last-wicket"), null if none. */
  celebration: string | null;
  /** v5: bowling end of this ball (change of ends – the renderer turns the stadium dressing 180° for end 1). */
  bowlEnd: 0 | 1;
  /** v5: the striker's footwork on this ball. */
  foot: Footwork;
  /** v5: appeal shown on this ball and the on-field answer ("out" = finger, "not_out" = head shake, "tv" = referred). */
  appeal: { t: number; kind: "lbw" | "caught" | "run_out" | "stumped"; decision: "out" | "not_out" | "tv" } | null;
  /** v5: third-umpire referral staged on this ball: the stumps break at `t` at end `end`; the bat is `margin` cm short (+) / in (−). */
  referral: { t: number; end: 0 | 1; margin: number; batter: ActorId; out: boolean } | null;
  /** v5: running-call visual ("no-run" = hand up, partner sent back; "push-dive" = dive to make the extra run). */
  runCall: "no-run" | "push-dive" | null;
  /** v5: built as a provisional (reviewable) decision. */
  provisional: boolean;
}

export interface BuildInput {
  delivery: Delivery;
  ctx: MatchContext;
  event?: BallEvent | null;
  /** User swing: time relative to arrival (ms) + shot. */
  swing?: { at: number; shot: Shot; direction: Direction } | null;
  next?: MatchContext;
  hints?: { hatTrick?: boolean; lastWicket?: boolean };
  reducedMotion?: boolean;
  /** Swing helps with clouds / humidity (cosmetic). */
  swingFactor?: number;
  /** v5: footwork already chosen for the ball in flight (the event's `foot` wins once it is known). */
  foot?: Footwork;
  /**
   * v5: the decision on this ball may still be reviewed (pending REVIEW): show the appeal and the on-field decision but
   * stop before the celebration / walk-off (no WICKET / WALK_OFF / NEW_BATTER overlays).
   */
  provisional?: boolean;
  /**
   * v5: a third-umpire referral whose decision is being shown (thirdUmpire moment): the referral is staged as usual
   * and the celebration / walk-off follow REFERRAL_WAIT ms after the break.
   */
  referralDecided?: boolean;
}

/** Time from the stumps breaking to the third umpire's decision in a decided referral timeline (ms). */
export const REFERRAL_WAIT = 2600;

/** Horizontal reach (m) from a diving batter's root to the end of his bat at full stretch (diveCrease end pose). */
export const DIVE_REACH = 0.88;
/** Popping crease distance from the stumps (m). */
const CREASE = 1.22;

/** True when two deliveries describe the same ball (value equality – survives JSON round-trips). */
export function sameDelivery(a: Delivery, b: Delivery): boolean {
  return a.kind === b.kind && a.aim === b.aim && a.line === b.line && a.length === b.length
    && a.speed === b.speed && a.quality === b.quality && a.extra === b.extra && a.label === b.label;
}
const deliveryKey = (d: Delivery) => `${d.kind}|${d.aim}|${d.line}|${d.length}|${d.speed}|${d.quality}|${d.extra}|${d.label}`;

/** Seed of the delivery part (known before the result) – identical in playDelivery and resolve. */
export function deliverySeed(d: Delivery, ctx: MatchContext): number {
  return hash32(`${deliveryKey(d)}#${ctx.bowler.id}#${ctx.striker.id}`);
}

/* ------------------------------------------------------------------ builder */

const RUN_MS = 1500;
const RUN_MOVE = 1170;
const SHOT_CLIP: Record<Shot, string> = { defend: "defend", ground: "drive", loft: "loft", drive: "drive", cut: "cut", pull: "pull", sweep: "sweep" };
const aimOf = (d: Direction) => (d === "off" ? 1 : d === "leg" ? -1 : 0);

/** Track builder (also used by presentations.ts). */
export class Builder {
  tracks = new Map<ActorId, Track>();
  pos = new Map<ActorId, V2>();
  free = new Map<ActorId, number>();
  add(id: ActorId, kind: ActorKind, player: string, side: Track["side"], mirror: boolean, at: V2, clip: string, face: Face, hide = false) {
    this.tracks.set(id, { id, kind, player, side, mirror, actions: [{ t: 0, clip, from: [at[0], at[1]], to: [at[0], at[1]], m0: 0, m1: 0, ease: "lin", face, hide }] });
    this.pos.set(id, [at[0], at[1]]);
    this.free.set(id, 0);
  }
  where(id: ActorId): V2 { return this.pos.get(id) ?? [0, 0]; }
  /** Play `clip` at time t (standing where the actor is). */
  play(id: ActorId, t: number, clip: string, face: Face, o: Partial<Action> = {}) {
    const tr = this.tracks.get(id); if (!tr) return;
    const p = this.where(id);
    tr.actions.push({ t, clip, from: [p[0], p[1]], to: [p[0], p[1]], m0: t, m1: t, ease: "lin", face, ...o });
  }
  /**
   * Move to `to` starting at t with a gait (duration from the gait speed unless `ms` given), then hold `clip`.
   * Returns the arrival time.
   */
  move(id: ActorId, t: number, to: V2, gait: Gait, o: { ms?: number; clip?: string; face?: Face; ease?: Ease; upper?: string; hide?: boolean } = {}): number {
    const tr = this.tracks.get(id); if (!tr) return t;
    const p = this.where(id);
    const d = dist2(p[0], p[1], to[0], to[1]);
    // Long chases are capped (broadcast pacing): a sprint never takes more than ~3.4 s.
    const ms = o.ms ?? Math.max(120, Math.min((d / GAIT_SPEED[gait]) * 1000, gait === "sprint" || gait === "run" ? 3000 : 1e9));
    tr.actions.push({ t, clip: o.clip ?? "idle", gait, upper: o.upper, from: [p[0], p[1]], to: [to[0], to[1]], m0: t, m1: t + ms, ease: o.ease ?? "smooth", face: o.face ?? { k: "move" }, hide: o.hide });
    this.pos.set(id, [to[0], to[1]]);
    return t + ms;
  }
  /**
   * Flat-out sprint from a standing start (fielding model in fielding.ts: acceleration then top speed) to `to`.
   * Returns the arrival time.
   */
  sprint(id: ActorId, t: number, to: V2, o: { clip?: string; face?: Face; upper?: string; gait?: Gait } = {}): number {
    const tr = this.tracks.get(id); if (!tr) return t;
    const p = this.where(id);
    const d = dist2(p[0], p[1], to[0], to[1]);
    if (d < 0.05) { this.play(id, t, o.clip ?? "ready", o.face ?? { k: "move" }); return t; }
    const ms = Math.max(140, sprintMs(d));
    tr.actions.push({ t, clip: o.clip ?? "ready", gait: o.gait ?? (d > 5 ? "sprint" : "run"), upper: o.upper, from: [p[0], p[1]], to: [to[0], to[1]], m0: t, m1: t + ms, ease: "run", acc: sprintAccelFrac(d), face: o.face ?? { k: "move" } });
    this.pos.set(id, [to[0], to[1]]);
    return t + ms;
  }
  /**
   * Run from `t0` to arrive at `to` at `tArrive`: a flat-out sprint when that is what it takes (starting later if he
   * has time to spare would look like standing still, so with time in hand he runs at a matching pace instead).
   */
  runTo(id: ActorId, t0: number, tArrive: number, to: V2, o: { clip?: string; face?: Face; upper?: string } = {}): number {
    const tr = this.tracks.get(id); if (!tr) return t0;
    const p = this.where(id);
    const d = dist2(p[0], p[1], to[0], to[1]);
    const need = sprintMs(d);
    if (need >= tArrive - t0 - 150) return this.sprint(id, Math.max(t0, tArrive - need), to, o);
    const ms = tArrive - t0;
    const v = d / (ms / 1000);
    tr.actions.push({ t: t0, clip: o.clip ?? "ready", gait: v > 5.5 ? "sprint" : v > 3.2 ? "run" : "jog", upper: o.upper, from: [p[0], p[1]], to: [to[0], to[1]], m0: t0, m1: tArrive, ease: "run", acc: 0.3, face: o.face ?? { k: "move" } });
    this.pos.set(id, [to[0], to[1]]);
    return tArrive;
  }
  /** Does the actor have any action starting after `t`? – used to leave busy players alone. */
  busyAfter(id: ActorId, t: number): boolean {
    const tr = this.tracks.get(id);
    return !!tr && tr.actions.some((a) => a.t > t);
  }
  /** A clip that also moves the root (dives, delivery stride, slides). */
  lunge(id: ActorId, t: number, clip: string, to: V2, ms: number, face: Face, o: Partial<Action> = {}) {
    const tr = this.tracks.get(id); if (!tr) return;
    const p = this.where(id);
    tr.actions.push({ t, clip, from: [p[0], p[1]], to: [to[0], to[1]], m0: t, m1: t + ms, ease: "dec", face, ...o });
    this.pos.set(id, [to[0], to[1]]);
  }
}

/* ------------------------------------------------------------------ helpers */

function playerIn(ctx: MatchContext, id: string | null | undefined): ScenePlayer | null {
  if (!id) return null;
  for (const p of [ctx.striker, ctx.nonStriker, ctx.bowler, ctx.keeper, ...ctx.fielders]) if (p.id === id) return p;
  return null;
}

interface FielderHome { id: ActorId; player: string; home: V2; deep: boolean }

/** The nine fielders' world positions (context spots or the balanced field). */
export function fielderHomes(ctx: MatchContext): FielderHome[] {
  const lefty = ctx.handedness === "L";
  const fallback = fieldPositions(ctx.field ?? "balanced", 4, lefty);
  const out: FielderHome[] = [];
  for (let i = 0; i < 9; i++) {
    const f = ctx.fielders[i];
    const spot = f?.spot ?? fallback[i];
    out.push({ id: `f${i}`, player: f?.id ?? "", home: spotToWorld(spot), deep: spot.deep });
  }
  return out;
}

/** Nearest fielder (by home position) to a world point. Exposed for tests. */
export function nearestFielder(fs: FielderHome[], x: number, y: number, exclude: ActorId[] = []): FielderHome {
  let best = fs[0], bd = Infinity;
  for (const f of fs) {
    if (exclude.includes(f.id)) continue;
    const d = dist2(f.home[0], f.home[1], x, y);
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}

const at = (x: number, y: number): Face => ({ k: "at", x, y });
const yawFace = (v: number): Face => ({ k: "yaw", v });

/** Rig ids of the [bowler's-end, square-leg] umpires for a bowling end (the two umpires swap roles every over). */
export function umpireIds(end: 0 | 1 | undefined): [string, string] { return end === 1 ? ["ump-b", "ump-a"] : ["ump-a", "ump-b"]; }

/* ------------------------------------------------------------------ main */

/**
 * The ball as the on-field umpire gave it, for an event that went to DRS: the per-ball sequence shows the appeal and
 * the on-field call (out: finger, no WICKET overlay yet; not out: head shake); the drsReview moment then shows the
 * review and the final decision. Other events are returned unchanged.
 */
export function onFieldEvent(ev: BallEvent, ctx: MatchContext): BallEvent {
  const rv = ev.review;
  if (rv?.kind !== "drs") return ev;
  if (rv.onField === "not_out") return { ...ev, wicket: null, appeal: ev.appeal ?? rv.decision };
  if (ev.wicket) return ev;
  const keeperCatch = rv.decision === "caught";
  return { ...ev, runs: 0, wicket: { kind: rv.decision, batter: rv.batter, bowler: ev.bowler, fielder: keeperCatch ? ctx.keeper.id : null } };
}

export function buildTimeline(inp: BuildInput): Timeline {
  // A DRS-reviewed ball plays out as given on the field (provisional); the review moment shows the final decision.
  if (inp.event?.review?.kind === "drs" && !inp.provisional) return buildTimeline({ ...inp, event: onFieldEvent(inp.event, inp.ctx), provisional: true });
  const { delivery: d, ctx } = inp;
  const ev = inp.event ?? null;
  const off = offSign(ctx.handedness);
  const spin = ctx.bowlerType === "spin";
  const arm = ctx.bowler.arm ?? "R";
  const wk = ev?.wicket ?? null;
  const keeperUp = spin || wk?.kind === "stumped";
  const H: Homes = homes(off, arm, keeperUp);
  if (!spin) { H.bowlerMark = homes(off, arm, false).bowlerMark; }
  const seed = deliverySeed(d, ctx);
  const dRnd = mulberry(seed);
  const eSeed = ev ? hash32(`${seed}:${ev.n}:${ev.label}:${ev.total}:${ev.runs}:${wk?.kind ?? ""}:${ev.region ?? ""}:${ev.extras?.kind ?? ""}`) : seed;
  const rnd = mulberry(eSeed);
  const R = runupMs(spin);
  const plan = planDelivery(d, { off, arm, spin, bowlType: ctx.bowler.bowl, rnd: dRnd, swingFactor: inp.swingFactor });
  const A = R + plan.flight;
  const speed = Math.max(15, (d.speed / 3.6) * 0.82); // m/s after the bounce

  const b = new Builder();
  const fs = fielderHomes(ctx);
  const strikerYaw = off > 0 ? Math.PI / 2 : -Math.PI / 2;
  const striker0: V2 = [H.striker[0], H.striker[1]];

  // Cast.
  b.add("striker", "batter", ctx.striker.id, "batting", ctx.handedness === "L", striker0, "stance", yawFace(strikerYaw));
  const nsHand = ctx.nonStriker.hand ?? "R";
  b.add("nonStriker", "batter", ctx.nonStriker.id, "batting", nsHand === "L", H.nonStriker, "nsIdle", yawFace(Math.PI));
  b.add("bowler", "bowler", ctx.bowler.id, "bowling", arm === "L", H.bowlerMark, spin ? "idle" : "idle", yawFace(Math.PI));
  b.add("keeper", "keeper", ctx.keeper.id, "bowling", false, H.keeper, "keep", yawFace(0));
  // The two umpires stay at their ends: at the change of ends the bowler's-end umpire becomes the square-leg umpire.
  const bowlEnd: 0 | 1 = ctx.end === 1 ? 1 : 0;
  const [umpBowlId, umpLegId] = umpireIds(bowlEnd);
  b.add("umpBowl", "umpire", umpBowlId, "umpire", false, H.umpireBowl, "umpIdle", yawFace(Math.PI));
  b.add("umpLeg", "umpire", umpLegId, "umpire", false, H.umpireLeg, "umpIdle", at(0, 1));
  for (const f of fs) {
    const dist = dist2(f.home[0], f.home[1], 0, 0);
    const walk = dist > 14 ? Math.min(4, dist * 0.08) : 0;
    const start: V2 = walk ? [f.home[0] + (f.home[0] / dist) * walk, f.home[1] + (f.home[1] / dist) * walk] : f.home;
    b.add(f.id, "fielder", f.player, "bowling", false, start, walk ? "walkIn" : "ready", at(0, 0));
    if (walk) b.move(f.id, 0, f.home, "walk", { ms: Math.max(400, R - 250), clip: "ready", face: at(0, 0), upper: "walkIn" });
  }

  const cues: Timeline["cues"] = [];
  const overlays: Timeline["overlays"] = [];
  const cams: CamDirective[] = [{ t: 0, mode: "broadcast", cut: true }];
  const stumps: StumpBreak[] = [];
  const crowd: Timeline["crowd"] = [{ t: 0, level: 0.15, wave: false }];
  const cue = (t: number, c: SceneCue, v = 1) => cues.push({ t, cue: c, v });
  const overlay = (t: number, kind: OverlayKind, payload: OverlayPayload = {}) => overlays.push({ t, kind, payload });
  const cam = (t: number, mode: CameraMode, focus?: CamDirective["focus"], cut = true) => cams.push({ t, mode, cut, focus });

  /* ---------- run-up, delivery stride, release, follow-through */
  const strideMs = 450;
  const side = arm === "L" ? -1 : 1;
  const preStride: V2 = [H.bowlerCrease[0] + 0.25 * side, H.bowlerCrease[1] + (spin ? 1.6 : 2.6)];
  b.move("bowler", 0, preStride, spin ? "jog" : "run", { ms: R - strideMs, face: yawFace(Math.PI), ease: "lin" });
  b.lunge("bowler", R - strideMs, spin ? "bowlSpin" : "bowlPace", H.bowlerCrease, strideMs + 120, yawFace(Math.PI));
  const ftEnd: V2 = [H.bowlerCrease[0] + 1.7 * side, H.bowlerCrease[1] - (spin ? 2.5 : 5.5)];
  b.move("bowler", R + 650, ftEnd, spin ? "walk" : "jog", { ms: spin ? 900 : 1000, ease: "dec", face: yawFace(Math.PI) });
  cue(0, "runup", spin ? 0.4 : 0.8);
  cue(R, "release", d.speed / 150);
  if (plan.bounceAt !== null) cue(R + plan.bounceAt, "bounce", 0.6);
  b.play("umpBowl", Math.max(0, R - 1200), "umpWatch", yawFace(Math.PI));
  b.play("striker", R - 380, "trigger", yawFace(strikerYaw));
  // v5 footwork: down the track / back in the crease / across to the off side, before the shot (a stumping keeps
  // its own advance below).
  const foot: Footwork = ev?.foot ?? inp.foot ?? "stay";
  if (foot !== "stay" && wk?.kind !== "stumped") {
    const fTo: V2 = foot === "advance" ? [striker0[0] + 0.12 * off, striker0[1] + 0.85] : foot === "back" ? [striker0[0] + 0.06 * off, striker0[1] - 0.34] : [striker0[0] + 0.34 * off, striker0[1] + 0.04];
    const fT = foot === "advance" ? R - 450 : R - 230;
    b.move("striker", fT, fTo, "shuffle", { ms: foot === "advance" ? 600 : 320, clip: "trigger", upper: "trigger", face: yawFace(strikerYaw) });
  }
  b.move("nonStriker", R - 500, [H.nonStriker[0], H.nonStriker[1] - 2.2], "walk", { ms: 1100, clip: "backUp", face: yawFace(Math.PI), upper: "backUp" });
  b.play("keeper", A - 120, "keep", yawFace(0));

  const ball: BallSeg[] = [{ k: "held", t0: 0, t1: R, actor: "bowler", p: [H.bowlerCrease[0], H.bowlerCrease[1], 1.4] }];
  for (const s of plan.segs) ball.push(shiftSeg(s, R));
  const arrive: V3 = [plan.arrive[0], plan.arrive[1], plan.arrive[2]];

  const tl: Timeline = {
    seed: eSeed, release: R, arrive: A, contact: null, outcome: null, signal: null, end: A + 1200, pending: !ev, plan, ball, tracks: [], cues, overlays, cams, stumps, crowd,
    chaser: null, kind: "delivery", walkOff: null, newBatter: null, fielding: null, fieldingSource: null, play: "", effort: null, celebration: null, bowlEnd,
    foot, appeal: null, referral: null, runCall: null, provisional: !!inp.provisional,
  };

  /* ---------- user swing (visual) */
  const swing = inp.swing ?? null;
  const swingShot = (shot: string, aim: number, tAt: number) => {
    const clip = shot in CLIPS ? shot : "drive";
    b.play("striker", Math.max(R - 200, tAt - clipMark(clip) * 1000), clip, yawFace(strikerYaw), { aim });
  };
  if (!ev) {
    if (swing) swingShot(SHOT_CLIP[swing.shot], aimOf(swing.direction), A + swing.at);
    finish();
    return tl;
  }

  /* ---------- the decided outcome */
  const extra = ev.extras?.kind ?? null;
  const pushCall = ev.run === "push";
  /** v5 third-umpire referral on this ball (run out / stumping, out or not out). */
  const tuRef = ev.review?.kind === "third_umpire" ? ev.review : null;
  /** Dive margin (m short of the crease; negative = in) forced by a referral. */
  const diveMargin: number | null = tuRef ? tuRef.margin / 100 : null;
  const userShot = swing ? { clip: SHOT_CLIP[swing.shot], aim: aimOf(swing.direction), at: A + swing.at } : null;
  const inputShot = ev.input && "shot" in ev.input ? { clip: SHOT_CLIP[ev.input.shot], aim: aimOf(ev.input.direction), at: A } : null;
  const dir = ev.region ? regionDir(ev.region, off) : null;
  const regionAim = ev.region ? (dir![0] * off > 0.3 ? 1 : dir![0] * off < -0.3 ? -1 : 0) : 0;
  const contactPt: V3 = [arrive[0], arrive[1], arrive[2]];
  const keeperPlayer = ctx.keeper;
  const victimId = wk?.batter ?? null;
  const victimActor: ActorId | null = victimId === ev.striker ? "striker" : victimId === ev.nonStriker ? "nonStriker" : null;

  const playShot = (clip: string, aim: number) => {
    if (userShot) swingShot(userShot.clip, userShot.aim, userShot.at);
    else swingShot(clip, aim, A);
  };
  const autoShot = (): string => {
    if (inputShot) return inputShot.clip;
    if (ev.boundary === 6) return "loft";
    const short = d.length === "short" || d.length === "bouncer";
    if (ev.runs > 0 && dir) {
      const lat = dir[0] * off;
      if (lat > 0.75 && short) return "cut";
      if (lat < -0.6 && short) return "pull";
      if (lat < -0.75 && spin && rnd() < 0.5) return "sweep";
      return "drive";
    }
    return (ev.contact ?? 0) > 0.15 ? "defend" : "leave";
  };
  const shotAim = () => (inputShot ? inputShot.aim : regionAim);

  /** Keeper takes a ball that passed the bat; returns take time. */
  const keeperTakes = (from: V3, t0: number, dive = false): number => {
    const k = H.keeper;
    const kx = clamp(from[0] * (keeperUp ? 1.1 : 1.6), k[0] - 2.6, k[0] + 2.6);
    const ky = k[1] + (keeperUp ? 0.35 : 0.6);
    const dist = Math.hypot(kx - from[0], ky - from[1]);
    const ms = Math.max(110, (dist / (speed * (keeperUp ? 0.9 : 0.85))) * 1000);
    const zt = keeperUp ? clamp(from[2] + 0.1, 0.25, 1.4) : clamp(from[2] * 0.75 + 0.35, 0.3, 1.7);
    ball.push(flyTo(t0, from, [kx, ky, zt], ms));
    const tk = t0 + ms;
    if (dive && Math.abs(kx - k[0]) > 1.2) {
      b.lunge("keeper", tk - 380, "diveRight", [kx - (kx > k[0] ? 0.6 : -0.6), k[1]], 400, yawFace(0), { flip: kx < k[0] });
      cue(tk - 300, "dive");
    } else {
      b.lunge("keeper", tk - 250, "keepTake", [kx, k[1]], 220, yawFace(0));
    }
    ball.push({ k: "held", t0: tk, t1: tk + 60000, actor: "keeper", p: [kx, ky, zt] });
    cue(tk, "keeper", 0.6);
    return tk;
  };

  /**
   * Batters run `n` runs from t0; returns when the last run is complete. `victim` stops short on run n+1 (run out);
   * `safeDive` dives in at the end of the last run (a close call that he makes).
   */
  const runBetween = (n: number, t0: number, victim: ActorId | null = null, shortBy = 1.4, attemptAt = 0, safeDive: ActorId | null = null): { done: number; victimEnd: 0 | 1; attemptStart: number } => {
    // v5 "push" running call: the extra run is made with a dive at the danger (keeper's) end.
    if (pushCall && !victim && !safeDive && n >= 2 && !extra) { safeDive = endAfter("striker", n) === 0 ? "striker" : "nonStriker"; tl.runCall = "push-dive"; }
    const lanes: Record<string, number> = { striker: 0.95 * off, nonStriker: -0.95 * off };
    const ends: Record<string, 0 | 1> = { striker: 0, nonStriker: 1 };
    let t = t0;
    const total = n + (victim ? 1 : 0);
    let attemptStart = t0 + n * RUN_MS;
    for (let k = 0; k < total; k++) {
      const attempt = victim !== null && k === n;
      if (attempt && attemptAt > t) {
        // Hesitation ("yes… no… yes!") until the throw is coming in.
        t = attemptAt;
      }
      if (attempt) attemptStart = t;
      for (const id of ["striker", "nonStriker"] as const) {
        const toEnd: 0 | 1 = ends[id] === 0 ? 1 : 0;
        const ty = toEnd === 1 ? PITCH_LEN - 1.55 : 1.55;
        const sgn = toEnd === 1 ? 1 : -1;
        const short = attempt && id === victim;
        const safe = !attempt && safeDive === id && k === n - 1;
        if (short || safe) {
          // Flat out, then a full-length dive for the crease (short of it on a run out, just in on a close call). The bat
          // reaches DIVE_REACH beyond the root: `m` = metres short of the popping crease (negative = in).
          const m = diveMargin ?? (short ? shortBy * 0.45 - 0.55 : -0.8);
          const creaseY = toEnd === 1 ? PITCH_LEN - CREASE : CREASE;
          const fin: V2 = [lanes[id], creaseY - sgn * (m + DIVE_REACH)];
          void ty;
          b.move(id, t, [fin[0], fin[1] - sgn * 1.7], "sprint", { ms: RUN_MOVE - 200, ease: "lin", upper: "runCarry", clip: "runCarry", face: { k: "move" } });
          b.lunge(id, t + RUN_MOVE - 200, "diveCrease", fin, 350, { k: "move" });
          if (safe) { b.play(id, t + RUN_MOVE + 900, "getUp", { k: "move" }); }
        } else {
          b.move(id, t, [lanes[id], ty], "sprint", { ms: RUN_MOVE, ease: "smooth", upper: "runCarry", clip: "groundBat", face: { k: "move" } });
          b.play(id, t + RUN_MOVE, "groundBat", at(lanes[id], toEnd === 1 ? 0 : PITCH_LEN));
        }
        ends[id] = toEnd;
      }
      t += RUN_MS;
    }
    const victimEnd = victim ? ends[victim] : 0;
    // After the last completed run: stand and face the other end.
    if (!victim && n > 0) for (const id of ["striker", "nonStriker"] as const) b.play(id, t0 + n * RUN_MS - RUN_MS + RUN_MOVE + (safeDive === id ? 1800 : 700), "nsIdle", at(0, ends[id] === 0 ? PITCH_LEN : 0));
    return { done: t0 + n * RUN_MS - (RUN_MS - RUN_MOVE), victimEnd, attemptStart };
  };

  /** Ground hit from the contact point to `stop` (rest point); returns arrival time. */
  const groundHit = (stop: V2, v0: number, e: number, t0: number): number => {
    const D = Math.hypot(stop[0] - contactPt[0], stop[1] - contactPt[1]);
    const hopD = Math.min(D * 0.18, 6);
    const ux = (stop[0] - contactPt[0]) / Math.max(D, 0.01), uy = (stop[1] - contactPt[1]) / Math.max(D, 0.01);
    const hop: V3 = [contactPt[0] + ux * hopD, contactPt[1] + uy * hopD, 0.036];
    const hopMs = Math.max(120, Math.min((hopD / v0) * 1000 * 1.1, arcMs(contactPt[2], 0.036, contactPt[2] + 0.5)));
    ball.push(flyTo(t0, contactPt, hop, hopMs));
    const rollMs = ((2 * (D - hopD)) / (v0 * (1 + e))) * 1000;
    ball.push(rollTo(t0 + hopMs, hop, [stop[0], stop[1], 0], Math.max(150, rollMs), e));
    return t0 + hopMs + Math.max(150, rollMs);
  };

  /** Fielder throws the ball from his hand to a target point; returns arrival time. */
  const throwTo = (id: ActorId, tRelease: number, target: V3, receiver: ActorId | null, flat = false): number => {
    const p = b.where(id);
    const from: V3 = [p[0], p[1], 1.9];
    const D = Math.hypot(target[0] - from[0], target[1] - from[1]);
    const ms = Math.max(320, (D / (flat ? 44 : 34)) * 1000);
    b.play(id, tRelease - clipMark("throw") * 1000, "throw", at(target[0], target[1]));
    cue(tRelease, "throw", Math.min(1, D / 50));
    ball.push(flyTo(tRelease, from, target, ms, 0, 0, flat ? 9.81 : 12));
    const ta = tRelease + ms;
    if (receiver) {
      ball.push({ k: "held", t0: ta, t1: ta + 60000, actor: receiver, p: target });
      b.play(receiver, ta - (receiver === "keeper" ? 250 : 350), receiver === "keeper" ? "keepTake" : "catch", at(p[0], p[1]));
    }
    return ta;
  };

  const keeperToStumps = (t: number) => {
    b.move("keeper", t, [0.35 * off, -0.75], "jog", { clip: "ready", face: at(0, 10) });
  };
  const bowlerToStumps = (t: number) => {
    b.move("bowler", t, [0.6 * side, PITCH_LEN + 0.6], "run", { clip: "ready", face: at(0, 0) });
  };

  const ump = (t: number, clip: string, who: "umpBowl" | "umpLeg" = "umpBowl") => {
    b.play(who, t, clip, who === "umpBowl" ? yawFace(Math.PI) : at(0, 1));
    tl.signal = tl.signal === null ? t : Math.max(tl.signal, t);
    cue(t + 200, "umpire", 0.6);
  };

  /**
   * v5 appeal: bowler, keeper and the close catchers go up (towards the umpire), then the umpire's answer – the
   * finger, a shake of the head, or the TV sign for the third umpire. Returns when the answer is complete.
   */
  const appealTo = (tA: number, kind: "lbw" | "caught" | "run_out" | "stumped", decision: "out" | "not_out" | "tv", who: "umpBowl" | "umpLeg" = "umpBowl"): number => {
    const u = who === "umpBowl" ? H.umpireBowl : H.umpireLeg;
    if (kind === "lbw" || kind === "caught") {
      b.play("bowler", tA, "appeal", at(u[0], u[1]));
      b.play("keeper", tA + 70, "appeal", yawFace(0));
      fs.forEach((f, i) => { if (dist2(f.home[0], f.home[1], 0, 0) < 16 && !b.busyAfter(f.id, A)) b.play(f.id, tA + 90 + i * 25, "appeal", at(u[0], u[1])); });
      cue(tA, "appeal", 1);
    }
    const tD = tA + (decision === "tv" ? 900 : 700);
    if (decision === "out") ump(tD, "sigOut", who);
    else if (decision === "not_out") {
      ump(tD, "umpNotOut", who);
      if (kind === "lbw" || kind === "caught") { b.play("bowler", tD + 1700, "handsOnHead", at(0, 0)); cue(tD + 200, "groan", 0.5); }
    } else ump(tD, "sigTV", who);
    tl.appeal = { t: tA, kind, decision };
    return tD + (decision === "tv" ? 2000 : 1800);
  };

  /* ----------------- fielding (scene v3): the engine's v4 play, or one derived from a v1–v3 result */
  const fpE = eventFielding(ev);
  const v4 = isV4Fielding(ev);
  if (fpE) { tl.fielding = fpE; tl.fieldingSource = "engine"; }
  const earliest = A + SPRINT.react;
  const tmpV: V3 = [0, 0, 0];
  const bsTmp: BallSample = { visible: false, held: null, seg: -1 };
  const ballAt: BallAt = (t, out) => { sampleBall(ball, t, out, bsTmp); return out; };
  /** Scene actor of a fielding-side player id. */
  const actorOf = (pid: string | null | undefined): ActorId | null => {
    if (!pid) return null;
    if (pid === ctx.keeper.id) return "keeper";
    if (pid === ctx.bowler.id) return "bowler";
    return fs.find((f) => f.player && f.player === pid)?.id ?? null;
  };
  const playerOf = (id: ActorId): string => b.tracks.get(id)?.player ?? "";
  /** Duration (ms) of a ground hit from the contact point to `stop` (same model as groundHit). */
  const groundTime = (stop: V2, v0: number, e: number): number => {
    const D = Math.hypot(stop[0] - contactPt[0], stop[1] - contactPt[1]);
    const hopD = Math.min(D * 0.18, 6);
    const hopMs = Math.max(120, Math.min((hopD / v0) * 1000 * 1.1, arcMs(contactPt[2], 0.036, contactPt[2] + 0.5)));
    return hopMs + Math.max(150, ((2 * (D - hopD)) / (v0 * (1 + e))) * 1000);
  };
  /** Hit speed that brings the ball to `stop` after `ms` (clamped to a plausible 9–42 m/s). */
  const groundSpeedFor = (stop: V2, ms: number, e: number): number => {
    let lo = 9, hi = 42;
    for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (groundTime(stop, m, e) > ms) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  /** First moment (ms) the ball is beyond the rope, scanning [t0, t1]. */
  const crossTime = (t0: number, t1: number): number => {
    for (let t = t0; t <= t1; t += 5) { ballAt(t, tmpV); if (fromCentre(tmpV[0], tmpV[1]) >= BOUNDARY_R) return t; }
    return t1;
  };
  /** Fielder who gets closest to `pt` by `t` (flat-out sprint from his spot). */
  const fastestTo = (pt: V2, t: number): ActorId => {
    let best = fs[0].id, bd = Infinity;
    for (const f of fs) {
      const short = dist2(f.home[0], f.home[1], pt[0], pt[1]) - sprintDist(t - earliest);
      if (short < bd) { bd = short; best = f.id; }
    }
    return best;
  };
  /** Up to `count` free fielders nearest to `pt` run in as back-up, stopping `short` metres away. */
  const backUp = (pt: V2, t: number, exclude: ActorId[], short: number, count = 1): ActorId[] => {
    const out: ActorId[] = [];
    const free = fs.filter((f) => !exclude.includes(f.id) && !b.busyAfter(f.id, A)).map((f) => ({ f, d: dist2(b.where(f.id)[0], b.where(f.id)[1], pt[0], pt[1]) })).sort((x, y) => x.d - y.d);
    for (const { f, d } of free.slice(0, count)) {
      if (d < short + 3) continue;
      const p = b.where(f.id);
      const k = (d - short) / d;
      const tA = b.sprint(f.id, t + out.length * 90, [p[0] + (pt[0] - p[0]) * k, p[1] + (pt[1] - p[1]) * k], { clip: "ready" });
      b.play(f.id, tA, "ready", at(pt[0], pt[1]));
      out.push(f.id);
    }
    return out;
  };
  /** Everyone not involved turns to the ball and takes a few steps in (the whole side reacts, not just one man). */
  const reactField = (pt: V2, t: number) => {
    fs.forEach((f, i) => {
      if (b.busyAfter(f.id, A)) return;
      const p = b.where(f.id);
      const d = dist2(p[0], p[1], pt[0], pt[1]);
      if (d < 1) return;
      const k = Math.min(2.4, 0.6 + d * 0.05) / d;
      b.move(f.id, t + ((i * 53) % 220), [p[0] + (pt[0] - p[0]) * k, p[1] + (pt[1] - p[1]) * k], d > 30 ? "jog" : "walk", { ms: 850, clip: "ready", face: at(pt[0], pt[1]) });
    });
  };

  /* ----------------- no-ball / free hit flags */
  if (extra === "nb") { ump(A + 250, "sigNoBall"); overlay(A + 250, "NO_BALL"); }

  /* ----------------- cases */
  let end = A + 1500;
  if (extra === "wd") {
    tl.kind = "wide";
    playShot("leave", 0);
    const xs = ev.extras!.runs;
    if (xs >= 5) {
      // Beats the keeper and runs away to the fine boundary for four wides.
      const dirW: V2 = [Math.sign(arrive[0] || off) * 0.45, -1];
      const n = Math.hypot(dirW[0], dirW[1]); dirW[0] /= n; dirW[1] /= n;
      const L = distToRing(arrive[0], arrive[1], dirW[0], dirW[1], BOARD_R - 0.8);
      const stop: V2 = [arrive[0] + dirW[0] * L, arrive[1] + dirW[1] * L];
      b.lunge("keeper", A + 80, "diveRight", [H.keeper[0] + Math.sign(arrive[0]) * 1.4, H.keeper[1]], 400, yawFace(0), { flip: arrive[0] < 0 });
      const tStop = groundHit(stop, speed * 0.75, 0.15, A);
      const tCross = A + (tStop - A) * 0.9;
      const ch = nearestFielder(fs, stop[0], stop[1]);
      tl.chaser = ch.id;
      tl.play = chaseToRope(ch.id, [stop[0] * 0.97, stop[1] * 0.97], tCross, stop);
      tl.outcome = tCross; cue(tCross, "boundary", 0.7);
      ump(tCross + 400, "sigWide");
      overlay(tCross + 400, "WIDE", { runs: xs });
      crowd.push({ t: tCross, level: 0.6, wave: false });
      end = tCross + 2000;
    } else {
      const tk = keeperTakes(arrive, A, Math.abs(arrive[0]) > 1.2);
      tl.outcome = tk;
      if (xs > 1) { const r = runBetween(xs - 1, A + 350); end = Math.max(end, r.done + 900); }
      ump(A + 650, "sigWide");
      overlay(A + 650, "WIDE", { runs: xs });
      end = Math.max(end, A + 2300);
    }
  } else if (extra === "b" || extra === "lb") {
    const xs = ev.extras!.runs;
    tl.kind = extra === "b" ? "byes" : "leg-byes";
    const fine = -off * (rnd() < 0.5 ? 1 : 0.6);
    const dirB: V2 = [extra === "lb" ? -off * 0.7 : fine * 0.35, extra === "lb" ? -0.7 : -1];
    const nn = Math.hypot(dirB[0], dirB[1]); dirB[0] /= nn; dirB[1] /= nn;
    let t0 = A;
    if (extra === "lb") { playShot("pull", -1); cue(A, "pad", 0.5); } else {
      playShot("leave", 0);
      // The keeper only dives when it is getting away from him (a four, or a ball well wide of him); a quick single
      // bye is a fumble on his feet.
      if (xs >= 4 || Math.abs(arrive[0]) > 0.7) b.lunge("keeper", A + 60, "diveRight", [H.keeper[0] - off * 1.2, H.keeper[1]], 400, yawFace(0), { flip: off > 0 });
      else b.play("keeper", A - 280, "fumble", yawFace(0));
      t0 = A;
    }
    const L = xs >= 4 ? distToRing(arrive[0], arrive[1], dirB[0], dirB[1], BOARD_R - 0.8) : 22 + xs * 9;
    const stop: V2 = [arrive[0] + dirB[0] * L, arrive[1] + dirB[1] * L];
    const v0 = xs >= 4 ? 24 : 15;
    const tStop = groundHit(stop, v0, xs >= 4 ? 0.2 : 0, t0);
    const ch = nearestFielder(fs, stop[0], stop[1]);
    tl.chaser = ch.id;
    if (xs >= 4) {
      const ropeD = distToRing(arrive[0], arrive[1], dirB[0], dirB[1]);
      const tCross = tStop - (tStop - t0) * (1 - rollTimeFraction(ropeD / L, 0.2));
      tl.play = chaseToRope(ch.id, [stop[0] * 0.97, stop[1] * 0.97], tCross, stop);
      tl.outcome = tCross;
      cue(tCross, "four", 0.8);
      ump(tCross + 400, extra === "b" ? "sigBye" : "sigLegBye");
      overlay(tCross + 400, extra === "b" ? "BYES" : "LEG_BYES", { runs: xs });
      end = tCross + 2000;
    } else {
      const r = runBetween(xs, A + 350);
      const arriveF = b.move(ch.id, A + 250, stop, "sprint", { clip: "pickup", face: at(stop[0], stop[1]) });
      const tPick = Math.max(arriveF, tStop);
      b.play(ch.id, tPick - 300, "pickup", at(0, 0));
      ball.push({ k: "held", t0: tPick, t1: tPick + 200, actor: ch.id, p: [stop[0], stop[1], 1] });
      keeperToStumps(A + 300);
      const rel = Math.max(tPick + 200, r.done - 500);
      ball[ball.length - 1].t1 = rel;
      throwTo(ch.id, rel, [0.3 * off, -0.5, 0.9], "keeper");
      tl.outcome = r.done;
      ump(r.done + 200, extra === "b" ? "sigBye" : "sigLegBye");
      overlay(r.done + 200, extra === "b" ? "BYES" : "LEG_BYES", { runs: xs });
      end = r.done + 1900;
    }
  } else if (wk) {
    end = wicketSequence();
  } else if (ev.boundary === 6) {
    tl.kind = "six";
    tl.contact = A;
    playShot("loft", shotAim());
    cue(A, "bat", 1);
    const dd = dir ?? [0, 1];
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    let landR = 76 + rnd() * 11;
    let apex = 13 + rnd() * 6;
    // The deep fielder nearest to where it clears the rope goes for it: a leap at the rope when he can get there.
    const under: V2 = [contactPt[0] + dd[0] * (ropeD - 0.7), contactPt[1] + dd[1] * (ropeD - 0.7)];
    const ch = nearestFielder(fs, under[0], under[1]);
    const dF = dist2(ch.home[0], ch.home[1], under[0], under[1]);
    const leap = dF < 24 && rnd() < 0.8;
    if (leap) {
      // Just clears the rope into the first rows, over his fingertips by 0.3–1.2 m, with a believable hang time.
      const hT = LEAP.reach + 0.3 + rnd() * 0.9;
      let bestE = Infinity;
      for (let r = 73.5; r <= 79; r += 0.5) {
        const lD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1], r);
        const lp: V3 = [contactPt[0] + dd[0] * lD, contactPt[1] + dd[1] * lD, standHeightAt(r) + 0.5];
        for (let a = 8; a <= 26; a += 0.5) {
          const sg = flyTo(A, contactPt, lp, arcMs(contactPt[2], lp[2], a, 13), 0.18, 0, 13);
          const tr = flyTimeAtDistance(sg, ropeD);
          sampleBall([sg], A + tr, tmpV, bsTmp);
          const e = Math.abs(tmpV[2] - hT) + (tr < 2300 ? (2300 - tr) / 200 : 0);
          if (e < bestE) { bestE = e; apex = a; landR = r; }
        }
      }
    }
    const landD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1], landR);
    const land: V3 = [contactPt[0] + dd[0] * landD, contactPt[1] + dd[1] * landD, standHeightAt(landR) + 0.5];
    const ms = arcMs(contactPt[2], land[2], apex, 13);
    const seg = flyTo(A, contactPt, land, ms, 0.18, 0, 13);
    ball.push(seg);
    const tCross = A + flyTimeAtDistance(seg, ropeD);
    ball.push({ k: "hidden", t0: A + ms, t1: A + ms + 60000 });
    tl.chaser = ch.id;
    if (leap) {
      const tJump = tCross - LEAP.mark;
      const ux = (under[0] - ch.home[0]) / Math.max(dF, 1e-3), uy = (under[1] - ch.home[1]) / Math.max(dF, 1e-3);
      const run = Math.min(dF, sprintDist(tJump - 120 - earliest));
      const spot: V2 = [ch.home[0] + ux * run, ch.home[1] + uy * run];
      // Ball behind him and close → backpedal facing the bat; otherwise turn and sprint, then turn to leap.
      const outward = ux * ch.home[0] + uy * (ch.home[1] - CENTRE_Y) > 0.3 * fromCentre(ch.home[0], ch.home[1]);
      if (run > 0.3) {
        if (run < 4.5 && outward) b.move(ch.id, earliest, spot, "back", { ms: Math.max(350, Math.min(tJump - 80 - earliest, (run / 3.2) * 1000)), clip: "ready", face: at(contactPt[0], contactPt[1]) });
        else b.sprint(ch.id, Math.max(earliest, tJump - 120 - sprintMs(run)), spot, { clip: "ready" });
      }
      b.play(ch.id, tJump, "leap", at(contactPt[0], contactPt[1]));
      b.play(ch.id, tJump + 1300, "watch", at(land[0], land[1]));
      ballAt(tCross, tmpV);
      tl.effort = { actor: ch.id, t: tCross, hands: [spot[0], spot[1], LEAP.reach], ball: [tmpV[0], tmpV[1], tmpV[2]], margin: Math.hypot(tmpV[0] - spot[0], tmpV[1] - spot[1], tmpV[2] - LEAP.reach) };
      tl.play = "leap";
      reactField(under, A + 400);
      if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(Math.max(A + 600, tCross - 950), "rope", ch.id); cam(tCross + 1150, "celebration", "striker"); }
      else cam(A + 300, "overview", "ball");
    } else {
      // Out of reach: the nearest fielder chases towards the rope and watches it sail into the crowd.
      const ropeP: V2 = [contactPt[0] + dd[0] * (ropeD - 2.5), contactPt[1] + dd[1] * (ropeD - 2.5)];
      const d = dist2(ch.home[0], ch.home[1], ropeP[0], ropeP[1]);
      const run = Math.min(d, sprintDist(tCross - earliest) * 0.85);
      const k = run / Math.max(d, 1e-3);
      b.sprint(ch.id, earliest, [ch.home[0] + (ropeP[0] - ch.home[0]) * k, ch.home[1] + (ropeP[1] - ch.home[1]) * k], { clip: "watch", face: { k: "move" } });
      b.play(ch.id, tCross + 300, "watch", at(land[0], land[1]));
      tl.play = "watch-six";
      reactField(ropeP, A + 400);
      if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(A + ms + 400, "celebration", "striker"); }
      else cam(A + 300, "overview", "ball");
    }
    cue(A + 150, "whoosh", 0.7);
    tl.outcome = tCross;
    cue(tCross, "six", 1); cue(tCross + 100, "crowdBig", 1);
    overlay(tCross, "SIX", { runs: 6 });
    crowd.push({ t: A + 400, level: 0.6, wave: false }, { t: tCross, level: 1, wave: true });
    ump(Math.max(A + ms, tCross + 600) + 300, "sigSix");
    b.play("striker", A + 1300, "batCelebrate", yawFace(strikerYaw));
    b.move("nonStriker", A + 900, [H.nonStriker[0] * 0.3, PITCH_LEN * 0.55], "walk", { clip: "gloveTouch", face: at(0, 0), upper: "batWalkIn" });
    end = Math.max(A + ms, tCross + 600) + 1900;
  } else if (ev.boundary === 4) {
    tl.kind = "four";
    tl.contact = A;
    playShot(autoShot(), shotAim());
    cue(A, "bat", 0.9);
    // A four along the ground finds a gap: within the region's sector, aim where the fielders have least chance (a
    // dive is then only on when the gap really is narrow). A misfield, or a dive the commentary calls, keeps the line.
    const keepLine = fpE?.kind === "misfield" || /\bdives\b/.test(ev?.commentary ?? "");
    const dd: V2 = dir ? (keepLine ? dir : gapAim(dir)) : [0, 1];
    const L = distToRing(contactPt[0], contactPt[1], dd[0], dd[1], BOARD_R - 0.8);
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const stop: V2 = [contactPt[0] + dd[0] * L, contactPt[1] + dd[1] * L];
    const crossPt: V2 = [contactPt[0] + dd[0] * ropeD, contactPt[1] + dd[1] * ropeD];
    let tCross: number;
    let chaser: ActorId;
    if (fpE?.kind === "misfield") {
      // A fumble in the ring lets it through to the rope.
      ({ tCross, chaser } = misfieldToRope(fpE, dd, stop));
    } else {
      const tStop = groundHit(stop, 30, 0.25, A);
      tCross = crossTime(A, tStop);
      const tHop = ball[ball.length - 1].t0;
      const namedRaw = fpE?.kind === "beaten" ? actorOf(fpE.fielder) : null;
      const named = namedRaw && namedRaw.startsWith("f") ? namedRaw : null;
      // v1–v3: derive the chase; v4 with no play = nobody got near it.
      const notable = fpE ? fpE.kind === "beaten" : !v4;
      // The effort follows the physics: a fielder only dives when the ball is genuinely within a dive's reach (the
      // commentary may call the dive, widening that a little, or say he could only watch, ruling it out).
      const said = ev?.commentary ?? "";
      const called = /\bdives\b/.test(said), onlyWatch = /\bonly watch\b/.test(said);
      const diveLimit = onlyWatch ? -Infinity : called ? EFFORT.diveGapCalled : EFFORT.diveGap;
      let best: { id: ActorId; p: DivePlan; late: boolean } | null = null;
      if (notable) {
        const cands = named ? fs.filter((f) => f.id === named) : fs;
        for (const f of cands) {
          const s = chaseShortfall(f.home, ballAt, earliest, tHop, tCross - 100);
          if (s.gap > diveLimit) continue;
          // Hands at full stretch miss by the real gap (never less than a believable fingertip miss).
          const margin = Math.max(s.gap, 0.18) + rnd() * 0.18;
          const p = planBeatenDive(f.home, ballAt, earliest, tHop, tCross - 100, margin);
          if (!p) continue;
          // Prefer a fielder who reacts at once (a big wait would mean he could have stopped it).
          const late = p.start - earliest > 350;
          if (!best || (best.late && !late) || (best.late === late && p.tPass < best.p.tPass)) best = { id: f.id, p, late };
        }
      }
      if (best) {
        chaser = best.id;
        beatenDive(best.id, best.p, stop);
        tl.play = "beaten-dive";
      } else {
        chaser = named ?? fastestTo(crossPt, tCross);
        tl.play = chaseToRope(chaser, crossPt, tCross, stop, !onlyWatch);
      }
      if (!tl.fielding && notable) { tl.fielding = { kind: "beaten", fielder: playerOf(chaser) }; tl.fieldingSource = "derived"; }
      backUp(stop, A + 450, [chaser], 12);
    }
    tl.chaser = chaser;
    tl.outcome = tCross;
    cue(tCross, "four", 1); cue(tCross + 80, "crowd", 0.9);
    overlay(tCross, "FOUR", { runs: 4 });
    crowd.push({ t: tCross, level: 0.85, wave: true });
    ump(tCross + 400, "sigFour");
    b.move("striker", A + 700, [striker0[0] + 0.9 * off, 5.5], "jog", { clip: "batCelebrate", upper: "runCarry", face: { k: "move" } });
    b.move("nonStriker", A + 700, [-0.6 * off, 12], "jog", { clip: "gloveTouch", upper: "runCarry", face: at(0, 5) });
    reactField(stop, A + 300);
    if (!inp.reducedMotion) {
      const effT = tl.effort ? tl.effort.t : tCross;
      cam(A + 250, "ball", "ball", false);
      // Nobody near it: stay with the ball racing to the boards instead of cutting to a fielder who is not involved.
      if (tl.play !== "watch-four") cam(clamp(effT - 1300, A + 450, A + 900), "chase", chaser);
      cam(tCross + 1100, "celebration", "striker");
    } else cam(tCross - 200, "overview", "ball");
    end = tCross + 2300;
  } else if (ev.runs > 0) {
    tl.kind = `runs-${ev.runs}`;
    tl.contact = A;
    playShot(autoShot(), shotAim());
    cue(A, "bat", 0.5 + ev.runs * 0.1);
    end = fieldedBall(ev.runs);
  } else if (fpE?.kind === "dropped" || fpE?.kind === "diving_stop" || fpE?.kind === "run_out_chance" || fieldedDot()) {
    // A dot the fielders worked for: a dropped chance, a diving stop, a shy at the stumps or a ring stop.
    tl.kind = "dot-fielded";
    tl.contact = A;
    playShot(inputShot ? inputShot.clip : "drive", shotAim());
    cue(A, "bat", 0.45);
    end = fieldedBall(0);
    overlay(end - 700, "DOT");
  } else if (ev.appeal === "lbw" && ev.runs === 0) {
    // v5: struck on the pad in front – the appeal is turned down (or the decision is under review). The ball comes
    // off the pad towards the off / on side, never through to the stumps.
    tl.kind = "dot-pad";
    playShot(inputShot ? inputShot.clip : rnd() < 0.5 ? "defend" : "pull", inputShot ? inputShot.aim : -1);
    cue(A, "pad", 0.7);
    const pad: V3 = [arrive[0], arrive[1] - 0.12, Math.min(arrive[2], 0.62)];
    ball.push(flyTo(A, arrive, pad, 20));
    const dfl: V3 = [pad[0] + (rnd() - 0.5) * 2.2, pad[1] + 2.5 + rnd() * 2.5, 0.036];
    ball.push(flyTo(A + 20, pad, dfl, 430));
    const rest: V2 = [dfl[0] * 1.3, dfl[1] + 1.8];
    ball.push(rollTo(A + 450, dfl, [rest[0], rest[1], 0], 800, 0));
    ball.push({ k: "rest", t0: A + 1250, t1: A + 60000, p: [rest[0], rest[1], 0.036] });
    tl.outcome = A;
    end = appealTo(A + 150, "lbw", "not_out") + 300;
    overlay(end - 700, "DOT");
    b.move("bowler", end - 900, [H.bowlerCrease[0] + 1.2 * side, PITCH_LEN + 4], "walk", { clip: "idle", face: { k: "move" } });
  } else {
    // Dot ball: defended into the ground, or left / beaten through to the keeper.
    // A stumping referral needs the ball to beat the bat to the keeper (the batter played and missed).
    const stRef = tuRef?.for === "stumped" && !tuRef.out;
    const shot = inputShot ? inputShot.clip : ev.contact !== null ? autoShot() : stRef ? "drive" : rnd() < 0.6 ? "defend" : rnd() < 0.5 ? "leave" : "drive";
    playShot(shot, 0);
    if (shot === "defend" && (ev.contact === null || ev.contact > 0.1) && !stRef) {
      tl.kind = "dot-defend";
      tl.contact = A;
      cue(A, "bat", 0.3);
      const dx = (rnd() - 0.3) * 3 * off, dy = 2.5 + rnd() * 4;
      const stop: V2 = [contactPt[0] + dx, contactPt[1] + dy];
      const tStop = groundHit(stop, 6, 0, A);
      ball.push({ k: "rest", t0: tStop, t1: tStop + 60000, p: [stop[0], stop[1], 0.036] });
      // The bowler walks down and picks it up.
      const tArr = b.move("bowler", A + 600, [stop[0] + 0.4, stop[1] + 0.6], "jog", { clip: "pickup", face: at(stop[0], stop[1]) });
      b.play("bowler", Math.max(tArr, tStop), "pickup", at(stop[0], stop[1]));
      ball[ball.length - 1].t1 = Math.max(tArr, tStop) + 320;
      ball.push({ k: "held", t0: Math.max(tArr, tStop) + 320, t1: Math.max(tArr, tStop) + 60000, actor: "bowler", p: [stop[0], stop[1], 1] });
      tl.outcome = tStop;
      end = Math.min(Math.max(tArr, tStop) + 1100, A + 2600);
    } else {
      tl.kind = "dot-beaten";
      const tuSt = tuRef && tuRef.for === "stumped" && !tuRef.out ? tuRef : null;
      if (tuSt && foot !== "advance") b.move("striker", R - 250, [striker0[0], striker0[1] + 0.8], "shuffle", { ms: 520, clip: "stance", face: yawFace(strikerYaw) });
      const tk = keeperTakes(arrive, A);
      tl.outcome = tk;
      if (shot !== "leave") cue(A, "whoosh", 0.4);
      end = tk + 1300;
      if (tuSt) {
        // v5 stumping referral (not out): the keeper whips the bails off as the back foot slides home.
        const tB = tk + 280;
        b.play("keeper", tk - 120, "stump", yawFace(0));
        stumps.push({ t: tB, end: 0, struck: 0, dirY: 1 });
        cue(tB, "stumps", 0.8);
        b.move("striker", A + 60, [striker0[0], CREASE + tuSt.margin / 100 - 0.12], "back", { ms: Math.max(200, tB - A - 80), clip: "stance", face: yawFace(strikerYaw) });
        tl.referral = { t: tB, end: 0, margin: tuSt.margin, batter: "striker", out: false };
        end = Math.max(end, appealTo(tB + 150, "stumped", "tv", "umpLeg") + 200);
      } else if (ev.appeal === "caught") end = Math.max(end, appealTo(A + 180, "caught", "not_out") + 300);
    }
    overlay(end - 700, "DOT");
    b.move("bowler", end - 900, [H.bowlerCrease[0] + 1.2 * side, PITCH_LEN + 4], "walk", { clip: "idle", face: { k: "move" } });
  }

  // v5: an appeal the umpire turned down that no branch staged (bat-pad, a leg-bye shout…).
  if (ev.appeal && !wk && !tl.appeal) end = Math.max(end, appealTo(A + 180, ev.appeal, "not_out") + 300);
  // v5 running call "no run": the striker's hand goes up and the backing-up partner is sent back.
  if (ev.run === "none" && !wk && !extra && ev.runs === 0 && tl.contact !== null && !tl.referral) {
    b.play("striker", A + 320, "noRun", at(0, PITCH_LEN));
    const ns = b.where("nonStriker");
    b.move("nonStriker", A + 260, [ns[0], ns[1] - 1.3], "jog", { ms: 420, clip: "nsIdle", upper: "backUp", face: yawFace(Math.PI) });
    b.move("nonStriker", A + 760, [H.nonStriker[0], H.nonStriker[1]], "back", { ms: 1100, clip: "nsIdle", upper: "backUp", face: yawFace(Math.PI) });
    tl.runCall = "no-run";
    end = Math.max(end, A + 2200);
  }
  if (extra === "nb") overlay(end - 300, "FREE_HIT");
  end = Math.max(end, (tl.signal ?? 0) + 1900);
  tl.end = end;
  finish();
  return tl;

  /* ----------------- helpers needing closure state */

  function homeOf(id: ActorId): V2 {
    const f = fs.find((x) => x.id === id);
    return f ? f.home : b.where(id);
  }

  /**
   * Where a 1/2/3 is fielded and by whom: ones by the ring fielder nearest the ball's line, twos / threes by the
   * fielder who can cut it off soonest in the gap (flat-out sprint to the nearest point of the line). `tf` = when he
   * can be there.
   */
  function gapStop(n: number, dd: V2): { stop: V2; ch: FielderHome; tf: number } {
    if (n === 1) {
      // Fielder closest to the ball's line inside the ring.
      let best = fs[0], bd = Infinity, bs = 18;
      for (const f of fs) {
        const along = (f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1];
        if (along < 6 || along > 38) continue;
        const perp = Math.abs((f.home[0] - contactPt[0]) * dd[1] - (f.home[1] - contactPt[1]) * dd[0]);
        if (perp < bd) { bd = perp; best = f; bs = along; }
      }
      const s0: V2 = bd === Infinity ? [contactPt[0] + dd[0] * 20, contactPt[1] + dd[1] * 20] : [contactPt[0] + dd[0] * bs, contactPt[1] + dd[1] * bs];
      const ch = bd === Infinity ? nearestFielder(fs, s0[0], s0[1]) : best;
      return { stop: s0, ch, tf: earliest + sprintMs(dist2(ch.home[0], ch.home[1], s0[0], s0[1])) };
    }
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const lo = n === 2 ? 24 : ropeD - 14, hi = n === 2 ? ropeD - 8 : ropeD - 3;
    let best: FielderHome = fs[0], bt = Infinity, bl = (lo + hi) / 2;
    for (const f of fs) {
      const along = (f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1];
      const L = clamp(along, lo, hi);
      const t = sprintMs(dist2(f.home[0], f.home[1], contactPt[0] + dd[0] * L, contactPt[1] + dd[1] * L));
      if (t < bt) { bt = t; best = f; bl = L; }
    }
    return { stop: [contactPt[0] + dd[0] * bl, contactPt[1] + dd[1] * bl], ch: best, tf: earliest + bt };
  }

  function wicketSequence(): number {
    const kind = wk!.kind;
    const bowlerP = ctx.bowler;
    const fielderP = playerIn(ctx, wk!.fielder) ?? (wk!.fielder ? { id: wk!.fielder, name: wk!.fielder } : null);
    const batterP = playerIn(ctx, wk!.batter) ?? ctx.striker;
    const payload: OverlayPayload = { dismissal: kind, batter: batterP, bowler: wk!.bowler ? bowlerP : undefined, fielder: fielderP };
    let tW = A; // decisive moment
    let celebrant: ActorId = "bowler";
    let runOutEnd: 0 | 1 = 0;
    let finger = true;
    const victim: ActorId = victimActor ?? "striker";
    switch (kind) {
      case "bowled": {
        tl.kind = "bowled";
        playShot(rnd() < 0.5 ? "drive" : "defend", 0);
        cue(A, "whoosh", 0.3);
        const hit: V3 = [clamp(arrive[0], -0.1, 0.1), 0.05, clamp(arrive[2], 0.12, 0.62)];
        const ms = Math.max(50, (Math.hypot(hit[0] - arrive[0], hit[1] - arrive[1]) / speed) * 1000);
        ball.push(flyTo(A, arrive, hit, ms));
        tW = A + ms;
        const back: V3 = [hit[0] * 3 + (rnd() - 0.5), -4 - rnd() * 3, 0.036];
        ball.push(flyTo(tW, hit, back, 420));
        ball.push(rollTo(tW + 420, back, [back[0] * 1.2, back[1] - 3, 0], 900, 0));
        stumps.push({ t: tW, end: 0, struck: hit[0] < -0.04 ? -1 : hit[0] > 0.04 ? 1 : 0, dirY: -1 });
        cue(tW, "stumps", 1);
        finger = false;
        break;
      }
      case "lbw": {
        tl.kind = "lbw";
        playShot("pull", -1);
        cue(A, "pad", 0.7);
        const dfl: V3 = [arrive[0] + (rnd() - 0.5) * 1.6, arrive[1] + 3 + rnd() * 2, 0.036];
        ball.push(flyTo(A, arrive, dfl, 450));
        ball.push(rollTo(A + 450, dfl, [dfl[0] * 1.3, dfl[1] + 2, 0], 800, 0));
        b.play("bowler", A + 150, "appeal", at(H.umpireBowl[0], H.umpireBowl[1]));
        b.play("keeper", A + 200, "appeal", yawFace(0));
        cue(A + 150, "appeal", 1);
        tW = A + 1150;
        tl.appeal = { t: A + 150, kind: "lbw", decision: "out" };
        break;
      }
      case "stumped": {
        tl.kind = "stumped";
        // Down the track, beaten, stumped.
        b.move("striker", R - 250, [striker0[0], striker0[1] + 1.4], "shuffle", { ms: 650, clip: "stance", face: yawFace(strikerYaw) });
        playShot("drive", 0);
        const tk = keeperTakes(arrive, A);
        b.play("keeper", tk - 120, "stump", yawFace(0));
        tW = tk + 280;
        stumps.push({ t: tW, end: 0, struck: 0, dirY: 1 });
        cue(tW, "stumps", 0.8);
        if (tuRef) {
          // Referred: he is scrambling back and is short by the referral's margin when the bails come off.
          b.move("striker", A + 60, [striker0[0], CREASE + tuRef.margin / 100 - 0.12], "back", { ms: Math.max(200, tW - A - 60), clip: "stance", face: yawFace(strikerYaw) });
          tl.referral = { t: tW, end: 0, margin: tuRef.margin, batter: "striker", out: true };
        } else b.move("striker", A + 250, [striker0[0], striker0[1] + 0.9], "back", { ms: 600, clip: "dismissed", face: yawFace(strikerYaw) });
        break;
      }
      case "hit_wicket": {
        tl.kind = "hit-wicket";
        b.play("striker", A - clipMark("hitWicket") * 1000, "hitWicket", yawFace(strikerYaw));
        keeperTakes(arrive, A);
        tW = A + 40;
        stumps.push({ t: tW, end: 0, struck: off > 0 ? -1 : 1, dirY: -1 });
        cue(tW, "stumps", 0.6);
        tW = A + 900;
        break;
      }
      case "caught": {
        tl.contact = A;
        const fid = wk!.fielder;
        let catcher: ActorId;
        if (fid && fid === keeperPlayer.id) catcher = "keeper";
        else if (fid && fid === bowlerP.id) catcher = "bowler";
        else { const f = fs.find((x) => x.player && x.player === fid); catcher = f ? f.id : nearestFielder(fs, 25 * off, 25).id; }
        tl.chaser = catcher;
        const fpc = fpE?.kind === "catch" ? fpE : null;
        const derive = (style: CatchStyle) => { if (!tl.fielding) { tl.fielding = { kind: "catch", fielder: fid ?? playerOf(catcher), style }; tl.fieldingSource = "derived"; } };
        if (catcher === "keeper") {
          tl.kind = "caught-keeper";
          playShot("drive", 1);
          cue(A, "edge", 0.6);
          const edgeFrom: V3 = [arrive[0] + 0.1 * off, arrive[1], arrive[2]];
          tW = keeperTakes(edgeFrom, A, rnd() < 0.45);
          tl.play = "keeper-catch";
          // Caught behind: the bowler is up appealing as the keeper takes it.
          b.play("bowler", tW + 60, "appeal", at(H.umpireBowl[0], H.umpireBowl[1]));
          cue(tW + 60, "appeal", 0.8);
          tl.appeal = { t: tW + 60, kind: "caught", decision: "out" };
          derive("keeper");
          if (!inp.reducedMotion) cam(tW + 150, "closeup", "keeper");
        } else if (catcher === "bowler") {
          tl.kind = "caught-bowler";
          playShot("drive", 0);
          cue(A, "bat", 0.6);
          const bp = b.where("bowler");
          const cp: V3 = [bp[0] + (rnd() - 0.5) * 1.5, bp[1] - 0.6, 0.9 + rnd() * 0.8];
          const ms = Math.max(350, (Math.hypot(cp[0] - contactPt[0], cp[1] - contactPt[1]) / 22) * 1000);
          ball.push(flyTo(A, contactPt, cp, ms));
          tW = A + ms;
          b.lunge("bowler", tW - 350, "catch", [cp[0], cp[1] + 0.4], 300, at(0, 0));
          ball.push({ k: "held", t0: tW, t1: tW + 60000, actor: "bowler", p: cp });
          tl.play = "caught-and-bowled";
          derive("caught_and_bowled");
        } else {
          const f = fs.find((x) => x.id === catcher)!;
          const fd = Math.hypot(f.home[0] - contactPt[0], f.home[1] - contactPt[1]);
          const close = fd < 22;
          const deep = fd > 40;
          let style: CatchStyle;
          if (fpc && fpc.style !== "keeper" && fpc.style !== "caught_and_bowled") style = fpc.style;
          else {
            const r = rnd();
            const nearRope = fromCentre(f.home[0], f.home[1]) > 52;
            style = deep ? (nearRope && r < 0.5 ? "boundary" : r < 0.8 ? "running" : "regulation") : close ? (r < 0.6 ? "diving" : "regulation") : r < 0.35 ? "diving" : r < 0.65 ? "running" : "regulation";
          }
          if (style === "diving" && deep) style = "running";
          if (style === "boundary" && fromCentre(f.home[0], f.home[1]) < 42) style = "running";
          if (style === "running" && close) style = "diving";
          derive(style);
          if (style === "boundary") {
            playShot("loft", regionAimFor(f.home[0], f.home[1]));
            cue(A, "bat", 0.8);
            tW = boundaryCatch(f, fpc !== null);
          } else if (style === "running") {
            playShot(deep ? "loft" : "drive", regionAimFor(f.home[0], f.home[1]));
            cue(A, "bat", 0.7);
            tW = runningCatch(f);
          } else {
            const dive = style === "diving";
            // Catch point: the fielder's lateral offset (relative to the line from the bat).
            const ux = (f.home[0] - contactPt[0]) / fd, uy = (f.home[1] - contactPt[1]) / fd;
            const lat = (rnd() < 0.5 ? -1 : 1) * (dive ? 2.4 + rnd() * 1.2 : deep ? 4 + rnd() * 6 : rnd() * 1.2);
            const along = deep ? -3 - rnd() * 5 : 0;
            const cx = f.home[0] + -uy * lat + ux * along, cy = f.home[1] + ux * lat + uy * along;
            const high = !dive && deep;
            const cz = dive ? 0.55 : high ? 2.05 : 1.15;
            const cp: V3 = [cx, cy, cz];
            const apex = close ? Math.max(cz, contactPt[2]) + 0.6 : deep ? 9 + rnd() * 3 : 3.2 + rnd() * 2.5;
            const ms = close ? Math.max(380, (fd / 26) * 1000) : arcMs(contactPt[2], cz, apex, deep ? 13 : 11);
            ball.push(flyTo(A, contactPt, cp, ms, deep ? 0.12 : 0, 0, deep ? 13 : close ? 9.81 : 11));
            tW = A + ms;
            playShot(deep ? "loft" : "drive", close ? 1 : regionAimFor(cx, cy));
            cue(A, close ? "edge" : "bat", 0.7);
            const face = at(0, 0);
            if (dive) {
              // Approach so the dive covers the last ~1.6 m.
              const sgn = lat > 0 ? 1 : -1;
              const pre: V2 = [cx - (-uy * sgn) * 1.6, cy - (ux * sgn) * 1.6];
              const tA = b.move(catcher, A + 120, pre, "shuffle", { ms: Math.max(150, Math.min(ms - 420, 700)), clip: "ready", face });
              const yaw = yawTo(pre[0], pre[1], 0, 0);
              const rx = Math.cos(yaw), ry = -Math.sin(yaw);
              const toRight = (cx - pre[0]) * rx + (cy - pre[1]) * ry > 0;
              b.lunge(catcher, Math.max(tA, tW - 380), "diveRight", [cx + (toRight ? 0.4 : -0.4) * rx, cy + (toRight ? 0.4 : -0.4) * ry], 420, face, { flip: !toRight });
              cue(tW - 300, "dive", 0.8);
              b.play(catcher, tW + 950, "sideUp", face);
              tl.kind = "caught-dive";
              tl.play = "diving-catch";
            } else {
              const tA = b.move(catcher, A + 200, [cx, cy], deep ? "sprint" : "run", { clip: high ? "catchHigh" : "catch", face: deep ? at(contactPt[0], contactPt[1]) : face });
              b.play(catcher, Math.max(tA, tW - 350), high ? "catchHigh" : "catch", face);
              tl.kind = deep ? "caught-deep" : "caught";
              tl.play = deep ? "deep-catch" : "catch";
            }
            ball.push({ k: "held", t0: tW, t1: tW + 60000, actor: catcher, p: cp });
            if (!inp.reducedMotion) { if (!close) cam(A + 250, "ball", "ball", false); cam(Math.max(A + 300, tW - 600), "closeup", catcher); }
          }
          const fpos = b.where(catcher);
          tl.effort = { actor: catcher, t: tW, hands: [fpos[0], fpos[1], 1], ball: ballAt(tW, [0, 0, 0]), margin: 0 };
        }
        cue(tW, "catch", 1);
        celebrant = catcher;
        break;
      }
      case "run_out": {
        tl.kind = "run-out";
        tl.contact = A;
        playShot(autoShot() === "leave" ? "drive" : autoShot(), shotAim());
        cue(A, "bat", 0.5);
        const fid = wk!.fielder;
        let fielderId: ActorId;
        if (fid && fid === bowlerP.id) fielderId = "bowler";
        else { const f = fs.find((x) => x.player && x.player === fid); fielderId = f ? f.id : nearestFielder(fs, (dir ? dir[0] : 0.4 * off) * 25, (dir ? dir[1] : 0.9) * 25 + 1).id; }
        tl.chaser = fielderId;
        const roc = fpE?.kind === "run_out_chance" ? fpE : null;
        // Direct hit, or a throw to the keeper / bowler who whips the bails off.
        const direct = fielderId === "bowler" ? true : roc ? roc.direct : rnd() < 0.6;
        if (!tl.fielding) { tl.fielding = { kind: "run_out_chance", fielder: fid ?? playerOf(fielderId), direct, hit: true }; tl.fieldingSource = "derived"; }
        const fh = fielderId === "bowler" ? b.where("bowler") : fs.find((x) => x.id === fielderId)!.home;
        const fdist = Math.hypot(fh[0] - contactPt[0], fh[1] - contactPt[1]);
        const dd: V2 = fdist > 0.5 ? [(fh[0] - contactPt[0]) / fdist, (fh[1] - contactPt[1]) / fdist] : [0, 1];
        const stopD = Math.max(5, fdist - 2.5);
        const stop: V2 = [contactPt[0] + dd[0] * stopD, contactPt[1] + dd[1] * stopD];
        const tStop = groundHit(stop, 30, 0.35, A);
        // Which end does the victim run to on the fatal run? (striker starts at end 0.)
        const startEnd = victim === "striker" ? 0 : 1;
        const endY = ((startEnd + ev!.runs + 1) % 2 === 1 ? 1 : 0) === 1 ? PITCH_LEN : 0;
        const breakDelay = direct ? 0 : 230;
        const tgt: V3 = direct ? [0, endY, 0.42] : endY > 5 ? [0.45 * side, PITCH_LEN + 0.5, 0.95] : [0.3 * off, -0.5, 0.9];
        const D = Math.hypot(tgt[0] - stop[0], tgt[1] - stop[1]);
        const thrMs = Math.max(320, (D / 44) * 1000);
        const relNat = tStop + 350;
        const r = runBetween(ev!.runs, A + 380, victim, 1.3, relNat + thrMs + breakDelay + 150 - RUN_MOVE);
        // A referral is decided on the freeze frame: the bails come off as the dive lands, short by the margin.
        const tHit = r.attemptStart + RUN_MOVE + (tuRef ? 180 : -150);
        const rel = Math.max(relNat, tHit - breakDelay - thrMs);
        // The receiver is over the stumps before the throw (keeper / bowler).
        if (r.victimEnd === 0) keeperToStumps(A + 300); else if (fielderId !== "bowler") bowlerToStumps(A + 900);
        b.move(fielderId, A + 180, [stop[0] + dd[0] * 0.6, stop[1] + dd[1] * 0.6], "run", { clip: "pickup", face: at(stop[0], stop[1]) });
        b.play(fielderId, Math.max(A + 300, tStop - 320), "pickup", at(stop[0], stop[1]));
        ball.push({ k: "held", t0: tStop, t1: rel, actor: fielderId, p: [stop[0], stop[1], 1] });
        const receiver: ActorId | null = direct ? null : r.victimEnd === 0 ? "keeper" : "bowler";
        const ta = throwTo(fielderId, rel, tgt, receiver, true);
        const tBreak = ta + breakDelay;
        stumps.push({ t: tBreak, end: r.victimEnd, struck: 0, dirY: endY > 5 ? 1 : -1 });
        if (direct) {
          const pass: V3 = [0.4, endY + (endY > 5 ? 4 : -4), 0.036];
          ball.push(flyTo(ta, tgt, pass, 350));
          ball.push(rollTo(ta + 350, pass, [pass[0], pass[1] + (endY > 5 ? 3 : -3), 0], 700, 0));
          tl.play = "direct-hit";
        } else {
          b.play(receiver!, tBreak - clipMark("breakStumps") * 1000, "breakStumps", at(0, endY));
          tl.play = "relay-break";
        }
        cue(tBreak, "stumps", 1);
        tl.effort = { actor: direct ? fielderId : receiver!, t: tBreak, hands: [0, endY, 0.42], ball: ballAt(tBreak, [0, 0, 0]), margin: 0 };
        backUp([0, endY + (endY > 5 ? 12 : -12)], rel - 800, [fielderId], 1);
        if (!inp.reducedMotion && fdist > 12) cam(A + 300, "chase", fielderId);
        celebrant = fielderId;
        runOutEnd = r.victimEnd;
        tW = tBreak + 700;
        if (tuRef) tl.referral = { t: tBreak, end: r.victimEnd, margin: tuRef.margin, batter: victim, out: true };
        break;
      }
    }
    // v5: referred to the third umpire (the decision comes in the thirdUmpire moment), or a provisional on-field
    // decision that may be reviewed – the sequence stops before the celebration and the walk-off.
    if ((tuRef && !inp.referralDecided) || inp.provisional) {
      tl.outcome = tW;
      if (tuRef) {
        const who = kind === "stumped" || runOutEnd === 0 ? "umpLeg" : "umpBowl";
        const tEnd = appealTo(tW - 450, kind === "stumped" ? "stumped" : "run_out", "tv", who);
        b.play(victim, tW + 200, "watch", { k: "yaw", v: victim === "striker" ? strikerYaw : Math.PI });
        crowd.push({ t: tW, level: 0.7, wave: false });
        cue(tW + 60, "crowd", 0.8);
        if (!inp.reducedMotion) cam(tW + 150, "wicket", runOutEnd === 1 ? "stumps1" : "stumps0");
        return Math.max(tEnd, tW + 2200);
      }
      if (finger) ump(tW - 50, "sigOut", kind === "stumped" ? "umpLeg" : "umpBowl");
      if (tl.appeal) tl.appeal.decision = "out";
      else tl.appeal = { t: tW - 400, kind: kind === "lbw" ? "lbw" : "caught", decision: "out" };
      b.play(celebrant, tW + 250, "fistPump", at(0, CENTRE_Y));
      b.play(victim, tW + 200, "dismissed", { k: "yaw", v: victim === "striker" ? strikerYaw : Math.PI });
      crowd.push({ t: tW, level: 0.85, wave: false });
      cue(tW + 60, "crowdBig", 0.8);
      if (!inp.reducedMotion) cam(tW + 300, "celebration", celebrant);
      return tW + 2600;
    }
    // A referral whose answer is known (the thirdUmpire moment): the TV sign, then the decision REFERRAL_WAIT later.
    if (tuRef) {
      appealTo(tW - 450, kind === "stumped" ? "stumped" : "run_out", "tv", kind === "stumped" || runOutEnd === 0 ? "umpLeg" : "umpBowl");
      tW += REFERRAL_WAIT;
      finger = false;
    }
    // Decision, the fielding side's celebration, walk-off, new batter.
    if (finger) ump(tW - 50, "sigOut", kind === "stumped" ? "umpLeg" : "umpBowl");
    tl.outcome = tW;
    overlay(tW, "WICKET", payload);
    cue(tW + 60, "crowdBig", 0.9);
    const rm = inp.reducedMotion;
    const hat = !!inp.hints?.hatTrick, lastW = !!inp.hints?.lastWicket;
    crowd.push({ t: tW, level: hat || lastW ? 1 : 0.9, wave: hat || lastW });
    if (hat || lastW) cue(tW + 400, "crowdBig", 1);
    const cel = celebrate(kind, tW, celebrant, !!rm, hat, lastW, runOutEnd);
    // Batter: reaction, then the walk towards the pavilion (head down, bat under the arm).
    b.play(victim, tW + 150, "dismissed", { k: "yaw", v: victim === "striker" ? strikerYaw : Math.PI });
    const partner = victim === "striker" ? "nonStriker" : "striker";
    if (!rm && kind === "run_out") b.play(partner, tW + 300, "handsOnHead", at(b.where(victim)[0], b.where(victim)[1]));
    const gate = pavilionGate(bowlEnd);
    const vp = b.where(victim);
    // He starts his walk while the fielders celebrate; the camera stays on them until the huddle has formed.
    const walkStart = tW + (rm ? 900 : 1500);
    const pavCut = Math.max(walkStart, cel.end);
    const toGate = Math.hypot(gate[0] - vp[0], gate[1] - vp[1]);
    const walkTo: V2 = [vp[0] + ((gate[0] - vp[0]) / toGate) * 6, vp[1] + ((gate[1] - vp[1]) / toGate) * 6];
    b.move(victim, walkStart, walkTo, "walk", { clip: "dismissed", upper: "batTuck", face: { k: "move" } });
    tl.walkOff = walkStart;
    overlay(walkStart, "WALK_OFF", { batter: batterP });
    if (kind === "bowled" && !rm) cam(tW + 250, "wicket", "stumps0");
    if (kind === "run_out" && !rm) cam(tW - 900, "wicket", stumps[stumps.length - 1]?.end === 1 ? "stumps1" : "stumps0");
    if (rm) cam(tW + 300, "celebration", celebrant);
    cam(pavCut + 50, "pavilion", victim);
    let endT = pavCut + 1300;
    // Incoming batter (if the UI told us who it is).
    const nx = inp.next;
    if (nx) {
      const known = new Set([ev!.striker, ev!.nonStriker]);
      const incoming = [nx.striker, nx.nonStriker].find((p) => !known.has(p.id));
      if (incoming) {
        const tIn = pavCut + (rm ? 900 : 1100);
        const startP: V2 = [vp[0] + (gate[0] - vp[0]) * 0.45, vp[1] + (gate[1] - vp[1]) * 0.45];
        b.add("incoming", "batter", incoming.id, "batting", incoming.hand === "L", startP, "batWalkIn", { k: "move" }, true);
        b.tracks.get("incoming")!.actions.push({ t: tIn, clip: "batWalkIn", gait: "walk", upper: "batWalkIn", from: startP, to: [vp[0] + (gate[0] - vp[0]) * 0.3, vp[1] + (gate[1] - vp[1]) * 0.3], m0: tIn, m1: tIn + 4000, ease: "lin", face: { k: "move" } });
        cam(tIn, "pavilion", "incoming");
        overlay(tIn + 150, "NEW_BATTER", { player: incoming, team: nx.teams?.batting ?? ctx.teams?.batting });
        tl.newBatter = tIn;
        endT = tIn + (rm ? 1100 : 1400);
      }
    }
    return endT;
  }

  /* ----------------- fielding plays (scene v3) */

  /** Forward full-length dive that the ball beats by `p.margin` at full stretch; he gets up and watches it go. */
  function beatenDive(id: ActorId, p: DivePlan, stop: V2) {
    b.sprint(id, p.start, p.takeoff);
    b.lunge(id, p.tTakeoff, "diveFwd", [p.takeoff[0] + p.dir[0] * DIVE_FWD.len, p.takeoff[1] + p.dir[1] * DIVE_FWD.len], DIVE_FWD.ms, { k: "move" });
    cue(p.tTakeoff + 140, "dive", 0.8);
    b.play(id, p.tTakeoff + 1450, "getUp", at(stop[0], stop[1]));
    b.play(id, p.tTakeoff + 2350, "watch", at(stop[0], stop[1]));
    tl.effort = { actor: id, t: p.tPass, hands: [p.hands[0], p.hands[1], 0.15], ball: [p.ball[0], p.ball[1], p.ball[2]], margin: p.margin };
  }

  /**
   * Direction (within ±14° of `base`, i.e. the same region) that a hard-hit ground ball beats the field by the most:
   * for each fielder, the closest his hands can get at full stretch (sprint from reaction + forward dive) to the ball
   * on its way to the rope. A little randomness keeps fours from all splitting the same two fielders.
   */
  function gapAim(base: V2): V2 {
    const span = diveSpan(DIVE_FWD), v0 = 30, e = 0.25;
    let best: V2 = base, bestScore = -Infinity;
    for (let deg = -14; deg <= 14; deg += 2) {
      const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      const u: V2 = [base[0] * c - base[1] * sn, base[0] * sn + base[1] * c];
      const ropeD = distToRing(contactPt[0], contactPt[1], u[0], u[1]);
      const hopD = Math.min(ropeD * 0.18, 6), Lr = Math.max(1, ropeD - hopD);
      const decel = (v0 * v0 * (1 - e * e)) / (2 * Lr);
      let score = Infinity;
      for (const f of fs) {
        for (let sAlong = hopD; sAlong <= ropeD; sAlong += 1.5) {
          const sr = sAlong - hopD;
          const t = A + 150 + (1000 * (v0 - Math.sqrt(Math.max(0, v0 * v0 - 2 * decel * sr)))) / decel;
          const x = contactPt[0] + u[0] * sAlong, y = contactPt[1] + u[1] * sAlong;
          const g = dist2(f.home[0], f.home[1], x, y) - sprintDist(t - DIVE_FWD.mark - earliest) - span;
          if (g < score) score = g;
        }
      }
      score += rnd() * 1.2 - Math.abs(deg) * 0.02;
      if (score > bestScore) { bestScore = score; best = u; }
    }
    return best;
  }

  /**
   * No dive is on: the chaser's effort matches how close he can really get when it crosses the rope.
   *  - he arrives with the ball (within a slide's reach): flat-out sprint and a slide at the rope – "chase-slide";
   *  - he is a few metres short: sprints, sees it is gone, eases up and watches it hit the boards – "chase-ease";
   *  - hopelessly far (a ring fielder as it races past): a couple of steps and he watches it go – "watch-four".
   */
  function chaseToRope(id: ActorId, C: V2, tCross: number, stop: V2, allowSlide = true): string {
    const h = b.where(id);
    const D = dist2(h[0], h[1], C[0], C[1]);
    const ux = (C[0] - h[0]) / Math.max(D, 1e-3), uy = (C[1] - h[1]) / Math.max(D, 1e-3);
    // How far short he is at the moment it crosses if he goes flat out at once (the slide covers ~2.8 m).
    const short = D - 1.2 - sprintDist(tCross - earliest);
    ballAt(tCross, tmpV);
    const ballX = tmpV[0], ballY = tmpV[1], ballZ = tmpV[2];
    if (short > EFFORT.noChase || D < 3) {
      const P: V2 = [h[0] + ux * Math.min(2.5, D * 0.5), h[1] + uy * Math.min(2.5, D * 0.5)];
      b.move(id, earliest + 60, P, "jog", { ms: 900, clip: "watch", ease: "dec", face: at(stop[0], stop[1]) });
      tl.effort = { actor: id, t: tCross, hands: [P[0], P[1], 1], ball: [ballX, ballY, ballZ], margin: Math.hypot(ballX - P[0], ballY - P[1]) };
      return "watch-four";
    }
    if (!allowSlide || short > EFFORT.slideGap) {
      // Flat out until it is clearly gone (earlier the further behind he is), then pulls up over a few strides.
      const tGive = Math.max(earliest + 700, tCross - 450 - clamp((short - EFFORT.slideGap) * 45, 0, 1000));
      const run = Math.max(0, Math.min(D - 3.5, sprintDist(tGive - earliest)));
      const P: V2 = [h[0] + ux * run, h[1] + uy * run];
      const tArr = b.sprint(id, earliest, P, { clip: "ready" });
      const ease = Math.min(3.2, Math.max(0.8, D - run - 1.5));
      const Q: V2 = [P[0] + ux * ease, P[1] + uy * ease];
      b.move(id, tArr, Q, "jog", { ms: 950, clip: "watch", ease: "dec", face: at(stop[0], stop[1]) });
      tl.effort = { actor: id, t: tCross, hands: [Q[0], Q[1], 1], ball: [ballX, ballY, ballZ], margin: Math.hypot(ballX - Q[0], ballY - Q[1]) };
      return "chase-ease";
    }
    const run = Math.min(D - 1.2, sprintDist(tCross - 300 - earliest));
    if (run < 1.5) {
      b.move(id, earliest, [h[0] + ux * 1.5, h[1] + uy * 1.5], "jog", { ms: 700, clip: "watch", face: at(stop[0], stop[1]) });
      return "watch-four";
    }
    const P: V2 = [h[0] + ux * run, h[1] + uy * run];
    const tArr = b.sprint(id, Math.max(earliest, tCross - 300 - sprintMs(run)), P);
    const slideTo: V2 = [P[0] + ux * 2.2, P[1] + uy * 2.2];
    b.lunge(id, tArr, "slide", slideTo, 600, { k: "move" });
    cue(tArr + 120, "dive", 0.6);
    b.play(id, tArr + 1350, "sideUp", at(stop[0], stop[1]));
    b.play(id, tArr + 2250, "watch", at(stop[0], stop[1]));
    ballAt(tCross, tmpV);
    const hx = slideTo[0] + ux * 0.6, hy = slideTo[1] + uy * 0.6;
    tl.effort = { actor: id, t: tCross, hands: [hx, hy, 0.15], ball: [tmpV[0], tmpV[1], tmpV[2]], margin: Math.hypot(tmpV[0] - hx, tmpV[1] - hy) };
    return "chase-slide";
  }

  /** Four off a misfield: straight at a ring fielder, through his hands, he turns and chases it to the rope. */
  function misfieldToRope(fp: Extract<FieldingPlay, { kind: "misfield" }>, dd: V2, stop: V2): { tCross: number; chaser: ActorId } {
    const id = actorOf(fp.fielder);
    const f = (id && fs.find((x) => x.id === id)) || ringFielder(dd);
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const along = clamp((f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1], 9, ropeD - 12);
    const Hm: V2 = [contactPt[0] + dd[0] * along, contactPt[1] + dd[1] * along];
    const tH = fumbleAt(f.id, Hm, 24);
    // Through him and on to the boards.
    ball.push(rollTo(tH, [Hm[0], Hm[1], 0.036], [stop[0], stop[1], 0], Math.max(900, (dist2(Hm[0], Hm[1], stop[0], stop[1]) / 16) * 1000), 0.2));
    const tStop = ball[ball.length - 1].t1;
    const tCross = crossTime(tH, tStop);
    const tTurn = tH + 650;
    const C: V2 = [stop[0] * 0.95, CENTRE_Y + (stop[1] - CENTRE_Y) * 0.95];
    const tArr = b.sprint(f.id, tTurn, C);
    b.play(f.id, Math.min(tArr, tCross + 400), "handsOnHead", at(stop[0], stop[1]));
    tl.play = "misfield-four";
    return { tCross, chaser: f.id };
  }

  /**
   * The ball runs at fielder `id` to point `Hm` (hit speed ~v0, slowed so he gets there); he goes down to gather and
   * it squirts through. Returns the fumble time.
   */
  function fumbleAt(id: ActorId, Hm: V2, v0: number): number {
    const p = b.where(id);
    const toH = dist2(p[0], p[1], Hm[0], Hm[1]);
    const need = sprintMs(toH) + 250;
    const tNat = A + groundTime(Hm, v0, 0.45);
    const tH = Math.max(tNat, earliest + need);
    groundHit(Hm, tH > tNat ? groundSpeedFor(Hm, tH - A, 0.45) : v0, 0.45, A);
    const tGot = ball[ball.length - 1].t1;
    // He gets in line, a stride behind where the ball arrives.
    const behind: V2 = toH > 0.6 ? [Hm[0] + ((p[0] - Hm[0]) / toH) * 0.5, Hm[1] + ((p[1] - Hm[1]) / toH) * 0.5] : [p[0], p[1]];
    if (toH > 0.6) b.sprint(id, Math.max(earliest, tGot - 250 - sprintMs(toH)), behind, { clip: "ready", face: at(contactPt[0], contactPt[1]), gait: toH < 4 ? "shuffle" : "run" });
    b.play(id, tGot - clipMark("fumble") * 1000, "fumble", at(contactPt[0], contactPt[1]));
    cue(tGot, "pickup", 0.3);
    tl.chaser = id;
    tl.effort = { actor: id, t: tGot, hands: [Hm[0], Hm[1], 0.1], ball: [Hm[0], Hm[1], 0.036], margin: 0 };
    return tGot;
  }

  /** Ring fielder closest to the ball's line (8–40 m out). */
  function ringFielder(dd: V2): FielderHome {
    let best: FielderHome | null = null, bd = Infinity;
    for (const f of fs) {
      const along = (f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1];
      if (along < 7 || along > 40) continue;
      const perp = Math.abs((f.home[0] - contactPt[0]) * dd[1] - (f.home[1] - contactPt[1]) * dd[0]);
      if (perp < bd) { bd = perp; best = f; }
    }
    return best ?? nearestFielder(fs, contactPt[0] + dd[0] * 22, contactPt[1] + dd[1] * 22);
  }

  /** Ends after n completed runs: striker starts at end 0. */
  function endAfter(id: "striker" | "nonStriker", n: number): 0 | 1 {
    const s0 = id === "striker" ? 0 : 1;
    return ((s0 + n) % 2) as 0 | 1;
  }

  /**
   * Fielder `id` has the ball in hand at `tHold` (at `pt`) and returns it: to the end the batters finish at, timed
   * against their running (keeper / bowler take it over the stumps, a back-up fielder runs behind).
   */
  function returnThrow(id: ActorId, tHold: number, n: number, rDone: number, pt: V2, minHold = 320): number {
    const toKeeper = n % 2 === 0 || pt[1] < 10;
    if (toKeeper) keeperToStumps(Math.max(A + 300, tHold - 1600)); else bowlerToStumps(Math.max(A + 1100, tHold - 1600));
    const target: V3 = toKeeper ? [0.3 * off, -0.55, 0.9] : [0.5 * side, PITCH_LEN + 0.4, 1.1];
    const D = Math.hypot(target[0] - pt[0], target[1] - pt[1]);
    const rel = Math.max(tHold + minHold, rDone + 120 - Math.max(320, (D / 28) * 1000));
    ball.push({ k: "held", t0: tHold, t1: rel, actor: id, p: [pt[0], pt[1], 1] });
    const ta = throwTo(id, rel, target, toKeeper ? "keeper" : "bowler");
    backUp(toKeeper ? [-2 * off, -16] : [1.5 * side, PITCH_LEN + 14], rel - 700, [id], 0.5);
    b.move(id, ta + 400, homeOf(id), "walk", { clip: "ready", face: at(0, 0) });
    return ta;
  }

  /**
   * A shy at the stumps on a close run (run_out_chance with hit = false, or a derived near miss): the throw arrives a
   * moment after the diving batter is home. Direct → it misses the stumps by a hand and runs on to the back-up man;
   * not direct → the keeper / bowler gathers a fraction late.
   */
  function shyAtStumps(id: ActorId, tHold: number, endT: 0 | 1, rDone: number, pt: V2, direct: boolean, ref: { margin: number; batter: ActorId } | null = null): number {
    const endY = endT === 1 ? PITCH_LEN : 0;
    if (endT === 0) keeperToStumps(A + 300); else bowlerToStumps(A + 700);
    if (ref) {
      // Referral: the throw breaks the stumps a moment after the dive lands (he is in by the margin).
      const tgt: V3 = direct ? [0, endY, 0.42] : endT === 0 ? [0.3 * off, -0.55, 0.9] : [0.5 * side, PITCH_LEN + 0.4, 1.1];
      const Dr = Math.hypot(tgt[0] - pt[0], tgt[1] - pt[1]);
      const flyR = Math.max(320, (Dr / (direct ? 44 : 34)) * 1000);
      const delay = direct ? 0 : 230;
      const relR = Math.max(tHold + 260, rDone + 200 - delay - flyR);
      ball.push({ k: "held", t0: tHold, t1: relR, actor: id, p: [pt[0], pt[1], 1] });
      const receiver: ActorId | null = direct ? null : endT === 0 ? "keeper" : "bowler";
      const taR = throwTo(id, relR, tgt, receiver, direct);
      const tB = taR + delay;
      stumps.push({ t: tB, end: endT, struck: 0, dirY: endT === 1 ? 1 : -1 });
      if (direct) {
        const ux = (tgt[0] - pt[0]) / Dr, uy = (tgt[1] - pt[1]) / Dr;
        const pass: V3 = [tgt[0] + ux * 4, tgt[1] + uy * 4, 0.036];
        ball.push(flyTo(taR, tgt, pass, 220));
        ball.push(rollTo(taR + 220, pass, [pass[0] + ux * 5, pass[1] + uy * 5, 0], 900, 0));
      } else b.play(receiver!, tB - clipMark("breakStumps") * 1000, "breakStumps", at(0, endY));
      cue(tB, "stumps", 1);
      tl.referral = { t: tB, end: endT, margin: ref.margin, batter: ref.batter, out: false };
      appealTo(tB + 200, "run_out", "tv", endT === 0 ? "umpLeg" : "umpBowl");
      tl.play = direct ? "direct-hit-safe" : "relay-break-safe";
      tl.effort = { actor: direct ? id : receiver!, t: tB, hands: [0, endY, 0.42], ball: [tgt[0], tgt[1], tgt[2]], margin: 0 };
      if (!inp.reducedMotion) cam(Math.max(relR - 250, A + 900), "wicket", endT === 1 ? "stumps1" : "stumps0");
      return taR;
    }
    // A direct shy that misses passes a hand's width beside the stumps, square to the line of the throw (a throw from
    // square of the wicket misses in front of / behind them, not through them).
    const miss = (rnd() < 0.5 ? -1 : 1) * (0.28 + rnd() * 0.22);
    const tdx = -pt[0], tdy = endY - pt[1], tdn = Math.hypot(tdx, tdy) || 1;
    const target: V3 = direct ? [(-tdy / tdn) * miss, endY + (tdx / tdn) * miss, 0.45] : endT === 0 ? [0.3 * off, -0.55, 0.9] : [0.5 * side, PITCH_LEN + 0.4, 1.1];
    const D = Math.hypot(target[0] - pt[0], target[1] - pt[1]);
    const fly = Math.max(320, (D / (direct ? 44 : 34)) * 1000);
    const rel = Math.max(tHold + 260, rDone + 140 - fly);
    ball.push({ k: "held", t0: tHold, t1: rel, actor: id, p: [pt[0], pt[1], 1] });
    let ta: number;
    if (direct) {
      ta = throwTo(id, rel, target, null, true);
      // On past the stumps to the man backing up (or the keeper).
      const ux = (target[0] - pt[0]) / D, uy = (target[1] - pt[1]) / D;
      const rest: V2 = [target[0] + ux * 14, target[1] + uy * 14];
      ball.push(flyTo(ta, target, [target[0] + ux * 4, target[1] + uy * 4, 0.036], 160));
      ball.push(rollTo(ta + 160, [target[0] + ux * 4, target[1] + uy * 4, 0.036], [rest[0], rest[1], 0], 1100, 0));
      const ids = backUp(rest, rel - 900, [id], 1.2);
      const catcher = ids[0];
      if (catcher) { ball.push({ k: "held", t0: ta + 1260, t1: ta + 60000, actor: catcher, p: [rest[0], rest[1], 1] }); b.play(catcher, ta + 950, "pickup", at(rest[0], rest[1])); }
      else ball.push({ k: "rest", t0: ta + 1260, t1: ta + 60000, p: [rest[0], rest[1], 0.036] });
      cue(ta, "whoosh", 0.6);
      tl.play = "direct-miss";
    } else {
      ta = throwTo(id, rel, target, endT === 0 ? "keeper" : "bowler");
      tl.play = "throw-late";
    }
    cue(ta + 80, "groan", 0.6);
    tl.effort = { actor: id, t: ta, hands: [0, endY, 0.45], ball: [target[0], target[1], target[2]], margin: Math.hypot(target[0], target[1] - endY) };
    if (!inp.reducedMotion) cam(Math.max(rel - 250, A + 900), "wicket", endT === 1 ? "stumps1" : "stumps0");
    return ta;
  }

  /** A derived (v1–v3) dot that was struck into the ring: is there a fielder to stop it? */
  function fieldedDot(): boolean {
    const e = ev!;
    return !!e.region && e.region !== "the keeper" && e.region !== "the bowler" && (e.contact ?? 0) > 0.3 && e.region in REGION_ANGLE;
  }

  /** Runs (or a worked dot) with whatever fielding play the event carries (or one derived from it). Returns the end time. */
  function fieldedBall(n: number): number {
    const dd0: V2 = dir ? [dir[0], dir[1]] : [0.5 * off, 0.86];
    const nn = Math.hypot(dd0[0], dd0[1]); dd0[0] /= nn; dd0[1] /= nn;
    const fp = fpE;
    // v5: a close run-out call sent upstairs and given not out – staged as a shy that breaks the stumps just after
    // the dive (or the sent-back batter's dive) lands.
    const tuNo = tuRef && !tuRef.out && tuRef.for === "run_out" ? tuRef : null;
    if (tuNo) {
      const roc = fp?.kind === "run_out_chance" ? fp : null;
      return n > 0 ? routine(n, dd0, { direct: roc ? roc.direct : true, fielder: roc ? roc.fielder : null }, tuNo) : ringStop(dd0, tuNo);
    }
    switch (fp?.kind) {
      case "boundary_save": return ropeSave(n, fp, dd0);
      case "diving_stop": return divingStop(n, fp.fielder, dd0);
      case "misfield": return misfield(n, fp, dd0);
      case "dropped": return droppedCatch(n, fp, dd0);
      case "run_out_chance": return routine(n, dd0, { direct: fp.direct, fielder: fp.fielder });
    }
    if (!v4) {
      // v1–v3: add the effort the old events could not describe (cosmetic; the result is unchanged).
      const r = rnd();
      if (n === 0) return r < 0.16 ? divingStop(0, null, dd0) : ringStop(dd0);
      if (n === 1 && r < 0.18) return routine(n, dd0, { direct: rnd() < 0.65, fielder: null });
      if (n === 1 && r < 0.24) return divingStop(1, null, dd0);
    }
    return n === 0 ? ringStop(dd0) : routine(n, dd0, null);
  }

  /** Routine gather-and-throw for 1/2/3 (sliding pick-ups in the deep), optionally a shy at the stumps. */
  function routine(n: number, dd: V2, shy: { direct: boolean; fielder: string | null } | null, ref: Extract<NonNullable<BallEvent["review"]>, { kind: "third_umpire" }> | null = null): number {
    const gs = gapStop(Math.max(1, n), dd);
    const stop = gs.stop;
    let ch = gs.ch;
    const named = shy?.fielder ? actorOf(shy.fielder) : null;
    if (named && named.startsWith("f")) ch = fs.find((f) => f.id === named)!;
    // The ball runs into the gap and he cuts it off: it arrives as he does (never faster than a hit can travel).
    const e = n <= 1 ? 0.25 : 0.15;
    const v0n = n <= 1 ? 18 : 27;
    const tf = earliest + sprintMs(dist2(ch.home[0], ch.home[1], stop[0], stop[1]));
    const tNat = A + groundTime(stop, v0n, e);
    const tStop = groundHit(stop, tf - 120 > tNat ? groundSpeedFor(stop, tf - 120 - A, e) : v0n, e, A);
    tl.chaser = ch.id;
    const toKeeper = n % 2 === 0 || stop[1] < 10;
    const endT: 0 | 1 = ref ? ref.end : toKeeper ? 0 : 1;
    const diver: "striker" | "nonStriker" | null = shy && n > 0 ? (endAfter("striker", n) === endT ? "striker" : "nonStriker") : null;
    const r = runBetween(n, A + 380, null, 1.4, 0, diver);
    // Deep twos / threes: a sliding pick-up at the end of the sprint (slide continues the run).
    const hD = dist2(ch.home[0], ch.home[1], stop[0], stop[1]);
    // Only after a long, hard run (cutting it off before the rope); otherwise a normal pick-up on the move.
    const slide = n >= 2 && hD > 10 && rnd() < 0.45;
    const pre: V2 = slide ? [stop[0] - ((stop[0] - ch.home[0]) / hD) * 1.8, stop[1] - ((stop[1] - ch.home[1]) / hD) * 1.8] : stop;
    const tArr = b.sprint(ch.id, slide ? Math.max(earliest, tStop - 380 - sprintMs(hD - 1.8)) : earliest, pre, { clip: "ready" });
    let tPick: number;
    if (slide) { b.lunge(ch.id, tArr, "slide", stop, 420, { k: "move" }); cue(tArr + 100, "dive", 0.5); tPick = Math.max(tArr + 380, tStop); tl.play = "slide-pickup"; }
    else { tPick = Math.max(tArr, tStop); b.play(ch.id, tPick - 320, "pickup", at(0, 0)); tl.play = "gather"; }
    cue(tPick, "pickup", 0.4);
    backUp(stop, A + 500, [ch.id], 9);
    let ta: number;
    if (shy && n > 0) {
      ta = shyAtStumps(ch.id, tPick + (n >= 3 ? 380 : 250), endT, r.done, stop, shy.direct, ref ? { margin: ref.margin, batter: diver! } : null);
      if (!tl.fielding) { tl.fielding = { kind: "run_out_chance", fielder: playerOf(ch.id), direct: shy.direct, hit: false }; tl.fieldingSource = "derived"; }
    } else ta = returnThrow(ch.id, tPick + (n >= 3 ? 380 : 250), n, r.done, stop, 0);
    tl.outcome = r.done;
    overlay(r.done + 100, "RUNS", { runs: n });
    reactField(stop, A + 350);
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); if (!shy) cam(Math.max(r.done - 900, A + 1200), "broadcast", undefined, false); }
    return Math.max(ta, r.done) + 700;
  }

  /** A dot driven into the ring: the fielder moves across, gathers low and lobs it back. */
  function ringStop(dd: V2, ref: Extract<NonNullable<BallEvent["review"]>, { kind: "third_umpire" }> | null = null): number {
    const f = ringFielder(dd);
    const along = clamp((f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1], 8, 40);
    const foot: V2 = [contactPt[0] + dd[0] * along, contactPt[1] + dd[1] * along];
    const px = f.home[0] - foot[0], py = f.home[1] - foot[1], perp = Math.hypot(px, py);
    const lat = Math.min(perp, 0.6);
    const Hm: V2 = perp > 1e-3 ? [f.home[0] - (px / perp) * lat, f.home[1] - (py / perp) * lat] : foot;
    const tStop = groundHit(Hm, 17, 0.35, A);
    tl.chaser = f.id;
    b.move(f.id, earliest, [Hm[0] + (px / Math.max(perp, 1e-3)) * 0.3, Hm[1] + (py / Math.max(perp, 1e-3)) * 0.3], "shuffle", { ms: Math.max(250, Math.min(700, tStop - earliest - 300)), clip: "ready", face: at(contactPt[0], contactPt[1]) });
    b.play(f.id, tStop - clipMark("catchLow") * 1000, "catchLow", at(contactPt[0], contactPt[1]));
    cue(tStop, "pickup", 0.35);
    if (ref) {
      // Referral on a dot: a batter backing up / setting off is sent back and dives home as the shy hits.
      const endY = ref.end === 1 ? PITCH_LEN : 0;
      const dv: "striker" | "nonStriker" = ref.end === 0 ? "striker" : "nonStriker";
      const sg = ref.end === 1 ? 1 : -1;
      const lane = dv === "striker" ? 0.95 * off : -0.95 * off;
      const creaseY = ref.end === 1 ? PITCH_LEN - CREASE : CREASE;
      b.move(dv, A + 200, [lane, creaseY - sg * 3.2], "run", { ms: 700, clip: "runCarry", upper: "runCarry", face: { k: "move" } });
      const tgt: V3 = [0, endY, 0.42];
      const Dr = Math.hypot(tgt[0] - Hm[0], tgt[1] - Hm[1]);
      const flyR = Math.max(320, (Dr / 44) * 1000);
      const landMin = A + 950 + 500 + 350;
      const relR = Math.max(tStop + 380, landMin + 40 - flyR);
      ball.push({ k: "held", t0: tStop, t1: relR, actor: f.id, p: [Hm[0], Hm[1], 1] });
      const taR = throwTo(f.id, relR, tgt, null, true);
      const land = taR - 40;
      const fin: V2 = [lane, creaseY - sg * (ref.margin / 100 + DIVE_REACH)];
      b.move(dv, land - 850, [fin[0], fin[1] - sg * 1.7], "sprint", { ms: 500, ease: "lin", upper: "runCarry", clip: "runCarry", face: { k: "move" } });
      b.lunge(dv, land - 350, "diveCrease", fin, 350, { k: "move" });
      b.play(dv, land + 1100, "getUp", { k: "move" });
      stumps.push({ t: taR, end: ref.end, struck: 0, dirY: sg });
      cue(taR, "stumps", 1);
      const ux = (tgt[0] - Hm[0]) / Dr, uy = (tgt[1] - Hm[1]) / Dr;
      const pass: V3 = [tgt[0] + ux * 4, tgt[1] + uy * 4, 0.036];
      ball.push(flyTo(taR, tgt, pass, 220));
      ball.push(rollTo(taR + 220, pass, [pass[0] + ux * 5, pass[1] + uy * 5, 0], 900, 0));
      tl.chaser = f.id;
      tl.outcome = taR;
      tl.play = "direct-hit-safe";
      tl.referral = { t: taR, end: ref.end, margin: ref.margin, batter: dv, out: false };
      tl.effort = { actor: f.id, t: taR, hands: [0, endY, 0.42], ball: [tgt[0], tgt[1], tgt[2]], margin: 0 };
      if (!tl.fielding) { tl.fielding = { kind: "run_out_chance", fielder: f.player, direct: true, hit: false }; tl.fieldingSource = "derived"; }
      if (!inp.reducedMotion) cam(Math.max(relR - 250, A + 900), "wicket", ref.end === 1 ? "stumps1" : "stumps0");
      return appealTo(taR + 200, "run_out", "tv", ref.end === 0 ? "umpLeg" : "umpBowl");
    }
    const toKeeper = f.home[1] < 12;
    const target: V3 = toKeeper ? [H.keeper[0], H.keeper[1] + 0.5, 1.0] : [b.where("bowler")[0], b.where("bowler")[1] - 0.5, 1.3];
    const rel = tStop + 750;
    ball.push({ k: "held", t0: tStop, t1: rel, actor: f.id, p: [Hm[0], Hm[1], 1] });
    const ta = throwTo(f.id, rel, target, toKeeper ? "keeper" : "bowler");
    tl.outcome = tStop;
    tl.play = "ring-stop";
    reactField(Hm, A + 350);
    return Math.min(Math.max(ta + 500, tStop + 1600), A + 3600);
  }

  /** Sideways diving stop in the ring (hands meet the ball at full stretch), up, and the throw in. */
  function divingStop(n: number, pid: string | null, dd: V2): number {
    const named = actorOf(pid);
    const f = (named && fs.find((x) => x.id === named)) || ringFielder(dd);
    const along = clamp((f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1], 8, 40);
    const foot: V2 = [contactPt[0] + dd[0] * along, contactPt[1] + dd[1] * along];
    const px = f.home[0] - foot[0], py = f.home[1] - foot[1], perp = Math.hypot(px, py);
    // The ball goes past him at a dive's length (redirected by a few degrees if it was straight at him).
    const nx = perp > 1e-3 ? px / perp : -dd[1], ny = perp > 1e-3 ? py / perp : dd[0];
    const lat = perp < 2.6 ? 1.75 + rnd() * 0.45 : perp;
    const Hm: V2 = [f.home[0] - nx * lat, f.home[1] - ny * lat];
    const span = DIVE_SIDE.len * (1 - (1 - DIVE_SIDE.mark / DIVE_SIDE.ms) ** 2) + DIVE_SIDE.reach;
    const need = sprintMs(Math.max(0, dist2(f.home[0], f.home[1], Hm[0], Hm[1]) - span));
    const tNat = A + groundTime(Hm, 27, 0.6);
    const tH = Math.max(tNat, earliest + need + DIVE_SIDE.mark + 60);
    groundHit(Hm, tH > tNat ? groundSpeedFor(Hm, tH - A, 0.6) : 27, 0.6, A);
    const tGot = ball[ball.length - 1].t1;
    const plan = planDivingStop(f.home, Hm, tGot, earliest);
    if (plan.run > 0.2) b.sprint(f.id, plan.start, plan.takeoff, { clip: "ready", face: at(contactPt[0], contactPt[1]), gait: plan.run < 4 ? "shuffle" : "run" });
    const yaw = yawTo(plan.takeoff[0], plan.takeoff[1], contactPt[0], contactPt[1]);
    const toRight = (Hm[0] - plan.takeoff[0]) * Math.cos(yaw) + (Hm[1] - plan.takeoff[1]) * -Math.sin(yaw) > 0;
    b.lunge(f.id, plan.tTakeoff, "diveRight", [plan.takeoff[0] + plan.dir[0] * DIVE_SIDE.len, plan.takeoff[1] + plan.dir[1] * DIVE_SIDE.len], DIVE_SIDE.ms, at(contactPt[0], contactPt[1]), { flip: !toRight });
    cue(plan.tTakeoff + 120, "dive", 0.8);
    cue(tGot, "pickup", 0.6);
    tl.chaser = f.id;
    tl.play = "diving-stop";
    tl.effort = { actor: f.id, t: tGot, hands: [Hm[0], Hm[1], 0.2], ball: [Hm[0], Hm[1], 0.036], margin: 0 };
    if (!tl.fielding) { tl.fielding = { kind: "diving_stop", fielder: f.player, saved: 1 }; tl.fieldingSource = "derived"; }
    const r = runBetween(n, A + (n ? 520 : 380));
    b.play(f.id, tGot + 700, "sideUp", at(contactPt[0], contactPt[1]));
    const ta = returnThrow(f.id, tGot, n, n ? r.done : tGot + 1500, Hm, 1450);
    tl.outcome = n ? r.done : tGot;
    if (n) overlay(r.done + 100, "RUNS", { runs: n });
    reactField(Hm, A + 350);
    crowd.push({ t: tGot + 100, level: 0.55, wave: false });
    cue(tGot + 150, "crowd", 0.6);
    if (!inp.reducedMotion) { if (along > 15) cam(A + 250, "ball", "ball", false); cam(Math.max(A + 300, tGot - 650), "closeup", f.id); cam(tGot + 1200, "broadcast", undefined, false); }
    return Math.max(ta, n ? r.done : 0) + 700;
  }

  /** Misfield: through the hands, he turns, chases, gathers and throws while they take the extra run(s). */
  function misfield(n: number, fp: Extract<FieldingPlay, { kind: "misfield" }>, dd: V2): number {
    const id = actorOf(fp.fielder);
    const f = (id && fs.find((x) => x.id === id)) || ringFielder(dd);
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const along = clamp((f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1], 8, ropeD - 6 - 5 * Math.max(1, fp.extra));
    const Hm: V2 = [contactPt[0] + dd[0] * along, contactPt[1] + dd[1] * along];
    const tH = fumbleAt(f.id, Hm, 22);
    // Squirts on, slightly off line, further for every extra run given away.
    const a = Math.atan2(dd[0], dd[1]) + (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.25);
    const len = 6 + Math.max(1, fp.extra) * 5 + rnd() * 3;
    const rest: V2 = [Hm[0] + Math.sin(a) * len, Hm[1] + Math.cos(a) * len];
    const rollMs = 700 + len * 45;
    ball.push(rollTo(tH, [Hm[0], Hm[1], 0.036], [rest[0], rest[1], 0], rollMs, 0));
    const tRest = tH + rollMs;
    const tTurn = tH + 600;
    const tArr = b.sprint(f.id, tTurn, [rest[0] - Math.sin(a) * 0.6, rest[1] - Math.cos(a) * 0.6], { clip: "ready" });
    const tPick = Math.max(tArr, tRest) + 120;
    b.play(f.id, tPick - 320, "pickup", at(0, 0));
    cue(tPick, "pickup", 0.4);
    const r = runBetween(n, A + 380);
    const ta = returnThrow(f.id, tPick, n, r.done, rest, 260);
    backUp(rest, tH + 200, [f.id], 6);
    tl.outcome = r.done;
    tl.play = "misfield";
    overlay(r.done + 100, "RUNS", { runs: n });
    cue(tH + 120, "groan", 0.5);
    reactField(rest, A + 350);
    if (!inp.reducedMotion) { cam(Math.max(A + 250, tH - 700), "closeup", f.id); cam(tH + 500, "chase", f.id); cam(Math.max(tPick + 600, r.done - 900), "broadcast", undefined, false); }
    return Math.max(ta, r.done) + 700;
  }

  /**
   * Boundary save: racing for the rope, the deep fielder slides in and flicks it back inside a stride from the rope;
   * his momentum takes him over, a team-mate picks it up and throws while they run `n`.
   */
  function ropeSave(n: number, fp: Extract<FieldingPlay, { kind: "boundary_save" }>, dd0: V2): number {
    const rope0 = distToRing(contactPt[0], contactPt[1], dd0[0], dd0[1]);
    const S0: V2 = [contactPt[0] + dd0[0] * (rope0 - 1.25), contactPt[1] + dd0[1] * (rope0 - 1.25)];
    const named = actorOf(fp.fielder);
    const f = (named && fs.find((x) => x.id === named)) || nearestFielder(fs, S0[0], S0[1]);
    // The line within ±14° of the region (the engine picks a deep fielder within 30° of it) that makes him sprint
    // flat out to get there: the feasible save point with the least time in hand.
    let dd: V2 = dd0, bestSlack = Infinity;
    const a0 = Math.atan2(dd0[0], dd0[1]);
    for (let k = -14; k <= 14; k++) {
      const a = a0 + (k * Math.PI) / 180;
      const da: V2 = [Math.sin(a), Math.cos(a)];
      const rd = distToRing(contactPt[0], contactPt[1], da[0], da[1]);
      const Sa: V2 = [contactPt[0] + da[0] * (rd - 1.25), contactPt[1] + da[1] * (rd - 1.25)];
      const reach = sprintDist(A + groundTime(Sa, 34, 0.35) - 450 - earliest) + 2.4;
      const slack = reach - dist2(f.home[0], f.home[1], Sa[0], Sa[1]);
      if (slack >= 0.5 && slack < bestSlack) { bestSlack = slack; dd = da; }
    }
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const S: V2 = [contactPt[0] + dd[0] * (ropeD - 1.25), contactPt[1] + dd[1] * (ropeD - 1.25)];
    // Approach line: from his spot towards the save point; the slide covers the last 2.4 m, flick at the clip mark.
    let ax = S[0] - f.home[0], ay = S[1] - f.home[1];
    const aD = Math.hypot(ax, ay);
    if (aD < 3) { ax = dd[0]; ay = dd[1]; } else { ax /= aD; ay /= aD; }
    const slideLen = 2.75;
    const atMark = slideLen * (1 - (1 - 450 / 700) ** 2);
    const Q: V2 = [S[0] - ax * atMark, S[1] - ay * atMark];
    const runD = dist2(f.home[0], f.home[1], Q[0], Q[1]);
    const tSlide0 = earliest + sprintMs(runD);
    const tS0 = tSlide0 + 450;
    // Hit hard enough that he has to sprint for it (up to a 42 m/s drive); slower only if he is far away.
    const tFast = A + groundTime(S, 42, 0.35);
    const tS = Math.max(tS0, tFast);
    groundHit(S, groundSpeedFor(S, tS - A, 0.35), 0.35, A);
    const tGot = ball[ball.length - 1].t1;
    const tSlide = tGot - 450;
    const back = 8 + rnd() * 4;
    const lat = (rnd() - 0.5) * 6;
    const R1: V2 = [S[0] - dd[0] * back - dd[1] * lat, S[1] - dd[1] * back + dd[0] * lat];
    const R2: V2 = [R1[0] - dd[0] * 2.5, R1[1] - dd[1] * 2.5];
    const mateList = fs.filter((x) => x.id !== f.id && !b.busyAfter(x.id, A)).map((x) => ({ x, d: dist2(x.home[0], x.home[1], R2[0], R2[1]) })).sort((p, q) => p.d - q.d);
    const mate = mateList[0] && earliest + 250 + sprintMs(mateList[0].d) < tGot + 2200 ? mateList[0].x : null;
    // Slide in: flick it back for a converging team-mate, or keep it in with the hands when he is on his own.
    b.runTo(f.id, earliest, tSlide, Q);
    b.lunge(f.id, tSlide, mate ? "slideFlick" : "slide", [Q[0] + ax * slideLen, Q[1] + ay * slideLen], 700, { k: "move" });
    cue(tSlide + 120, "dive", 0.9);
    tl.effort = { actor: f.id, t: tGot, hands: [S[0], S[1], 0.1], ball: [S[0], S[1], 0.036], margin: 0 };
    const r = runBetween(n, A + 380);
    let ta: number;
    if (mate) {
      // Flicked back infield for the team-mate converging behind him.
      ball.push(flyTo(tGot, [S[0], S[1], 0.1], [R1[0], R1[1], 0.036], 650, 0, 0, 9.81));
      ball.push(rollTo(tGot + 650, [R1[0], R1[1], 0.036], [R2[0], R2[1], 0], 700, 0));
      const tRest = tGot + 1350;
      const pArr = b.runTo(mate.id, earliest + 250, tRest - 150, R2, { clip: "ready" });
      const tPick = Math.max(pArr, tRest) + 80;
      b.play(mate.id, tPick - 320, "pickup", at(0, 0));
      b.play(f.id, tSlide + 1500, "sideUp", at(R1[0], R1[1]));
      ta = returnThrow(mate.id, tPick, n, r.done, R2, 260);
      tl.play = "rope-save-relay";
      if (!inp.reducedMotion) cam(tGot + 1100, "chase", mate.id);
    } else {
      // Nobody near: he keeps it in with the slide, springs up and returns it himself.
      const sEnd = b.where(f.id);
      b.play(f.id, tSlide + 950, "sideUp", at(0, CENTRE_Y));
      ta = returnThrow(f.id, tGot, n, r.done, sEnd, 1350);
      tl.play = "rope-save";
    }
    tl.chaser = f.id;
    tl.outcome = r.done;
    overlay(r.done + 100, "RUNS", { runs: n });
    crowd.push({ t: tGot + 50, level: 0.8, wave: false });
    cue(tGot + 60, "crowdBig", 0.7);
    reactField(R2, A + 350);
    if (!inp.reducedMotion) {
      cam(A + 250, "ball", "ball", false);
      cam(clamp(tSlide - 1500, A + 500, A + 1100), "chase", f.id);
      cam(tSlide - 350, "rope", f.id);
      cam(Math.max(tGot + 2300, r.done - 900), "broadcast", undefined, false);
    }
    return Math.max(ta, r.done) + 700;
  }

  /** A chance goes down: into the hands and out (or through a full-length dive), heads in hands all round. */
  function droppedCatch(n: number, fp: Extract<FieldingPlay, { kind: "dropped" }>, dd: V2): number {
    let id = actorOf(fp.fielder) ?? nearestFielder(fs, contactPt[0] + dd[0] * 25, contactPt[1] + dd[1] * 25).id;
    if (id === "bowler") id = nearestFielder(fs, b.where("bowler")[0], b.where("bowler")[1]).id;
    let cp: V3;
    let tW: number;
    const face = at(0, 0);
    if (id === "keeper") {
      // Edge that the keeper spills.
      cue(A, "edge", 0.6);
      const edgeFrom: V3 = [arrive[0] + 0.1 * off, arrive[1], arrive[2]];
      tW = keeperTakes(edgeFrom, A, fp.chance === "hard");
      ball.pop(); // not held: it pops out of the gloves
      ballAt(tW, tmpV);
      cp = [tmpV[0], tmpV[1], tmpV[2]];
    } else {
      const f = fs.find((x) => x.id === id)!;
      const fd = Math.hypot(f.home[0] - contactPt[0], f.home[1] - contactPt[1]);
      const ux = (f.home[0] - contactPt[0]) / fd, uy = (f.home[1] - contactPt[1]) / fd;
      const close = fd < 22, deep = fd > 40;
      const hard = fp.chance === "hard";
      const lat = (rnd() < 0.5 ? -1 : 1) * (hard ? 2.3 + rnd() * 0.6 : fp.chance === "regulation" ? 0.5 + rnd() * 0.8 : rnd() * 0.3);
      const cz = hard ? 0.6 : deep ? 1.9 : 1.2;
      cp = [f.home[0] - uy * lat, f.home[1] + ux * lat, cz];
      const apex = close ? Math.max(cz, contactPt[2]) + 0.6 : deep ? 9 + rnd() * 3 : 3.2 + rnd() * 2;
      const ms = close ? Math.max(380, (fd / 26) * 1000) : arcMs(contactPt[2], cz, apex, deep ? 13 : 11);
      ball.push(flyTo(A, contactPt, cp, ms, deep ? 0.12 : 0, 0, deep ? 13 : close ? 9.81 : 11));
      tW = A + ms;
      cue(A, close ? "edge" : "bat", 0.7);
      if (hard) {
        const pre: V2 = [cp[0] + uy * Math.sign(lat) * 1.6 * 1, cp[1] - ux * Math.sign(lat) * 1.6];
        const tA = b.move(id, A + 120, pre, "shuffle", { ms: Math.max(150, Math.min(ms - 420, 600)), clip: "ready", face });
        const yaw = yawTo(pre[0], pre[1], 0, 0);
        const toRight = (cp[0] - pre[0]) * Math.cos(yaw) + (cp[1] - pre[1]) * -Math.sin(yaw) > 0;
        b.lunge(id, Math.max(tA, tW - 380), "diveRight", [cp[0], cp[1]], 420, face, { flip: !toRight });
        cue(tW - 300, "dive", 0.8);
        b.play(id, tW + 900, "sideUp", face);
      } else {
        b.move(id, A + 200, [cp[0] - ux * 0.3, cp[1] - uy * 0.3], deep ? "run" : "shuffle", { clip: "ready", face });
        b.play(id, tW - clipMark("dropCatch") * 1000, "dropCatch", face);
      }
    }
    // Out of the hands and onto the turf.
    const sa = rnd() * Math.PI * 2;
    const spill: V2 = [cp[0] + Math.sin(sa) * (0.9 + rnd() * 0.8), cp[1] + Math.cos(sa) * (0.9 + rnd() * 0.8)];
    ball.push(flyTo(tW, cp, [spill[0], spill[1], 0.036], 480, 0, 0, 9.81));
    const rest: V2 = [spill[0] + Math.sin(sa) * 1.2, spill[1] + Math.cos(sa) * 1.2];
    ball.push(rollTo(tW + 480, [spill[0], spill[1], 0.036], [rest[0], rest[1], 0], 600, 0));
    const tRest = tW + 1080;
    tl.chaser = id;
    tl.play = "drop";
    tl.effort = { actor: id, t: tW, hands: [cp[0], cp[1], cp[2]], ball: [cp[0], cp[1], cp[2]], margin: 0 };
    cue(tW, "catch", 0.5); cue(tW + 120, "groan", 1);
    crowd.push({ t: tW + 100, level: 0.75, wave: false });
    // Bowler and keeper: hands on heads.
    b.play("bowler", tW + 250, "handsOnHead", at(cp[0], cp[1]));
    if (id !== "keeper") b.play("keeper", tW + 450, "handsOnHead", at(cp[0], cp[1]));
    // Batters: a scampered run or two while he recovers (or stay put).
    const r = runBetween(n, tW + 200);
    let endT: number;
    if (id === "keeper") {
      b.play("keeper", tW + 200, "handsOnHead", yawFace(0));
      endT = Math.max(tRest + 1900, n ? r.done + 800 : 0);
      ball.push({ k: "rest", t0: tRest, t1: tRest + 60000, p: [rest[0], rest[1], 0.036] });
    } else if (n > 0) {
      const tArr = b.sprint(id, tW + 950, rest, { clip: "ready" });
      const tPick = Math.max(tArr, tRest) + 100;
      b.play(id, tPick - 320, "pickup", at(0, 0));
      const ta = returnThrow(id, tPick, n, r.done, rest, 250);
      b.play(id, ta + 200, "handsOnHead", at(0, 0));
      endT = Math.max(ta, r.done) + 900;
    } else {
      b.play(id, tW + 1350, "handsOnHead", at(0, 0));
      ball.push({ k: "rest", t0: tRest, t1: tW + 2700, p: [rest[0], rest[1], 0.036] });
      const tArr = b.move(id, tW + 2400, rest, "walk", { clip: "pickup", face: at(rest[0], rest[1]) });
      ball.push({ k: "held", t0: Math.max(tArr, tW + 2700), t1: tW + 60000, actor: id, p: [rest[0], rest[1], 1] });
      endT = tW + 3300;
    }
    tl.outcome = tW;
    if (n) overlay(r.done + 100, "RUNS", { runs: n });
    if (!inp.reducedMotion) {
      if (id !== "keeper") cam(A + 250, "ball", "ball", false);
      cam(Math.max(A + 300, tW - 550), "closeup", id);
      cam(tW + 1200, "closeup", "bowler");
      cam(tW + 2400, "broadcast", undefined, false);
    }
    return endT;
  }

  /**
   * Running catch: the fielder covers the ground flat out and takes it low on the run (or finishes with a full-length
   * forward dive, hands under the ball at full stretch). Returns the catch time.
   */
  function runningCatch(f: FielderHome): number {
    const fd = Math.hypot(f.home[0] - contactPt[0], f.home[1] - contactPt[1]);
    const deep = fd > 40;
    // Running in and across (towards the bat, turned 30–70° to one side).
    const tx = (contactPt[0] - f.home[0]) / fd, ty = (contactPt[1] - f.home[1]) / fd;
    const ang = (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.7);
    const dirC: V2 = [tx * Math.cos(ang) - ty * Math.sin(ang), tx * Math.sin(ang) + ty * Math.cos(ang)];
    const diveIt = rnd() < 0.5;
    const cz = diveIt ? 0.3 : 0.45;
    const apex = deep ? 10 + rnd() * 4 : 5.5 + rnd() * 3;
    const ms = arcMs(contactPt[2], cz, apex, deep ? 13 : 11);
    const tW = A + ms;
    const span = diveIt ? DIVE_FWD.len * (1 - (1 - DIVE_FWD.mark / DIVE_FWD.ms) ** 2) + DIVE_FWD.reach : 0;
    const runT = tW - (diveIt ? DIVE_FWD.mark : 0) - earliest;
    const run = clamp(sprintDist(runT) * (0.82 + rnd() * 0.1), 2, 26);
    const takeoff: V2 = [f.home[0] + dirC[0] * run, f.home[1] + dirC[1] * run];
    const cp: V3 = [takeoff[0] + dirC[0] * span, takeoff[1] + dirC[1] * span, cz];
    ball.push(flyTo(A, contactPt, cp, ms, deep ? 0.12 : 0, 0, deep ? 13 : 11));
    if (diveIt) {
      b.sprint(f.id, tW - DIVE_FWD.mark - sprintMs(run), takeoff);
      b.lunge(f.id, tW - DIVE_FWD.mark, "diveFwd", [takeoff[0] + dirC[0] * DIVE_FWD.len, takeoff[1] + dirC[1] * DIVE_FWD.len], DIVE_FWD.ms, { k: "move" });
      cue(tW - DIVE_FWD.mark + 140, "dive", 0.9);
      b.play(f.id, tW + 1000, "getUp", { k: "move" });
      tl.play = "running-dive-catch";
    } else {
      b.sprint(f.id, tW - sprintMs(run), [cp[0], cp[1]], { upper: "catchCup", clip: "catchLow" });
      b.move(f.id, tW, [cp[0] + dirC[0] * 2.4, cp[1] + dirC[1] * 2.4], "run", { ms: 600, ease: "dec", clip: "catchLow", upper: "catchCup", face: { k: "move" } });
      tl.play = "running-catch";
    }
    ball.push({ k: "held", t0: tW, t1: tW + 60000, actor: f.id, p: cp });
    tl.kind = deep ? "caught-deep" : "caught";
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(clamp(tW - 1400, A + 500, tW - 700), "chase", f.id); cam(tW - 450, "closeup", f.id); }
    return tW;
  }

  /**
   * Catch on the boundary: taken overhead a stride inside the rope. With a team-mate close by it can become a relay –
   * he catches it, his momentum carries him over the rope, he tosses it back in and the named fielder completes it.
   */
  function boundaryCatch(f: FielderHome, engine: boolean): number {
    const phi = Math.atan2(f.home[0], f.home[1] - CENTRE_Y) + (rnd() - 0.5) * 0.14;
    const rr = BOUNDARY_R - 1.0 - rnd() * 1.0;
    let cpt: V2 = [Math.sin(phi) * rr, CENTRE_Y + Math.cos(phi) * rr];
    const cz = 2.15;
    const ms = arcMs(contactPt[2], cz, 12 + rnd() * 5, 13);
    const tC = A + ms;
    const out: V2 = [Math.sin(phi), Math.cos(phi)];
    const relayRoll = rnd();
    const mates = fs.filter((x) => x.id !== f.id && fromCentre(x.home[0], x.home[1]) > 46).map((x) => ({ x, d: dist2(x.home[0], x.home[1], cpt[0], cpt[1]) })).sort((p, q) => p.d - q.d);
    const mate = mates[0];
    const canMate = mate && mate.d < 24 && sprintMs(mate.d) < tC - 350 - earliest;
    if (canMate && relayRoll < (engine ? 0.5 : 0.4)) {
      // Relay: the mate catches at the rope, tosses it back in over his shoulder, the named fielder completes it.
      const a = mate.x;
      ball.push(flyTo(A, contactPt, [cpt[0], cpt[1], cz], ms, 0.12, 0, 13));
      const tA = b.sprint(a.id, Math.max(earliest, tC - 320 - sprintMs(mate.d)), cpt, { clip: "catchHigh", face: at(contactPt[0], contactPt[1]) });
      b.play(a.id, Math.max(tA, tC - 350), "catchHigh", at(contactPt[0], contactPt[1]));
      const tToss = tC + 120 + clipMark("relayToss") * 1000;
      b.lunge(a.id, tC + 120, "relayToss", [cpt[0] + out[0] * 2.8, cpt[1] + out[1] * 2.8], 800, at(contactPt[0], contactPt[1]));
      ball.push({ k: "held", t0: tC, t1: tToss, actor: a.id, p: [cpt[0], cpt[1], cz] });
      const tossFrom: V3 = [cpt[0] + out[0] * 1.7, cpt[1] + out[1] * 1.7, 2.3];
      // Into the named fielder's path, 4–5 m inside the rope.
      const tg: V2 = [f.home[0] - cpt[0], f.home[1] - cpt[1]];
      const tgn = Math.hypot(tg[0], tg[1]) || 1;
      const TP: V2 = [cpt[0] - out[0] * 4.5 + (tg[0] / tgn) * 1.5, cpt[1] - out[1] * 4.5 + (tg[1] / tgn) * 1.5];
      const ms2 = arcMs(2.3, 1.3, 4.6);
      ball.push(flyTo(tToss, tossFrom, [TP[0], TP[1], 1.3], ms2));
      const tB = tToss + ms2;
      const dB = dist2(f.home[0], f.home[1], TP[0], TP[1]);
      const tArr = b.sprint(f.id, Math.max(earliest, tB - 380 - sprintMs(dB)), TP, { clip: "catch", face: at(cpt[0], cpt[1]) });
      b.play(f.id, Math.max(tArr, tB - 350), "catch", at(tossFrom[0], tossFrom[1]));
      ball.push({ k: "held", t0: tB, t1: tB + 60000, actor: f.id, p: [TP[0], TP[1], 1.3] });
      b.play(a.id, tC + 1100, "jumpPump", at(TP[0], TP[1]));
      cue(tC, "catch", 0.6);
      tl.kind = "caught-deep";
      tl.play = "relay-catch";
      tl.chaser = a.id;
      if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(Math.max(A + 600, tC - 950), "rope", a.id); cam(tToss + 150, "chase", f.id); cam(tB - 350, "closeup", f.id); }
      return tB;
    }
    // He gets there (or as near as his legs allow), takes it overhead and checks his feet at the rope.
    const d0 = dist2(f.home[0], f.home[1], cpt[0], cpt[1]);
    const can = sprintDist(tC - 350 - earliest);
    if (d0 > can) { const k = can / d0; cpt = [f.home[0] + (cpt[0] - f.home[0]) * k, f.home[1] + (cpt[1] - f.home[1]) * k]; }
    ball.push(flyTo(A, contactPt, [cpt[0], cpt[1], cz], ms, 0.12, 0, 13));
    const d = dist2(f.home[0], f.home[1], cpt[0], cpt[1]);
    const outward = (cpt[0] - f.home[0]) * out[0] + (cpt[1] - f.home[1]) * out[1] > 0.6 * d;
    if (d > 0.3) {
      if (d < 4.5 && outward) b.move(f.id, earliest, cpt, "back", { ms: Math.max(350, Math.min(tC - 400 - earliest, (d / 3.2) * 1000)), clip: "catchHigh", face: at(contactPt[0], contactPt[1]) });
      else b.sprint(f.id, Math.max(earliest, tC - 320 - sprintMs(d)), cpt, { clip: "catchHigh" });
    }
    b.play(f.id, tC - 350, "catchHigh", at(contactPt[0], contactPt[1]));
    // Momentum towards the rope: a lean back, stopping a foot inside it.
    b.lunge(f.id, tC + 150, "catch", [cpt[0] + out[0] * 0.7, cpt[1] + out[1] * 0.7], 450, at(contactPt[0], contactPt[1]));
    ball.push({ k: "held", t0: tC, t1: tC + 60000, actor: f.id, p: [cpt[0], cpt[1], cz] });
    tl.kind = "caught-deep";
    tl.play = "boundary-catch";
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(Math.max(A + 600, tC - 950), "rope", f.id); }
    return tC;
  }

  /** The catcher throws the ball high in the air (it lands and lies there). */
  function ballToss(id: ActorId, t: number) {
    let seg: (BallSeg & { k: "held" }) | null = null;
    for (let i = ball.length - 1; i >= 0; i--) { const s = ball[i]; if (s.k === "held" && s.actor === id) { seg = s; break; } }
    if (!seg || t < seg.t0 || ball[ball.length - 1] !== seg) return;
    const tRel = t + clipMark("tossUp") * 1000;
    seg.t1 = tRel;
    b.play(id, t, "tossUp", at(0, CENTRE_Y));
    const p = b.where(id);
    const from: V3 = [p[0], p[1], 2.3];
    const land: V3 = [p[0] + (rnd() - 0.5) * 3, p[1] + (rnd() - 0.5) * 3, 0.036];
    const ms = arcMs(2.3, 0.036, 9 + rnd() * 4);
    ball.push(flyTo(tRel, from, land, ms));
    ball.push({ k: "rest", t0: tRel + ms, t1: tRel + ms + 60000, p: land });
  }

  /**
   * The fielding side's celebration (varied by dismissal and context). Returns when the batter can start his walk.
   *  - bowler's wicket: the bowler runs away arms out, team-mates chase him down → high-fives → huddle
   *  - keeper (caught behind / stumped): the keeper's whoop, the bowler runs to him
   *  - fielder's catch: the catcher tosses the ball up, bowler and catcher meet, the rest pile in
   *  - run out: fist pump, everyone converges beside the broken stumps
   *  - hat-trick / last wicket: bigger (knee slide, the whole side joins in)
   */
  function celebrate(kind: string, tW: number, celebrant: ActorId, rm: boolean, hat: boolean, lastW: boolean, runOutEnd: 0 | 1): { huddle: number; end: number } {
    const big = hat || lastW;
    if (rm) {
      // Reduced motion: a short pose in place, no running about.
      b.play(celebrant, tW + 200, "celebrate", at(0, CENTRE_Y));
      if (celebrant !== "bowler") { const bp = b.where("bowler"); b.play("bowler", tW + 250, "fistPump", at(bp[0] + 1, bp[1] - 5)); }
      tl.celebration = "still";
      return { huddle: tW + 300, end: tW + 900 };
    }
    const cp = b.where(celebrant);
    const bowlerP = b.where("bowler");
    let centre: V2;
    let variant: string;
    let focus: ActorId = celebrant;
    if (kind === "run_out") {
      const ey = runOutEnd === 1 ? PITCH_LEN : 0;
      const sx = cp[0] >= 0 ? 1 : -1;
      const near: V2 = [sx * 3.4, ey + (runOutEnd === 1 ? 3 : -3)];
      // The thrower and the man at the stumps run to each other (the thrower may be well out in the field).
      const D = dist2(cp[0], cp[1], near[0], near[1]);
      let lo = 0, hi = D;
      if (celebrant !== "keeper" && celebrant !== "bowler") {
        for (let i = 0; i < 24; i++) { const x = (lo + hi) / 2; if (250 + sprintMs(D - x) < 750 + sprintMs(x)) hi = x; else lo = x; }
      } else lo = D;
      const k = D > 1e-3 ? lo / D : 0;
      centre = [cp[0] + (near[0] - cp[0]) * k, cp[1] + (near[1] - cp[1]) * k];
      b.play(celebrant, tW + 60, "fistPump", at(0, ey));
      b.sprint(celebrant, tW + 750, centre, { clip: "celebrate" });
      variant = "run-out-stumps";
    } else if (celebrant === "keeper") {
      b.play("keeper", tW + 120, "jumpPump", at(cp[0], cp[1] + 6));
      centre = [cp[0] + 1.4 * off, cp[1] + 3.2];
      b.move("keeper", tW + 1250, centre, "jog", { ms: 600, clip: "celebrate", face: at(0, CENTRE_Y) });
      variant = "keeper-whoop";
    } else if (celebrant === "bowler") {
      // Away from the pitch, arms out – towards the nearest team-mates so they can chase him down.
      const near = fs.map((f) => ({ p: b.where(f.id), d: dist2(b.where(f.id)[0], b.where(f.id)[1], bowlerP[0], bowlerP[1]) })).sort((x, y) => x.d - y.d).slice(0, 3);
      const kp0 = b.where("keeper");
      let gx = kp0[0] * 0.5, gy = kp0[1] * 0.5;
      for (const n of near) { gx += n.p[0]; gy += n.p[1]; }
      gx /= near.length + 0.5; gy /= near.length + 0.5;
      const dx = gx - bowlerP[0], dy = gy - bowlerP[1], dn = Math.hypot(dx, dy) || 1;
      const sx = Math.abs(dx) > 2 ? Math.sign(dx) : rnd() < 0.5 ? -1 : 1;
      const run = Math.min(8, dn * 0.5);
      centre = [clamp(bowlerP[0] + (dx / dn) * run + sx * 3.5, -40, 40), clamp(bowlerP[1] + (dy / dn) * run, 3, PITCH_LEN + 20)];
      b.move("bowler", tW + 150, centre, "run", { clip: hat ? "kneeSlide" : "celebrate", upper: "aeroplane", face: { k: "move" } });
      variant = hat ? "hat-trick" : "run-away";
    } else {
      ballToss(celebrant, tW + 220);
      // Catcher (after his toss) and bowler run to each other and meet where they arrive together.
      const D = dist2(cp[0], cp[1], bowlerP[0], bowlerP[1]);
      let lo = 0, hi = D;
      for (let i = 0; i < 24; i++) { const x = (lo + hi) / 2; if (350 + sprintMs(D - x) < 1150 + sprintMs(x)) hi = x; else lo = x; }
      // A catch out on the rope: the meeting would come too late, so the catcher just sets off towards
      // the bowler (who comes out to meet him) and the nearest deep team-mates join him.
      const k = D > 1e-3 ? (1150 + sprintMs(lo) > 2900 ? Math.min(6, D) / D : lo / D) : 0;
      centre = [cp[0] + (bowlerP[0] - cp[0]) * k, cp[1] + (bowlerP[1] - cp[1]) * k];
      b.sprint(celebrant, tW + 1150, centre, { clip: "celebrate" });
      b.sprint("bowler", tW + 350, [centre[0] + 0.9, centre[1] + 0.4], { clip: "celebrate", upper: "aeroplane" });
      variant = "catch-toss";
      focus = "bowler";
    }
    if (lastW && !hat) variant = "last-wicket";
    // Team-mates pile in: a ring round the hero, high-fives as they arrive, then the huddle.
    const members: ActorId[] = [];
    if (celebrant !== "bowler" && dist2(bowlerP[0], bowlerP[1], centre[0], centre[1]) < 60) members.push("bowler");
    const kp = b.where("keeper");
    if (celebrant !== "keeper" && (big || sprintMs(dist2(kp[0], kp[1], centre[0], centre[1])) < 2300)) members.push("keeper");
    // Only those who can get there while it lasts (everyone for a hat-trick / the last wicket).
    const mates = fs.filter((f) => f.id !== celebrant).map((f) => ({ id: f.id, d: dist2(b.where(f.id)[0], b.where(f.id)[1], centre[0], centre[1]) }))
      .sort((x, y) => x.d - y.d).filter((m, i) => big || i < 2 || sprintMs(m.d) < 2600).slice(0, big ? 9 : 4);
    for (const m of mates) members.push(m.id);
    const R = 0.75 + members.length * 0.09;
    const arrivals = new Map<ActorId, number>();
    const lead = b.tracks.get(celebrant)!.actions;
    const leadArr = Math.max(...lead.map((a) => a.m1));
    arrivals.set(celebrant, leadArr);
    let tLast = Math.max(tW + 900, leadArr);
    members.forEach((m, i) => {
      if (m === "bowler" && celebrant !== "bowler" && variant === "catch-toss") { const t = tW + 350 + sprintMs(dist2(bowlerP[0], bowlerP[1], centre[0], centre[1])); arrivals.set(m, t); tLast = Math.max(tLast, t); return; }
      const p = b.where(m);
      const a = Math.atan2(p[0] - centre[0], p[1] - centre[1]);
      const spot: V2 = [centre[0] + Math.sin(a) * R, centre[1] + Math.cos(a) * R];
      const arr = b.sprint(m, tW + 250 + i * 70, spot, { clip: "highFive", face: { k: "move" } });
      b.play(m, arr, "highFive", at(centre[0], centre[1]));
      arrivals.set(m, arr);
      tLast = Math.max(tLast, arr);
    });
    const tHuddle = clamp(tLast + 250, tW + 1500, tW + (big ? 3000 : 2700));
    for (const m of [celebrant, ...members]) {
      const arr = arrivals.get(m) ?? tW + 1500;
      if (arr <= tHuddle + 50) b.play(m, tHuddle + ((m.length * 37) % 90), "huddle", at(centre[0], centre[1]));
    }
    if (celebrant !== "keeper" && !members.includes("keeper")) b.play("keeper", tW + 600, "clap", at(centre[0], centre[1]));
    // Cameras: the hero first (close for the toss / whoop), then the celebration orbit.
    if (variant === "catch-toss") { cam(tW + 150, "closeup", celebrant); cam(tW + 1250, "celebration", focus); }
    else if (variant === "keeper-whoop") { cam(tW + 150, "closeup", "keeper"); cam(tW + 1300, "celebration", "keeper"); }
    else cam(tW + (kind === "run_out" ? 150 : 400), "celebration", focus);
    tl.celebration = variant;
    return { huddle: tHuddle, end: tHuddle + (big ? 900 : 550) };
  }

  function regionAimFor(x: number, y: number): number {
    const lat = x * off;
    return y < 3 ? -1 : lat > 6 ? 1 : lat < -6 ? -1 : 0;
  }

  function finish() {
    // Keep only the earliest camera/overlay ordering stable and attach tracks.
    cams.sort((a, c) => a.t - c.t);
    cues.sort((a, c) => a.t - c.t);
    overlays.sort((a, c) => a.t - c.t);
    crowd.sort((a, c) => a.t - c.t);
    for (const tr of b.tracks.values()) tr.actions.sort((a, c) => a.t - c.t);
    tl.tracks = [...b.tracks.values()];
    // Close open-ended held / hidden segments at the end of the sequence.
    for (const s of ball) if (s.t1 > tl.end + 5000) s.t1 = tl.end + 5000;
    // The ball only goes through a set of stumps when it breaks them (bowled, a direct hit): beaten balls, takes,
    // byes and hits behind / straight past the non-striker are routed over or past them.
    const routed = routeAroundStumps(ball, PITCH_LEN, off, (end, t) => stumps.some((s) => s.end === end && t >= s.t - 40));
    ball.splice(0, ball.length, ...routed);
  }
}

function shiftSeg(s: BallSeg, dt: number): BallSeg {
  return { ...s, t0: s.t0 + dt, t1: s.t1 + dt } as BallSeg;
}

/** Idle tableau between balls (everyone at home). */
export function buildIdle(ctx: MatchContext): Timeline {
  const tl = buildTimeline({ delivery: { kind: "good_length", aim: "off", line: "off", length: "good", speed: 130, quality: 1, extra: null, label: "" }, ctx });
  for (const tr of tl.tracks) {
    const first = tr.actions[0];
    const home: V2 = tr.id.startsWith("f") ? (tr.actions[tr.actions.length - 1].to) : first.from;
    const clip = tr.id === "bowler" ? "idle" : first.clip === "walkIn" ? "ready" : first.clip;
    // Between balls the bowler waits beside the umpire, ball in hand (in the broadcast frame), then cuts to his mark.
    const bowlerSide = (ctx.bowler.arm ?? "R") === "L" ? -1 : 1;
    const at: V2 = tr.id === "bowler" ? [1.55 * bowlerSide, PITCH_LEN + 2.3] : home;
    const face = tr.id === "bowler" ? { k: "at" as const, x: 0, y: 0 } : first.face;
    tr.actions = [{ ...first, clip, from: at, to: at, face, m0: 0, m1: 0, gait: undefined, upper: undefined }];
  }
  tl.ball = [{ k: "held", t0: 0, t1: 1e9, actor: "bowler", p: [0, PITCH_LEN + 2.3, 1] }];
  tl.cues = []; tl.overlays = []; tl.cams = [{ t: 0, mode: "broadcast", cut: true }]; tl.crowd = [{ t: 0, level: 0.15, wave: false }];
  tl.end = 1e9; tl.pending = false; tl.kind = "idle";
  return tl;
}

/** Distance helper re-exported for tests. */
export { fromCentre, BOUNDARY_R, CONTACT_Y };
