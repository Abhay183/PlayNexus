/**
 * Camera director: real 3D perspective cameras for every broadcast mode with damped transitions
 * (critically damped exponential smoothing) and hard cuts. Reduced motion → cuts only, no tracking sweeps.
 *
 * Framing rules (TV style): the default view is the "behind the bowler" camera on a long lens (≈9° vertical
 * at 16:9) – the 22 yards fill about half the frame height, the striker is ~20 % of it, keeper + slips are
 * visible near the top and the bowler's crease is near the bottom edge. Every mode is authored for 16:9; narrower canvases (16:10,
 * phone landscape / portrait) widen the vertical FOV only partially (see `fitFov`) so players stay large
 * while the key horizontal content (slips, chasing fielder) stays in frame.
 */
import * as THREE from "three";
import type { CameraMode } from "./types";
import { CENTRE_Y, PITCH_LEN, PAVILION_ANGLE, BOUNDARY_R } from "./world";

export interface Focus {
  ball: THREE.Vector3;
  ballVisible: boolean;
  /** Position of an actor (x, y, z = 0) or null. */
  actor: (id: string) => THREE.Vector3 | null;
  actorYaw: (id: string) => number;
  stumps: (end: 0 | 1) => THREE.Vector3;
  off: number;
}

const BASE_ASPECT = 16 / 9;
const DEG = Math.PI / 180;

/** Broadcast rig: distance behind the bowler's stumps and height (m), vertical FOV at 16:9 (deg), bowler's crease below centre (NDC). */
export const BROADCAST = { back: 37, height: 11, fov: 9, creaseNdc: 0.86 } as const;

/**
 * Vertical FOV for `aspect` given the FOV authored for 16:9. Narrow canvases keep only part of the
 * 16:9 horizontal coverage (exponent < 1), so a phone in portrait does not shrink the players to dots.
 */
export function fitFov(fov16x9: number, aspect: number, maxFov = 70, keep = 0.55): number {
  if (aspect >= BASE_ASPECT) return fov16x9;
  const t = Math.tan((fov16x9 * DEG) / 2) * Math.pow(BASE_ASPECT / aspect, keep);
  return Math.min(maxFov, (2 * Math.atan(t)) / DEG);
}

export class CameraDirector {
  camera: THREE.PerspectiveCamera;
  mode: CameraMode = "broadcast";
  focusId: string | undefined;
  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 20;
  private wantEye = new THREE.Vector3();
  private wantLook = new THREE.Vector3();
  private wantFov = 20;
  private ballSmooth = new THREE.Vector3(0, 10, 0);
  private snap = true;
  private orbit = 0;
  /** Ball-follow camera end: +1 high behind the bowler's end, −1 high behind the striker's end. */
  private followEnd: 1 | -1 = -1;
  private tmp = new THREE.Vector3();
  reducedMotion = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(20, aspect, 0.3, 2000);
    this.camera.up.set(0, 0, 1);
  }

  set(mode: CameraMode, focus: string | undefined, cut: boolean) {
    const changed = mode !== this.mode || focus !== this.focusId;
    if (changed && (mode === "overview" || this.mode === "overview" || mode === "spider" || this.mode === "spider")) cut = true;
    if (changed && mode === "ball") this.followEnd = -1;
    this.mode = mode;
    this.focusId = focus;
    if (cut || this.reducedMotion) this.snap = true;
  }

  /** Is the camera still moving towards its target? */
  get settling(): boolean { return this.eye.distanceToSquared(this.wantEye) > 0.01 || Math.abs(this.fov - this.wantFov) > 0.05; }

  update(dtMs: number, f: Focus) {
    const off = f.off;
    const dt = Math.min(0.1, dtMs / 1000);
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 3.2);
    const kb = this.snap ? 1 : 1 - Math.exp(-dt * 6);
    if (f.ballVisible) this.ballSmooth.lerp(f.ball, kb);
    const E = this.wantEye, L = this.wantLook;
    const actor = (id?: string) => (id ? f.actor(id) : null);
    const aspect = this.camera.aspect;
    let up: [number, number, number] = [0, 0, 1];
    let fov16 = 20;
    switch (this.mode) {
      case "broadcast": {
        // TV main camera: long lens, high in the stand behind the bowler's arm. The bowler's crease sits near
        // the bottom edge, the 22 yards fill ~half the frame height and the keeper + slips sit near the top.
        // Narrow canvases keep the vertical framing and lose width (the lens widens only a little), and the
        // view centres between the striker and the slips so the cordon stays in shot.
        const fov = fitFov(BROADCAST.fov, aspect, 30, 0.22);
        const ey = PITCH_LEN + BROADCAST.back, ez = BROADCAST.height;
        const aC = Math.atan2(ez, ey - (PITCH_LEN - 1.1));
        const c = aC - Math.atan(BROADCAST.creaseNdc * Math.tan((fov * DEG) / 2));
        const narrow = THREE.MathUtils.clamp((BASE_ASPECT - aspect) / (BASE_ASPECT - 0.6), 0, 1);
        E.set(0.9 * off, ey, ez);
        L.set((0.15 + 0.75 * narrow) * off, ey - ez / Math.tan(c), 0);
        this.wantFov = fov;
        this.place(E, L, up, fov, k);
        return;
      }
      case "bowler": {
        // Over the bowler's shoulder during the run-up, looking down the pitch at the striker.
        const b = actor("bowler") ?? new THREE.Vector3(0, PITCH_LEN + 10, 0);
        const ahead = Math.max(4, b.y - 1);
        E.set(b.x + 1.9, b.y + 5.2, 2.7); L.set(b.x * 0.25, b.y - Math.min(ahead, 16), 0.9); fov16 = 30; break;
      }
      case "batter": {
        // Front-on close-up from the bowler's side of the striker (full body + stumps + keeper behind).
        const s = actor("striker") ?? new THREE.Vector3(0, 1, 0);
        E.set(s.x + 2.4 * off, s.y + 8.5, 1.9); L.set(s.x + 0.1 * off, s.y - 0.6, 0.95); fov16 = 22; break;
      }
      case "side": {
        // Side-on (square of the wicket, off side), elevated: the whole 22 yards, release to contact.
        E.set(58 * off, CENTRE_Y - 1, 12); L.set(0, CENTRE_Y - 1, 0.6); fov16 = 15; break;
      }
      case "spider": {
        // Aerial "spider" camera floating behind and above the striker, gently following the ball.
        const bx = f.ballVisible ? THREE.MathUtils.clamp(this.ballSmooth.x, -25, 25) : 0;
        const by = f.ballVisible ? THREE.MathUtils.clamp(this.ballSmooth.y, -10, 40) : CENTRE_Y;
        E.set(bx * 0.2, -9.5, 15); L.set(bx * 0.6, 4 + (by - CENTRE_Y) * 0.25 + 3, 0); fov16 = 46; break;
      }
      case "ball": {
        if (this.reducedMotion) { E.set(0, CENTRE_Y - 1, 150); L.set(0, CENTRE_Y, 0); fov16 = 52; up = [0, 1, 0]; break; }
        // TV follow: a high end-camera pans after the ball and zooms out with distance so the ball and the
        // chasing fielder stay framed. The camera end flips (a cut) when the ball goes fine behind the striker.
        const b = this.ballSmooth;
        const wantEnd: 1 | -1 = b.y < -6 ? 1 : b.y > 2 ? -1 : this.followEnd;
        if (wantEnd !== this.followEnd) { this.followEnd = wantEnd; this.snap = true; }
        const ey = this.followEnd < 0 ? -40 : PITCH_LEN + 40;
        E.set(b.x * 0.18, ey, 24);
        L.set(b.x, b.y, Math.max(0.5, b.z * 0.7));
        const d = E.distanceTo(L);
        fov16 = THREE.MathUtils.clamp((2 * Math.atan((11 + b.z * 0.35) / d)) / DEG, 11, 40);
        break;
      }
      case "boundary": {
        // From inside the ropes looking out over the chase: ball, fielder and rope in the lower half, the
        // boards and the first rows above.
        const b = this.ballSmooth;
        const ux0 = b.x, uy0 = b.y - CENTRE_Y;
        const n = Math.hypot(ux0, uy0) || 1;
        const ux = ux0 / n, uy = uy0 / n;
        const r = Math.min(n, BOUNDARY_R - 2);
        const bx = ux * r, by = CENTRE_Y + uy * r;
        // Lower, aimed just inside the rope: grass, rope, fielder and boards dominate; only the lowest rows show.
        E.set(bx - ux * 20 - uy * 6, by - uy * 20 + ux * 6, 4.6);
        L.set(bx - ux * 0.5, by - uy * 0.5, Math.max(0.35, b.z * 0.6));
        fov16 = 28; break;
      }
      case "wicket": {
        // Low 3/4 view of the broken wicket from the bowler's side (stumps in front of the batter).
        const end: 0 | 1 = this.focusId === "stumps1" ? 1 : 0;
        const s = f.stumps(end);
        const dir = end === 0 ? 1 : -1;
        E.set(s.x + 3.4 * off, s.y + dir * 5.6, 1.35); L.set(s.x - 0.25 * off, s.y - dir * 0.3, 0.6); fov16 = 30; break;
      }
      case "celebration": {
        const a = actor(this.focusId) ?? actor("bowler") ?? new THREE.Vector3(0, 15, 0);
        this.orbit += this.reducedMotion ? 0 : dt * 0.22;
        const yaw = f.actorYaw(this.focusId ?? "bowler") + 0.55 + this.orbit;
        E.set(a.x + Math.sin(yaw) * 6.2, a.y + Math.cos(yaw) * 6.2, 1.9); L.set(a.x, a.y, 1.15); fov16 = 30; break;
      }
      case "pavilion": {
        const a = actor(this.focusId) ?? actor("striker") ?? new THREE.Vector3(0, 0, 0);
        const gx = Math.sin(PAVILION_ANGLE) * (BOUNDARY_R + 2), gy = CENTRE_Y + Math.cos(PAVILION_ANGLE) * (BOUNDARY_R + 2);
        const dx = gx - a.x, dy = gy - a.y, n = Math.hypot(dx, dy) || 1;
        const towards = this.focusId === "incoming" ? -1 : 1;
        E.set(a.x + (dx / n) * 7.5 * towards + (-dy / n) * 2.2, a.y + (dy / n) * 7.5 * towards + (dx / n) * 2.2, 1.85);
        L.set(a.x, a.y, 1.2); fov16 = 28; break;
      }
      case "overview":
        E.set(0, CENTRE_Y - 0.01, 165); L.set(0, CENTRE_Y, 0); fov16 = 52; up = [0, 1, 0]; break;
    }
    const fov = up[2] === 1 ? fitFov(fov16, aspect) : aspect < 1 ? Math.min(100, (2 * Math.atan(Math.tan((fov16 * DEG) / 2) / aspect)) / DEG) : fov16;
    this.wantFov = fov;
    this.place(E, L, up, fov, k);
  }

  private place(E: THREE.Vector3, L: THREE.Vector3, up: [number, number, number], fov: number, k: number) {
    if (this.snap) { this.eye.copy(E); this.look.copy(L); this.fov = fov; this.snap = false; }
    else { this.eye.lerp(E, k); this.look.lerp(L, k); this.fov += (fov - this.fov) * k; }
    const c = this.camera;
    c.up.set(up[0], up[1], up[2]);
    c.position.copy(this.eye);
    // Never put the eye inside the turf (wide damped sweeps between low cameras).
    if (c.position.z < 0.4) c.position.z = 0.4;
    c.lookAt(this.tmp.copy(this.look));
    if (Math.abs(c.fov - this.fov) > 1e-3) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }

  resize(aspect: number) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); this.snap = true; }
}
