/**
 * Keyframed animation clips + procedural gaits for the 3D cricket rigs (pure – no three.js).
 *
 * A Pose is a flat Float32Array of joint parameters in the character's own frame
 * (+Y forward, +X right, +Z up, right-handed character – left-handers are mirrored by the rig):
 *  - torso: lean (+ forward), side (+ roll right), twist (+ chest turns left), head pitch/yaw
 *  - legs: hip flex (+ thigh forward), hip abduction (+ outward), knee bend
 *  - arms (FK): shoulder raise forward (π = straight up; continuing past π swings over the top),
 *    shoulder abduction (+ outward), elbow bend
 *  - hands IK target (hx, hy, hz relative to the pelvis) with ik = 1 (both hands on the bat handle)
 *    or ik = 2 (both hands to the point – catching, keeping); bat direction yaw/pitch/face
 *  - whole body pitch / roll about the pelvis (dives, slides), hop (extra height), root offset (fwd, rt)
 *
 * Clips are evaluated statelessly from time, so pausing, slow motion, skipping and replays are exact.
 */
import { clamp, lerpAngle, smooth, span } from "./math";

export const P = {
  lean: 0, side: 1, twist: 2, headP: 3, headY: 4,
  hipFL: 5, hipAL: 6, kneeL: 7, hipFR: 8, hipAR: 9, kneeR: 10,
  shFL: 11, shAL: 12, elbL: 13, shFR: 14, shAR: 15, elbR: 16,
  hx: 17, hy: 18, hz: 19, batYaw: 20, batPitch: 21, batFace: 22, ik: 23,
  bodyP: 24, bodyR: 25, hop: 26, fwd: 27, rt: 28,
} as const;
export type PoseKey = keyof typeof P;
export const POSE_SIZE = 29;
export type Pose = Float32Array;
/** Non-angular channels (blended linearly, everything else by the shortest angle). */
const LINEAR = new Set<number>([P.hx, P.hy, P.hz, P.ik, P.hop, P.fwd, P.rt]);
/** Upper-body channels (an "upper" overlay clip replaces these over a gait). */
export const UPPER: readonly number[] = [P.headP, P.headY, P.shFL, P.shAL, P.elbL, P.shFR, P.shAR, P.elbR, P.hx, P.hy, P.hz, P.batYaw, P.batPitch, P.batFace, P.ik];

export const newPose = (): Pose => new Float32Array(POSE_SIZE);

const BASE: Partial<Record<PoseKey, number>> = { kneeL: 0.06, kneeR: 0.06, elbL: 0.2, elbR: 0.2, shAL: 0.1, shAR: 0.1, hipAL: 0.05, hipAR: 0.05 };
export function basePose(out: Pose): Pose {
  out.fill(0);
  for (const k in BASE) out[P[k as PoseKey]] = BASE[k as PoseKey]!;
  return out;
}

export function blendPose(out: Pose, a: Pose, b: Pose, t: number): Pose {
  for (let i = 0; i < POSE_SIZE; i++) out[i] = LINEAR.has(i) ? a[i] + (b[i] - a[i]) * t : lerpAngle(a[i], b[i], t);
  return out;
}

/* ------------------------------------------------------------------ clips */

type Key = [number, Partial<Record<PoseKey, number>>];
export interface ClipDef {
  dur: number;
  loop?: boolean;
  /** Contact / release moment inside the clip (s). */
  mark?: number;
  /** Channels after `mark` get the `aim` parameter added (shots: twist / bat yaw towards the hit direction). */
  aim?: boolean;
  keys: Key[];
}
interface Clip { name: string; dur: number; loop: boolean; mark: number; aim: boolean; times: number[]; vals: Float32Array[]; tans: Float32Array[] }

const S = { lean: 0.32, hipFL: 0.25, hipFR: 0.2, kneeL: 0.42, kneeR: 0.4, hipAL: 0.16, hipAR: 0.14, headY: 1.32, headP: 0.12, twist: 0.12, ik: 1, hx: 0.06, hy: 0.3, hz: -0.22, batYaw: 2.2, batPitch: -1.25, batFace: 0 };
const BACKLIFT = { ...S, hx: 0.12, hy: 0.12, hz: 0.18, batYaw: 2.6, batPitch: 0.55, twist: 0.05 };
const READY = { lean: 0.55, hipFL: 0.55, hipFR: 0.55, kneeL: 0.75, kneeR: 0.75, hipAL: 0.22, hipAR: 0.22, shFL: 0.75, shFR: 0.75, elbL: 0.55, elbR: 0.55, shAL: 0.15, shAR: 0.15, headP: -0.35 };
const KEEP = { lean: 0.55, hipFL: 1.55, hipFR: 1.55, kneeL: 2.15, kneeR: 2.15, hipAL: 0.42, hipAR: 0.42, ik: 2, hx: 0, hy: 0.5, hz: -0.25, headP: -0.25 };
const UMP = { shFL: 0.35, shFR: 0.35, elbL: 1.25, elbR: 1.25, shAL: -0.25, shAR: -0.25 };

/** Every clip. Times in seconds. */
export const CLIPS: Record<string, ClipDef> = {
  // Relaxed stand: weight drifts onto the right leg and back, shoulders settle, head looks around a little.
  idle: { dur: 6, loop: true, keys: [
    [0, { hipAL: 0.06, hipAR: 0.04 }],
    [1.6, { lean: 0.03, side: 0.03, bodyR: -0.025, kneeL: 0.16, kneeR: 0.04, elbL: 0.26, elbR: 0.24, headY: 0.12 }],
    [3, { lean: 0.02, elbL: 0.24, elbR: 0.26, headY: 0.05 }],
    [4.4, { lean: 0.035, side: -0.02, bodyR: 0.02, kneeL: 0.05, kneeR: 0.13, elbL: 0.22, elbR: 0.27, headY: -0.1, headP: 0.04 }],
    [6, { hipAL: 0.06, hipAR: 0.04 }],
  ] },
  // ---------------- batter
  stance: { dur: 2, loop: true, keys: [[0, S], [1, { ...S, hz: -0.2, kneeL: 0.45, kneeR: 0.43 }], [2, S]] },
  trigger: { dur: 0.5, keys: [[0, S], [0.22, { ...S, rt: 0.06, hz: -0.05, batPitch: -0.2, batYaw: 2.5 }], [0.5, BACKLIFT]] },
  leave: { dur: 1.1, keys: [[0, BACKLIFT], [0.25, { ...BACKLIFT, hz: 0.55, hx: 0.2, hy: 0, batPitch: 1.35, batYaw: 2.9, side: 0.12, headY: 1.4 }], [0.8, { ...BACKLIFT, hz: 0.55, hx: 0.2, hy: 0, batPitch: 1.35, batYaw: 2.9, side: 0.12, headY: 1.5 }], [1.1, S]] },
  defend: { dur: 1.0, mark: 0.3, keys: [[0, BACKLIFT], [0.18, { ...BACKLIFT, rt: -0.15, hipAL: 0.38, kneeL: 0.6, hz: 0 }], [0.3, { ...S, rt: -0.3, side: -0.22, lean: 0.38, hipAL: 0.5, kneeL: 0.78, hipAR: 0.28, kneeR: 0.25, hx: -0.42, hy: 0.3, hz: -0.28, batYaw: -1.57, batPitch: -1.35, headP: 0.55, headY: 1.15, twist: 0.2 }], [0.75, { ...S, rt: -0.3, side: -0.22, lean: 0.38, hipAL: 0.5, kneeL: 0.78, hipAR: 0.28, kneeR: 0.25, hx: -0.4, hy: 0.3, hz: -0.27, batYaw: -1.57, batPitch: -1.3, headP: 0.5, headY: 1.15, twist: 0.2 }], [1.0, S]] },
  drive: { dur: 1.15, mark: 0.36, aim: true, keys: [[0, BACKLIFT], [0.2, { ...BACKLIFT, rt: -0.22, hipAL: 0.42, kneeL: 0.62, hz: 0.32, batPitch: 1.1, batYaw: 2.9 }], [0.36, { ...S, rt: -0.44, side: -0.3, lean: 0.3, twist: 0.25, hipAL: 0.56, kneeL: 0.76, hipAR: 0.3, kneeR: 0.22, hx: -0.46, hy: 0.32, hz: -0.16, batPitch: -1.2, batYaw: -1.6, headP: 0.5, headY: 1.2 }], [0.55, { rt: -0.44, side: -0.25, lean: 0.25, twist: 0.5, hipAL: 0.56, kneeL: 0.7, hipAR: 0.3, kneeR: 0.25, hx: -0.55, hy: 0.42, hz: 0.25, batPitch: 0.2, batYaw: -0.7, headP: 0.3, headY: 1.1, ik: 1 }], [0.85, { rt: -0.42, side: -0.2, lean: 0.2, twist: 0.75, hipAL: 0.56, kneeL: 0.68, hipAR: 0.3, kneeR: 0.3, hx: -0.3, hy: 0.1, hz: 0.62, batPitch: 1.0, batYaw: -2.6, headP: 0.2, headY: 0.9, ik: 1 }], [1.15, { rt: -0.4, side: -0.15, lean: 0.18, twist: 0.7, hipAL: 0.5, kneeL: 0.6, hipAR: 0.28, kneeR: 0.3, hx: -0.28, hy: 0.1, hz: 0.6, batPitch: 1.0, batYaw: -2.6, headY: 0.8, ik: 1 }]] },
  loft: { dur: 1.25, mark: 0.38, aim: true, keys: [[0, BACKLIFT], [0.22, { ...BACKLIFT, rt: -0.3, hipAL: 0.5, kneeL: 0.6, hz: 0.45, batPitch: 1.25, batYaw: 3.0, twist: -0.1 }], [0.38, { ...S, rt: -0.5, side: -0.32, lean: 0.22, twist: 0.3, hipAL: 0.6, kneeL: 0.65, hipAR: 0.32, kneeR: 0.2, hx: -0.5, hy: 0.34, hz: -0.05, batPitch: -0.9, batYaw: -1.55, headP: 0.4, headY: 1.15 }], [0.58, { rt: -0.5, side: -0.2, lean: 0.05, twist: 0.7, hipAL: 0.6, kneeL: 0.55, hipAR: 0.32, kneeR: 0.25, hx: -0.5, hy: 0.35, hz: 0.6, batPitch: 0.6, batYaw: -0.8, headP: 0, headY: 1.0, ik: 1 }], [0.9, { rt: -0.48, side: -0.1, lean: -0.05, twist: 1.0, hipAL: 0.58, kneeL: 0.5, hipAR: 0.3, kneeR: 0.3, hx: -0.2, hy: 0.05, hz: 0.78, batPitch: 1.3, batYaw: -2.8, headP: -0.25, headY: 0.8, ik: 1 }], [1.25, { rt: -0.45, side: -0.1, lean: -0.05, twist: 1.0, hipAL: 0.55, kneeL: 0.5, hipAR: 0.3, kneeR: 0.3, hx: -0.2, hy: 0.05, hz: 0.75, batPitch: 1.3, batYaw: -2.8, headP: -0.3, headY: 0.7, ik: 1 }]] },
  cut: { dur: 1.05, mark: 0.32, aim: true, keys: [[0, BACKLIFT], [0.18, { ...BACKLIFT, rt: 0.12, fwd: 0.12, hz: 0.4, batPitch: 1.2, batYaw: 2.4, kneeR: 0.5 }], [0.32, { ...S, rt: 0.15, fwd: 0.18, lean: 0.25, twist: -0.2, hx: -0.05, hy: 0.58, hz: 0.05, batPitch: -0.25, batYaw: 0.25, headP: 0.4, headY: 0.7 }], [0.6, { ...S, rt: 0.15, fwd: 0.18, lean: 0.2, twist: -0.45, hx: 0.2, hy: 0.45, hz: 0.55, batPitch: 0.6, batYaw: 1.6, headP: 0.2, headY: 0.4 }], [1.05, { ...S, rt: 0.12, fwd: 0.15, twist: -0.4, hx: 0.2, hy: 0.4, hz: 0.5, batPitch: 0.6, batYaw: 1.7, headY: 0.4 }]] },
  pull: { dur: 1.1, mark: 0.32, aim: true, keys: [[0, BACKLIFT], [0.18, { ...BACKLIFT, rt: 0.15, hz: 0.42, batPitch: 1.1, batYaw: 2.7, kneeR: 0.5 }], [0.32, { ...S, rt: 0.12, lean: 0.12, twist: 0.6, hx: -0.45, hy: 0.05, hz: 0.32, batPitch: 0.1, batYaw: -1.0, headP: 0.2, headY: 0.9, kneeL: 0.3 }], [0.6, { ...S, rt: 0.1, lean: 0.1, twist: 1.25, hx: 0.05, hy: -0.32, hz: 0.55, batPitch: 0.6, batYaw: 3.0, headP: 0, headY: 0.5, hipFL: -0.1 }], [1.1, { ...S, rt: 0.1, lean: 0.1, twist: 1.2, hx: 0.05, hy: -0.3, hz: 0.52, batPitch: 0.6, batYaw: 3.0, headY: 0.4 }]] },
  sweep: { dur: 1.2, mark: 0.4, aim: true, keys: [[0, BACKLIFT], [0.22, { ...BACKLIFT, rt: -0.3, kneeR: 1.6, hipFR: 0.0, hipAL: 0.55, kneeL: 1.1, lean: 0.45, hz: 0.2 }], [0.4, { ...S, rt: -0.42, kneeR: 2.0, hipFR: 0.1, hipAL: 0.62, kneeL: 1.25, lean: 0.5, side: -0.2, twist: 0.35, hx: -0.6, hy: 0.22, hz: -0.42, batPitch: -0.25, batYaw: -1.2, headP: 0.4, headY: 1.1 }], [0.75, { ...S, rt: -0.42, kneeR: 2.0, hipFR: 0.1, hipAL: 0.62, kneeL: 1.25, lean: 0.45, side: -0.15, twist: 0.8, hx: -0.25, hy: -0.25, hz: 0.1, batPitch: 0.3, batYaw: -3.0, headP: 0.2, headY: 0.8 }], [1.2, { ...S, rt: -0.4, kneeR: 1.6, hipAL: 0.55, kneeL: 1.0, lean: 0.4, twist: 0.7, hx: -0.2, hy: -0.2, hz: 0.1, batPitch: 0.3, batYaw: -3.0, headY: 0.8 }]] },
  hitWicket: { dur: 1.1, mark: 0.32, keys: [[0, BACKLIFT], [0.2, { ...BACKLIFT, rt: 0.35, fwd: 0.1, kneeR: 0.7, hz: 0.42 }], [0.32, { ...S, rt: 0.45, fwd: 0.05, twist: 0.7, hx: -0.2, hy: -0.1, hz: 0.25, batPitch: -0.6, batYaw: 2.4, kneeR: 0.8 }], [1.1, { ...S, rt: 0.4, twist: 0.4, headP: 0.6, headY: -0.6, hz: -0.1, batPitch: -1.2 }]] },
  runCarry: { dur: 1, loop: true, keys: [[0, { ik: 1, hx: 0.22, hy: 0.3, hz: -0.05, batPitch: -0.45, batYaw: 0.25 }], [1, { ik: 1, hx: 0.22, hy: 0.3, hz: -0.05, batPitch: -0.45, batYaw: 0.25 }]] },
  groundBat: { dur: 0.7, keys: [[0, { lean: 0.5, hipFL: 0.8, kneeL: 0.9, hipFR: -0.3, kneeR: 0.3, ik: 1, hx: 0.12, hy: 0.6, hz: -0.4, batPitch: -0.55, batYaw: 0.05 }], [0.35, { lean: 0.75, hipFL: 0.9, kneeL: 1.0, hipFR: -0.35, kneeR: 0.25, ik: 1, hx: 0.1, hy: 0.95, hz: -0.6, batPitch: -0.45, batYaw: 0 }], [0.7, { lean: 0.35, hipFL: 0.4, kneeL: 0.5, ik: 1, hx: 0.15, hy: 0.5, hz: -0.3, batPitch: -1.0, batYaw: 0.1 }]] },
  diveCrease: { dur: 1.2, keys: [[0, { lean: 0.6, hipFL: 0.8, kneeL: 0.9, ik: 1, hx: 0.1, hy: 0.7, hz: -0.2, batPitch: -0.3 }], [0.3, { bodyP: 1.35, lean: 0.1, hipFL: -0.2, hipFR: -0.3, kneeL: 0.2, kneeR: 0.3, ik: 1, hx: 0, hy: 1.1, hz: 0.1, batPitch: -0.1, hop: 0.25, headP: -0.6 }], [0.6, { bodyP: 1.45, lean: 0.05, hipFL: -0.15, hipFR: -0.25, kneeL: 0.2, kneeR: 0.4, ik: 1, hx: 0, hy: 1.15, hz: 0.1, batPitch: -0.1, headP: -0.7 }], [1.2, { bodyP: 1.45, lean: 0.05, hipFL: -0.1, kneeL: 0.3, kneeR: 0.5, ik: 1, hx: 0, hy: 1.1, hz: 0.1, batPitch: -0.1, headP: -0.4 }]] },
  batCelebrate: { dur: 1.6, keys: [[0, { ik: 1, hx: 0.2, hy: 0.25, hz: 0.1, batPitch: -0.5 }], [0.35, { ik: 1, hx: 0.25, hy: 0.2, hz: 0.85, batPitch: 1.45, batYaw: 0.3, headP: -0.4 }], [1.2, { ik: 1, hx: 0.25, hy: 0.2, hz: 0.9, batPitch: 1.45, batYaw: 0.3, headP: -0.4, hop: 0.05 }], [1.6, { ik: 1, hx: 0.22, hy: 0.25, hz: 0.1, batPitch: -0.6 }]] },
  dismissed: { dur: 1.5, keys: [[0, { ...S }], [0.4, { lean: 0.15, headP: 0.6, headY: 0.4, ik: 1, hx: 0.22, hy: 0.12, hz: -0.18, batPitch: -1.25, batYaw: 0.3 }], [1.5, { lean: 0.12, headP: 0.7, headY: -0.2, ik: 1, hx: 0.22, hy: 0.12, hz: -0.18, batPitch: -1.25, batYaw: 0.3 }]] },
  batTuck: { dur: 1, loop: true, keys: [[0, { ik: 1, hx: 0.18, hy: 0.15, hz: 0.3, batPitch: -0.25, batYaw: 3.0, headP: 0.45 }], [1, { ik: 1, hx: 0.18, hy: 0.15, hz: 0.3, batPitch: -0.25, batYaw: 3.0, headP: 0.45 }]] },
  batWalkIn: { dur: 1, loop: true, keys: [[0, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9, batYaw: 0.2, headP: -0.1 }], [1, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9, batYaw: 0.2, headP: -0.1 }]] },
  backUp: { dur: 1, loop: true, keys: [[0, { ik: 1, hx: 0.25, hy: 0.35, hz: -0.25, batPitch: -1.1, batYaw: 0.2, lean: 0.2, headY: 0.3 }], [1, { ik: 1, hx: 0.25, hy: 0.35, hz: -0.25, batPitch: -1.1, batYaw: 0.2, lean: 0.2, headY: 0.3 }]] },
  nsIdle: { dur: 3, loop: true, keys: [[0, { ik: 1, hx: 0.2, hy: 0.3, hz: -0.25, batPitch: -1.2, batYaw: 0.1, lean: 0.08 }], [1.5, { ik: 1, hx: 0.2, hy: 0.3, hz: -0.22, batPitch: -1.2, batYaw: 0.1, lean: 0.12 }], [3, { ik: 1, hx: 0.2, hy: 0.3, hz: -0.25, batPitch: -1.2, batYaw: 0.1, lean: 0.08 }]] },
  gloveTouch: { dur: 1.2, keys: [[0, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9 }], [0.4, { ik: 0, shFL: 1.5, elbL: 0.3, shFR: 0.3, elbR: 0.6, ...{} }], [0.8, { ik: 0, shFL: 1.5, elbL: 0.3 }], [1.2, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9 }]] },
  // ---------------- bowler
  bowlPace: { dur: 1.1, mark: 0.45, keys: [
    [0, { hop: 0.32, lean: 0.05, shFR: 1.2, elbR: 1.6, shFL: 1.4, elbL: 1.4, hipFL: 0.9, kneeL: 1.3, hipFR: -0.3, kneeR: 0.7, twist: -0.3 }],
    [0.2, { hop: 0.05, lean: -0.18, twist: -0.75, shFL: 2.7, elbL: 0.25, shFR: -1.0, elbR: 0.15, hipFL: 0.7, kneeL: 0.5, hipFR: -0.15, kneeR: 0.5, headY: -0.3 }],
    [0.35, { lean: -0.12, twist: -0.55, shFL: 2.4, elbL: 0.3, shFR: -2.35, elbR: 0.05, hipFL: 0.55, kneeL: 0.08, hipFR: -0.45, kneeR: 0.35, headY: -0.2 }],
    [0.45, { lean: 0.15, twist: 0.1, shFL: 1.0, elbL: 0.6, shFR: -3.4, elbR: 0.02, hipFL: 0.5, kneeL: 0.05, hipFR: -0.55, kneeR: 0.4, headY: 0 }],
    [0.62, { lean: 0.55, twist: 0.45, shFL: -0.4, elbL: 0.8, shFR: -4.9, elbR: 0.1, hipFL: 0.3, kneeL: 0.3, hipFR: 0.2, kneeR: 0.8, headP: 0.2 }],
    [0.85, { lean: 0.5, twist: 0.35, shFL: -0.3, elbL: 0.6, shFR: -5.5, elbR: 0.3, hipFL: -0.2, kneeL: 0.4, hipFR: 0.7, kneeR: 0.9, headP: 0.1 }],
    [1.1, { lean: 0.3, twist: 0.2, shFL: 0.2, elbL: 0.6, shFR: -5.75, elbR: 0.5, hipFL: 0.2, kneeL: 0.5, hipFR: 0.1, kneeR: 0.5 }]] },
  bowlSpin: { dur: 1.1, mark: 0.45, keys: [
    [0, { hop: 0.12, lean: 0.05, shFR: 1.0, elbR: 1.4, shFL: 1.2, elbL: 1.3, hipFL: 0.6, kneeL: 0.9, twist: -0.25 }],
    [0.2, { hop: 0, lean: -0.08, twist: -0.6, shFL: 2.5, elbL: 0.4, shFR: -1.1, elbR: 0.3, hipFL: 0.5, kneeL: 0.4, hipFR: -0.2, kneeR: 0.4, headY: -0.25 }],
    [0.35, { lean: -0.05, twist: -0.45, shFL: 2.2, elbL: 0.4, shFR: -2.4, elbR: 0.15, hipFL: 0.45, kneeL: 0.15, hipFR: -0.35, kneeR: 0.35 }],
    [0.45, { lean: 0.12, twist: 0.05, shFL: 1.0, elbL: 0.6, shFR: -3.3, elbR: 0.1, hipFL: 0.45, kneeL: 0.12, hipFR: -0.4, kneeR: 0.4 }],
    [0.65, { lean: 0.42, twist: 0.5, shFL: -0.2, elbL: 0.7, shFR: -4.7, elbR: 0.4, hipFL: 0.2, kneeL: 0.3, hipFR: 0.3, kneeR: 0.7, headP: 0.2 }],
    [1.1, { lean: 0.25, twist: 0.3, shFL: 0.2, elbL: 0.6, shFR: -5.6, elbR: 0.6, hipFL: 0.1, kneeL: 0.3, hipFR: 0.1, kneeR: 0.3 }]] },
  appeal: { dur: 1.4, keys: [[0, { lean: 0.2 }], [0.25, { lean: -0.3, shFL: 2.6, shFR: 2.6, shAL: 0.5, shAR: 0.5, elbL: 0.2, elbR: 0.2, headP: -0.4, hop: 0.05, kneeL: 0.3, kneeR: 0.2 }], [1.0, { lean: -0.25, shFL: 2.7, shFR: 2.7, shAL: 0.4, shAR: 0.4, elbL: 0.25, elbR: 0.25, headP: -0.45 }], [1.4, { lean: 0, shFL: 0.3, shFR: 0.3, elbL: 0.4, elbR: 0.4 }]] },
  celebrate: { dur: 1.8, loop: true, keys: [[0, { shFL: 2.8, shFR: 2.8, shAL: 0.6, shAR: 0.6, elbL: 0.3, elbR: 0.3, headP: -0.4, lean: -0.15 }], [0.3, { shFL: 2.9, shFR: 2.6, shAL: 0.5, shAR: 0.7, elbL: 0.6, elbR: 0.2, hop: 0.25, headP: -0.5, lean: -0.2, kneeL: 0.6, kneeR: 0.6 }], [0.6, { shFL: 2.7, shFR: 2.9, shAL: 0.6, shAR: 0.5, elbL: 0.3, elbR: 0.5, hop: 0, headP: -0.4, lean: -0.1 }], [0.9, { shFL: 2.9, shFR: 2.7, shAL: 0.7, shAR: 0.6, elbL: 0.2, elbR: 0.3, hop: 0.2, headP: -0.5, lean: -0.2, kneeL: 0.6, kneeR: 0.6 }], [1.8, { shFL: 2.8, shFR: 2.8, shAL: 0.6, shAR: 0.6, elbL: 0.3, elbR: 0.3, headP: -0.4, lean: -0.15 }]] },
  fistPump: { dur: 1.2, keys: [[0, { lean: 0.2 }], [0.25, { lean: 0.35, shFR: 1.2, elbR: 2.2, shFL: -0.3, kneeL: 0.6, kneeR: 0.3, headP: -0.3 }], [0.5, { lean: 0.45, shFR: 0.2, elbR: 2.3, kneeL: 0.7, headP: -0.4 }], [0.8, { lean: 0.3, shFR: 1.3, elbR: 2.2, kneeL: 0.5 }], [1.2, { lean: 0.35, shFR: 0.2, elbR: 2.3, kneeL: 0.6 }]] },
  kneeSlide: { dur: 1.6, keys: [[0, { lean: 0.3 }], [0.3, { kneeL: 2.3, kneeR: 2.3, hipFL: 0.1, hipFR: 0.1, lean: -0.35, shAL: 1.4, shAR: 1.4, elbL: 0.2, elbR: 0.2, headP: -0.5 }], [1.6, { kneeL: 2.3, kneeR: 2.3, hipFL: 0.1, hipFR: 0.1, lean: -0.4, shFL: 2.6, shFR: 2.6, shAL: 0.5, shAR: 0.5, headP: -0.6 }]] },
  // ---------------- fielders / keeper
  ready: { dur: 2, loop: true, keys: [[0, READY], [1, { ...READY, kneeL: 0.8, kneeR: 0.8 }], [2, READY]] },
  walkIn: { dur: 1, loop: true, keys: [[0, { shFL: 0.5, shFR: 0.5, elbL: 0.5, elbR: 0.5 }], [1, { shFL: 0.5, shFR: 0.5, elbL: 0.5, elbR: 0.5 }]] },
  pickup: { dur: 0.6, mark: 0.32, keys: [[0, { lean: 0.4, kneeL: 0.5, kneeR: 0.4 }], [0.32, { lean: 1.25, hipFL: 0.9, kneeL: 1.2, hipFR: 0.3, kneeR: 0.6, shFR: 1.3, elbR: 0.2, shFL: 0.9, elbL: 0.5, headP: 0.4 }], [0.6, { lean: 0.35, hipFL: 0.3, kneeL: 0.4, shFR: -1.0, elbR: 1.2, twist: -0.4 }]] },
  throw: { dur: 0.95, mark: 0.42, keys: [[0, { lean: 0.1, twist: -0.6, shFR: -1.6, elbR: 1.4, shFL: 1.5, elbL: 0.2, shAL: 0.2, hipFL: 0.5, kneeL: 0.3, hipFR: -0.2 }], [0.3, { lean: -0.05, twist: -0.75, shFR: -2.4, elbR: 1.0, shFL: 1.6, elbL: 0.1, hipFL: 0.6, kneeL: 0.2, hipFR: -0.4, kneeR: 0.4 }], [0.42, { lean: 0.25, twist: 0.2, shFR: -3.6, elbR: 0.15, shFL: 0.6, elbL: 0.6, hipFL: 0.5, kneeL: 0.2, hipFR: -0.4 }], [0.65, { lean: 0.5, twist: 0.5, shFR: -5.0, elbR: 0.3, shFL: -0.3, elbL: 0.6, hipFL: 0.3, kneeL: 0.4, hipFR: 0.4, kneeR: 0.7 }], [0.95, { lean: 0.25, twist: 0.2, shFR: -5.8, elbR: 0.4, shFL: 0.1, elbL: 0.4 }]] },
  catch: { dur: 1.0, mark: 0.35, keys: [[0, { ...READY, ik: 2, hx: 0, hy: 0.45, hz: 0.45 }], [0.35, { lean: 0.1, ik: 2, hx: 0, hy: 0.35, hz: 0.45, headP: 0.4, kneeL: 0.35, kneeR: 0.35 }], [0.6, { lean: 0.15, ik: 2, hx: 0, hy: 0.18, hz: 0.28, headP: 0.5, kneeL: 0.4, kneeR: 0.4 }], [1.0, { lean: 0.05, ik: 2, hx: 0, hy: 0.2, hz: 0.3, headP: 0.3 }]] },
  catchHigh: { dur: 1.0, mark: 0.35, keys: [[0, { ik: 2, hx: 0, hy: 0.25, hz: 0.95, headP: -0.8, lean: -0.15 }], [0.35, { ik: 2, hx: 0, hy: 0.25, hz: 1.05, headP: -0.9, lean: -0.2 }], [0.65, { ik: 2, hx: 0, hy: 0.2, hz: 0.35, headP: 0.4, lean: 0.1, kneeL: 0.4, kneeR: 0.4 }], [1.0, { ik: 2, hx: 0, hy: 0.2, hz: 0.32, headP: 0.3 }]] },
  diveRight: { dur: 1.3, mark: 0.38, keys: [[0, { ...READY }], [0.15, { lean: 0.4, side: 0.4, kneeL: 0.9, kneeR: 0.6, hipAL: 0.4, ik: 2, hx: 0.6, hy: 0.3, hz: 0.4 }], [0.38, { bodyR: 1.3, hop: 0.45, side: 0.1, lean: 0.05, ik: 2, hx: 0.95, hy: 0.2, hz: 0.45, hipAL: 0.5, kneeL: 0.3, kneeR: 0.5, headY: -0.3 }], [0.7, { bodyR: 1.5, hop: 0, lean: 0.05, ik: 2, hx: 0.9, hy: 0.25, hz: 0.3, hipAL: 0.4, kneeL: 0.5, kneeR: 0.7 }], [1.3, { bodyR: 1.45, hop: 0, ik: 2, hx: 0.6, hy: 0.35, hz: 0.25, hipAL: 0.3, kneeL: 0.9, kneeR: 1.0 }]] },
  slide: { dur: 1.2, keys: [[0, { lean: 0.5, kneeL: 0.8, kneeR: 0.6 }], [0.3, { bodyR: 1.2, lean: 0.2, hipAL: 0.6, kneeL: 0.2, kneeR: 1.4, ik: 2, hx: 0.6, hy: 0.6, hz: 0.1 }], [1.2, { bodyR: 1.1, lean: 0.2, hipAL: 0.5, kneeL: 0.3, kneeR: 1.3, ik: 2, hx: 0.5, hy: 0.5, hz: 0.1 }]] },
  keep: { dur: 2, loop: true, keys: [[0, KEEP], [1, { ...KEEP, hz: -0.22 }], [2, KEEP]] },
  keepTake: { dur: 0.9, mark: 0.25, keys: [[0, KEEP], [0.25, { lean: 0.3, hipFL: 0.8, hipFR: 0.8, kneeL: 1.0, kneeR: 1.0, hipAL: 0.35, hipAR: 0.35, ik: 2, hx: 0, hy: 0.45, hz: 0.25, headP: 0.2 }], [0.9, { lean: 0.25, hipFL: 0.4, hipFR: 0.4, kneeL: 0.5, kneeR: 0.5, ik: 2, hx: 0, hy: 0.3, hz: 0.15 }]] },
  stump: { dur: 0.9, mark: 0.4, keys: [[0, KEEP], [0.2, { lean: 0.4, hipFL: 1.0, hipFR: 1.0, kneeL: 1.3, kneeR: 1.3, hipAL: 0.4, hipAR: 0.4, ik: 2, hx: 0, hy: 0.5, hz: 0.1 }], [0.4, { lean: 0.8, hipFL: 1.0, hipFR: 1.1, kneeL: 1.2, kneeR: 1.3, ik: 2, hx: 0, hy: 0.85, hz: -0.25 }], [0.9, { lean: 0.3, hipFL: 0.5, hipFR: 0.5, kneeL: 0.6, kneeR: 0.6, ik: 2, hx: 0, hy: 0.5, hz: 0.3 }]] },
  // ---------------- fielding effort (v3 scene: dives, slides, leaps, fumbles, drops, relays)
  /** Forward full-length dive: take-off, airborne at full stretch (mark), belly landing, lying with the arms out. */
  diveFwd: { dur: 1.3, mark: 0.3, keys: [
    [0, { lean: 0.55, hipFL: 0.6, kneeL: 0.7, hipFR: -0.3, kneeR: 0.4, shFL: 1.2, shFR: 1.2, elbL: 0.5, elbR: 0.5, headP: -0.2 }],
    [0.14, { bodyP: 0.85, hop: 0.35, lean: 0.2, hipFL: 0.1, kneeL: 0.2, hipFR: -0.4, kneeR: 0.5, ik: 2, hx: 0, hy: 0.35, hz: 0.95, headP: -0.7 }],
    [0.3, { bodyP: 1.45, hop: 0.28, lean: 0.05, hipFL: -0.1, kneeL: 0.15, hipFR: -0.2, kneeR: 0.35, ik: 2, hx: 0, hy: 0.12, hz: 1.12, headP: -0.9 }],
    [0.48, { bodyP: 1.52, hop: 0, lean: 0, hipFL: -0.1, kneeL: 0.3, hipFR: -0.15, kneeR: 0.5, ik: 2, hx: 0, hy: 0.1, hz: 1.08, headP: -0.85 }],
    [1.3, { bodyP: 1.5, hop: 0, lean: 0.05, hipFL: -0.1, kneeL: 0.5, hipFR: -0.1, kneeR: 0.7, ik: 2, hx: 0.05, hy: 0.15, hz: 0.95, headP: -0.75, headY: 0.2 }]] },
  /** Up from a forward dive (prone → crouch → ready). */
  getUp: { dur: 0.9, keys: [
    [0, { bodyP: 1.5, kneeL: 0.5, kneeR: 0.7, hipFL: -0.1, hipFR: -0.1, ik: 2, hx: 0.05, hy: 0.15, hz: 0.95, headP: -0.75 }],
    [0.32, { bodyP: 0.85, lean: 0.3, hipFL: 1.5, kneeL: 2.0, hipFR: 0.6, kneeR: 1.2, ik: 0, shFL: 1.5, shFR: 1.5, elbL: 0.3, elbR: 0.3, headP: -0.4 }],
    [0.62, { bodyP: 0.15, lean: 0.6, hipFL: 1.0, kneeL: 1.2, hipFR: 0.5, kneeR: 0.8, shFL: 0.8, shFR: 0.8, headP: -0.2 }],
    [0.9, READY]] },
  /** Up from a sideways dive (diveRight end pose → ready). */
  sideUp: { dur: 0.9, keys: [
    [0, { bodyR: 1.45, ik: 2, hx: 0.6, hy: 0.35, hz: 0.25, hipAL: 0.3, kneeL: 0.9, kneeR: 1.0 }],
    [0.35, { bodyR: 0.65, lean: 0.5, hipFL: 1.2, kneeL: 1.5, hipFR: 1.0, kneeR: 1.6, ik: 0, shFR: 0.8, elbR: 0.4, shFL: 0.5 }],
    [0.9, READY]] },
  /** Sliding stop on the left hip; the right hand sweeps the ball back infield at the mark. */
  slideFlick: { dur: 1.4, mark: 0.45, keys: [
    [0, { lean: 0.5, kneeL: 0.8, kneeR: 0.6, shFL: 0.8, shFR: 0.8, elbL: 1, elbR: 1 }],
    [0.22, { bodyR: -1.1, lean: 0.25, hipFL: 0.9, kneeL: 0.3, hipFR: 0.4, kneeR: 1.5, hipAR: 0.3, shFL: 0.6, shAL: 1.0, elbL: 0.2, shFR: 1.3, shAR: 0.2, elbR: 0.2, headP: 0.3 }],
    [0.45, { bodyR: -1.15, lean: 0.2, hipFL: 0.9, kneeL: 0.3, hipFR: 0.4, kneeR: 1.5, shFL: 0.6, shAL: 1.0, shFR: 0.7, shAR: 0.5, elbR: 0.1, twist: 0.3, headP: 0.35 }],
    [0.62, { bodyR: -1.15, lean: 0.2, shFR: -0.9, shAR: 0.9, elbR: 0.2, twist: -0.4, headY: -0.6, headP: 0.1 }],
    [1.4, { bodyR: -1.05, lean: 0.3, kneeL: 0.4, kneeR: 1.3, shFR: 0.3, shAR: 0.3, shFL: 0.4, shAL: 0.9, headY: -0.4, twist: -0.2 }]] },
  /** Leap at the rope, both arms at full stretch (mark = top of the jump). */
  leap: { dur: 1.2, mark: 0.42, keys: [
    [0, { lean: 0.2, kneeL: 0.5, kneeR: 0.5, headP: -0.6 }],
    [0.18, { lean: 0.35, hipFL: 0.7, hipFR: 0.7, kneeL: 1.1, kneeR: 1.1, shFL: -0.4, shFR: -0.4, headP: -0.7 }],
    [0.42, { hop: 0.7, lean: -0.15, hipFL: 0.1, hipFR: -0.1, kneeL: 0.25, kneeR: 0.5, shFL: 3.0, shFR: 3.12, shAL: 0.1, shAR: 0.05, elbL: 0.05, elbR: 0, headP: -0.95 }],
    [0.7, { hop: 0, lean: 0.25, kneeL: 0.8, kneeR: 0.8, hipFL: 0.6, hipFR: 0.6, shFL: 1.5, shFR: 1.5, elbL: 0.3, elbR: 0.3, headP: -0.5 }],
    [1.2, { lean: 0.1, kneeL: 0.2, kneeR: 0.2, hipFL: 0.1, hipFR: 0.1, shFL: 0.3, shFR: 0.3, headP: -0.4 }]] },
  /** Hands on hips, watching the ball sail away. */
  watch: { dur: 3, loop: true, keys: [[0, { shAL: 0.65, shAR: 0.65, shFL: -0.25, shFR: -0.25, elbL: 1.9, elbR: 1.9, headP: -0.5 }], [1.5, { shAL: 0.7, shAR: 0.62, shFL: -0.25, shFR: -0.2, elbL: 1.9, elbR: 1.95, headP: -0.45, headY: 0.15 }], [3, { shAL: 0.65, shAR: 0.65, shFL: -0.25, shFR: -0.25, elbL: 1.9, elbR: 1.9, headP: -0.5 }]] },
  /** Misfield: goes down to gather (mark), the ball squirts away, head turns after it. */
  fumble: { dur: 1.2, mark: 0.3, keys: [
    [0, { lean: 0.45, kneeL: 0.5, kneeR: 0.4 }],
    [0.3, { lean: 1.1, hipFL: 0.9, kneeL: 1.1, hipFR: 0.3, kneeR: 0.6, ik: 2, hx: 0, hy: 0.55, hz: -0.65, headP: 0.5 }],
    [0.45, { lean: 0.95, hipFL: 0.9, kneeL: 1.1, hipFR: 0.3, kneeR: 0.6, ik: 2, hx: 0.15, hy: 0.4, hz: -0.4, headP: 0.6, headY: 0.4 }],
    [0.75, { lean: 0.5, hipFL: 0.4, kneeL: 0.5, ik: 0, shFL: 0.4, shFR: 0.6, elbL: 0.8, elbR: 0.8, headY: 1.1, twist: 0.4 }],
    [1.2, { lean: 0.4, kneeL: 0.4, ik: 0, headY: 0.9, twist: 0.3 }]] },
  /** Hands cupped low in front while running in (upper-body overlay for running catches). */
  catchCup: { dur: 1, loop: true, keys: [[0, { ik: 2, hx: 0, hy: 0.42, hz: 0.05, headP: 0.45 }], [1, { ik: 2, hx: 0, hy: 0.42, hz: 0.05, headP: 0.45 }]] },
  /** Low catch at the end of a run (knees bent, hands at the shins). */
  catchLow: { dur: 1.0, mark: 0.3, keys: [[0, { lean: 0.5, ik: 2, hx: 0, hy: 0.5, hz: 0 }], [0.3, { lean: 0.75, hipFL: 0.8, hipFR: 0.6, kneeL: 1.0, kneeR: 0.8, ik: 2, hx: 0, hy: 0.45, hz: -0.35, headP: 0.6 }], [1.0, { lean: 0.2, ik: 2, hx: 0, hy: 0.3, hz: 0.25, headP: 0.2 }]] },
  /** Dropped: the ball bursts out of the hands after the mark, a grab at it, then down on the haunches. */
  dropCatch: { dur: 1.4, mark: 0.35, keys: [
    [0, { ...READY, ik: 2, hx: 0, hy: 0.45, hz: 0.45 }],
    [0.35, { lean: 0.1, ik: 2, hx: 0, hy: 0.35, hz: 0.45, headP: 0.4, kneeL: 0.35, kneeR: 0.35 }],
    [0.5, { lean: 0.35, ik: 2, hx: 0.1, hy: 0.55, hz: 0.1, headP: 0.6 }],
    [0.75, { lean: 0.85, hipFL: 0.7, hipFR: 0.7, kneeL: 0.9, kneeR: 0.9, ik: 2, hx: 0, hy: 0.6, hz: -0.55, headP: 0.6 }],
    [1.4, { lean: 0.7, hipFL: 0.6, hipFR: 0.6, kneeL: 0.8, kneeR: 0.8, ik: 2, hx: 0, hy: 0.5, hz: -0.5, headP: 0.5 }]] },
  /** Boundary relay: caught overhead at the rope, then tossed up and back infield (mark) before stepping over. */
  relayToss: { dur: 1.0, mark: 0.35, keys: [
    [0, { ik: 2, hx: 0, hy: 0.25, hz: 1.0, headP: -0.8, lean: -0.2 }],
    [0.2, { ik: 2, hx: 0, hy: 0.05, hz: 0.7, lean: -0.3, headP: -0.3, kneeL: 0.4 }],
    [0.35, { ik: 2, hx: 0, hy: 0.55, hz: 1.05, lean: -0.35, headP: -0.6, hop: 0.15 }],
    [0.7, { ik: 0, shFL: 2.2, shFR: 2.2, lean: -0.25, hop: 0, kneeL: 0.5, kneeR: 0.3, headP: -0.4 }],
    [1.0, { ik: 0, shFL: 1.0, shFR: 1.0, lean: -0.1 }]] },
  /** Runner breaks the stumps with the ball in hand (bowler / fielder at the stumps). */
  breakStumps: { dur: 0.8, mark: 0.28, keys: [[0, { lean: 0.3, ik: 2, hx: 0.1, hy: 0.45, hz: 0.2 }], [0.28, { lean: 0.8, hipFL: 0.7, hipFR: 0.7, kneeL: 0.9, kneeR: 0.8, ik: 2, hx: 0.15, hy: 0.75, hz: -0.45, headP: 0.5 }], [0.8, { lean: 0.3, ik: 0, shFR: 2.6, elbR: 0.2, shFL: 0.4, headP: -0.3 }]] },
  // ---------------- wicket celebrations (fielding side)
  /** Catcher throws the ball high in the air (release at the mark). */
  tossUp: { dur: 1.2, mark: 0.32, keys: [[0, { shFR: 0.6, elbR: 1.4, lean: 0.1 }], [0.2, { shFR: 0.2, elbR: 1.0, lean: 0.25, kneeL: 0.5, kneeR: 0.5 }], [0.32, { shFR: 2.9, elbR: 0.1, lean: -0.25, headP: -0.7, hop: 0.1 }], [0.7, { shFR: 2.9, shFL: 2.3, elbR: 0.1, headP: -0.6, lean: -0.2, hop: 0.05 }], [1.2, { shFR: 2.6, shFL: 2.6, shAL: 0.5, shAR: 0.5, headP: -0.4 }]] },
  /** Arms out wide (the bowler's "aeroplane" run-away) – used as an upper-body overlay while running. */
  aeroplane: { dur: 1.2, loop: true, keys: [[0, { shAL: 1.5, shAR: 1.5, shFL: 0.1, shFR: 0.1, elbL: 0.1, elbR: 0.1, headP: -0.3 }], [0.6, { shAL: 1.35, shAR: 1.65, shFL: 0.2, shFR: 0.0, elbL: 0.15, elbR: 0.05, headP: -0.4, headY: 0.2 }], [1.2, { shAL: 1.5, shAR: 1.5, shFL: 0.1, shFR: 0.1, elbL: 0.1, elbR: 0.1, headP: -0.3 }]] },
  highFive: { dur: 0.9, mark: 0.35, keys: [[0, { shFR: 1.0, elbR: 0.8 }], [0.25, { shFR: 2.6, shAR: 0.25, elbR: 0.4, lean: -0.1 }], [0.35, { shFR: 2.75, shAR: 0.1, elbR: 0.1, hop: 0.12, lean: -0.15, headP: -0.3 }], [0.9, { shFR: 1.2, elbR: 0.8, hop: 0 }]] },
  /** Arms round the team-mates, bobbing. */
  huddle: { dur: 1.2, loop: true, keys: [[0, { lean: 0.38, hipFL: 0.3, hipFR: 0.3, kneeL: 0.45, kneeR: 0.45, shFL: 1.25, shFR: 1.25, shAL: 1.15, shAR: 1.15, elbL: 0.35, elbR: 0.35, headP: 0.35 }], [0.6, { lean: 0.42, hipFL: 0.35, hipFR: 0.35, kneeL: 0.7, kneeR: 0.7, shFL: 1.3, shFR: 1.3, shAL: 1.1, shAR: 1.1, elbL: 0.4, elbR: 0.4, headP: 0.4, hop: 0.06 }], [1.2, { lean: 0.38, hipFL: 0.3, hipFR: 0.3, kneeL: 0.45, kneeR: 0.45, shFL: 1.25, shFR: 1.25, shAL: 1.15, shAR: 1.15, elbL: 0.35, elbR: 0.35, headP: 0.35 }]] },
  // ---------------- umpire
  umpIdle: { dur: 3, loop: true, keys: [[0, UMP], [1.5, { ...UMP, lean: 0.04 }], [3, UMP]] },
  umpWatch: { dur: 2, loop: true, keys: [[0, { lean: 0.42, hipFL: 0.35, hipFR: 0.35, kneeL: 0.4, kneeR: 0.4, shFL: 0.75, shFR: 0.75, elbL: 0.25, elbR: 0.25, headP: -0.35 }], [2, { lean: 0.42, hipFL: 0.35, hipFR: 0.35, kneeL: 0.4, kneeR: 0.4, shFL: 0.75, shFR: 0.75, elbL: 0.25, elbR: 0.25, headP: -0.35 }]] },
  sigOut: { dur: 1.6, keys: [[0, UMP], [0.35, { shFR: 2.75, elbR: 0.05, shFL: 0.2, elbL: 0.3, headP: -0.1 }], [1.3, { shFR: 2.75, elbR: 0.05, shFL: 0.2, elbL: 0.3 }], [1.6, UMP]] },
  sigFour: { dur: 1.8, keys: [[0, UMP], [0.3, { shFR: 1.5, shAR: -0.6, elbR: 0.05 }], [0.6, { shFR: 1.5, shAR: 0.8, elbR: 0.05 }], [0.9, { shFR: 1.5, shAR: -0.6, elbR: 0.05 }], [1.2, { shFR: 1.5, shAR: 0.8, elbR: 0.05 }], [1.5, { shFR: 1.5, shAR: -0.4, elbR: 0.05 }], [1.8, UMP]] },
  sigSix: { dur: 1.8, keys: [[0, UMP], [0.35, { shFL: 3.05, shFR: 3.05, elbL: 0, elbR: 0, shAL: 0.1, shAR: 0.1 }], [1.5, { shFL: 3.05, shFR: 3.05, elbL: 0, elbR: 0, shAL: 0.1, shAR: 0.1 }], [1.8, UMP]] },
  sigWide: { dur: 1.7, keys: [[0, UMP], [0.35, { shAL: 1.55, shAR: 1.55, elbL: 0, elbR: 0, shFL: 0, shFR: 0 }], [1.4, { shAL: 1.55, shAR: 1.55, elbL: 0, elbR: 0, shFL: 0, shFR: 0 }], [1.7, UMP]] },
  sigNoBall: { dur: 1.7, keys: [[0, UMP], [0.35, { shAR: 1.55, elbR: 0, shFR: 0, shFL: 0.2 }], [1.4, { shAR: 1.55, elbR: 0, shFR: 0, shFL: 0.2 }], [1.7, UMP]] },
  sigBye: { dur: 1.7, keys: [[0, UMP], [0.35, { shFR: 3.0, elbR: 0, shAR: 0.1 }], [1.4, { shFR: 3.0, elbR: 0 }], [1.7, UMP]] },
  sigLegBye: { dur: 1.7, keys: [[0, UMP], [0.35, { hipFL: 1.2, kneeL: 1.4, shFR: 0.8, elbR: 0.6, lean: 0.2 }], [1.4, { hipFL: 1.2, kneeL: 1.4, shFR: 0.8, elbR: 0.6, lean: 0.2 }], [1.7, UMP]] },
  // ---------------- v5: decisions, referrals, running calls
  /** Appeal turned down: a slow shake of the head, hands still clasped. */
  umpNotOut: { dur: 1.8, keys: [[0, UMP], [0.3, { ...UMP, headY: 0.42, headP: 0.05 }], [0.6, { ...UMP, headY: -0.42, headP: 0.05 }], [0.9, { ...UMP, headY: 0.38, headP: 0.05 }], [1.2, { ...UMP, headY: -0.3 }], [1.5, { ...UMP, headY: 0 }], [1.8, UMP]] },
  /** Referral to the third umpire: both hands draw the TV screen. */
  sigTV: { dur: 2.0, keys: [[0, UMP], [0.3, { shFL: 1.75, shFR: 1.75, shAL: -0.12, shAR: -0.12, elbL: 0.1, elbR: 0.1 }], [0.7, { shFL: 1.75, shFR: 1.75, shAL: 0.5, shAR: 0.5, elbL: 0.1, elbR: 0.1 }], [1.1, { shFL: 1.05, shFR: 1.05, shAL: 0.5, shAR: 0.5, elbL: 0.1, elbR: 0.1 }], [1.5, { shFL: 1.05, shFR: 1.05, shAL: -0.12, shAR: -0.12, elbL: 0.1, elbR: 0.1 }], [2.0, UMP]] },
  /** Player's review signal: the "T". */
  reviewT: { dur: 1.6, keys: [[0, {}], [0.3, { shFR: 1.5, elbR: 1.6, shAR: 0.05, shFL: 1.5, shAL: -0.75, elbL: 0.05, headP: -0.1 }], [1.2, { shFR: 1.5, elbR: 1.6, shAR: 0.05, shFL: 1.5, shAL: -0.75, elbL: 0.05, headP: -0.1 }], [1.6, {}]] },
  /** Batter's "no run": the free hand up, palm out, sending his partner back. */
  noRun: { dur: 1.5, keys: [[0, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9 }], [0.25, { ik: 0, shFL: 2.75, shAL: 0.3, elbL: 0.12, shFR: 0.3, elbR: 0.5, headP: -0.15, headY: 0.3 }], [1.1, { ik: 0, shFL: 2.7, shAL: 0.35, elbL: 0.18, shFR: 0.3, elbR: 0.5, headP: -0.15, headY: 0.25 }], [1.5, { ik: 1, hx: 0.22, hy: 0.2, hz: -0.1, batPitch: -0.9 }]] },
  // ---------------- presentation moments (toss, walk-out, results, trophy)
  clap: { dur: 0.5, loop: true, keys: [[0, { shFL: 1.25, shFR: 1.25, shAL: -0.15, shAR: -0.15, elbL: 1.05, elbR: 1.05, headP: -0.1 }], [0.25, { shFL: 1.3, shFR: 1.3, shAL: -0.42, shAR: -0.42, elbL: 0.95, elbR: 0.95, headP: -0.1 }], [0.5, { shFL: 1.25, shFR: 1.25, shAL: -0.15, shAR: -0.15, elbL: 1.05, elbR: 1.05, headP: -0.1 }]] },
  armsUp: { dur: 2.2, loop: true, keys: [[0, { shFL: 2.85, shFR: 2.85, shAL: 0.38, shAR: 0.38, elbL: 0.15, elbR: 0.15, headP: -0.35, lean: -0.08 }], [1.1, { shFL: 2.95, shFR: 2.75, shAL: 0.3, shAR: 0.45, elbL: 0.25, elbR: 0.1, headP: -0.4, lean: -0.1 }], [2.2, { shFL: 2.85, shFR: 2.85, shAL: 0.38, shAR: 0.38, elbL: 0.15, elbR: 0.15, headP: -0.35, lean: -0.08 }]] },
  pointUp: { dur: 2.4, loop: true, keys: [[0, { shFR: 2.6, shAR: 0.35, elbR: 0.05, shFL: 0.5, shAL: 0.4, elbL: 0.6, headP: -0.3, headY: -0.3 }], [1.2, { shFR: 2.7, shAR: 0.2, elbR: 0.05, shFL: 0.55, shAL: 0.45, elbL: 0.6, headP: -0.35, headY: 0.2 }], [2.4, { shFR: 2.6, shAR: 0.35, elbR: 0.05, shFL: 0.5, shAL: 0.4, elbL: 0.6, headP: -0.3, headY: -0.3 }]] },
  wave: { dur: 0.9, loop: true, keys: [[0, { shFR: 2.55, shAR: 0.55, elbR: 0.5, headP: -0.15 }], [0.45, { shFR: 2.55, shAR: 0.95, elbR: 0.35, headP: -0.15 }], [0.9, { shFR: 2.55, shAR: 0.55, elbR: 0.5, headP: -0.15 }]] },
  slump: { dur: 3, loop: true, keys: [[0, { lean: 0.78, hipFL: 0.55, hipFR: 0.55, kneeL: 0.62, kneeR: 0.62, ik: 2, hx: 0, hy: 0.38, hz: -0.42, headP: 0.45 }], [1.5, { lean: 0.82, hipFL: 0.58, hipFR: 0.58, kneeL: 0.66, kneeR: 0.66, ik: 2, hx: 0, hy: 0.38, hz: -0.44, headP: 0.5 }], [3, { lean: 0.78, hipFL: 0.55, hipFR: 0.55, kneeL: 0.62, kneeR: 0.62, ik: 2, hx: 0, hy: 0.38, hz: -0.42, headP: 0.45 }]] },
  handsOnHead: { dur: 3, loop: true, keys: [[0, { shFL: 2.45, shFR: 2.45, shAL: 0.95, shAR: 0.95, elbL: 2.15, elbR: 2.15, headP: -0.25, lean: -0.05 }], [1.5, { shFL: 2.5, shFR: 2.4, shAL: 1.0, shAR: 0.9, elbL: 2.2, elbR: 2.1, headP: 0.35, lean: 0.05 }], [3, { shFL: 2.45, shFR: 2.45, shAL: 0.95, shAR: 0.95, elbL: 2.15, elbR: 2.15, headP: -0.25, lean: -0.05 }]] },
  handshake: { dur: 0.6, loop: true, keys: [[0, { shFR: 0.95, shAR: -0.12, elbR: 0.55, lean: 0.06 }], [0.3, { shFR: 1.1, shAR: -0.12, elbR: 0.45, lean: 0.08 }], [0.6, { shFR: 0.95, shAR: -0.12, elbR: 0.55, lean: 0.06 }]] },
  coinFlip: { dur: 1.6, mark: 0.3, keys: [[0, { shFR: 0.85, elbR: 1.5, headP: 0.2 }], [0.22, { shFR: 0.95, elbR: 1.65, headP: 0.1 }], [0.3, { shFR: 2.1, elbR: 0.3, headP: -0.45 }], [0.9, { shFR: 0.7, elbR: 0.7, headP: -0.7 }], [1.6, { shFR: 0.4, elbR: 0.5, headP: 0.55, lean: 0.12 }]] },
  batGesture: { dur: 1.6, keys: [[0, { ik: 2, hx: 0.3, hy: 0.15, hz: 0.25, twist: -0.25 }], [0.35, { ik: 2, hx: 0.35, hy: 0.05, hz: 0.62, twist: -0.55, headY: 0.4 }], [0.75, { ik: 2, hx: -0.35, hy: 0.5, hz: 0.0, twist: 0.55, lean: 0.25, headY: 0.6 }], [1.1, { ik: 2, hx: -0.3, hy: 0.15, hz: 0.72, twist: 0.85, lean: 0.1 }], [1.6, { ik: 2, hx: -0.25, hy: 0.15, hz: 0.65, twist: 0.7 }]] },
  bowlGesture: { dur: 1.6, keys: [[0, { shFR: 0.4, shFL: 0.4 }], [0.3, { shFL: 2.6, shFR: -0.6, elbL: 0.2, twist: -0.3, lean: -0.1 }], [0.7, { shFL: 0.6, shFR: 3.4, elbR: 0.05, twist: 0.4, lean: 0.3 }], [1.0, { shFL: 0.3, shFR: 5.6, elbR: 0.2, twist: 0.3, lean: 0.35 }], [1.6, { shFR: 0.5, shFL: 0.4 }]] },
  trophyLift: { dur: 2.2, loop: true, keys: [[0, { ik: 2, hx: 0, hy: 0.12, hz: 1.05, headP: -0.55, lean: -0.12 }], [0.55, { ik: 2, hx: 0, hy: 0.1, hz: 1.18, headP: -0.6, lean: -0.15, hop: 0.1 }], [1.1, { ik: 2, hx: 0, hy: 0.12, hz: 1.05, headP: -0.55, lean: -0.12 }], [1.65, { ik: 2, hx: 0, hy: 0.1, hz: 1.18, headP: -0.6, lean: -0.15, hop: 0.06 }], [2.2, { ik: 2, hx: 0, hy: 0.12, hz: 1.05, headP: -0.55, lean: -0.12 }]] },
  trophyHold: { dur: 3, loop: true, keys: [[0, { ik: 2, hx: 0, hy: 0.32, hz: 0.38, headP: 0.2 }], [1.5, { ik: 2, hx: 0, hy: 0.33, hz: 0.42, headP: 0.1 }], [3, { ik: 2, hx: 0, hy: 0.32, hz: 0.38, headP: 0.2 }]] },
  jumpPump: { dur: 1.3, loop: true, keys: [[0, { shFR: 2.8, shFL: 2.5, shAL: 0.5, shAR: 0.3, elbL: 0.4, elbR: 0.2, kneeL: 0.5, kneeR: 0.5, lean: 0.1 }], [0.35, { shFR: 3.0, shFL: 2.9, shAL: 0.4, shAR: 0.3, elbL: 0.2, elbR: 0.1, hop: 0.32, headP: -0.5, lean: -0.15 }], [0.7, { shFR: 2.6, shFL: 2.4, shAL: 0.5, shAR: 0.4, elbL: 0.5, elbR: 0.3, kneeL: 0.6, kneeR: 0.6, lean: 0.12 }], [1.3, { shFR: 2.8, shFL: 2.5, shAL: 0.5, shAR: 0.3, elbL: 0.4, elbR: 0.2, kneeL: 0.5, kneeR: 0.5, lean: 0.1 }]] },
  stretch: { dur: 4, loop: true, keys: [[0, { lean: 0.9, hipFL: 0.9, hipFR: 0.9, kneeL: 0.1, kneeR: 0.1, shFL: 0.9, shFR: 0.9, headP: 0.4 }], [2, { lean: 1.05, hipFL: 1.0, hipFR: 1.0, kneeL: 0.08, kneeR: 0.08, shFL: 1.0, shFR: 1.0, headP: 0.5 }], [2.6, { lean: 0.1, shFL: 2.9, shFR: 2.9, shAL: 0.2, shAR: 0.2, headP: -0.2 }], [4, { lean: 0.9, hipFL: 0.9, hipFR: 0.9, kneeL: 0.1, kneeR: 0.1, shFL: 0.9, shFR: 0.9, headP: 0.4 }]] },
  batRaise: { dur: 3, loop: true, keys: [[0, { ik: 1, hx: 0.25, hy: 0.2, hz: 0.9, batPitch: 1.45, batYaw: 0.3, headP: -0.3 }], [1.5, { ik: 1, hx: 0.28, hy: 0.18, hz: 0.95, batPitch: 1.5, batYaw: 0.6, headP: -0.35, headY: 0.4 }], [3, { ik: 1, hx: 0.25, hy: 0.2, hz: 0.9, batPitch: 1.45, batYaw: 0.3, headP: -0.3 }]] },
};

/** Compile key lists into dense arrays (each key inherits unspecified channels from the previous key). */
function compile(name: string, def: ClipDef): Clip {
  const base = basePose(newPose());
  const times: number[] = [], vals: Float32Array[] = [];
  let prev = base;
  for (const [t, k] of def.keys) {
    const v = new Float32Array(prev);
    for (const key in k) v[P[key as PoseKey]] = k[key as PoseKey]!;
    times.push(t); vals.push(v); prev = v;
  }
  return { name, dur: def.dur, loop: !!def.loop, mark: def.mark ?? 0, aim: !!def.aim, times, vals, tans: tangents(times, vals) };
}

/**
 * Monotone cubic (Fritsch–Butland) tangents per key and channel. Motion flows *through* interior keys
 * with continuous velocity instead of stopping at each one, but never overshoots a key: a key that is a
 * local extreme, or that holds the previous value, gets a zero tangent. Clips start and end at rest.
 */
function tangents(times: number[], vals: Float32Array[]): Float32Array[] {
  const n = times.length;
  const out = vals.map(() => new Float32Array(POSE_SIZE));
  for (let i = 1; i < n - 1; i++) {
    const h0 = times[i] - times[i - 1], h1 = times[i + 1] - times[i];
    if (h0 <= 0 || h1 <= 0) continue;
    for (let j = 0; j < POSE_SIZE; j++) {
      if (j === P.ik) continue;
      const d0 = (vals[i][j] - vals[i - 1][j]) / h0, d1 = (vals[i + 1][j] - vals[i][j]) / h1;
      if (d0 * d1 <= 0) continue;
      out[i][j] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
    }
  }
  return out;
}

const COMPILED = new Map<string, Clip>();
for (const [n, d] of Object.entries(CLIPS)) COMPILED.set(n, compile(n, d));

export const hasClip = (name: string) => COMPILED.has(name);
export const clipDuration = (name: string) => COMPILED.get(name)?.dur ?? 0;
/** Contact / release / catch moment inside a clip (s). */
export const clipMark = (name: string) => COMPILED.get(name)?.mark ?? 0;

/**
 * Samples a clip at time `t` (s) into `out`. `aim` (−1 leg … +1 off) bends shot follow-throughs
 * towards the hit direction.
 */
export function sampleClip(name: string, t: number, out: Pose, aim = 0): Pose {
  const c = COMPILED.get(name) ?? COMPILED.get("idle")!;
  let tt = c.loop ? ((t % c.dur) + c.dur) % c.dur : clamp(t, 0, c.dur);
  const n = c.times.length;
  if (tt <= c.times[0]) { out.set(c.vals[0]); tt = c.times[0]; }
  else if (tt >= c.times[n - 1]) out.set(c.vals[n - 1]);
  else {
    let i = 0;
    while (i < n - 2 && tt >= c.times[i + 1]) i++;
    const h = c.times[i + 1] - c.times[i];
    const u = (tt - c.times[i]) / h;
    const a = c.vals[i], b = c.vals[i + 1], ma = c.tans[i], mb = c.tans[i + 1];
    // Cubic Hermite basis; with zero tangents this is exactly the old smoothstep ease.
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 1 - h00, h11 = u3 - u2;
    const k = smooth(u);
    for (let j = 0; j < POSE_SIZE; j++) {
      out[j] = j === P.ik ? a[j] + (b[j] - a[j]) * k : h00 * a[j] + h10 * h * ma[j] + h01 * b[j] + h11 * h * mb[j];
    }
  }
  if (c.aim && aim) {
    const k = span(tt, c.mark, c.mark + 0.3);
    out[P.twist] -= aim * 0.45 * k;
    out[P.batYaw] += aim * 0.7 * k;
  }
  return out;
}

/* ------------------------------------------------------------------ gaits */

export type Gait = "walk" | "jog" | "run" | "sprint" | "shuffle" | "back";
export const GAIT_SPEED: Record<Gait, number> = { walk: 1.5, jog: 3.6, run: 6.2, sprint: 8, shuffle: 2.2, back: 2.4 };
const STRIDE: Record<Gait, number> = { walk: 1.5, jog: 2.4, run: 3.4, sprint: 4.0, shuffle: 1.4, back: 1.3 };

/**
 * Writes a locomotion cycle for `dist` metres travelled (foot-locked phase) at intensity `k` (0 = standing).
 * Beyond the basic leg / arm swing it adds what makes a stride read as human: the swing knee folds most at
 * mid-swing, the stance knee absorbs the landing, the pelvis rolls and the chest counter-rotates over the
 * planted leg, elbows pump harder on the forward swing, the head stays level and the body bobs twice per
 * cycle (lowest just after each foot strike).
 */
export function sampleGait(g: Gait, dist: number, k: number, out: Pose): Pose {
  basePose(out);
  const ph = (dist / STRIDE[g]) * Math.PI * 2;
  const s = Math.sin(ph), c = Math.cos(ph);
  const a = g === "walk" ? 0.45 : g === "jog" ? 0.65 : g === "shuffle" ? 0.3 : g === "back" ? -0.4 : g === "run" ? 0.85 : 1.0;
  const amp = a * k, mag = Math.abs(amp);
  const walk = g === "walk";
  out[P.hipFL] = s * amp * 0.85;
  out[P.hipFR] = -s * amp * 0.85;
  // Swing knee: folds through mid-swing (higher heel recovery the faster the gait). Stance knee: a small
  // flex just after the foot strike (shock absorption) instead of a locked leg.
  const fold = walk ? 1.0 : 1.55;
  const swingL = Math.max(0, -c), swingR = Math.max(0, c);
  const loadL = Math.max(0, s) * Math.max(0, c), loadR = Math.max(0, -s) * Math.max(0, -c);
  out[P.kneeL] = 0.1 + swingL * swingL * mag * fold + loadL * (walk ? 0.25 : 0.45) * k + (walk ? 0 : 0.2 * k);
  out[P.kneeR] = 0.1 + swingR * swingR * mag * fold + loadR * (walk ? 0.25 : 0.45) * k + (walk ? 0 : 0.2 * k);
  // Arms: opposite to the legs; elbows bend more as the arm comes forward.
  out[P.shFL] = -s * amp * 0.8;
  out[P.shFR] = s * amp * 0.8;
  const elb = walk ? 0.12 : 1.05;
  out[P.elbL] = 0.3 + elb * k + Math.max(0, -s) * mag * (walk ? 0.15 : 0.35);
  out[P.elbR] = 0.3 + elb * k + Math.max(0, s) * mag * (walk ? 0.15 : 0.35);
  out[P.shAL] = 0.1 + (walk ? 0 : 0.08 * k);
  out[P.shAR] = 0.1 + (walk ? 0 : 0.08 * k);
  out[P.lean] = (g === "back" ? -0.05 : 0.04 + 0.2 * Math.abs(a)) * k;
  // Vertical bob at twice the stride frequency, lowest just after each foot strike.
  const bob = 0.5 - 0.5 * Math.cos(2 * ph - 0.6);
  out[P.hop] = (walk ? 0.022 : 0.075 * Math.abs(a)) * bob * k;
  // Pelvis rotation follows the swing leg, the chest counter-rotates, the head stays on target.
  out[P.twist] = s * 0.16 * amp;
  out[P.bodyR] = c * (walk ? 0.035 : 0.05) * k;
  out[P.side] = -c * (walk ? 0.03 : 0.045) * k;
  out[P.headY] = -s * 0.1 * amp;
  out[P.headP] = (walk ? 0 : -0.12) * k;
  if (g === "shuffle") { out[P.hipAL] = 0.15 + 0.12 * s * k; out[P.hipAR] = 0.15 - 0.12 * s * k; out[P.lean] = 0.4; out[P.kneeL] += 0.4; out[P.kneeR] += 0.4; out[P.bodyR] = 0; }
  return out;
}

/** Copies the upper-body channels of `src` over `dst`, weighted. */
export function overlayUpper(dst: Pose, src: Pose, w: number): Pose {
  for (const i of UPPER) dst[i] = i === P.ik ? (w > 0.5 ? src[i] : dst[i]) : dst[i] + (src[i] - dst[i]) * w;
  return dst;
}

const SWAP: [number, number][] = [[P.hipFL, P.hipFR], [P.hipAL, P.hipAR], [P.kneeL, P.kneeR], [P.shFL, P.shFR], [P.shAL, P.shAR], [P.elbL, P.elbR]];
const NEG = [P.side, P.twist, P.headY, P.bodyR, P.hx, P.rt, P.batYaw];
/** Left/right mirror of a pose (e.g. a dive to the left from the right-dive clip). */
export function mirrorPose(p: Pose): Pose {
  for (const [a, b] of SWAP) { const t = p[a]; p[a] = p[b]; p[b] = t; }
  for (const i of NEG) p[i] = -p[i];
  return p;
}
