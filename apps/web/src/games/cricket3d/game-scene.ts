/**
 * GameScene3D – a lightweight, game-driven wrapper around the league's procedural three.js cricket world
 * (stadium, rigs, camera director, textures and stump physics from components/league/match/scene3d, used
 * read-only). Unlike the league's CricketScene (which choreographs engine BallEvents on its own timeline),
 * this scene is driven frame-by-frame by a game: the game's own rules decide where the ball and the players
 * are, and the game's presenter writes those positions / poses here every frame. The scene never decides
 * anything about the outcome of a ball.
 *
 * World units are metres (z-up): x = off side of a right-handed striker, y = along the pitch from the
 * striker's stumps (0) to the bowler's stumps (20.12), z = height. Everything is generated in code.
 *
 * This module imports three.js: load it lazily (see ./index.ts `loadGameScene`).
 */
import * as THREE from "three";
import { CameraDirector, fitFov, type Focus } from "../../components/league/match/scene3d/camera3d";
import { bailAt, stumpTilt, type BailState } from "../../components/league/match/scene3d/physics";
import { Rig, RigAssets } from "../../components/league/match/scene3d/rig3d";
import { Stadium, type CrowdState } from "../../components/league/match/scene3d/stadium3d";
import { ballTexture, blobTexture, glowTexture } from "../../components/league/match/scene3d/textures";
import type { CameraMode, Kit, SceneQuality } from "../../components/league/match/scene3d/types";
import { PITCH_LEN, STUMP_GAP, STUMP_H } from "../../components/league/match/scene3d/world";
import type { ActorKind } from "../../components/league/match/scene3d/choreographer";
import type { Pose } from "../../components/league/match/scene3d/anim";

export type { SceneQuality, Kit, CameraMode, ActorKind, Pose };
export type ActorSide = "batting" | "bowling" | "umpire";

export interface GameSceneOptions {
  quality: SceneQuality;
  reducedMotion: boolean;
  /** Floodlit night match (else a sunny day). */
  night: boolean;
  batting: Kit;
  bowling: Kit;
  /** Big-screen / boards branding (generic, fictional). */
  league?: { name: string; short: string };
  onContextLost?: () => void;
}

export interface SceneFrameStats {
  quality: SceneQuality;
  frames: number;
  avgMs: number;
  p95Ms: number;
  fps: number;
  drawCalls: number;
  triangles: number;
}

const DPR_CAP: Record<SceneQuality, number> = { high: 2, medium: 1.5, low: 1 };
const MAX_PIXELS: Record<SceneQuality, number> = { high: 4_200_000, medium: 2_400_000, low: 1_100_000 };
const BALL_R = 0.036 * 1.5;
const TRAIL_N = 20;
const FX_N = 120;
const DEG = Math.PI / 180;

interface StumpSet { stumps: THREE.Mesh[]; bails: THREE.Mesh[]; y: number }
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number }

/** Pitch length band drawn on the 3D pitch (Wicket Hunter's aiming zones). */
export interface PitchZone { from: number; to: number; color: string; opacity: number }

export class GameScene3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly director: CameraDirector;
  private stadium: Stadium;
  private assets: RigAssets;
  private rigs = new Map<string, Rig>();
  private used = new Set<string>();
  private blobMat: THREE.MeshBasicMaterial;
  private disposables: { dispose(): void }[] = [];
  private ro: ResizeObserver | null = null;
  quality: SceneQuality;
  reducedMotion: boolean;
  private lost = false;
  private disposed = false;

  // ball
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private trail: THREE.Line;
  private trailPos = new Float32Array(TRAIL_N * 3);
  private trailN = 0;
  private trailMat: THREE.LineBasicMaterial;
  private ballGlow: THREE.Sprite;
  // stumps
  private stumpSets: StumpSet[] = [];
  private bail: BailState = { x: 0, y: 0, z: 0, rot: 0 };
  // overlays on the pitch
  private markerGroup = new THREE.Group();
  private markerRing: THREE.Mesh;
  private markerDot: THREE.Mesh;
  private markerSpread: THREE.Mesh;
  private markerMats: THREE.MeshBasicMaterial[] = [];
  private zoneGroup = new THREE.Group();
  private zoneMeshes: THREE.Mesh[] = [];
  private pathLine: THREE.Line;
  private pathPos = new Float32Array(64 * 3);
  // particles
  private fx: THREE.Points;
  private fxPos = new Float32Array(FX_N * 3);
  private fxCol = new Float32Array(FX_N * 3);
  private parts: Particle[] = [];
  private fxColor = new THREE.Color();
  // camera
  private camMode: "director" | "custom" = "director";
  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 30;
  private wantEye = new THREE.Vector3();
  private wantLook = new THREE.Vector3();
  private wantFov = 30;
  private camSnap = true;
  private focus: Focus;
  // crowd / clock
  private crowd: CrowdState = { level: 0.15, wave: false, waveAngle: 0 };
  private clock = 0;
  // stats
  private probe = { frames: 0, sum: 0 };
  private samples = new Float32Array(240);
  private sampleN = 0;
  private sampleI = 0;
  private fpsT0 = 0;
  private fpsFrames = 0;
  private fps = 0;
  private lastRender = 0;
  private v = new THREE.Vector3();
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  constructor(host: HTMLElement, private opts: GameSceneOptions) {
    this.quality = opts.quality;
    this.reducedMotion = opts.reducedMotion;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.dataset.cricket3d = "1";
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", pointerEvents: "none", zIndex: "0" });
    host.prepend(canvas);
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality !== "low", alpha: false, stencil: false, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const night = opts.night;
    this.director = new CameraDirector(1.6);
    this.director.reducedMotion = this.reducedMotion;
    this.stadium = new Stadium({ pitch: "flat", weather: "clear", night, timeOfDay: night ? "night" : "day" }, this.quality,
      opts.league ?? { name: "PlayNexus Cricket Series", short: "PNX" }, { batting: opts.batting, bowling: opts.bowling });
    this.scene.add(this.stadium.group);
    this.scene.fog = night ? new THREE.Fog("#0c1426", 150, 900) : new THREE.Fog("#c4d6ea", 140, 850);

    this.assets = new RigAssets(this.quality);
    this.assets.setKit("batting", opts.batting);
    this.assets.setKit("bowling", opts.bowling);
    const blobT = this.keep(blobTexture());
    this.blobMat = this.keep(new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false }));

    // Ball: seam texture, contact shadow, short motion trail and a faint glow so it reads on a long lens.
    const bt = this.keep(ballTexture());
    this.ball = new THREE.Mesh(this.keep(new THREE.SphereGeometry(BALL_R, 16, 12)), this.keep(new THREE.MeshStandardMaterial({ map: bt, roughness: 0.35, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.3 })));
    this.ball.castShadow = true;
    this.ball.visible = false;
    this.scene.add(this.ball);
    this.ballGlow = new THREE.Sprite(this.keep(new THREE.SpriteMaterial({ map: this.keep(glowTexture()), color: "#ffffff", transparent: true, opacity: 0.55, depthWrite: false })));
    this.ballGlow.scale.set(0.5, 0.5, 1);
    this.ballGlow.visible = false;
    this.scene.add(this.ballGlow);
    this.ballShadow = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.26, 0.26)), this.blobMat);
    this.ballShadow.visible = false;
    this.scene.add(this.ballShadow);
    const tg = this.keep(new THREE.BufferGeometry());
    tg.setAttribute("position", new THREE.BufferAttribute(this.trailPos, 3));
    this.trailMat = this.keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false }));
    this.trail = new THREE.Line(tg, this.trailMat);
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.scene.add(this.trail);
    this.buildStumps();

    // Aiming marker (ring + dot + scatter ellipse) and length bands, laid on the pitch.
    const mk = (color: string, opacity: number) => { const m = this.keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); this.markerMats.push(m); return m; };
    this.markerSpread = new THREE.Mesh(this.keep(new THREE.CircleGeometry(1, 40)), mk("#ffffff", 0.16));
    this.markerRing = new THREE.Mesh(this.keep(new THREE.RingGeometry(0.17, 0.23, 40)), mk("#ffffff", 0.95));
    this.markerDot = new THREE.Mesh(this.keep(new THREE.CircleGeometry(0.06, 20)), mk("#ffffff", 0.95));
    this.markerGroup.add(this.markerSpread, this.markerRing, this.markerDot);
    this.markerGroup.position.z = 0.02;
    this.markerGroup.visible = false;
    this.markerGroup.renderOrder = 3;
    this.scene.add(this.markerGroup);
    this.zoneGroup.visible = false;
    this.zoneGroup.renderOrder = 2;
    this.scene.add(this.zoneGroup);
    const pg = this.keep(new THREE.BufferGeometry());
    pg.setAttribute("position", new THREE.BufferAttribute(this.pathPos, 3));
    this.pathLine = new THREE.Line(pg, this.keep(new THREE.LineDashedMaterial({ color: "#ffffff", dashSize: 0.35, gapSize: 0.3, transparent: true, opacity: 0.55, depthWrite: false })));
    this.pathLine.frustumCulled = false;
    this.pathLine.visible = false;
    this.scene.add(this.pathLine);

    // Dust / spark particles (one draw call).
    const fg = this.keep(new THREE.BufferGeometry());
    fg.setAttribute("position", new THREE.BufferAttribute(this.fxPos, 3));
    fg.setAttribute("color", new THREE.BufferAttribute(this.fxCol, 3));
    fg.setDrawRange(0, 0);
    this.fx = new THREE.Points(fg, this.keep(new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false })));
    this.fx.frustumCulled = false;
    this.scene.add(this.fx);

    this.focus = {
      ball: new THREE.Vector3(), ballVisible: false, off: 1,
      actor: (id) => { const r = this.rigs.get(id); return r && r.root.visible ? r.root.position : null; },
      actorYaw: (id) => { const r = this.rigs.get(id); return r ? -r.root.rotation.z : 0; },
      stumps: (end) => new THREE.Vector3(0, end ? PITCH_LEN : 0, 0.4),
    };

    canvas.addEventListener("webglcontextlost", this.onLost, false);
    if (typeof ResizeObserver !== "undefined") { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas); }
    this.resize();
    this.applyQuality();
  }

  private keep<T extends { dispose(): void }>(x: T): T { this.disposables.push(x); return x; }

  private buildStumps() {
    const sg = this.keep(new THREE.CylinderGeometry(0.018, 0.018, STUMP_H, 8)); sg.rotateX(Math.PI / 2); sg.translate(0, 0, STUMP_H / 2);
    const bg = this.keep(new THREE.CylinderGeometry(0.009, 0.009, 0.11, 6)); bg.rotateZ(Math.PI / 2);
    const sm = this.keep(new THREE.MeshStandardMaterial({ color: "#efe3c4", roughness: 0.5 }));
    for (const y of [0, PITCH_LEN]) {
      const set: StumpSet = { stumps: [], bails: [], y };
      for (const x of [-STUMP_GAP, 0, STUMP_GAP]) { const m = new THREE.Mesh(sg, sm); m.position.set(x, y, 0); m.castShadow = true; this.scene.add(m); set.stumps.push(m); }
      for (const x of [-0.057, 0.057]) { const m = new THREE.Mesh(bg, sm); m.position.set(x, y, STUMP_H + 0.01); this.scene.add(m); set.bails.push(m); }
      this.stumpSets.push(set);
    }
  }

  /* ================================================================== per-frame building blocks */

  get contextLost() { return this.lost; }

  /** Place an actor for this frame (created on first use). Actors not placed in a frame are hidden. */
  place(id: string, kind: ActorKind, side: ActorSide, pose: Pose, x: number, y: number, yaw: number, mirror = false, player = id): Rig {
    let r = this.rigs.get(id);
    if (!r || r.kind !== kind || r.humanV !== this.assets.humanV) {
      if (r) { this.scene.remove(r.root, r.blob); r.dispose(); }
      r = new Rig(this.assets, kind, side, this.blobMat);
      r.setDetail(this.quality);
      this.rigs.set(id, r);
      this.scene.add(r.root, r.blob);
    }
    r.root.visible = true;
    r.blob.visible = true;
    r.setPlayer(player);
    r.apply(pose, x, y, yaw, mirror);
    this.used.add(id);
    return r;
  }

  /** World position of an actor's hands (both = midpoint of both hands). */
  handOf(id: string, out: THREE.Vector3 | { x: number; y: number; z: number }, both = true): boolean {
    const r = this.rigs.get(id);
    if (!r || !r.root.visible) return false;
    r.handWorld(this.v, both);
    out.x = this.v.x; out.y = this.v.y; out.z = this.v.z;
    return true;
  }

  /** Ball position for this frame (world metres); `glow` = the shot colour accent of the trail. */
  setBall(visible: boolean, x = 0, y = 0, z = 0, opts: { trail?: boolean; spin?: number; trailColor?: string } = {}) {
    this.ball.visible = visible;
    this.ballShadow.visible = visible && z < 25;
    this.ballGlow.visible = visible && this.quality !== "low";
    this.focus.ballVisible = visible;
    if (!visible) { this.trailN = 0; this.trail.visible = false; return; }
    this.ball.position.set(x, y, z);
    this.ballGlow.position.set(x, y, z);
    if (opts.spin) this.ball.rotation.x += opts.spin;
    this.ballShadow.position.set(x, y, 0.016);
    const sh = 1 + Math.min(4, z * 0.15);
    this.ballShadow.scale.set(sh, sh, 1);
    (this.blobMat as THREE.MeshBasicMaterial).opacity = this.quality === "low" ? 1 : 0.65;
    this.focus.ball.set(x, y, z);
    const on = !!opts.trail && this.quality !== "low" && !this.reducedMotion;
    if (!on) { this.trailN = 0; this.trail.visible = false; return; }
    if (opts.trailColor) this.trailMat.color.set(opts.trailColor);
    const p = this.trailPos;
    const n = Math.min(TRAIL_N, this.trailN + 1);
    p.copyWithin(3, 0, (n - 1) * 3);
    p[0] = x; p[1] = y; p[2] = z;
    this.trailN = n;
    this.trail.geometry.setDrawRange(0, n);
    (this.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.trail.visible = n > 2;
  }

  resetTrail() { this.trailN = 0; this.trail.visible = false; }

  /**
   * Breaks the stumps at `end` (0 = striker's, 1 = bowler's). `sinceS` = seconds since the hit (null = intact).
   * `dirY` = direction the ball travelled along the pitch, `struck` = stump index hit (−1 leg … 1 off).
   */
  setStumps(end: 0 | 1, sinceS: number | null, dirY = -1, struck = 0, seed = 0x5eed) {
    const set = this.stumpSets[end];
    for (let i = 0; i < 3; i++) {
      const m = set.stumps[i];
      const tilt = sinceS !== null ? stumpTilt(i - 1, sinceS, seed, struck) : 0;
      m.rotation.set(sinceS !== null ? -tilt * dirY : 0, sinceS !== null ? (i - 1) * tilt * 0.4 : 0, 0);
    }
    for (let i = 0; i < 2; i++) {
      const m = set.bails[i];
      if (sinceS !== null) {
        bailAt(i, sinceS, seed, set.y, dirY, this.bail);
        m.position.set(this.bail.x, this.bail.y, this.bail.z);
        m.rotation.set(this.bail.rot, 0, this.bail.rot * 0.7);
      } else {
        m.position.set(i ? 0.057 : -0.057, set.y, STUMP_H + 0.01);
        m.rotation.set(0, 0, 0);
      }
    }
  }

  /** Aiming marker on the pitch (world x, y); `spread` = scatter radii (m) shown as a soft ellipse. */
  setMarker(visible: boolean, x = 0, y = 0, color = "#ffffff", spread: [number, number] = [0.25, 0.9], pulse = 0) {
    this.markerGroup.visible = visible;
    if (!visible) return;
    this.markerGroup.position.set(x, y, 0.02);
    for (const m of this.markerMats) m.color.set(color);
    this.markerSpread.scale.set(spread[0], spread[1], 1);
    const s = 1 + pulse * 0.18;
    this.markerRing.scale.set(s, s, 1);
  }

  /** Length bands across the pitch (y ranges in world metres from the striker's stumps). */
  setZones(zones: PitchZone[] | null, alpha = 1) {
    if (!zones) { this.zoneGroup.visible = false; return; }
    this.zoneGroup.visible = true;
    while (this.zoneMeshes.length < zones.length) {
      const m = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(1, 1)), this.keep(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
      this.zoneMeshes.push(m);
      this.zoneGroup.add(m);
    }
    this.zoneMeshes.forEach((m, i) => {
      const z = zones[i];
      m.visible = !!z;
      if (!z) return;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(z.color);
      mat.opacity = z.opacity * alpha;
      m.scale.set(2.9, Math.max(0.01, z.to - z.from), 1);
      m.position.set(0, (z.from + z.to) / 2, 0.012);
    });
  }

  /** Predicted ball path along the ground (dashed), world points. */
  setPath(points: { x: number; y: number; z: number }[] | null) {
    if (!points || points.length < 2) { this.pathLine.visible = false; return; }
    const n = Math.min(64, points.length);
    for (let i = 0; i < n; i++) { this.pathPos[i * 3] = points[i].x; this.pathPos[i * 3 + 1] = points[i].y; this.pathPos[i * 3 + 2] = points[i].z; }
    this.pathLine.geometry.setDrawRange(0, n);
    (this.pathLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.pathLine.geometry.computeBoundingSphere();
    this.pathLine.computeLineDistances();
    this.pathLine.visible = true;
  }

  /** Dust / splinter / spark burst at a world point (skipped on low quality and with reduced motion). */
  burst(x: number, y: number, z: number, color: string, n: number, speed = 2.5, up = 1.5) {
    if (this.quality === "low" || this.reducedMotion) return;
    for (let i = 0; i < n && this.parts.length < FX_N; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      const life = 0.4 + Math.random() * 0.6;
      this.parts.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: up * (0.4 + Math.random()), life, max: life });
      const k = this.parts.length - 1;
      this.fxColor.set(color);
      this.fxCol[k * 3] = this.fxColor.r; this.fxCol[k * 3 + 1] = this.fxColor.g; this.fxCol[k * 3 + 2] = this.fxColor.b;
    }
  }

  /** Crowd excitement 0..1 (+ Mexican wave). */
  cheer(level: number, wave = false) {
    this.crowd.level = Math.max(this.crowd.level, level);
    if (wave && !this.reducedMotion) this.crowd.wave = true;
  }

  setBigScreen(line: string | null) { this.stadium.setScoreText(line); }

  /* ================================================================== cameras */

  /** One of the league broadcast camera modes (behind-the-bowler, ball-follow, boundary, wicket, celebration…). */
  camera(mode: CameraMode, focus?: string, cut = false) {
    // `cut` only applies when the shot changes: views call this every frame with the shot they want.
    const fromCustom = this.camMode !== "director";
    this.camMode = "director";
    if (fromCustom || mode !== this.director.mode || focus !== this.director.focusId) this.director.set(mode, focus, cut || fromCustom);
  }

  /** A custom camera (eye / look-at / vertical FOV at 16:9), damped unless `cut`. */
  cameraCustom(eye: [number, number, number], look: [number, number, number], fov16: number, cut = false) {
    if (this.camMode !== "custom") cut = true;
    this.camMode = "custom";
    this.wantEye.set(eye[0], eye[1], eye[2]);
    this.wantLook.set(look[0], look[1], look[2]);
    this.wantFov = fitFov(fov16, this.director.camera.aspect);
    if (cut || this.reducedMotion) this.camSnap = true;
  }

  /** Ground point (z = 0) under a canvas-relative NDC position, or null (above the horizon). */
  groundAt(ndcX: number, ndcY: number): { x: number; y: number } | null {
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, this.director.camera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.v);
    return hit ? { x: hit.x, y: hit.y } : null;
  }

  /** Client (CSS px) → NDC of this scene's canvas. */
  ndcFromClient(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [((clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -(((clientY - r.top) / Math.max(1, r.height)) * 2 - 1)];
  }

  /** World point → CSS px relative to the canvas (for anchoring 2D labels). */
  toScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    this.v.set(x, y, z).project(this.director.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: (this.v.x * 0.5 + 0.5) * r.width + r.left, y: (-this.v.y * 0.5 + 0.5) * r.height + r.top, visible: this.v.z < 1 };
  }

  /* ================================================================== frame */

  /**
   * Finishes a frame: hides actors that were not placed, advances particles / crowd / camera by `dtMs`
   * (game time – 0 while paused) and renders. Returns false when nothing was drawn (context lost / throttled).
   */
  render(dtMs: number, force = false): boolean {
    if (this.disposed || this.lost) return false;
    const now = performance.now();
    if (!force && this.quality === "low" && this.lastRender && now - this.lastRender < 30) {
      // 30 fps cap on low: skip this frame but keep the actor bookkeeping consistent.
      this.used.clear();
      return false;
    }
    const t0 = now;
    if (this.lastRender) this.probeQuality(now - this.lastRender);
    this.lastRender = now;
    for (const [id, r] of this.rigs) if (!this.used.has(id)) { r.root.visible = false; r.blob.visible = false; }
    this.used.clear();
    const dt = Math.min(100, Math.max(0, dtMs));
    this.clock += dt / 1000;
    this.stepParticles(dt / 1000);
    this.crowd.level += (0.12 - this.crowd.level) * Math.min(1, dt / 3500);
    if (this.crowd.level < 0.25) this.crowd.wave = false;
    this.crowd.waveAngle = (this.crowd.waveAngle + dt * 0.0016) % (Math.PI * 2);
    const cam = this.director.camera;
    if (this.camMode === "director") this.director.update(dt, this.focus);
    else {
      const k = this.camSnap ? 1 : 1 - Math.exp(-(dt / 1000) * 3.4);
      if (this.camSnap) { this.eye.copy(this.wantEye); this.look.copy(this.wantLook); this.fov = this.wantFov; this.camSnap = false; }
      else { this.eye.lerp(this.wantEye, k); this.look.lerp(this.wantLook, k); this.fov += (this.wantFov - this.fov) * k; }
      cam.up.set(0, 0, 1);
      cam.position.copy(this.eye);
      cam.lookAt(this.look);
      if (Math.abs(cam.fov - this.fov) > 1e-3) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    }
    this.stadium.update(this.clock, this.crowd, this.quality !== "low" && !this.reducedMotion && dt > 0);
    this.renderer.render(this.scene, cam);
    const cost = performance.now() - t0;
    this.samples[this.sampleI] = cost; this.sampleI = (this.sampleI + 1) % this.samples.length; this.sampleN = Math.min(this.samples.length, this.sampleN + 1);
    this.fpsFrames++;
    if (!this.fpsT0) this.fpsT0 = now;
    if (now - this.fpsT0 >= 1000) { this.fps = (this.fpsFrames * 1000) / (now - this.fpsT0); this.fpsFrames = 0; this.fpsT0 = now; }
    return true;
  }

  /**
   * Same policy as the league scene: when the measured frame interval misses the budget for ~90 frames,
   * step the tier down (high → medium → low) for the rest of the run. Never steps back up.
   */
  private probeQuality(intervalMs: number) {
    if (this.quality === "low" || intervalMs > 120) return;
    this.probe.frames++; this.probe.sum += intervalMs;
    if (this.probe.frames < 90) return;
    const avg = this.probe.sum / this.probe.frames;
    this.probe = { frames: 0, sum: 0 };
    if (this.quality === "high" && avg > 21) { this.quality = "medium"; this.applyQuality(); this.resize(); }
    else if (this.quality === "medium" && avg > 33) { this.quality = "low"; this.applyQuality(); this.resize(); }
  }

  private stepParticles(dt: number) {
    const ps = this.parts;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vz -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.z < 0.01) { p.z = 0.01; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; }
      if (w !== i) { ps[w] = p; this.fxCol.copyWithin(w * 3, i * 3, i * 3 + 3); }
      this.fxPos[w * 3] = p.x; this.fxPos[w * 3 + 1] = p.y; this.fxPos[w * 3 + 2] = p.z;
      w++;
    }
    ps.length = w;
    this.fx.geometry.setDrawRange(0, w);
    this.fx.visible = w > 0;
    if (w) {
      (this.fx.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.fx.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  stats(): SceneFrameStats {
    const n = this.sampleN;
    const arr = Array.from(this.samples.subarray(0, n)).sort((a, b) => a - b);
    const info = this.renderer.info;
    return {
      quality: this.quality, frames: n, avgMs: n ? arr.reduce((s, x) => s + x, 0) / n : 0, p95Ms: n ? arr[Math.min(n - 1, Math.floor(n * 0.95))] : 0,
      fps: this.fps, drawCalls: info.render.calls, triangles: info.render.triangles,
    };
  }

  setQuality(q: SceneQuality) { this.quality = q; this.applyQuality(); this.resize(); }

  private applyQuality() {
    const q = this.quality;
    if (q !== "low") this.assets.ensureHumans();
    this.stadium.setQuality(q);
    for (const r of this.rigs.values()) r.setDetail(q);
    this.ball.castShadow = q === "high";
    this.blobMat.opacity = q === "low" ? 1 : 0.65;
  }

  resize() {
    if (this.disposed) return;
    const c = this.canvas;
    const w = Math.max(1, Math.round(c.clientWidth || 1)), h = Math.max(1, Math.round(c.clientHeight || 1));
    const dev = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    let dpr = Math.min(dev, DPR_CAP[this.quality]);
    if (w * h * dpr * dpr > MAX_PIXELS[this.quality]) dpr = Math.sqrt(MAX_PIXELS[this.quality] / (w * h));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.director.resize(w / h);
    this.camSnap = true;
    if (this.camMode === "custom") this.wantFov = this.fov;
  }

  get aspect() { return this.director.camera.aspect; }

  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; this.opts.onContextLost?.(); };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ro?.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.stadium.dispose();
    for (const r of this.rigs.values()) r.dispose();
    this.assets.dispose();
    for (const d of this.disposables) d.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

export { DEG };
