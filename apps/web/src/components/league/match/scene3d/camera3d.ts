/**
 * Camera director: real 3D perspective cameras for every broadcast mode with damped transitions
 * (critically damped exponential smoothing) and hard cuts. Reduced motion → cuts only, no tracking sweeps.
 *
 * Framing rules (TV style): the default view is the "behind the bowler's arm" camera – the bowler's last strides
 * at the bottom of the frame, the striker near the middle, keeper + slips above him and the far stands across
 * the top ~20 % (the stadium always reads). After release the lens pushes in on the striker (`push`).
 *
 * Safe area: `setSafeArea({top, bottom})` (fractions of the canvas height under the HUD). Every mode is framed for
 * the safe band only – an off-axis projection (setViewOffset) moves the optical centre into the band and the
 * vertical FOV grows so the band sees exactly the authored view; the strips under the HUD show extra ground/stand.
 * Modes are authored for 16:9 (of the safe band); narrower bands widen the vertical FOV only partially (see `fitFov`).
 */
import * as THREE from "three";
import type { CameraMode } from "./types";
import { BOUNDARY_R, CENTRE_Y, PITCH_LEN, pavilionGate } from "./world";

export interface Focus {
  ball: THREE.Vector3;
  ballVisible: boolean;
  /** Position of an actor (x, y, z = 0) or null. */
  actor: (id: string) => THREE.Vector3 | null;
  actorYaw: (id: string) => number;
  stumps: (end: 0 | 1) => THREE.Vector3;
  off: number;
  /** Bowling end of the ball on screen (change of ends: the pavilion is behind the other end on odd overs). */
  bowlEnd?: 0 | 1;
}

const BASE_ASPECT = 16 / 9;
const DEG = Math.PI / 180;

/**
 * Broadcast rig: eye distance behind the bowler's stumps and height (m); the safe band's bottom edge sits on the
 * ground `bottomAt` m behind the bowler's stumps (the bowler's last strides / idle spot) and its top edge `topElev`°
 * above the horizontal (the far stands). `push` = lens factor after release (centred on the striker).
 * `fov`/`creaseNdc` are kept for API compatibility (v1 values).
 */
export const BROADCAST = { back: 30, height: 7, bottomAt: 1.5, topElev: -0.8, pushFov: 0.62, fov: 9, creaseNdc: 0.86 } as const;

/**
 * Vertical FOV for `aspect` given the FOV authored for 16:9. Narrow canvases keep only part of the
 * 16:9 horizontal coverage (exponent < 1), so a phone in portrait does not shrink the players to dots.
 */
export function fitFov(fov16x9: number, aspect: number, maxFov = 70, keep = 0.55): number {
  if (aspect >= BASE_ASPECT) return fov16x9;
  const t = Math.tan((fov16x9 * DEG) / 2) * Math.pow(BASE_ASPECT / aspect, keep);
  return Math.min(maxFov, (2 * Math.atan(t)) / DEG);
}

/** Vertical FOV that shows a horizontal angle `hfov` (deg) at `aspect`. */
export const vfovFor = (hfov: number, aspect: number) => (2 * Math.atan(Math.tan((hfov * DEG) / 2) / aspect)) / DEG;

const clampSafe = (v: number | undefined) => Math.min(0.45, Math.max(0, Number.isFinite(v) ? (v as number) : 0));

/**
 * Off-axis lens for a safe band: canvas vertical FOV and the view-offset fraction that put a camera framed with
 * `fovSafe` (for the band) exactly into the band [top, 1 − bottom]. Pure – exported for tests.
 */
export function safeLens(fovSafe: number, top: number, bottom: number): { fov: number; offset: number; scale: number } {
  const s = Math.max(0.1, 1 - top - bottom);
  const fov = (2 * Math.atan(Math.tan((fovSafe * DEG) / 2) / s)) / DEG;
  return { fov, offset: (bottom - top) / 2, scale: s };
}

/** Normalised device y (−1 bottom … 1 top of the canvas) of a point seen `angle`° above the optical axis. */
export function ndcOfAngle(angleDeg: number, fovCanvas: number, offset: number): number {
  return Math.tan(angleDeg * DEG) / Math.tan((fovCanvas * DEG) / 2) + offset * 2;
}

export class CameraDirector {
  camera: THREE.PerspectiveCamera;
  mode: CameraMode = "broadcast";
  focusId: string | undefined;
  /** 0 → 1: broadcast lens push-in on the striker after release (set by the scene each frame). */
  push = 0;
  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 20;
  private wantEye = new THREE.Vector3();
  private wantLook = new THREE.Vector3();
  private wantFov = 20;
  private ballSmooth = new THREE.Vector3(0, 10, 0);
  private ballPrev = new THREE.Vector3(0, 10, 0);
  private ballDir = new THREE.Vector2(0, -1);
  private snap = true;
  private orbit = 0;
  /** Ball-follow camera end: +1 high behind the bowler's end, −1 high behind the striker's end. */
  private followEnd: 1 | -1 = -1;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector2();
  private safe = { top: 0, bottom: 0 };
  private lensOff = 0;
  reducedMotion = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(20, aspect, 0.3, 2000);
    this.camera.up.set(0, 0, 1);
  }

  /** HUD insets (fractions of the canvas height). Default {0, 0}. */
  setSafeArea(a: { top?: number; bottom?: number }) {
    const top = clampSafe(a.top), bottom = clampSafe(a.bottom);
    if (top === this.safe.top && bottom === this.safe.bottom) return;
    this.safe = { top, bottom };
    this.snap = true;
  }
  getSafeArea(): { top: number; bottom: number } { return { ...this.safe }; }
  /** Aspect of the safe band (what every mode is framed for). */
  get safeAspect(): number { return this.camera.aspect / Math.max(0.1, 1 - this.safe.top - this.safe.bottom); }

  set(mode: CameraMode, focus: string | undefined, cut: boolean) {
    const changed = mode !== this.mode || focus !== this.focusId;
    if (changed && (mode === "overview" || this.mode === "overview" || mode === "spider" || this.mode === "spider" || mode === "ball" || this.mode === "ball")) cut = true;
    if (changed && mode === "ball") { this.followEnd = -1; this.ballDir.set(0, -1); }
    this.mode = mode;
    this.focusId = focus;
    if (cut || this.reducedMotion) this.snap = true;
  }

  /** Is the camera still moving towards its target? */
  get settling(): boolean { return this.eye.distanceToSquared(this.wantEye) > 0.01 || Math.abs(this.fov - this.wantFov) > 0.05; }

  /** Broadcast framing (eye, look, safe-band FOV) for the current safe aspect – pure geometry, also used by tests. */
  broadcastFrame(off: number, aspect: number, push: number, E: THREE.Vector3, L: THREE.Vector3): number {
    const B = BROADCAST;
    const ey = PITCH_LEN + B.back, ez = B.height;
    const bottomDep = Math.atan2(ez, B.back - B.bottomAt) / DEG;
    let fov = bottomDep + B.topElev;
    // Narrow bands: more stand / sky on top, the bottom edge stays on the bowler's strides.
    fov = fitFov(fov, aspect, 48, 0.3);
    let centreDep = bottomDep - fov / 2;
    const narrow = THREE.MathUtils.clamp((BASE_ASPECT - aspect) / (BASE_ASPECT - 0.6), 0, 1);
    let lx = (0.15 + 0.6 * narrow) * off;
    if (push > 0) {
      // Push in on the striker / keeper (centre ~1.5 m behind the stumps, 1 m up).
      const pDep = Math.atan2(ez - 1, ey + 1.5) / DEG;
      const k = THREE.MathUtils.smootherstep(push, 0, 1);
      fov = fov * (1 - (1 - B.pushFov) * k);
      centreDep = centreDep + (pDep - centreDep) * k;
      lx = lx * (1 - k) + 0.35 * off * k;
    }
    E.set(0.9 * off, ey, ez);
    const d = ez / Math.tan(Math.max(0.5, centreDep) * DEG);
    L.set(lx, ey - d, 0);
    return fov;
  }

  update(dtMs: number, f: Focus) {
    const off = f.off;
    const dt = Math.min(0.1, dtMs / 1000);
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 3.2);
    const kb = this.snap ? 1 : 1 - Math.exp(-dt * 6);
    if (f.ballVisible) this.ballSmooth.lerp(f.ball, kb);
    const E = this.wantEye, L = this.wantLook;
    const actor = (id?: string) => (id ? f.actor(id) : null);
    const aspect = this.safeAspect;
    let up: [number, number, number] = [0, 0, 1];
    let fov16 = 20;
    switch (this.mode) {
      case "broadcast": {
        const fov = this.broadcastFrame(off, aspect, this.reducedMotion ? 0 : this.push, E, L);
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
        // Side-on, square of the wicket (off side) ~24 m out at mid-wicket height: an ~18 m slice of the pitch,
        // panning with the ball down the 22 yards (striker end when the ball is not in play) – players ~18 % tall.
        const by = f.ballVisible && Math.abs(this.ballSmooth.x) < 6 && this.ballSmooth.y > -3 && this.ballSmooth.y < PITCH_LEN + 3 ? this.ballSmooth.y : 3.5;
        const cy = THREE.MathUtils.clamp(by, 3.5, PITCH_LEN - 4.5);
        const dist = 24;
        E.set(dist * off, cy, 3.2); L.set(0, cy, 0.95);
        const hfov = (2 * Math.atan(9.5 / dist)) / DEG;
        const fov = Math.min(70, vfovFor(hfov, Math.max(aspect, 0.75)));
        this.wantFov = fov;
        this.place(E, L, up, fov, k);
        return;
      }
      case "spider": {
        // Aerial "spider" camera on wires ~10 m above the square: behind the striker looking down the pitch,
        // gliding after the ball (clamped to the inner ring) – players stay a useful size.
        // Follow the ball only once it has left the pitch corridor (not while the bowler holds it / in the delivery).
        const b0 = this.ballSmooth;
        const out = f.ballVisible && (b0.y < 0.5 || Math.abs(b0.x) > 3.5);
        const bx = out ? THREE.MathUtils.clamp(b0.x, -28, 28) : 0;
        const by = out ? THREE.MathUtils.clamp(b0.y, -22, 42) : 3;
        const tx = bx * 0.75, ty = 3 + (by - 3) * 0.75;
        E.set(tx * 0.85 + 1.2 * off, ty - 10.5, 10.5); L.set(tx, ty + 3, 0.6); fov16 = 38; break;
      }
      case "ball": {
        if (this.reducedMotion) { E.set(0, CENTRE_Y - 1, 150); L.set(0, CENTRE_Y, 0); fov16 = 52; up = [0, 1, 0]; break; }
        // Ball tracking: a follow camera behind and above the ball on a narrow lens. Before contact it chases the
        // ball down the pitch from the bowler's end; afterwards it swings round behind the ball's direction of
        // travel. Ball not in play → the broadcast frame.
        if (!f.ballVisible) {
          const fov = this.broadcastFrame(off, aspect, 0, E, L);
          this.wantFov = fov;
          this.place(E, L, up, fov, k);
          return;
        }
        const b = f.ball;
        const vx = b.x - this.ballPrev.x, vy = b.y - this.ballPrev.y;
        const sp = Math.hypot(vx, vy) / Math.max(1e-3, dt);
        this.ballPrev.copy(b);
        if (sp > 1.5 && sp < 80) {
          const kd = this.snap ? 1 : 1 - Math.exp(-dt * 3.5);
          this.ballDir.lerp(this.tmp2.set(vx, vy).normalize(), kd);
          if (this.ballDir.lengthSq() < 1e-4) this.ballDir.set(0, -1);
          this.ballDir.normalize();
        }
        const d = this.ballDir;
        const back = 9 + Math.min(14, sp * 0.3), h = 3.2 + Math.min(10, b.z * 0.55);
        E.set(b.x - d.x * back, b.y - d.y * back, h);
        L.set(b.x + d.x * 3, b.y + d.y * 3, Math.max(0.3, b.z * 0.8));
        const fov = fitFov(30, aspect, 60, 0.5);
        this.wantFov = fov;
        // Tight follow (the ball moves fast): position nearly locked, the direction itself is smoothed above.
        this.place(E, L, up, fov, this.snap ? 1 : 1 - Math.exp(-dt * 14));
        return;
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
        const [gx, gy] = pavilionGate(f.bowlEnd);
        const dx = gx - a.x, dy = gy - a.y, n = Math.hypot(dx, dy) || 1;
        const towards = this.focusId === "incoming" ? -1 : 1;
        E.set(a.x + (dx / n) * 7.5 * towards + (-dy / n) * 2.2, a.y + (dy / n) * 7.5 * towards + (dx / n) * 2.2, 1.85);
        L.set(a.x, a.y, 1.2); fov16 = 28; break;
      }
      case "chase": {
        // Broadcast follow of a chase: from the middle of the ground, looking out over the fielder and the ball
        // (rope and boards behind them); the lens widens so both stay in the safe band as they converge.
        const a = actor(this.focusId);
        const b = f.ballVisible ? this.ballSmooth : a ?? this.ballSmooth;
        const p = a ?? b;
        const mx = (p.x + b.x) / 2, my = (p.y + b.y) / 2;
        const sep = Math.hypot(p.x - b.x, p.y - b.y);
        let ux = mx, uy = my - CENTRE_Y;
        const n = Math.hypot(ux, uy);
        if (n < 4) { ux = 0; uy = 1; } else { ux /= n; uy /= n; }
        const dist = 15 + Math.min(26, sep * 0.75);
        const sx = -uy * dist * 0.32, sy = ux * dist * 0.32;
        const bz = f.ballVisible ? b.z : 0;
        E.set(mx - ux * dist + sx, my - uy * dist + sy, 3.6 + dist * 0.2 + Math.min(4, bz * 0.25));
        L.set(mx + ux * 1.5, my + uy * 1.5, THREE.MathUtils.clamp(0.7 + bz * 0.45, 0.7, 6));
        const hw = sep / 2 + 4.5;
        const hfov = (2 * Math.atan(hw / dist)) / DEG;
        const vNeed = (2 * Math.atan((Math.max(2.2, bz * 0.6 + 1.5)) / dist)) / DEG;
        const fov = THREE.MathUtils.clamp(Math.max(fitFov(22, aspect, 60, 0.5), vfovFor(hfov, aspect), vNeed), 14, 62);
        this.wantFov = fov;
        this.place(E, L, up, fov, this.snap ? 1 : 1 - Math.exp(-dt * 5));
        return;
      }
      case "closeup": {
        // Tight on one player (a catch, a drop, a dive, a reaction): from his front-left at chest height.
        const a = actor(this.focusId) ?? actor("bowler") ?? new THREE.Vector3(0, 15, 0);
        const yaw = f.actorYaw(this.focusId ?? "bowler") + 0.6;
        let lx = a.x, ly = a.y;
        if (f.ballVisible && Math.hypot(this.ballSmooth.x - a.x, this.ballSmooth.y - a.y) < 5) { lx = (a.x * 2 + this.ballSmooth.x) / 3; ly = (a.y * 2 + this.ballSmooth.y) / 3; }
        E.set(a.x + Math.sin(yaw) * 6.5, a.y + Math.cos(yaw) * 6.5, 1.75);
        L.set(lx, ly, 0.95);
        const fov = fitFov(28, aspect, 62, 0.6);
        this.wantFov = fov;
        this.place(E, L, up, fov, this.snap ? 1 : 1 - Math.exp(-dt * 6));
        return;
      }
      case "rope": {
        // Low on the rope a few metres along from the fielder, looking back along the boundary at the slide / leap.
        const a = actor(this.focusId) ?? this.ballSmooth;
        const phi = Math.atan2(a.x, a.y - CENTRE_Y);
        const s = this.focusId && f.actorYaw(this.focusId) > 0 ? 1 : -1;
        const rr = BOUNDARY_R + 2.2, ph = phi + s * 0.17;
        E.set(Math.sin(ph) * rr, CENTRE_Y + Math.cos(ph) * rr, 1.35);
        L.set(a.x * 0.97, CENTRE_Y + (a.y - CENTRE_Y) * 0.97, 0.75 + Math.min(4, (f.ballVisible ? this.ballSmooth.z : 0) * 0.35));
        const fov = fitFov(34, aspect, 64, 0.6);
        this.wantFov = fov;
        this.place(E, L, up, fov, this.snap ? 1 : 1 - Math.exp(-dt * 5));
        return;
      }
      case "overview": {
        // Straight down on the field: the boundary (plus the boards) just fills the safe band.
        const R = BOUNDARY_R + 6;
        const half = 22;
        const t = Math.tan(half * DEG);
        const h = Math.max(R / t, R / (t * Math.min(1, aspect)));
        E.set(0, CENTRE_Y - 0.01, h); L.set(0, CENTRE_Y, 0); up = [0, 1, 0];
        this.wantFov = half * 2;
        this.place(E, L, up, half * 2, k);
        return;
      }
    }
    const fov = up[2] === 1 ? fitFov(fov16, aspect) : aspect < 1 ? Math.min(100, (2 * Math.atan(Math.tan((fov16 * DEG) / 2) / aspect)) / DEG) : fov16;
    this.wantFov = fov;
    this.place(E, L, up, fov, k);
  }

  /**
   * Places the camera directly (presentations, trophy): eye, target and the FOV for the safe band. `k` = damping
   * (1 = cut). Applies the safe-area lens.
   */
  placeDirect(E: THREE.Vector3, L: THREE.Vector3, fovSafe: number, k = 1) {
    this.wantEye.copy(E); this.wantLook.copy(L); this.wantFov = fovSafe;
    this.place(E, L, [0, 0, 1], fovSafe, k);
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
    this.applyLens(this.fov);
  }

  /** Canvas FOV + off-axis offset for the safe band. */
  private applyLens(fovSafe: number) {
    const c = this.camera;
    const { fov, offset } = safeLens(fovSafe, this.safe.top, this.safe.bottom);
    let dirty = false;
    if (Math.abs(c.fov - fov) > 1e-3) { c.fov = fov; dirty = true; }
    if (Math.abs(offset - this.lensOff) > 1e-5 || (offset !== 0) !== !!c.view?.enabled) {
      this.lensOff = offset;
      if (offset === 0) c.clearViewOffset();
      else c.setViewOffset(1000 * c.aspect, 1000, 0, 1000 * offset, 1000 * c.aspect, 1000);
      dirty = true;
    }
    if (dirty) c.updateProjectionMatrix();
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    if (this.lensOff !== 0) this.camera.setViewOffset(1000 * aspect, 1000, 0, 1000 * this.lensOff, 1000 * aspect, 1000);
    this.camera.updateProjectionMatrix();
    this.snap = true;
  }
}
