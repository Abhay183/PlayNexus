/**
 * Stateless evaluation of a Timeline track at time t → root position/yaw + pose (pure).
 * Blends 180 ms into every new action and 250 ms of yaw, so clips never pop.
 */
import { blendPose, mirrorPose, newPose, overlayUpper, type Pose, sampleClip, sampleGait } from "./anim";
import type { Action, Track } from "./choreographer";
import { runEase } from "./fielding";
import { clamp01, easeIn, easeOut, lerpAngle, smooth, yawTo } from "./math";

export interface RootState { x: number; y: number; yaw: number; hidden: boolean }

const BLEND_MS = 180;
const YAW_MS = 260;
const scratchA = newPose();
const scratchB = newPose();
const scratchU = newPose();
const r0: RootState = { x: 0, y: 0, yaw: 0, hidden: false };

function eased(a: Action, t: number): number {
  if (a.m1 <= a.m0) return t >= a.m0 ? 1 : 0;
  const u = clamp01((t - a.m0) / (a.m1 - a.m0));
  return a.ease === "lin" ? u : a.ease === "dec" ? easeOut(u) : a.ease === "acc" ? easeIn(u) : a.ease === "run" ? runEase(u, a.acc ?? 0.35) : smooth(u);
}

function rootOf(a: Action, t: number, out: RootState, prevYaw: number) {
  const k = eased(a, t);
  out.x = a.from[0] + (a.to[0] - a.from[0]) * k;
  out.y = a.from[1] + (a.to[1] - a.from[1]) * k;
  out.hidden = !!a.hide;
  const f = a.face;
  if (f.k === "yaw") out.yaw = f.v;
  else if (f.k === "at") out.yaw = Math.hypot(f.x - out.x, f.y - out.y) > 0.2 ? yawTo(out.x, out.y, f.x, f.y) : prevYaw;
  else {
    const dx = a.to[0] - a.from[0], dy = a.to[1] - a.from[1];
    out.yaw = Math.hypot(dx, dy) > 0.3 ? Math.atan2(dx, dy) : prevYaw;
  }
}

function poseOf(a: Action, t: number, out: Pose) {
  const dist = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]);
  const moving = a.gait && dist > 0.25 && t >= a.m0 && t < a.m1;
  if (moving) {
    const k = eased(a, t);
    // Ramp the gait in / out over 150 ms at the ends of the move.
    const ramp = Math.min(1, (t - a.m0) / 150, (a.m1 - t) / 150 + 0.25);
    sampleGait(a.gait!, dist * k, clamp01(ramp), out);
    if (a.upper) overlayUpper(out, sampleClip(a.upper, (t - a.m0) / 1000, scratchU), 1);
  } else {
    const ct = Math.max(0, t - (a.gait ? a.m1 : a.t)) / 1000 * (a.rate ?? 1);
    sampleClip(a.clip, ct, out, a.aim ?? 0);
    if (a.gait && a.m1 > a.m0 && t >= a.m1 && t - a.m1 < BLEND_MS) {
      // Settle from the gait into the clip.
      sampleGait(a.gait, dist, 0.6, scratchU);
      if (a.upper) overlayUpper(scratchU, sampleClip(a.upper, (a.m1 - a.m0) / 1000, scratchB), 1);
      blendPose(out, scratchU, out, smooth((t - a.m1) / BLEND_MS));
    }
  }
  if (a.flip) mirrorPose(out);
}

/** Evaluates `track` at time t into `pose` and `root`. */
export function evalTrack(track: Track, t: number, pose: Pose, root: RootState): void {
  const acts = track.actions;
  let i = 0;
  for (let j = 0; j < acts.length; j++) if (acts[j].t <= t) i = j; else break;
  const a = acts[i];
  const prev = i > 0 ? acts[i - 1] : null;
  // Root (with yaw blended from the previous action).
  let prevYaw = 0;
  if (prev) {
    const pp = i > 1 ? acts[i - 2] : null;
    r0.yaw = 0;
    if (pp) rootOf(pp, prev.t, r0, 0);
    rootOf(prev, Math.min(t, a.t), r0, r0.yaw);
    prevYaw = r0.yaw;
  }
  rootOf(a, t, root, prevYaw);
  // A stationary action that starts before the previous move finished keeps following that move.
  if (prev && prev.m1 > t && a.from[0] === a.to[0] && a.from[1] === a.to[1] && prev.to[0] === a.from[0] && prev.to[1] === a.from[1]) {
    const y = root.yaw;
    rootOf(prev, t, root, prevYaw);
    if (a.face.k !== "move") root.yaw = y;
  }
  if (prev && t - a.t < YAW_MS) root.yaw = lerpAngle(prevYaw, root.yaw, smooth((t - a.t) / YAW_MS));
  // Pose (blend from the previous action's pose).
  poseOf(a, t, pose);
  if (prev && t - a.t < BLEND_MS && a.t > 0) {
    poseOf(prev, t, scratchA);
    blendPose(pose, scratchA, pose, smooth((t - a.t) / BLEND_MS));
  }
}

/** Final resting position of a track (end of its last move). */
export function trackEnd(track: Track): [number, number] {
  const a = track.actions[track.actions.length - 1];
  return [a.to[0], a.to[1]];
}
