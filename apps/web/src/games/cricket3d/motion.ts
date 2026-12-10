/**
 * Pose / locomotion helpers for game-driven rigs (pure – no three.js). Wraps the league's keyframed clips
 * (components/league/match/scene3d/anim.ts) so a game presenter can say "this actor is at (x, y) now, playing
 * clip C at time t" and get smooth gaits, turning and clip blending without a timeline.
 */
import { basePose, blendPose, clipDuration, clipMark, newPose, overlayUpper, sampleClip, sampleGait, type Gait, type Pose } from "../../components/league/match/scene3d/anim";
import { angleDelta, clamp, clamp01, smooth, yawTo } from "../../components/league/match/scene3d/math";

export { clipDuration, clipMark, newPose, sampleClip, smooth, clamp, clamp01, yawTo };
export type { Pose };

/** Gait for a ground speed (m/s). */
export function gaitFor(speed: number): Gait {
  return speed < 2.2 ? "walk" : speed < 4.6 ? "jog" : speed < 7 ? "run" : "sprint";
}

/**
 * One actor's locomotion state: feed it the actor's position every frame (from the game) and it derives
 * speed, stride phase and facing; `pose()` writes a gait when moving or the given clip when standing.
 */
export class Mover {
  x = 0;
  y = 0;
  yaw = 0;
  speed = 0;
  private dist = 0;
  private init = false;
  private blendFrom = newPose();
  private tmp = newPose();
  private clip = "";
  private clipStart = 0;
  private lastPose = newPose();

  constructor(public id: string) {}

  /** Teleport (no stride / no turn blend). */
  reset(x: number, y: number, yaw: number) { this.x = x; this.y = y; this.yaw = yaw; this.speed = 0; this.init = true; }

  /**
   * Moves to (x, y) over dt seconds. `face` = yaw to turn to when (nearly) standing still; when moving the
   * actor faces its direction of travel unless `faceWhileMoving` is given.
   */
  update(x: number, y: number, dt: number, face?: number, faceWhileMoving?: number) {
    if (!this.init) { this.reset(x, y, face ?? 0); return; }
    const d = Math.hypot(x - this.x, y - this.y);
    if (d > 12) { this.reset(x, y, face ?? this.yaw); return; } // a cut (new ball / field reset)
    const v = dt > 1e-4 ? d / dt : this.speed;
    if (dt > 1e-4) this.speed += (v - this.speed) * Math.min(1, dt * 10);
    this.dist += d;
    const want = this.speed > 0.8 && d > 1e-4 ? (faceWhileMoving ?? Math.atan2(x - this.x, y - this.y)) : face ?? this.yaw;
    if (dt > 0) this.yaw += angleDelta(this.yaw, want) * Math.min(1, dt * 9);
    this.x = x; this.y = y;
  }

  /** Writes the pose: gait while moving (with `upper` overlay), else `clip` sampled at `clipT` (s). */
  pose(out: Pose, clip: string, clipT: number, opts: { aim?: number; upper?: string; now?: number; forceClip?: boolean } = {}): Pose {
    const moving = !opts.forceClip && this.speed > 0.6;
    if (moving) {
      const k = clamp01((this.speed - 0.6) / 1.6);
      sampleGait(gaitFor(this.speed), this.dist, k, out);
      if (opts.upper) overlayUpper(out, sampleClip(opts.upper, clipT, this.tmp), 1);
    } else sampleClip(clip, clipT, out, opts.aim ?? 0);
    // 160 ms cross-fade whenever the clip (or moving ↔ standing) changes.
    const key = moving ? "#gait" : clip;
    const now = opts.now ?? 0;
    if (key !== this.clip) { this.blendFrom.set(this.lastPose); this.clip = key; this.clipStart = now; }
    const b = (now - this.clipStart) / 0.16;
    if (b < 1 && b >= 0) blendPose(out, this.blendFrom, out, smooth(b));
    this.lastPose.set(out);
    return out;
  }
}

/** Neutral standing pose. */
export const standPose = (out: Pose) => basePose(out);

/** Facing yaw from (ax, ay) towards (bx, by). */
export const faceTo = (ax: number, ay: number, bx: number, by: number) => yawTo(ax, ay, bx, by);
