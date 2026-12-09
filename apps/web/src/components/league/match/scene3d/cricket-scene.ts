/**
 * CricketScene – the fully 3D broadcast cricket renderer (three.js, everything procedural).
 *
 * Framework-free. The engine/server decides every ball; the scene only choreographs it:
 *   playDelivery(d)  → run-up, release (synced to the frame), flight; resolves with the swing-timing reference
 *   swing(shot, dir) → immediate visual swing on user input
 *   resolve(event)   → plays the decided outcome from the contact moment (or the whole ball if it
 *                      doesn't match the delivery in flight), then resets to the idle tableau
 *   playEventStandalone(event) → AI balls: the whole sequence from the run-up
 *   replay(seq)      → deterministic slow-motion replay (rebuilt from the event + seed)
 * Audio and HUD stay outside: the scene emits onCue / onOverlay hooks.
 *
 * Load lazily (see index.ts `loadCricketScene`) so three.js never enters the main bundle.
 */
import * as THREE from "three";
import type { BallEvent, Delivery, Direction, Shot } from "../../../../league/engine/types";
import { debugReplay, debugRunup } from "../state/debug";
import { newPose, P } from "./anim";
import { CameraDirector, fitFov, type Focus } from "./camera3d";
import { buildIdle, buildTimeline, sameDelivery, type Timeline, type Track } from "./choreographer";
import { evalTrack, type RootState } from "./evaluate";
import { lerp, smooth } from "./math";
import { bailAt, sampleBall, stumpTilt, type BailState, type BallSample } from "./physics";
import { Rig, RigAssets } from "./rig3d";
import { Stadium } from "./stadium3d";
import { TrophyPresentation } from "./trophy3d";
import { ballTexture, blobTexture } from "./textures";
import { isWebGLAvailable, qualityFromDocument } from "./webgl";
import type {
  CameraChoice, CameraMode, CricketSceneOptions, DeliveryTiming, Kit, MatchContext, OverlayKind, OverlayPayload, RecordedSequence, ReplayOptions,
  ResolveOptions, SceneCallbacks, SceneConditions, SceneQuality, SceneTeams,
} from "./types";
import { PITCH_LEN, STUMP_GAP, STUMP_H, offSign } from "./world";

export interface SceneStats {
  quality: SceneQuality;
  frames: number;
  /** CPU time spent per frame (update + render submit), ms. */
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  /** Achieved frames per second over the sample window. */
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
}

export { isWebGLAvailable, qualityFromDocument };

const DPR_CAP: Record<SceneQuality, number> = { high: 2, medium: 1.5, low: 1 };
const MAX_PIXELS: Record<SceneQuality, number> = { high: 4_200_000, medium: 2_400_000, low: 1_100_000 };
type Mode = "idle" | "delivery" | "sequence" | "replay" | "ended" | "trophy";

interface StumpSet { stumps: THREE.Mesh[]; bails: THREE.Mesh[]; y: number }

export class CricketScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private director: CameraDirector;
  private stadium: Stadium;
  private assets: RigAssets;
  private rigs = new Map<string, Rig>();
  private blobMat: THREE.MeshBasicMaterial;
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private trail: THREE.Line;
  private trailPos = new Float32Array(24 * 3);
  private trailN = 0;
  private stumpSets: StumpSet[] = [];
  private disposables: { dispose(): void }[] = [];
  private ro: ResizeObserver | null = null;

  private opts: CricketSceneOptions;
  private quality: SceneQuality;
  private autoQuality: boolean;
  private reducedMotion: boolean;
  private teams: SceneTeams;
  private ctx: MatchContext | null = null;
  private cb: SceneCallbacks;

  private tl: Timeline | null = null;
  private tlTime = 0;
  private rate = 1;
  private mode: Mode = "idle";
  private ptr = { cue: 0, ov: 0, cam: 0, crowd: 0 };
  private camChoice: CameraChoice = "auto";
  private replayCam: CameraMode | null = null;
  private seq: RecordedSequence | null = null;
  private swingRec: { at: number; shot: Shot; direction: Direction } | null = null;
  private onRelease: ((t: DeliveryTiming) => void) | null = null;
  private onDone: (() => void) | null = null;
  private replayEnd = 0;
  private endedAt = 0;

  private raf = 0;
  private last = 0;
  private lastRender = 0;
  private paused = false;
  private disposed = false;
  private lost = false;
  private quietSince = 0;
  private clock = 0;
  private crowd = { level: 0.15, wave: false, waveAngle: 0 };
  private samples = new Float32Array(240);
  private sampleN = 0;
  private sampleI = 0;
  private fpsT0 = 0;
  private fpsFrames = 0;
  private fps = 0;
  private probe = { frames: 0, sum: 0 };

  private pose = newPose();
  private root: RootState = { x: 0, y: 0, yaw: 0, hidden: false };
  private v = new THREE.Vector3();
  private bs: BallSample = { visible: false, held: null, seg: -1 };
  private bp: [number, number, number] = [0, 0, 0];
  private bail: BailState = { x: 0, y: 0, z: 0, rot: 0 };
  private focus: Focus;

  constructor(private canvas: HTMLCanvasElement, opts: CricketSceneOptions) {
    this.opts = opts;
    this.cb = { onCue: opts.onCue, onOverlay: opts.onOverlay };
    this.autoQuality = !opts.quality;
    this.quality = opts.quality ?? qualityFromDocument();
    this.reducedMotion = !!opts.reducedMotion;
    this.teams = opts.teams;
    const cond: SceneConditions = { pitch: opts.conditions?.pitch ?? "flat", weather: opts.conditions?.weather ?? "clear", night: opts.conditions?.night ?? false, timeOfDay: opts.conditions?.timeOfDay };

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality !== "low", alpha: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = cond.night || cond.timeOfDay === "night" ? 1.0 : 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;

    const w = Math.max(1, canvas.clientWidth || canvas.width), h = Math.max(1, canvas.clientHeight || canvas.height);
    this.director = new CameraDirector(w / h);
    this.director.reducedMotion = this.reducedMotion;
    const league = { name: opts.leagueName ?? "Nexus Premier League", short: opts.leagueShort ?? "NPL" };
    this.stadium = new Stadium(cond, this.quality, league, this.teams);
    this.scene.add(this.stadium.group);
    // Atmospheric depth: a light haze on the far stands (night: a dark blue floodlit haze).
    const night = cond.night || cond.timeOfDay === "night";
    this.scene.fog = night ? new THREE.Fog("#0c1426", 150, 900) : cond.weather === "overcast" ? new THREE.Fog("#a3adb8", 110, 650) : new THREE.Fog("#c4d6ea", 140, 850);

    this.assets = new RigAssets(this.quality);
    this.assets.setKit("batting", this.teams.batting);
    this.assets.setKit("bowling", this.teams.bowling);
    const blobT = this.keep(blobTexture());
    this.blobMat = this.keep(new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false, opacity: 1 }));

    // Ball (slightly enlarged for readability), its contact shadow and a short motion trail.
    const bt = this.keep(ballTexture());
    this.ball = new THREE.Mesh(this.keep(new THREE.SphereGeometry(0.036 * 1.5, 16, 12)), this.keep(new THREE.MeshStandardMaterial({ map: bt, roughness: 0.35, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.25 })));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.22, 0.22)), this.blobMat);
    this.scene.add(this.ballShadow);
    const tg = this.keep(new THREE.BufferGeometry());
    tg.setAttribute("position", new THREE.BufferAttribute(this.trailPos, 3));
    this.trail = new THREE.Line(tg, this.keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.45, depthWrite: false })));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);
    this.buildStumps();

    this.focus = {
      ball: new THREE.Vector3(), ballVisible: false, off: 1,
      actor: (id) => { const r = this.rigs.get(id); return r && r.root.visible ? r.root.position : null; },
      actorYaw: (id) => { const r = this.rigs.get(id); return r ? -r.root.rotation.z : 0; },
      stumps: (end) => new THREE.Vector3(0, end ? PITCH_LEN : 0, 0.4),
    };

    canvas.addEventListener("webglcontextlost", this.onLost, false);
    canvas.addEventListener("webglcontextrestored", this.onRestored, false);
    if (typeof ResizeObserver !== "undefined") { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas); }
    this.resize();
    this.applyQuality();
    this.kick();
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

  /* ================================================================== public API */

  setCallbacks(cb: SceneCallbacks) { this.cb = { ...this.cb, ...cb }; }

  /** Players for the next ball (striker, bowler, fielders + spots, hands, bowler type, kits). */
  setMatchContext(ctx: MatchContext) {
    this.ctx = ctx;
    if (ctx.teams) this.setTeams(ctx.teams);
    if (ctx.scoreText !== undefined) this.stadium.setScoreText(ctx.scoreText || null);
    if (this.mode === "idle" || this.mode === "ended") this.goIdle();
    this.kick();
  }

  setTeams(t: SceneTeams) {
    this.teams = t;
    this.assets.setKit("batting", t.batting);
    this.assets.setKit("bowling", t.bowling);
    this.kick();
  }

  setScoreText(line: string | null) { this.stadium.setScoreText(line); this.kick(); }

  /** Starts a delivery (run-up → release → flight). Resolves on the release frame. */
  playDelivery(delivery: Delivery): Promise<DeliveryTiming> {
    const ctx = this.needCtx();
    this.finishPending();
    this.swingRec = null;
    this.curDelivery = delivery;
    this.startTimeline(buildTimeline({ delivery, ctx, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor() }), "delivery", 0, 1);
    debugRunup();
    return new Promise((res) => { this.onRelease = res; });
  }

  /** Immediate visual swing (the engine still decides what happened). */
  swing(shot: Shot, direction: Direction) {
    if (!this.tl || this.mode !== "delivery" || !this.ctx) return;
    this.swingRec = { at: Math.round(this.tlTime - this.tl.arrive), shot, direction };
    const d = this.currentDelivery;
    if (!d) return;
    const t = buildTimeline({ delivery: d, ctx: this.ctx, swing: this.swingRec, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor() });
    this.swapTimeline(t, "delivery");
    this.cb.onCue?.("whoosh", 0.5);
  }

  /** Plays the decided outcome. Continues the delivery in flight when it is the same ball, else plays it in full. */
  resolve(event: BallEvent, opts: ResolveOptions = {}): Promise<void> {
    const ctx = this.needCtx();
    const inFlight = this.mode === "delivery" && this.currentDelivery && sameDelivery(this.currentDelivery, event.delivery);
    const seq: RecordedSequence = { event, context: ctx, swing: inFlight ? this.swingRec : null, next: opts.next, hints: { hatTrick: opts.hatTrick, lastWicket: opts.lastWicket } };
    const t = buildTimeline({ delivery: event.delivery, ctx, event, swing: seq.swing, next: opts.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor() });
    this.seq = seq;
    this.curDelivery = event.delivery;
    if (inFlight) this.swapTimeline(t, "sequence");
    else { this.finishPending(); this.startTimeline(t, "sequence", 0, 1); debugRunup(!!opts.ai); }
    return new Promise((res) => { this.onDone = res; });
  }

  /** AI balls: the full sequence from the run-up. */
  playEventStandalone(event: BallEvent, opts: ResolveOptions = {}): Promise<void> {
    const ctx = this.needCtx();
    this.finishPending();
    this.swingRec = null;
    const seq: RecordedSequence = { event, context: ctx, swing: null, next: opts.next, hints: { hatTrick: opts.hatTrick, lastWicket: opts.lastWicket } };
    this.seq = seq;
    this.curDelivery = event.delivery;
    this.startTimeline(buildTimeline({ delivery: event.delivery, ctx, event, next: opts.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor() }), "sequence", 0, 1);
    debugRunup(!!opts.ai);
    return new Promise((res) => { this.onDone = res; });
  }

  /**
   * Scrub the current timeline to `ms` (from the run-up start) and render that frame. No cues / overlays are
   * emitted; the camera cuts to the directive in force. Used for replay scrubbing and deterministic screenshots.
   */
  seek(ms: number) {
    const tl = this.tl;
    if (!tl) return;
    this.tlTime = Math.max(0, Math.min(ms, tl.end));
    for (const k of ["cue", "ov", "cam", "crowd"] as const) {
      const list = k === "cue" ? tl.cues : k === "ov" ? tl.overlays : k === "cam" ? tl.cams : tl.crowd;
      let i = 0;
      while (i < list.length && list[i].t <= this.tlTime) i++;
      this.ptr[k] = i;
    }
    const c = [...tl.cams].reverse().find((x) => x.t <= this.tlTime) ?? tl.cams[0];
    if (this.camChoice === "auto") this.director.set(c.mode, c.focus, true);
    else this.director.set(this.camChoice, this.director.focusId, true);
    this.draw(0);
    this.draw(0);
  }

  /** Key moments of the current timeline (ms from the run-up start). */
  timelineInfo(): { kind: string; time: number; release: number; arrive: number; outcome: number | null; signal: number | null; walkOff: number | null; newBatter: number | null; end: number } | null {
    const t = this.tl;
    return t ? { kind: t.kind, time: this.tlTime, release: t.release, arrive: t.arrive, outcome: t.outcome, signal: t.signal, walkOff: t.walkOff, newBatter: t.newBatter, end: t.end } : null;
  }

  /** The last resolved sequence (for replays / highlights). */
  lastSequence(): RecordedSequence | null { return this.seq; }

  /** Deterministic replay (default: the last sequence at half speed from just before release). */
  replay(seq: RecordedSequence | null = this.seq, opts: ReplayOptions = {}): Promise<void> {
    if (!seq) return Promise.resolve();
    this.finishPending();
    const t = buildTimeline({ delivery: seq.event.delivery, ctx: seq.context, event: seq.event, swing: seq.swing ?? null, next: seq.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor() });
    this.replayCam = opts.camera ?? null;
    this.replayEnd = Math.min(t.end, (t.outcome ?? t.arrive) + 1800);
    this.startTimeline(t, "replay", Math.max(0, t.release - 700), Math.max(0.1, Math.min(2, opts.speed ?? 0.5)));
    debugReplay();
    this.cb.onOverlay?.("REPLAY", { on: true });
    return new Promise((res) => { this.onDone = res; });
  }

  /** Jump to the end state of the current sequence (any key / tap). */
  skip() {
    const tl = this.tl;
    if (!tl || (this.mode !== "sequence" && this.mode !== "replay")) return;
    // Overlays the skip jumped over are still delivered (the HUD needs the outcome / new batter), flagged
    // `skipped` so the UI can show them briefly or fold them into the score bug. Transient run banners are
    // collapsed to the last one so a skip never queues a stale "SIX" / "4 RUNS" in front of the next ball.
    if (this.mode === "sequence") {
      const rest = tl.overlays.slice(this.ptr.ov);
      const transient = new Set<OverlayKind>(["FOUR", "SIX", "RUNS", "DOT", "WALK_OFF", "BYES", "LEG_BYES"]);
      const lastTransient = rest.reduce((i, o, k) => (transient.has(o.kind) ? k : i), -1);
      rest.forEach((o, k) => { if (!transient.has(o.kind) || k === lastTransient) this.cb.onOverlay?.(o.kind, { ...o.payload, skipped: true }); });
      this.ptr.ov = tl.overlays.length;
    }
    this.tlTime = this.mode === "replay" ? this.replayEnd : tl.end;
    this.endSequence();
    this.kick();
  }

  /** Abandons whatever is playing (an unsent delivery, a replay) and returns to the idle tableau. */
  stop() {
    this.endTrophy();
    this.finishPending();
    this.goIdle();
  }

  /**
   * Final: trophy presentation (procedural cup, the winning XI celebrating, confetti, slow orbit).
   * Replaces the match tableau until endTrophy() / stop(). Reduced motion → static camera and poses.
   */
  presentTrophy(o: { kit: Kit; playerIds: string[] }) {
    this.endTrophy();
    this.finishPending();
    this.assets.setKit("batting", o.kit);
    for (const r of this.rigs.values()) { r.root.visible = false; r.blob.visible = false; }
    this.ball.visible = false; this.ballShadow.visible = false; this.trail.visible = false;
    this.trophy = new TrophyPresentation(this.assets, this.blobMat, o.kit, o.playerIds, this.quality, this.reducedMotion);
    this.scene.add(this.trophy.group);
    this.trophyT = 0;
    this.tl = null;
    this.mode = "trophy";
    this.crowd.level = 1; this.crowd.wave = !this.reducedMotion;
    this.cb.onCue?.("crowdBig", 1);
    this.kick();
  }

  endTrophy() {
    if (!this.trophy) return;
    this.scene.remove(this.trophy.group);
    this.trophy.dispose();
    this.trophy = null;
    this.assets.setKit("batting", this.teams.batting);
    if (this.mode === "trophy") { this.mode = "idle"; this.goIdle(); }
  }

  private trophy: TrophyPresentation | null = null;
  private trophyT = 0;
  private camEye = new THREE.Vector3();
  private camLook = new THREE.Vector3();

  setCamera(choice: CameraChoice) {
    this.camChoice = choice;
    if (choice !== "auto") this.director.set(choice, choice === "celebration" ? "bowler" : choice === "pavilion" ? "striker" : undefined, true);
    else if (this.tl) { const c = [...this.tl.cams].reverse().find((x) => x.t <= this.tlTime); this.director.set(c?.mode ?? "broadcast", c?.focus, true); }
    this.kick();
  }

  getCamera(): CameraChoice { return this.camChoice; }

  pause() { this.paused = true; }
  resume() { if (!this.paused) return; this.paused = false; this.last = 0; this.kick(); }
  get isPaused() { return this.paused; }
  /** Is a sequence (or delivery) currently playing? */
  get busy() { return this.mode === "delivery" || this.mode === "sequence" || this.mode === "replay"; }

  setQuality(q: SceneQuality) { this.autoQuality = false; this.quality = q; this.applyQuality(); this.resize(); this.kick(); }
  getQuality(): SceneQuality { return this.quality; }
  setReducedMotion(on: boolean) { this.reducedMotion = on; this.director.reducedMotion = on; this.kick(); }

  getStats(): SceneStats {
    const n = this.sampleN;
    const arr = Array.from(this.samples.subarray(0, n)).sort((a, b) => a - b);
    const info = this.renderer.info;
    return {
      quality: this.quality, frames: n, avgMs: n ? arr.reduce((s, x) => s + x, 0) / n : 0, p95Ms: n ? arr[Math.min(n - 1, Math.floor(n * 0.95))] : 0, maxMs: n ? arr[n - 1] : 0,
      fps: this.fps, drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
    };
  }
  resetStats() { this.sampleN = 0; this.sampleI = 0; }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    this.onDone?.(); this.onDone = null;
    this.onRelease = null;
    if (this.trophy) { this.trophy.dispose(); this.trophy = null; }
    this.stadium.dispose();
    for (const r of this.rigs.values()) r.dispose();
    this.assets.dispose();
    for (const d of this.disposables) d.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /* ================================================================== timeline control */

  private get currentDelivery(): Delivery | null { return this.curDelivery; }
  private curDelivery: Delivery | null = null;

  private needCtx(): MatchContext {
    if (!this.ctx) throw new Error("CricketScene: setMatchContext() must be called before playing a ball");
    return this.ctx;
  }

  private swingFactor() { const w = this.opts.conditions?.weather; return w === "overcast" ? 1.8 : w === "humid" ? 1.4 : 1; }

  private startTimeline(t: Timeline, mode: Mode, at: number, rate: number) {
    this.tl = t;
    this.tlTime = at;
    this.rate = rate;
    this.mode = mode;
    this.ptr = { cue: 0, ov: 0, cam: 0, crowd: 0 };
    for (const k of ["cue", "ov", "cam", "crowd"] as const) {
      const list = k === "cue" ? t.cues : k === "ov" ? t.overlays : k === "cam" ? t.cams : t.crowd;
      while (this.ptr[k] < list.length && list[this.ptr[k]].t < at) this.ptr[k]++;
    }
    const c0 = [...t.cams].reverse().find((c) => c.t <= at) ?? t.cams[0];
    if (this.camChoice === "auto" || mode === "replay") this.director.set(mode === "replay" && this.replayCam ? this.replayCam : c0.mode, c0.focus, true);
    this.trailN = 0;
    this.quietSince = 0;
    this.kick();
  }


  /** Replace the running timeline keeping the clock (delivery → its decided outcome). */
  private swapTimeline(t: Timeline, mode: Mode) {
    this.tl = t;
    this.mode = mode;
    for (const k of ["cue", "ov", "cam", "crowd"] as const) {
      const list = k === "cue" ? t.cues : k === "ov" ? t.overlays : k === "cam" ? t.cams : t.crowd;
      let i = 0;
      while (i < list.length && list[i].t <= this.tlTime) i++;
      this.ptr[k] = i;
    }
    this.kick();
  }

  /** Abandons whatever is playing (its promise resolves). */
  private finishPending() {
    if (this.mode === "replay") this.cb.onOverlay?.("REPLAY", { on: false });
    const d = this.onDone; this.onDone = null; d?.();
    this.onRelease = null;
  }

  private endSequence() {
    const wasReplay = this.mode === "replay";
    this.mode = "ended";
    this.endedAt = performance.now();
    if (wasReplay) this.cb.onOverlay?.("REPLAY", { on: false });
    const d = this.onDone; this.onDone = null; d?.();
  }

  private goIdle() {
    if (!this.ctx) return;
    this.tl = buildIdle(this.ctx);
    this.tlTime = 0; this.rate = 1; this.mode = "idle";
    this.ptr = { cue: 0, ov: 0, cam: 0, crowd: 0 };
    if (this.camChoice === "auto") this.director.set("broadcast", undefined, true);
    this.crowd.wave = false;
    this.kick();
  }

  /* ================================================================== loop */

  private kick() {
    this.quietSince = 0;
    if (this.raf || this.disposed || this.lost || this.paused) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.disposed || this.lost) return;
    if (this.quality === "low" && this.lastRender && now - this.lastRender < 30) { this.raf = requestAnimationFrame(this.frame); return; }
    const t0 = performance.now();
    const dt = this.last ? Math.min(100, now - this.last) : 16;
    this.last = now;
    this.lastRender = now;
    if (!this.paused) this.advance(dt);
    this.draw(dt);
    const cost = performance.now() - t0;
    this.samples[this.sampleI] = cost; this.sampleI = (this.sampleI + 1) % this.samples.length; this.sampleN = Math.min(this.samples.length, this.sampleN + 1);
    this.fpsFrames++;
    if (!this.fpsT0) this.fpsT0 = now;
    if (now - this.fpsT0 >= 1000) { this.fps = (this.fpsFrames * 1000) / (now - this.fpsT0); this.fpsFrames = 0; this.fpsT0 = now; }
    this.autoTune(dt);
    // Keep running while anything moves; stop when idle (saves battery).
    const active = this.mode === "trophy" || this.mode === "delivery" || this.mode === "sequence" || this.mode === "replay" || this.director.settling || (this.mode === "ended" && now - this.endedAt < 1400) || this.crowd.level > 0.2;
    if (this.mode === "ended" && now - this.endedAt >= 1200) this.goIdle();
    if (active) this.quietSince = 0; else if (!this.quietSince) this.quietSince = now;
    if (!this.paused && (active || now - this.quietSince < 1500)) this.raf = requestAnimationFrame(this.frame);
    else this.last = 0;
  };

  /** Frame-time probe: steps down (never up) while auto quality is on. */
  private autoTune(dt: number) {
    if (!this.autoQuality || !this.busy) return;
    this.probe.frames++; this.probe.sum += dt;
    if (this.probe.frames < 90) return;
    const avg = this.probe.sum / this.probe.frames;
    this.probe = { frames: 0, sum: 0 };
    if (this.quality === "high" && avg > 26) { this.quality = "medium"; this.applyQuality(); this.resize(); }
    else if (this.quality === "medium" && avg > 38) { this.quality = "low"; this.applyQuality(); this.resize(); }
  }

  private advance(dt: number) {
    if (this.mode === "trophy") {
      this.trophyT += dt / 1000;
      this.clock += dt / 1000;
      this.crowd.level += (0.6 - this.crowd.level) * Math.min(1, dt / 3500);
      this.crowd.waveAngle = (this.crowd.waveAngle + dt * 0.0016) % (Math.PI * 2);
      return;
    }
    const tl = this.tl;
    if (!tl) return;
    let rate = this.rate;
    if (this.mode === "delivery" && tl.pending) {
      // Awaiting the result: ease into slow motion just before the bat line.
      const a = tl.arrive - 30;
      if (this.tlTime > a) rate *= lerp(1, 0.05, smooth((this.tlTime - a) / 90));
      if (this.tlTime > tl.arrive + 350) rate = 0;
    }
    if (this.mode === "ended" || this.mode === "idle") rate = 1;
    const prev = this.tlTime;
    this.tlTime += dt * rate;
    this.clock += dt / 1000;
    if (this.onRelease && this.tlTime >= tl.release) {
      const now = performance.now();
      const releaseAt = now - (this.tlTime - tl.release);
      const cb = this.onRelease; this.onRelease = null;
      cb({ releaseAt, arriveAt: releaseAt + (tl.arrive - tl.release) });
    }
    const quiet = this.mode === "replay";
    for (; this.ptr.cue < tl.cues.length && tl.cues[this.ptr.cue].t <= this.tlTime; this.ptr.cue++) {
      const c = tl.cues[this.ptr.cue];
      if (!quiet && c.t > prev - 1) this.cb.onCue?.(c.cue, c.v);
    }
    for (; this.ptr.ov < tl.overlays.length && tl.overlays[this.ptr.ov].t <= this.tlTime; this.ptr.ov++) {
      const o = tl.overlays[this.ptr.ov];
      if (!quiet) this.emitOverlay(o.kind, o.payload);
    }
    for (; this.ptr.cam < tl.cams.length && tl.cams[this.ptr.cam].t <= this.tlTime; this.ptr.cam++) {
      const c = tl.cams[this.ptr.cam];
      if (this.mode === "replay" && this.replayCam) continue;
      if (this.camChoice === "auto") this.director.set(c.mode, c.focus, c.cut);
    }
    for (; this.ptr.crowd < tl.crowd.length && tl.crowd[this.ptr.crowd].t <= this.tlTime; this.ptr.crowd++) {
      const c = tl.crowd[this.ptr.crowd];
      this.crowd.level = Math.max(this.crowd.level, c.level);
      if (c.wave) this.crowd.wave = true;
    }
    this.crowd.level += (0.12 - this.crowd.level) * Math.min(1, dt / 3500);
    if (this.crowd.level < 0.25) this.crowd.wave = false;
    this.crowd.waveAngle = (this.crowd.waveAngle + dt * 0.0016) % (Math.PI * 2);
    if ((this.mode === "sequence" && this.tlTime >= tl.end) || (this.mode === "replay" && this.tlTime >= this.replayEnd)) this.endSequence();
  }

  private emitOverlay(kind: OverlayKind, payload: OverlayPayload) { this.cb.onOverlay?.(kind, payload); }

  /* ================================================================== drawing */

  private rigFor(tr: Track): Rig {
    let r = this.rigs.get(tr.id);
    if (!r || r.kind !== tr.kind) {
      if (r) { this.scene.remove(r.root, r.blob); r.dispose(); }
      r = new Rig(this.assets, tr.kind, tr.side, this.blobMat);
      r.setDetail(this.quality);
      this.rigs.set(tr.id, r);
      this.scene.add(r.root, r.blob);
    }
    return r;
  }

  private draw(dt: number) {
    if (this.trophy && this.mode === "trophy") {
      this.trophy.update(this.trophyT, dt);
      this.trophy.cameraAt(this.trophyT, this.camEye, this.camLook);
      const c = this.director.camera;
      c.up.set(0, 0, 1);
      c.position.copy(this.camEye);
      c.lookAt(this.camLook);
      const fov = fitFov(30, c.aspect, 60);
      if (Math.abs(c.fov - fov) > 1e-3) { c.fov = fov; c.updateProjectionMatrix(); }
      this.stadium.update(this.clock, this.crowd, !this.reducedMotion && this.quality !== "low");
      this.renderer.render(this.scene, c);
      return;
    }
    const tl = this.tl;
    const t = this.tlTime;
    if (tl) {
      const seen = new Set<string>();
      for (const tr of tl.tracks) {
        const rig = this.rigFor(tr);
        seen.add(tr.id);
        evalTrack(tr, t, this.pose, this.root);
        rig.root.visible = !this.root.hidden && !(tr.id === "incoming" && tl.newBatter !== null && t < tl.newBatter);
        rig.blob.visible = rig.root.visible;
        if (!rig.root.visible) continue;
        rig.setPlayer(tr.player);
        rig.apply(this.pose, this.root.x, this.root.y, this.root.yaw, tr.mirror);
        if (tr.id === "striker" || tr.id === "keeper" || tr.id === "bowler") this.ikHints.set(tr.id, this.pose[P.ik]);
        else if (this.pose[P.ik] > 1.5) this.ikHints.set(tr.id, 2); else this.ikHints.delete(tr.id);
      }
      for (const [id, r] of this.rigs) if (!seen.has(id)) { r.root.visible = false; r.blob.visible = false; }
      this.focus.off = this.ctx ? offSign(this.ctx.handedness) : 1;
      // Ball.
      sampleBall(tl.ball, t, this.bp, this.bs);
      if (this.bs.held) {
        const rig = this.rigs.get(this.bs.held);
        if (rig && rig.root.visible) { rig.handWorld(this.v, (this.ikHints.get(this.bs.held) ?? 0) > 1.5); this.bp[0] = this.v.x; this.bp[1] = this.v.y; this.bp[2] = this.v.z; }
      }
      this.ball.visible = this.bs.visible;
      this.ball.position.set(this.bp[0], this.bp[1], this.bp[2]);
      const flying = this.bs.visible && !this.bs.held && tl.ball[this.bs.seg]?.k === "fly";
      if (flying) this.ball.rotation.x += dt * 0.04;
      this.ballShadow.visible = this.bs.visible && !this.bs.held;
      this.ballShadow.position.set(this.bp[0], this.bp[1], 0.014);
      const sh = 1 + this.bp[2] * 0.15;
      this.ballShadow.scale.set(sh, sh, 1);
      this.updateTrail(flying && this.quality !== "low" && !this.reducedMotion);
      this.focus.ball.set(this.bp[0], this.bp[1], this.bp[2]);
      this.focus.ballVisible = this.bs.visible;
      this.updateStumps(tl, t);
    }
    this.director.update(dt, this.focus);
    this.stadium.update(this.clock, this.crowd, this.quality !== "low" && !this.reducedMotion);
    this.renderer.render(this.scene, this.director.camera);
  }

  private ikHints = new Map<string, number>();

  private updateTrail(on: boolean) {
    if (!on) { this.trailN = 0; this.trail.visible = false; return; }
    const p = this.trailPos;
    const n = Math.min(24, this.trailN + 1);
    p.copyWithin(3, 0, (n - 1) * 3);
    p[0] = this.bp[0]; p[1] = this.bp[1]; p[2] = this.bp[2];
    this.trailN = n;
    this.trail.geometry.setDrawRange(0, n);
    (this.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.trail.visible = n > 2;
  }

  private updateStumps(tl: Timeline, t: number) {
    for (let e = 0; e < 2; e++) {
      const set = this.stumpSets[e];
      const brk = tl.stumps.find((s) => s.end === e && s.t <= t);
      for (let i = 0; i < 3; i++) {
        const m = set.stumps[i];
        const tilt = brk ? stumpTilt(i - 1, (t - brk.t) / 1000, tl.seed, brk.struck) : 0;
        m.rotation.set(brk ? -tilt * brk.dirY : 0, brk ? (i - 1) * tilt * 0.4 : 0, 0);
      }
      for (let i = 0; i < 2; i++) {
        const m = set.bails[i];
        if (brk) {
          bailAt(i, (t - brk.t) / 1000, tl.seed, set.y, brk.dirY, this.bail);
          m.position.set(this.bail.x, this.bail.y, this.bail.z);
          m.rotation.set(this.bail.rot, 0, this.bail.rot * 0.7);
        } else {
          m.position.set(i ? 0.057 : -0.057, set.y, STUMP_H + 0.01);
          m.rotation.set(0, 0, 0);
        }
      }
    }
  }

  private applyQuality() {
    const q = this.quality;
    this.stadium.setQuality(q);
    for (const r of this.rigs.values()) r.setDetail(q);
    this.ball.castShadow = q === "high";
    // Real shadow maps on high / medium: the blob becomes a soft contact (ambient-occlusion) shadow.
    this.blobMat.opacity = q === "low" ? 1 : 0.6;
  }

  private resize() {
    if (this.disposed) return;
    const c = this.canvas;
    const w = Math.max(1, Math.round(c.clientWidth || c.width)), h = Math.max(1, Math.round(c.clientHeight || c.height));
    const dev = this.opts.pixelRatio ?? (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    let dpr = Math.min(dev, DPR_CAP[this.quality]);
    if (w * h * dpr * dpr > MAX_PIXELS[this.quality]) dpr = Math.sqrt(MAX_PIXELS[this.quality] / (w * h));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.director.resize(w / h);
    this.kick();
  }

  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; cancelAnimationFrame(this.raf); this.raf = 0; this.opts.onContextLost?.(); };
  private onRestored = () => { this.lost = false; this.last = 0; this.opts.onContextRestored?.(); this.kick(); };

  /** Kit helper for HUD cards (team colours of the batting / bowling side). */
  kit(side: "batting" | "bowling"): Kit { return this.teams[side]; }
}
