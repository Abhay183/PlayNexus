/**
 * Choreographer – turns a decided BallEvent (or just a Delivery while the batter is still to play)
 * into a deterministic Timeline: actor actions with root motion, the ball path, stumps, camera
 * directions, audio cues and HUD overlay hooks. Pure (no DOM / three.js) so it is unit-tested.
 *
 * It NEVER decides an outcome: runs, wicket kind, fielder, region all come from the event. The only
 * free choices are cosmetic (which side a catch is dived to, exact landing spot in the crowd…), drawn
 * from a seeded RNG keyed by the event, so a replay rebuilds the identical sequence.
 */
import type { BallEvent, Delivery, Direction, Shot } from "../../../../league/engine/types";
import { fieldPositions } from "../../../../league/engine/field";
import { CLIPS, clipMark, type Gait, GAIT_SPEED } from "./anim";
import { clamp, dist2, hash32, mulberry, type V2, type V3, yawTo } from "./math";
import { arcMs, type BallSeg, flyTimeAtDistance, flyTo, planDelivery, rollTimeFraction, rollTo, type DeliveryPlan } from "./physics";
import type { CameraMode, MatchContext, OverlayKind, OverlayPayload, SceneCue, ScenePlayer } from "./types";
import {
  BOARD_R, BOUNDARY_R, CONTACT_Y, PITCH_LEN, distToRing, fromCentre, homes, offSign, pavilionGate, regionDir, runupMs, spotToWorld, standHeightAt, type Homes,
} from "./world";

export type ActorId = string;
export type Face = { k: "yaw"; v: number } | { k: "at"; x: number; y: number } | { k: "move" };
export type Ease = "lin" | "dec" | "acc" | "smooth";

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
}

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

/* ------------------------------------------------------------------ main */

export function buildTimeline(inp: BuildInput): Timeline {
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
  b.add("umpBowl", "umpire", "", "umpire", false, H.umpireBowl, "umpIdle", yawFace(Math.PI));
  b.add("umpLeg", "umpire", "", "umpire", false, H.umpireLeg, "umpIdle", at(0, 1));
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
  b.move("nonStriker", R - 500, [H.nonStriker[0], H.nonStriker[1] - 2.2], "walk", { ms: 1100, clip: "backUp", face: yawFace(Math.PI), upper: "backUp" });
  b.play("keeper", A - 120, "keep", yawFace(0));

  const ball: BallSeg[] = [{ k: "held", t0: 0, t1: R, actor: "bowler", p: [H.bowlerCrease[0], H.bowlerCrease[1], 1.4] }];
  for (const s of plan.segs) ball.push(shiftSeg(s, R));
  const arrive: V3 = [plan.arrive[0], plan.arrive[1], plan.arrive[2]];

  const tl: Timeline = {
    seed: eSeed, release: R, arrive: A, contact: null, outcome: null, signal: null, end: A + 1200, pending: !ev, plan, ball, tracks: [], cues, overlays, cams, stumps, crowd,
    chaser: null, kind: "delivery", walkOff: null, newBatter: null,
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

  /** Batters run `n` runs from A+lead; returns when the last run is complete. `victim` stops short on run n+1. */
  const runBetween = (n: number, t0: number, victim: ActorId | null = null, shortBy = 1.4, attemptAt = 0): { done: number; victimEnd: 0 | 1; attemptStart: number } => {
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
        let target: V2 = [lanes[id], ty];
        if (attempt && id === victim) target = [lanes[id], toEnd === 1 ? ty - shortBy : ty + shortBy];
        b.move(id, t, target, "sprint", { ms: RUN_MOVE, ease: "smooth", upper: "runCarry", clip: "groundBat", face: { k: "move" } });
        if (attempt && id === victim) b.lunge(id, t + RUN_MOVE - 200, "diveCrease", [lanes[id], toEnd === 1 ? ty - shortBy * 0.45 : ty + shortBy * 0.45], 350, { k: "move" });
        else b.play(id, t + RUN_MOVE, "groundBat", at(lanes[id], toEnd === 1 ? 0 : PITCH_LEN));
        ends[id] = toEnd;
      }
      t += RUN_MS;
    }
    const victimEnd = victim ? ends[victim] : 0;
    // After the last completed run: stand and face the other end.
    if (!victim && n > 0) for (const id of ["striker", "nonStriker"] as const) b.play(id, t0 + n * RUN_MS - RUN_MS + RUN_MOVE + 700, "nsIdle", at(0, ends[id] === 0 ? PITCH_LEN : 0));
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
      b.move(ch.id, A + 250, [stop[0] * 0.92, stop[1] * 0.92], "sprint", { clip: "slide" });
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
    if (extra === "lb") { playShot("pull", -1); cue(A, "pad", 0.5); } else { playShot("leave", 0); b.lunge("keeper", A + 60, "diveRight", [H.keeper[0] - off * 1.2, H.keeper[1]], 400, yawFace(0), { flip: off > 0 }); t0 = A; }
    const L = xs >= 4 ? distToRing(arrive[0], arrive[1], dirB[0], dirB[1], BOARD_R - 0.8) : 22 + xs * 9;
    const stop: V2 = [arrive[0] + dirB[0] * L, arrive[1] + dirB[1] * L];
    const v0 = xs >= 4 ? 24 : 15;
    const tStop = groundHit(stop, v0, xs >= 4 ? 0.2 : 0, t0);
    const ch = nearestFielder(fs, stop[0], stop[1]);
    tl.chaser = ch.id;
    if (xs >= 4) {
      const ropeD = distToRing(arrive[0], arrive[1], dirB[0], dirB[1]);
      const tCross = tStop - (tStop - t0) * (1 - rollTimeFraction(ropeD / L, 0.2));
      b.move(ch.id, A + 250, [stop[0] * 0.93, stop[1] * 0.93], "sprint", { clip: "slide" });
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
    const landR = 76 + rnd() * 11;
    const landD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1], landR);
    const land: V3 = [contactPt[0] + dd[0] * landD, contactPt[1] + dd[1] * landD, standHeightAt(landR) + 0.5];
    const apex = 13 + rnd() * 6;
    const ms = arcMs(contactPt[2], land[2], apex, 13);
    const seg = flyTo(A, contactPt, land, ms, 0.18, 0, 13);
    ball.push(seg);
    const tCross = A + flyTimeAtDistance(seg, ropeD);
    ball.push({ k: "hidden", t0: A + ms, t1: A + ms + 60000 });
    const ropeP: V2 = [contactPt[0] + dd[0] * (ropeD - 2.5), contactPt[1] + dd[1] * (ropeD - 2.5)];
    const ch = nearestFielder(fs, ropeP[0], ropeP[1]);
    tl.chaser = ch.id;
    b.move(ch.id, A + 200, ropeP, "sprint", { clip: "catchHigh", face: at(land[0], land[1]) });
    b.play(ch.id, A + ms + 200, "idle", at(0, 0));
    cue(A + 150, "whoosh", 0.7);
    tl.outcome = tCross;
    cue(tCross, "six", 1); cue(tCross + 100, "crowdBig", 1);
    overlay(tCross, "SIX", { runs: 6 });
    crowd.push({ t: A + 400, level: 0.6, wave: false }, { t: tCross, level: 1, wave: true });
    ump(A + ms + 300, "sigSix");
    b.play("striker", A + 1300, "batCelebrate", yawFace(strikerYaw));
    b.move("nonStriker", A + 900, [H.nonStriker[0] * 0.3, PITCH_LEN * 0.55], "walk", { clip: "gloveTouch", face: at(0, 0), upper: "batWalkIn" });
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(A + ms + 400, "celebration", "striker"); }
    else cam(A + 300, "overview", "ball");
    end = A + ms + 1900;
  } else if (ev.boundary === 4) {
    tl.kind = "four";
    tl.contact = A;
    playShot(autoShot(), shotAim());
    cue(A, "bat", 0.9);
    const dd = dir ?? [0, 1];
    const L = distToRing(contactPt[0], contactPt[1], dd[0], dd[1], BOARD_R - 0.8);
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const stop: V2 = [contactPt[0] + dd[0] * L, contactPt[1] + dd[1] * L];
    const tStop = groundHit(stop, 30, 0.25, A);
    const tCross = tStop - (tStop - A) * (1 - rollTimeFraction(clamp((ropeD - 2) / L, 0, 1), 0.25));
    const chasePt: V2 = [contactPt[0] + dd[0] * (ropeD - 3), contactPt[1] + dd[1] * (ropeD - 3)];
    const ch = nearestFielder(fs, chasePt[0], chasePt[1]);
    tl.chaser = ch.id;
    const tArr = b.move(ch.id, A + 220, chasePt, "sprint", { clip: "ready", face: { k: "move" } });
    if (tArr > tCross - 350) { b.lunge(ch.id, Math.max(A + 400, tCross - 380), "slide", [chasePt[0] + dd[0] * 1.5, chasePt[1] + dd[1] * 1.5], 600, { k: "move" }); cue(tCross - 300, "dive", 0.6); }
    tl.outcome = tCross;
    cue(tCross, "four", 1); cue(tCross + 80, "crowd", 0.9);
    overlay(tCross, "FOUR", { runs: 4 });
    crowd.push({ t: tCross, level: 0.85, wave: true });
    ump(tCross + 400, "sigFour");
    b.move("striker", A + 700, [striker0[0] + 0.9 * off, 5.5], "jog", { clip: "batCelebrate", upper: "runCarry", face: { k: "move" } });
    b.move("nonStriker", A + 700, [-0.6 * off, 12], "jog", { clip: "gloveTouch", upper: "runCarry", face: at(0, 5) });
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(tCross - 500, "boundary", "ball"); cam(tCross + 1100, "celebration", "striker"); }
    else cam(tCross - 200, "overview", "ball");
    end = tCross + 2300;
  } else if (ev.runs > 0) {
    tl.kind = `runs-${ev.runs}`;
    tl.contact = A;
    playShot(autoShot(), shotAim());
    cue(A, "bat", 0.5 + ev.runs * 0.1);
    const n = ev.runs;
    const dd = dir ?? [0.5 * off, 0.86];
    const { stop, ch } = gapStop(n, dd);
    const tStop = groundHit(stop, n === 1 ? 18 : 27, n === 1 ? 0.25 : 0.15, A);
    tl.chaser = ch.id;
    const r = runBetween(n, A + 380);
    const tArr = b.move(ch.id, A + 220, stop, n === 1 ? "run" : "sprint", { clip: "ready", face: { k: "move" } });
    const tPick = Math.max(tArr, tStop);
    if (n >= 3 && tArr > tStop - 200) { b.lunge(ch.id, tPick - 420, "slide", stop, 400, { k: "move" }); cue(tPick - 300, "dive", 0.5); }
    else b.play(ch.id, tPick - 320, "pickup", at(0, 0));
    cue(tPick, "pickup", 0.4);
    ball.push({ k: "held", t0: tPick, t1: tPick + 300, actor: ch.id, p: [stop[0], stop[1], 1] });
    // Throw to the end the striker last ran to (keeper end on even runs).
    const toKeeper = n % 2 === 0 || stop[1] < 10;
    if (toKeeper) keeperToStumps(A + 300); else bowlerToStumps(A + 1100);
    const relEarliest = tPick + (n >= 3 ? 380 : 250);
    const target: V3 = toKeeper ? [0.3 * off, -0.55, 0.9] : [0.5 * side, PITCH_LEN + 0.4, 1.1];
    const D = Math.hypot(target[0] - stop[0], target[1] - stop[1]);
    const rel = Math.max(relEarliest, r.done + 120 - Math.max(320, (D / 28) * 1000));
    ball[ball.length - 1].t1 = rel;
    const ta = throwTo(ch.id, rel, target, toKeeper ? "keeper" : "bowler");
    tl.outcome = r.done;
    overlay(r.done + 100, "RUNS", { runs: n });
    if (!inp.reducedMotion) { cam(A + 250, "ball", "ball", false); cam(Math.max(r.done - 900, A + 1200), "broadcast", undefined, false); }
    end = Math.max(ta, r.done) + 700;
    b.move(ch.id, ta + 300, homeOf(ch.id), "walk", { clip: "ready", face: at(0, 0) });
  } else {
    // Dot ball: defended into the ground, or left / beaten through to the keeper.
    const shot = inputShot ? inputShot.clip : ev.contact !== null ? autoShot() : rnd() < 0.6 ? "defend" : rnd() < 0.5 ? "leave" : "drive";
    playShot(shot, 0);
    if (shot === "defend" && (ev.contact === null || ev.contact > 0.1)) {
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
      const tk = keeperTakes(arrive, A);
      tl.outcome = tk;
      if (shot !== "leave") cue(A, "whoosh", 0.4);
      end = tk + 1300;
    }
    overlay(end - 700, "DOT");
    b.move("bowler", end - 900, [H.bowlerCrease[0] + 1.2 * side, PITCH_LEN + 4], "walk", { clip: "idle", face: { k: "move" } });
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

  /** Where a 1/2/3 stops and who fields it: ones go to the nearest ring fielder, twos/threes into the gap. */
  function gapStop(n: number, dd: V2): { stop: V2; ch: FielderHome } {
    if (n === 1) {
      // Fielder closest to the ball's line inside the ring.
      let best = fs[0], bd = Infinity, bs = 18;
      for (const f of fs) {
        const along = (f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1];
        if (along < 6 || along > 38) continue;
        const perp = Math.abs((f.home[0] - contactPt[0]) * dd[1] - (f.home[1] - contactPt[1]) * dd[0]);
        if (perp < bd) { bd = perp; best = f; bs = along; }
      }
      if (bd === Infinity) { const s: V2 = [contactPt[0] + dd[0] * 20, contactPt[1] + dd[1] * 20]; return { stop: s, ch: nearestFielder(fs, s[0], s[1]) }; }
      return { stop: [contactPt[0] + dd[0] * bs, contactPt[1] + dd[1] * bs], ch: best };
    }
    const ropeD = distToRing(contactPt[0], contactPt[1], dd[0], dd[1]);
    const lo = n === 2 ? 26 : ropeD - 12, hi = n === 2 ? ropeD - 10 : ropeD - 3;
    // The fielder who can cut it off soonest: shortest perpendicular run to the ball's line.
    let best: FielderHome | null = null, bd = Infinity, bl = (lo + hi) / 2;
    for (const f of fs) {
      const along = (f.home[0] - contactPt[0]) * dd[0] + (f.home[1] - contactPt[1]) * dd[1];
      const perp = Math.abs((f.home[0] - contactPt[0]) * dd[1] - (f.home[1] - contactPt[1]) * dd[0]);
      const L = clamp(along, lo, hi);
      const cost = perp + Math.abs(along - L);
      if (cost < bd) { bd = cost; best = f; bl = L; }
    }
    const stop: V2 = [contactPt[0] + dd[0] * bl, contactPt[1] + dd[1] * bl];
    return { stop, ch: best ?? nearestFielder(fs, stop[0], stop[1]) };
  }

  function wicketSequence(): number {
    const kind = wk!.kind;
    const bowlerP = ctx.bowler;
    const fielderP = playerIn(ctx, wk!.fielder) ?? (wk!.fielder ? { id: wk!.fielder, name: wk!.fielder } : null);
    const batterP = playerIn(ctx, wk!.batter) ?? ctx.striker;
    const payload: OverlayPayload = { dismissal: kind, batter: batterP, bowler: wk!.bowler ? bowlerP : undefined, fielder: fielderP };
    let tW = A; // decisive moment
    let celebrant: ActorId = "bowler";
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
        b.move("striker", A + 250, [striker0[0], striker0[1] + 0.9], "back", { ms: 600, clip: "dismissed", face: yawFace(strikerYaw) });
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
        if (catcher === "keeper") {
          tl.kind = "caught-keeper";
          playShot("drive", 1);
          cue(A, "edge", 0.6);
          const edgeFrom: V3 = [arrive[0] + 0.1 * off, arrive[1], arrive[2]];
          tW = keeperTakes(edgeFrom, A, rnd() < 0.45);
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
        } else {
          const f = fs.find((x) => x.id === catcher)!;
          const fd = Math.hypot(f.home[0] - contactPt[0], f.home[1] - contactPt[1]);
          const close = fd < 22;
          const deep = fd > 40;
          const dive = !deep && rnd() < (close ? 0.6 : 0.45);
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
          playShot(deep ? "loft" : close ? "drive" : "drive", close ? 1 : regionAimFor(cx, cy));
          cue(A, close ? "edge" : "bat", 0.7);
          // Facing yaw: towards the batter.
          const face = at(0, 0);
          if (dive) {
            // Approach so the dive covers the last ~1.6 m.
            const sgn = lat > 0 ? 1 : -1; // catcher's right-hand side is +lat when facing the batter? (decided by geometry below)
            const pre: V2 = [cx - (-uy * sgn) * 1.6, cy - (ux * sgn) * 1.6];
            const tA = b.move(catcher, A + 120, pre, "shuffle", { ms: Math.max(150, Math.min(ms - 420, 700)), clip: "ready", face });
            // Fielder faces the batter (−u). His right is then (−uy, ux)·(−1)… compute the true side:
            const yaw = yawTo(pre[0], pre[1], 0, 0);
            const rx = Math.cos(yaw), ry = -Math.sin(yaw);
            const toRight = (cx - pre[0]) * rx + (cy - pre[1]) * ry > 0;
            b.lunge(catcher, Math.max(tA, tW - 380), "diveRight", [cx + (toRight ? 0.4 : -0.4) * rx, cy + (toRight ? 0.4 : -0.4) * ry], 420, face, { flip: !toRight });
            cue(tW - 300, "dive", 0.8);
            tl.kind = "caught-dive";
          } else {
            const tA = b.move(catcher, A + 200, [cx, cy - 0], deep ? "sprint" : "run", { clip: high ? "catchHigh" : "catch", face: deep ? at(contactPt[0], contactPt[1]) : face, ms: undefined });
            b.play(catcher, Math.max(tA, tW - 350), high ? "catchHigh" : "catch", face);
            tl.kind = deep ? "caught-deep" : "caught";
          }
          ball.push({ k: "held", t0: tW, t1: tW + 60000, actor: catcher, p: cp });
          if (!inp.reducedMotion && !close) cam(A + 250, "ball", "ball", false);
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
        const fh = fielderId === "bowler" ? b.where("bowler") : fs.find((x) => x.id === fielderId)!.home;
        const fdist = Math.hypot(fh[0] - contactPt[0], fh[1] - contactPt[1]);
        const dd: V2 = fdist > 0.5 ? [(fh[0] - contactPt[0]) / fdist, (fh[1] - contactPt[1]) / fdist] : [0, 1];
        const stopD = Math.max(5, fdist - 2.5);
        const stop: V2 = [contactPt[0] + dd[0] * stopD, contactPt[1] + dd[1] * stopD];
        const tStop = groundHit(stop, 30, 0.35, A);
        // Which end does the victim run to on the fatal run? (striker starts at end 0.)
        const startEnd = victim === "striker" ? 0 : 1;
        const endY = ((startEnd + ev!.runs + 1) % 2 === 1 ? 1 : 0) === 1 ? PITCH_LEN : 0;
        const tgt: V3 = [0, endY, 0.42];
        const D = Math.hypot(tgt[0] - stop[0], tgt[1] - stop[1]);
        const thrMs = Math.max(320, (D / 44) * 1000);
        const relNat = tStop + 350;
        const r = runBetween(ev!.runs, A + 380, victim, 1.3, relNat + thrMs + 150 - RUN_MOVE);
        const tHit = r.attemptStart + RUN_MOVE - 150;
        const rel = Math.max(relNat, tHit - thrMs);
        b.move(fielderId, A + 180, [stop[0] + dd[0] * 0.6, stop[1] + dd[1] * 0.6], "run", { clip: "pickup", face: at(stop[0], stop[1]) });
        b.play(fielderId, Math.max(A + 300, tStop - 320), "pickup", at(stop[0], stop[1]));
        ball.push({ k: "held", t0: tStop, t1: rel, actor: fielderId, p: [stop[0], stop[1], 1] });
        const ta = throwTo(fielderId, rel, tgt, null, true);
        tW = ta;
        stumps.push({ t: ta, end: r.victimEnd, struck: 0, dirY: endY > 5 ? 1 : -1 });
        const pass: V3 = [0.4, endY + (endY > 5 ? 4 : -4), 0.036];
        ball.push(flyTo(ta, tgt, pass, 350));
        ball.push(rollTo(ta + 350, pass, [pass[0], pass[1] + (endY > 5 ? 3 : -3), 0], 700, 0));
        cue(ta, "stumps", 1);
        if (r.victimEnd === 0) keeperToStumps(A + 300); else bowlerToStumps(A + 900);
        celebrant = fielderId;
        tW = ta + 700;
        break;
      }
    }
    // Decision, celebrations, walk-off, new batter (≤ ~6 s from contact overall).
    if (finger) ump(tW - 50, "sigOut", kind === "stumped" ? "umpLeg" : "umpBowl");
    tl.outcome = tW;
    overlay(tW, "WICKET", payload);
    cue(tW + 60, "crowdBig", 0.9);
    crowd.push({ t: tW, level: 0.9, wave: !!inp.hints?.lastWicket });
    const cp = b.where(celebrant);
    const celebSpot: V2 = [cp[0] + (cp[0] >= 0 ? 2.5 : -2.5), cp[1] + (celebrant === "bowler" ? -3 : 2)];
    const celebClip = inp.hints?.hatTrick ? "kneeSlide" : "celebrate";
    b.move(celebrant, tW + 200, celebSpot, "run", { ms: 700, clip: celebClip, face: { k: "move" } });
    if (celebrant !== "bowler") {
      const bp = b.where("bowler");
      b.play("bowler", tW + 250, "fistPump", at(bp[0] + 1, bp[1] - 5));
    }
    // Nearby team-mates converge on the celebrant.
    const mates = fs.filter((f) => f.id !== celebrant).map((f) => ({ f, d: dist2(f.home[0], f.home[1], celebSpot[0], celebSpot[1]) })).sort((x, y) => x.d - y.d).slice(0, inp.hints?.lastWicket ? 6 : 2);
    mates.forEach(({ f }, i) => {
      const a = (i / Math.max(1, mates.length)) * Math.PI * 2;
      b.move(f.id, tW + 300, [celebSpot[0] + Math.cos(a) * 1.4, celebSpot[1] + Math.sin(a) * 1.4], "sprint", { clip: "celebrate", face: at(celebSpot[0], celebSpot[1]) });
    });
    if (celebrant !== "keeper" && kind !== "run_out") b.move("keeper", tW + 400, [celebSpot[0] - 1.3, celebSpot[1] + 1.2], "run", { clip: "celebrate", face: at(celebSpot[0], celebSpot[1]) });
    // Batter: reaction, then the walk towards the pavilion.
    const rm = inp.reducedMotion;
    b.play(victim, tW + 150, "dismissed", { k: "yaw", v: victim === "striker" ? strikerYaw : Math.PI });
    const gate = pavilionGate();
    const vp = b.where(victim);
    const walkStart = tW + (rm ? 900 : 1150);
    const toGate = Math.hypot(gate[0] - vp[0], gate[1] - vp[1]);
    const walkTo: V2 = [vp[0] + ((gate[0] - vp[0]) / toGate) * 6, vp[1] + ((gate[1] - vp[1]) / toGate) * 6];
    b.move(victim, walkStart, walkTo, "walk", { clip: "dismissed", upper: "batTuck", face: { k: "move" } });
    tl.walkOff = walkStart;
    overlay(walkStart, "WALK_OFF", { batter: batterP });
    const camCeleb = tW + (rm ? 300 : 450);
    if (kind === "bowled" && !rm) cam(tW + 250, "wicket", "stumps0");
    if (kind === "run_out" && !rm) cam(tW - 900, "wicket", stumps[stumps.length - 1]?.end === 1 ? "stumps1" : "stumps0");
    cam(kind === "bowled" && !rm ? tW + 1000 : kind === "run_out" && !rm ? tW + 100 : camCeleb, "celebration", celebrant);
    cam(walkStart + 50, "pavilion", victim);
    let endT = walkStart + 1300;
    // Incoming batter (if the UI told us who it is).
    const nx = inp.next;
    if (nx) {
      const known = new Set([ev!.striker, ev!.nonStriker]);
      const incoming = [nx.striker, nx.nonStriker].find((p) => !known.has(p.id));
      if (incoming) {
        const tIn = walkStart + (rm ? 900 : 1250);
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
