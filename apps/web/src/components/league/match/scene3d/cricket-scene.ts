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
import type { BallEvent, Delivery, Direction, Footwork, Review, Shot } from "../../../../league/engine/types";
import { debugReplay, debugRunup } from "../state/debug";
import { newPose, P } from "./anim";
import { CameraDirector, type Focus } from "./camera3d";
import { buildIdle, buildTimeline, sameDelivery, type Timeline, type Track } from "./choreographer";
import { evalTrack, type RootState } from "./evaluate";
import { lerp, smooth } from "./math";
import { bailAt, sampleBall, stumpTilt, type BailState, type BallSample } from "./physics";
import { Rig, RigAssets } from "./rig3d";
import { Stadium } from "./stadium3d";
import { CoinProp, TrophyProps } from "./trophy3d";
import {
  completeContext, ctxFromTeams, PresentGate, inningsBreakScript, mapClock, matchWinScript, preMatchScript, sampleCam, tossScript, trophyScript, walkoutScript, type CamPose, type PresentScript,
} from "./presentations";
import { drsReviewScript, overChangeScript, thirdUmpireScript } from "./moments";
import { ReviewProps } from "./review3d";
import { ballTexture, blobTexture, numberAtlasTexture } from "./textures";
import { isWebGLAvailable, qualityFromDocument } from "./webgl";
import type {
  AutoQualityOptions, CameraChoice, CameraMode, CricketSceneOptions, DeliveryTiming, InningsBreakPresentation, Kit, MatchContext, MatchWinPresentation, OverChangePresentation, OverlayKind,
  OverlayPayload, PresentationKind, PresentResult, PreMatchOptions, RecordedSequence, ReplayOptions, ResolveOptions, ReviewPresentationOptions, SafeArea, SceneCallbacks, SceneConditions,
  SceneQuality, SceneTeams, TossPresentation, TrophyPresentationOptions, WalkoutPresentation,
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
type Mode = "idle" | "delivery" | "sequence" | "replay" | "ended" | "present";
const TIERS: SceneQuality[] = ["low", "medium", "high"];
const tierIx = (q: SceneQuality) => TIERS.indexOf(q);
/** Default HUD insets (desktop score bar at the bottom, icon buttons at the top). */
export const DEFAULT_SAFE_AREA = { top: 0.06, bottom: 0.14 } as const;

interface Presenting {
  script: PresentScript;
  t: number;
  playing: boolean;
  trophy: TrophyProps | null;
  coin: CoinProp | null;
  shot: number;
  /** v5 review graphics (tracking / UltraEdge / crease / decision). */
  review: ReviewProps | null;
  /** Index of the big-screen line in force (script.screens). */
  screen: number;
}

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
  /** Wall-clock projection of the current delivery's release / arrival frames (null when no delivery is live). */
  private liveClock: { releaseAt: number; arriveAt: number } | null = null;
  private mode: Mode = "idle";
  private ptr = { cue: 0, ov: 0, cam: 0, crowd: 0 };
  private camChoice: CameraChoice = "auto";
  private replayCam: CameraMode | null = null;
  private seq: RecordedSequence | null = null;
  private swingRec: { at: number; shot: Shot; direction: Direction } | null = null;
  /** Smoothed playback rate of the "awaiting result" approach to the bat line (1 = full speed). */
  private approach = 1;
  /**
   * Bowling: the run-up started on the meter lock, before the server decided the ball (previewRunup). It eases
   * into the delivery stride and holds just short of the release until the decided ball arrives; the run-up is the
   * same for every delivery of a bowler, so playEventStandalone then continues from the same moment.
   */
  private holdRelease = false;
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
  private auto = { min: "low" as SceneQuality, max: "high" as SceneQuality, frames: 0, sum: 0, cost: 0, fast: 0, lastChange: 0, lastUp: 0, upBlocked: false };
  private cond: SceneConditions;
  private league: { name: string; short: string };
  private pres: Presenting | null = null;
  private numberMat: THREE.MeshBasicMaterial;
  private rigNumbers = new Map<string, number | null>();
  private camPose: CamPose = { eye: [0, 0, 0], look: [0, 0, 0], fov: 30 };
  private bcPose: CamPose = { eye: [0, 0, 0], look: [0, 0, 0], fov: 30 };
  private v2 = new THREE.Vector3();
  private scoreLine: string | null = null;

  private pose = newPose();
  private root: RootState = { x: 0, y: 0, yaw: 0, hidden: false };
  private v = new THREE.Vector3();
  private bs: BallSample = { visible: false, held: null, seg: -1 };
  private bp: [number, number, number] = [0, 0, 0];
  private bail: BailState = { x: 0, y: 0, z: 0, rot: 0 };
  private focus: Focus;

  constructor(private canvas: HTMLCanvasElement, opts: CricketSceneOptions) {
    this.opts = opts;
    this.cb = { onCue: opts.onCue, onOverlay: opts.onOverlay, onPresentation: opts.onPresentation, onQualityChange: opts.onQualityChange };
    this.autoQuality = !opts.quality;
    this.quality = opts.quality ?? qualityFromDocument();
    this.reducedMotion = !!opts.reducedMotion;
    this.teams = opts.teams;
    const cond: SceneConditions = { pitch: opts.conditions?.pitch ?? "flat", weather: opts.conditions?.weather ?? "clear", night: opts.conditions?.night ?? false, timeOfDay: opts.conditions?.timeOfDay };
    this.cond = cond;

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
    this.director.setSafeArea(opts.safeArea ?? DEFAULT_SAFE_AREA);
    // In the scene graph so screen-space review panels attached to it render.
    this.scene.add(this.director.camera);
    this.league = { name: opts.leagueName ?? "Nexus Premier League", short: opts.leagueShort ?? "NPL" };
    this.stadium = new Stadium(cond, this.quality, this.league, this.teams);
    this.scene.add(this.stadium.group);
    this.applyAtmosphere();

    this.assets = new RigAssets(this.quality);
    this.assets.setKit("batting", this.teams.batting);
    this.assets.setKit("bowling", this.teams.bowling);
    this.numberMat = this.keep(new THREE.MeshBasicMaterial({ map: this.keep(numberAtlasTexture()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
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
    if (ctx.scoreText !== undefined) this.setScoreText(ctx.scoreText || null);
    // During a presentation the context is only stored: its tableau appears when the moment is left.
    if (!this.pres && (this.mode === "idle" || this.mode === "ended")) this.goIdle();
    this.kick();
  }

  /**
   * A context with gaps (e.g. no bowler while the user picks one): merged into the last full context, the rest
   * filled with placeholders. Never clears the rigs; null keeps the current tableau.
   */
  setPartialContext(ctx: Partial<MatchContext> | null) {
    if (!ctx) { this.kick(); return; }
    this.setMatchContext(completeContext(ctx, this.ctx, this.teams));
  }

  setTeams(t: SceneTeams) {
    this.teams = t;
    if (!this.pres) {
      this.assets.setKit("batting", t.batting);
      this.assets.setKit("bowling", t.bowling);
    }
    this.kick();
  }

  setScoreText(line: string | null) {
    this.scoreLine = line;
    if (!this.pres?.script.bigScreen) this.stadium.setScoreText(line);
    this.kick();
  }

  /** HUD insets (fractions of the canvas height) every camera keeps the action out of. */
  setSafeArea(a: SafeArea) { this.director.setSafeArea(a); this.kick(); }
  getSafeArea(): { top: number; bottom: number } { return this.director.getSafeArea(); }

  /**
   * Match conditions after construction (or when they change): rebuilds the stadium lighting / sky / grade.
   * One-off cost (~tens of ms) – not for per-frame use.
   */
  setConditions(c: Partial<SceneConditions>) {
    const next: SceneConditions = { ...this.cond, ...c };
    if (c.night !== undefined && c.timeOfDay === undefined) next.timeOfDay = undefined;
    if (next.pitch === this.cond.pitch && next.weather === this.cond.weather && next.night === this.cond.night && next.timeOfDay === this.cond.timeOfDay) return;
    this.cond = next;
    this.scene.remove(this.stadium.group);
    this.stadium.dispose();
    this.stadium = new Stadium(next, this.quality, this.league, this.teams);
    this.scene.add(this.stadium.group);
    this.stadium.setEnd(this.stadiumEnd);
    this.stadium.setScoreText(this.pres?.script.bigScreen ?? this.scoreLine);
    this.applyAtmosphere();
    this.applyQuality();
    this.kick();
  }
  getConditions(): SceneConditions { return { ...this.cond }; }

  private applyAtmosphere() {
    const c = this.cond;
    const night = c.timeOfDay ? c.timeOfDay === "night" : c.night;
    const dusk = c.timeOfDay === "dusk";
    // Atmospheric depth: a light haze on the far stands (night: a dark blue floodlit haze, overcast: grey murk).
    this.scene.fog = night ? new THREE.Fog("#070b16", 160, 900) : c.weather === "overcast" ? new THREE.Fog("#9aa3ad", 90, 560) : dusk ? new THREE.Fog("#b8806a", 140, 800) : new THREE.Fog("#c4d6ea", 140, 850);
    this.renderer.toneMappingExposure = night ? 0.95 : c.weather === "overcast" ? 0.92 : 1.0;
  }

  /**
   * Starts a delivery (run-up → release → flight). Resolves on the release frame. v5: `opts.foot` is the footwork the
   * user picked for this ball (the striker moves before the shot; the event's own `foot` wins in resolve()).
   */
  /**
   * Where the live delivery's release and arrival fall on the wall clock, following the frames actually drawn (null
   * before the first frame or when no delivery is live). Swing timing uses this so a slow frame never counts against
   * the player.
   */
  deliveryClock(): { releaseAt: number; arriveAt: number } | null {
    return this.mode === "delivery" && this.tl?.pending ? this.liveClock : null;
  }

  playDelivery(delivery: Delivery, opts: { foot?: Footwork } = {}): Promise<DeliveryTiming> {
    const ctx = this.needCtx();
    this.leavePresentation();
    this.finishPending();
    this.swingRec = null;
    this.curDelivery = delivery;
    this.curFoot = opts.foot;
    this.startTimeline(buildTimeline({ delivery, ctx, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), foot: this.curFoot }), "delivery", 0, 1);
    this.liveClock = null;
    debugRunup();
    return new Promise((res) => { this.onRelease = res; });
  }

  /** Immediate visual swing (the engine still decides what happened). */
  swing(shot: Shot, direction: Direction) {
    if (!this.tl || this.mode !== "delivery" || !this.ctx) return;
    this.swingRec = { at: Math.round(this.tlTime - this.tl.arrive), shot, direction };
    const d = this.currentDelivery;
    if (!d) return;
    const t = buildTimeline({ delivery: d, ctx: this.ctx, swing: this.swingRec, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), foot: this.curFoot });
    this.swapTimeline(t, "delivery");
    this.cb.onCue?.("whoosh", 0.5);
  }

  /** Plays the decided outcome. Continues the delivery in flight when it is the same ball, else plays it in full. */
  resolve(event: BallEvent, opts: ResolveOptions = {}): Promise<void> {
    const ctx = this.needCtx();
    this.leavePresentation();
    const inFlight = this.mode === "delivery" && this.currentDelivery && sameDelivery(this.currentDelivery, event.delivery);
    const seq: RecordedSequence = { event, context: ctx, swing: inFlight ? this.swingRec : null, next: opts.next, hints: { hatTrick: opts.hatTrick, lastWicket: opts.lastWicket, provisional: opts.provisional } };
    const t = buildTimeline({ delivery: event.delivery, ctx, event, swing: seq.swing, next: opts.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), provisional: opts.provisional, foot: inFlight ? this.curFoot : undefined });
    this.seq = seq;
    this.lastBall = { n: event.n, ctx };
    this.curDelivery = event.delivery;
    if (inFlight) this.swapTimeline(t, "sequence");
    else { this.finishPending(); this.startTimeline(t, "sequence", 0, 1); debugRunup(!!opts.ai); }
    return new Promise((res) => { this.onDone = res; });
  }

  /**
   * The user's bowling: start the bowler's run-up straight away (any delivery of this bowler – the run-up doesn't
   * depend on the ball) while the server decides it; playEventStandalone picks it up without restarting.
   */
  previewRunup(delivery: Delivery) {
    if (!this.ctx) return;
    void this.playDelivery(delivery);
    this.onRelease = null;
    this.holdRelease = true;
  }

  /** AI balls: the full sequence from the run-up (continuing a previewRunup that hasn't released yet). */
  playEventStandalone(event: BallEvent, opts: ResolveOptions = {}): Promise<void> {
    const ctx = this.needCtx();
    const cont = this.holdRelease && this.mode === "delivery" && !!this.tl?.pending && this.tlTime < this.tl.release;
    this.holdRelease = false;
    if (cont) {
      this.swingRec = null;
      const seq: RecordedSequence = { event, context: ctx, swing: null, next: opts.next, hints: { hatTrick: opts.hatTrick, lastWicket: opts.lastWicket, provisional: opts.provisional } };
      this.seq = seq;
      this.lastBall = { n: event.n, ctx };
      this.curDelivery = event.delivery;
      this.approach = 1;
      this.swapTimeline(buildTimeline({ delivery: event.delivery, ctx, event, next: opts.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), provisional: opts.provisional }), "sequence");
      return new Promise((res) => { this.onDone = res; });
    }
    this.leavePresentation();
    this.finishPending();
    this.swingRec = null;
    const seq: RecordedSequence = { event, context: ctx, swing: null, next: opts.next, hints: { hatTrick: opts.hatTrick, lastWicket: opts.lastWicket, provisional: opts.provisional } };
    this.seq = seq;
    this.lastBall = { n: event.n, ctx };
    this.curDelivery = event.delivery;
    this.startTimeline(buildTimeline({ delivery: event.delivery, ctx, event, next: opts.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), provisional: opts.provisional }), "sequence", 0, 1);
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
    this.leavePresentation();
    this.finishPending();
    const t = buildTimeline({ delivery: seq.event.delivery, ctx: seq.context, event: seq.event, swing: seq.swing ?? null, next: seq.next, hints: seq.hints, reducedMotion: this.reducedMotion, swingFactor: this.swingFactor(), provisional: seq.hints?.provisional });
    this.replayCam = opts.camera ?? null;
    this.replayEnd = Math.min(t.end, (t.outcome ?? t.arrive) + 1800);
    this.startTimeline(t, "replay", Math.max(0, t.release - 700), Math.max(0.1, Math.min(2, opts.speed ?? 0.5)));
    debugReplay();
    this.cb.onOverlay?.("REPLAY", { on: true });
    return new Promise((res) => { this.onDone = res; });
  }

  /** Jump to the end state of the current sequence (any key / tap). */
  skip() {
    if (this.pres) { if (this.pres.playing) { this.finishPresent(true); this.kick(); } return; }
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

  /** Abandons whatever is playing (an unsent delivery, a replay, a presentation) and returns to the idle tableau. */
  stop() {
    this.leavePresentation();
    this.finishPending();
    this.goIdle();
  }

  /* ================================================================== presentation moments (v2) */

  /**
   * Final: trophy presentation – stage + backdrop in the team colours, the XI in a semicircle (varied poses,
   * heights, shirt numbers), the captain lifts the cup, confetti, slow orbit. Holds until endPresentation() /
   * endTrophy() / stop(). Reduced motion → static camera and poses.
   */
  presentTrophy(o: TrophyPresentationOptions): Promise<PresentResult> {
    return this.present(trophyScript(o, this.reducedMotion, this.baseCtx()));
  }

  /** Leaves the trophy presentation (no-op for other moments – use endPresentation()). */
  endTrophy() { if (this.pres?.script.kind === "trophy") this.leavePresentation(); }

  /** Pre-match establishing shot (toss / XI / bowler-pick screens): aerial sweep, then a slow orbit. Accepts a partial context. */
  showPreMatch(o: PreMatchOptions = {}): Promise<PresentResult> {
    if (o.conditions) this.setConditions(o.conditions);
    if (o.teams?.batting && o.teams?.bowling && !this.ctx) this.teams = { batting: o.teams.batting, bowling: o.teams.bowling };
    const ctx = completeContext(o.context, this.ctx, o.teams ?? this.teams);
    if (!this.ctx || o.context) this.ctx = ctx;
    return this.present(preMatchScript(ctx, this.reducedMotion, ctx.teams ?? this.teams));
  }

  /** Toss at the middle: both captains + the match referee, a 3D coin flip that lands on `result`, the winner's gesture. */
  presentToss(o: TossPresentation): Promise<PresentResult> {
    return this.present(tossScript(o, this.reducedMotion, this.baseCtx()));
  }

  /** Fielding side jogs out, umpires walk to their ends, openers walk to the crease; ends in the pre-ball tableau. */
  presentWalkout(o: WalkoutPresentation): Promise<PresentResult> {
    const ctx = o.context ?? completeContext(ctxFromTeams(o.battingTeam, o.bowlingTeam), this.ctx, { batting: o.battingTeam.kit, bowling: o.bowlingTeam.kit });
    if (o.context) this.ctx = o.context;
    return this.present(walkoutScript(o, this.reducedMotion, ctx));
  }

  /** Players leave the field, aerial stadium orbit, target / score on the big screen. */
  presentInningsBreak(o: InningsBreakPresentation): Promise<PresentResult> {
    const ctx = o.context ?? completeContext(ctxFromTeams(o.battingTeam, o.bowlingTeam), this.ctx, { batting: o.battingTeam.kit, bowling: o.bowlingTeam.kit });
    return this.present(inningsBreakScript(o, this.reducedMotion, ctx));
  }

  /** Winning moment of a normal match: winners celebrate, losers slump, crowd erupts, slow crane / orbit. */
  presentMatchWin(o: MatchWinPresentation): Promise<PresentResult> {
    const kits = o.battingTeam && o.bowlingTeam ? { batting: o.battingTeam.kit, bowling: o.bowlingTeam.kit } : this.teams;
    const ctx = o.context ?? completeContext(o.battingTeam && o.bowlingTeam ? ctxFromTeams(o.battingTeam, o.bowlingTeam) : null, this.ctx, kits);
    return this.present(matchWinScript(o, this.reducedMotion, ctx));
  }

  /**
   * v5 end of an over (~6 s, skippable; reduced motion: a short static version): the fielders jog across to their
   * places for the next over, the batters meet mid-pitch for a glove punch, the umpires swap roles, then a cut to the
   * new end – the stadium turns 180° so the camera stays behind the new bowler – ending in the next ball's tableau.
   * `o.context` is the next ball's context (default: the current one); the last resolved ball's context gives the
   * players' old places. The UI shows its over-summary card on top (the score bug may stay: hudHidden = false).
   */
  overChange(o: OverChangePresentation): Promise<PresentResult> {
    const next = o.context ?? this.ctx ?? completeContext(null, null, this.teams);
    const ctx: MatchContext = { ...next, end: next.end ?? ((o.over % 2) as 0 | 1) };
    this.ctx = ctx;
    if (ctx.teams) this.teams = ctx.teams;
    return this.present(overChangeScript(o, this.reducedMotion, ctx, this.lastBall?.ctx ?? null));
  }

  /**
   * v5 third umpire for a run out / stumping (`event.review.kind === "third_umpire"`): slow-motion side-on replay at
   * the crease (line highlighted), freeze as the bails come off, big screen DECISION PENDING → OUT / NOT OUT, then
   * the celebration and walk-off (out: WICKET / WALK_OFF / NEW_BATTER overlays, from `opts.next`) or play on.
   * Call it after resolve()/playEventStandalone() of that event (which stops at the umpire's TV signal).
   */
  thirdUmpire(review: Review, event: BallEvent, opts: ReviewPresentationOptions = {}): Promise<PresentResult> {
    const ctx = opts.context ?? this.ctxForBall(event);
    if (review.kind !== "third_umpire") return this.drsReview(review, event, opts);
    return this.present(thirdUmpireScript(review, event, ctx, opts.next, this.reducedMotion));
  }

  /**
   * v5 DRS review (`review.kind === "drs"`, pass the FINAL event): the reviewer's "T", a slow-motion replay, then for an
   * LBW the ball-tracking view (path release → pitch → pad → projected to the stumps, PITCHING / IMPACT / WICKETS
   * panels), for a catch the side-on replay with the UltraEdge panel; the decision on screen (OUT / NOT OUT /
   * UMPIRE'S CALL) and the umpire's signal; an OUT ends with the walk-off (WICKET / WALK_OFF / NEW_BATTER overlays).
   */
  drsReview(review: Review, event: BallEvent, opts: ReviewPresentationOptions = {}): Promise<PresentResult> {
    const ctx = opts.context ?? this.ctxForBall(event);
    if (review.kind !== "drs") return this.thirdUmpire(review, event, opts);
    return this.present(drsReviewScript(review, event, ctx, opts.next, this.reducedMotion));
  }

  /** Context of the ball `event` (the last resolved ball's when it is that ball, else the current one). */
  private ctxForBall(event: BallEvent): MatchContext {
    const lb = this.lastBall;
    if (lb && lb.n === event.n && lb.ctx.striker.id === event.striker) return lb.ctx;
    return this.ctx ?? completeContext(null, null, this.teams);
  }

  /** Leaves any presentation and returns to the normal idle tableau of the current context. */
  endPresentation() { this.leavePresentation(); }

  /** The running presentation (null = normal match view). */
  presentation(): { kind: PresentationKind; hudHidden: boolean; playing: boolean } | null {
    const p = this.pres;
    return p ? { kind: p.script.kind, hudHidden: p.script.hudHidden, playing: p.playing } : null;
  }
  /** HUD hint: true while a presentation that wants the score bug hidden is on. */
  get hudHidden(): boolean { return !!this.pres?.script.hudHidden; }

  private baseCtx(): MatchContext { return completeContext(null, this.ctx, this.teams); }

  private present(script: PresentScript): Promise<PresentResult> {
    this.leavePresentation();
    this.finishPending();
    this.assets.setKit("batting", script.kits.batting);
    this.assets.setKit("bowling", script.kits.bowling);
    const p: Presenting = { script, t: 0, playing: true, trophy: null, coin: null, shot: -2, review: null, screen: -1 };
    if (script.trophy) { p.trophy = new TrophyProps(script.trophy, script.kits.batting, this.league.name, this.quality, script.reducedMotion); this.scene.add(p.trophy.group); }
    if (script.coin) { p.coin = new CoinProp(script.coin); this.scene.add(p.coin.group); }
    if (script.review) { p.review = new ReviewProps(script.review); this.scene.add(p.review.group); this.director.camera.add(p.review.hud); }
    if (script.bigScreen) this.stadium.setScoreText(script.bigScreen);
    this.pres = p;
    this.tl = script.timeline; this.tlTime = 0; this.rate = 1; this.mode = "present";
    this.ptr = { cue: 0, ov: 0, cam: 0, crowd: 0 };
    this.crowd.wave = false;
    this.trailN = 0;
    const promise = this.gate.open(script.kind, script.hudHidden);
    if (script.duration <= 0) this.finishPresent(false);
    this.kick();
    return promise;
  }

  /** Scripted part done (or skipped): resolve the promise, keep holding the end state. */
  private finishPresent(skipped: boolean) {
    const p = this.pres;
    if (!p || !p.playing) return;
    p.playing = false;
    if (skipped && p.t < p.script.duration) {
      p.t = p.script.duration; this.tlTime = mapClock(p.script.clock, p.t);
      const tl = p.script.timeline;
      while (this.ptr.cue < tl.cues.length && tl.cues[this.ptr.cue].t <= p.t) this.ptr.cue++;
      for (; this.ptr.crowd < tl.crowd.length && tl.crowd[this.ptr.crowd].t <= p.t; this.ptr.crowd++) this.crowd.level = Math.max(this.crowd.level, tl.crowd[this.ptr.crowd].level);
      // Overlays the skip jumped over still reach the HUD (flagged), as for a skipped ball.
      const ov = p.script.overlays ?? [];
      for (; this.ptr.ov < ov.length; this.ptr.ov++) this.cb.onOverlay?.(ov[this.ptr.ov].kind, { ...ov[this.ptr.ov].payload, skipped: true });
      this.applyScreens(p);
    }
    this.gate.finish(skipped);
  }

  /** Big-screen line of a presentation at its current time. */
  private applyScreens(p: Presenting) {
    const sc = p.script.screens;
    if (!sc?.length) return;
    let i = -1;
    for (let k = 0; k < sc.length; k++) if (sc[k].t <= p.t) i = k;
    if (i !== p.screen && i >= 0) { p.screen = i; this.stadium.setScoreText(sc[i].text, sc[i].color); }
  }

  private leavePresentation() {
    const p = this.pres;
    if (!p) return;
    this.pres = null;
    if (p.trophy) { this.scene.remove(p.trophy.group); p.trophy.dispose(); }
    if (p.coin) { this.scene.remove(p.coin.group); p.coin.dispose(); }
    if (p.review) { this.scene.remove(p.review.group); p.review.dispose(); }
    this.assets.setKit("batting", this.teams.batting);
    this.assets.setKit("bowling", this.teams.bowling);
    if (p.script.bigScreen || p.script.screens?.length) this.stadium.setScoreText(this.scoreLine);
    this.crowd.wave = false;
    if (this.mode === "present") {
      this.mode = "idle"; this.tl = null;
      if (this.ctx) this.goIdle();
      else for (const r2 of this.rigs.values()) { r2.root.visible = false; r2.blob.visible = false; }
    }
    this.gate.close();
    this.kick();
  }

  private gate = new PresentGate((e) => this.cb.onPresentation?.(e));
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
  /** Is a sequence (or delivery, or the scripted part of a presentation) currently playing? */
  get busy() { return this.mode === "delivery" || this.mode === "sequence" || this.mode === "replay" || !!this.pres?.playing; }

  /** Manual tier (turns auto quality off). */
  setQuality(q: SceneQuality) {
    this.autoQuality = false;
    if (q !== this.quality) { this.quality = q; this.applyQuality(); this.resize(); }
    this.cb.onQualityChange?.(q, "manual");
    this.kick();
  }

  /**
   * Self-tuning tier: steps down on sustained slow frames and back up on sustained fast ones (cooldowns and an
   * oscillation guard), within [min, max]. `start` sets the tier to begin from.
   */
  setAutoQuality(on: boolean, o: AutoQualityOptions = {}) {
    this.autoQuality = on;
    const a = this.auto;
    a.min = o.min ?? "low"; a.max = o.max ?? "high";
    if (tierIx(a.min) > tierIx(a.max)) a.max = a.min;
    a.frames = 0; a.sum = 0; a.cost = 0; a.fast = 0; a.upBlocked = false; a.lastUp = 0; a.lastChange = performance.now();
    let q = o.start ?? this.quality;
    if (tierIx(q) < tierIx(a.min)) q = a.min;
    if (tierIx(q) > tierIx(a.max)) q = a.max;
    if (q !== this.quality) { this.quality = q; this.applyQuality(); this.resize(); this.cb.onQualityChange?.(q, "auto"); }
    this.kick();
  }
  isAutoQuality(): boolean { return this.autoQuality; }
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
    const p = this.pres;
    if (p) {
      this.pres = null;
      this.gate.close(true);
      p.trophy?.dispose(); p.coin?.dispose(); p.review?.dispose();
    }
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
  private curFoot: Footwork | undefined = undefined;
  /** The last ball played (its context: the players' places for overChange, the reviewed ball's tableau). */
  private lastBall: { n: number; ctx: MatchContext } | null = null;
  /** Stadium orientation in force (change of ends). */
  private stadiumEnd: 0 | 1 = 0;
  private applyEnd(end: 0 | 1) {
    if (end !== this.stadiumEnd) { this.stadiumEnd = end; this.stadium.setEnd(end); }
    this.focus.bowlEnd = end;
  }

  private needCtx(): MatchContext {
    if (!this.ctx) throw new Error("CricketScene: setMatchContext() must be called before playing a ball");
    return this.ctx;
  }

  private swingFactor() { const w = this.opts.conditions?.weather; return w === "overcast" ? 1.8 : w === "humid" ? 1.4 : 1; }

  private startTimeline(t: Timeline, mode: Mode, at: number, rate: number) {
    this.holdRelease = false;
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
    this.holdRelease = false;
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
    this.autoTune(dt, cost);
    // Keep running while anything moves; stop when idle (saves battery).
    const active = this.mode === "present" || this.mode === "delivery" || this.mode === "sequence" || this.mode === "replay" || this.director.settling || (this.mode === "ended" && now - this.endedAt < 1400) || this.crowd.level > 0.2;
    if (this.mode === "ended" && now - this.endedAt >= 1200) this.goIdle();
    if (active) this.quietSince = 0; else if (!this.quietSince) this.quietSince = now;
    if (!this.paused && (active || now - this.quietSince < 1500)) this.raf = requestAnimationFrame(this.frame);
    else this.last = 0;
  };

  /**
   * Auto quality: sustained slow frames (avg interval > 26 ms over ~1.5 s of animation) step down; sustained fast
   * ones (≈6 s under budget) step back up. 4 s cooldown after any change; a step down within 20 s of a step up
   * blocks further step-ups (no oscillation). Only frames that animate something are measured.
   */
  private autoTune(dt: number, cost: number) {
    if (!this.autoQuality || !(this.busy || this.mode === "present")) return;
    const a = this.auto;
    a.frames++; a.sum += dt; a.cost += cost;
    if (a.frames < 90) return;
    const avg = a.sum / a.frames, c = a.cost / a.frames;
    a.frames = 0; a.sum = 0; a.cost = 0;
    const now = performance.now();
    if (now - a.lastChange < 4000) return;
    const i = tierIx(this.quality);
    let next = this.quality;
    if (avg > 26 && i > tierIx(a.min)) {
      next = TIERS[i - 1];
      if (a.lastUp && now - a.lastUp < 20000) a.upBlocked = true;
      a.fast = 0;
    } else if (!a.upBlocked && i < tierIx(a.max)) {
      // Low is capped at 30 fps: judge it on CPU cost; otherwise on the frame interval.
      const fast = this.quality === "low" ? c < 3 && avg < 40 : avg < 18 && c < 5;
      a.fast = fast ? a.fast + 1 : 0;
      if (a.fast >= 4) { next = TIERS[i + 1]; a.lastUp = now; a.fast = 0; }
    }
    if (next !== this.quality) {
      this.quality = next; a.lastChange = now;
      this.applyQuality(); this.resize();
      this.cb.onQualityChange?.(next, "auto");
    }
  }

  private advance(dt: number) {
    if (this.mode === "present" && this.pres && this.tl) {
      const p = this.pres, tl = this.tl;
      p.t += dt; this.tlTime = mapClock(p.script.clock, p.t);
      this.clock += dt / 1000;
      for (; this.ptr.cue < tl.cues.length && tl.cues[this.ptr.cue].t <= p.t; this.ptr.cue++) { const c = tl.cues[this.ptr.cue]; this.cb.onCue?.(c.cue, c.v); }
      const ov = p.script.overlays ?? [];
      for (; this.ptr.ov < ov.length && ov[this.ptr.ov].t <= p.t; this.ptr.ov++) this.emitOverlay(ov[this.ptr.ov].kind, ov[this.ptr.ov].payload);
      this.applyScreens(p);
      for (; this.ptr.crowd < tl.crowd.length && tl.crowd[this.ptr.crowd].t <= p.t; this.ptr.crowd++) {
        const c = tl.crowd[this.ptr.crowd];
        this.crowd.level = Math.max(this.crowd.level, c.level);
        this.crowd.wave = c.wave;
      }
      this.crowd.level += (0.3 - this.crowd.level) * Math.min(1, dt / 5000);
      this.crowd.waveAngle = (this.crowd.waveAngle + dt * 0.0016) % (Math.PI * 2);
      if (p.playing && p.t >= p.script.duration) this.finishPresent(false);
      return;
    }
    const tl = this.tl;
    if (!tl) return;
    let rate = this.rate;
    if (this.mode === "delivery" && tl.pending) {
      if (this.holdRelease) {
        const left = tl.release - 60 - this.tlTime;
        const want = left <= 0 ? 0 : Math.min(1, left / 260);
        this.approach += (want - this.approach) * Math.min(1, dt / 90);
        rate *= Math.min(this.approach, want);
      } else if (this.swingRec) {
        // Swung, result on its way: the ball glides into the bat line in slow motion (never past it – the outcome
        // starts from the contact frame), so the network wait reads as a contact slow-mo, not a frozen frame. The
        // rate is smoothed so the swing itself never stutters.
        const left = tl.arrive - 4 - this.tlTime;
        const want = left <= 0 ? 0 : Math.min(1, left / 140);
        this.approach += (want - this.approach) * Math.min(1, dt / 70);
        rate *= Math.min(this.approach, want);
      } else {
        // No swing yet: full speed until just before the bat line (the player's timing depends on it), then ease off
        // while the late auto-swing is due.
        const a = tl.arrive - 30;
        if (this.tlTime > a) rate *= lerp(1, 0.05, smooth((this.tlTime - a) / 90));
        if (this.tlTime > tl.arrive + 350) rate = 0;
      }
    } else this.approach = 1;
    if (this.mode === "ended" || this.mode === "idle") rate = 1;
    const prev = this.tlTime;
    this.tlTime += dt * rate;
    this.clock += dt / 1000;
    // Keep the swing-timing anchors on the ball the player can SEE: frames are capped at 100 ms, so a slow frame
    // leaves the timeline behind the wall clock. Re-project while the ball still runs at normal speed (until just
    // before the bat line, where the "awaiting result" slow motion starts); after that the anchor holds.
    if (this.mode === "delivery" && tl.pending && rate >= 1 && this.tlTime < tl.arrive - 30) {
      const nowMs = performance.now();
      this.liveClock = { releaseAt: nowMs + (tl.release - this.tlTime), arriveAt: nowMs + (tl.arrive - this.tlTime) };
    }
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
    if (!r || r.kind !== tr.kind || r.humanV !== this.assets.humanV) {
      if (r) { this.scene.remove(r.root, r.blob); r.dispose(); this.rigNumbers.delete(tr.id); }
      r = new Rig(this.assets, tr.kind, tr.side, this.blobMat);
      r.setDetail(this.quality);
      this.rigs.set(tr.id, r);
      this.scene.add(r.root, r.blob);
    }
    return r;
  }

  private draw(dt: number) {
    const tl = this.tl;
    const t = this.tlTime;
    // Change of ends: the stadium dressing follows the ball / moment on screen.
    const pr = this.mode === "present" ? this.pres : null;
    const sw = pr?.script.endSwitch;
    this.applyEnd(pr ? (sw && pr.t >= sw.at ? sw.to : pr.script.timeline.bowlEnd ?? 0) : tl?.bowlEnd ?? this.ctx?.end ?? 0);
    const hidden = !!pr?.script.hideRigs?.some(([a, b]) => pr.t >= a && pr.t < b);
    if (tl) this.drawTimeline(tl, t, dt, hidden);
    if (this.mode === "present" && this.pres) {
      const p = this.pres;
      if (p.trophy) {
        const cap = this.rigs.get(p.script.trophy!.captain);
        let hands: THREE.Vector3 | null = null;
        if (cap && cap.root.visible) { cap.root.updateMatrixWorld(true); hands = cap.handWorld(this.v2, true); }
        p.trophy.update(p.t, hands);
      }
      p.coin?.update(p.t);
      // Camera: the script's shots (the live broadcast frame where a shot asks for it), framed for the safe band.
      const fov = this.director.broadcastFrame(this.focus.off, this.director.safeAspect, 0, this.camEye, this.camLook);
      const bc = this.bcPose;
      bc.eye[0] = this.camEye.x; bc.eye[1] = this.camEye.y; bc.eye[2] = this.camEye.z;
      bc.look[0] = this.camLook.x; bc.look[1] = this.camLook.y; bc.look[2] = this.camLook.z;
      bc.fov = fov;
      p.shot = sampleCam(p.script, p.t, bc, this.camPose);
      const cp = this.camPose;
      this.director.placeDirect(this.camEye.set(cp.eye[0], cp.eye[1], cp.eye[2]), this.camLook.set(cp.look[0], cp.look[1], cp.look[2]), cp.fov, 1);
      if (p.review) {
        const c = this.canvas;
        p.review.update(p.t, this.director.camera, Math.max(1, c.clientWidth || c.width), Math.max(1, c.clientHeight || c.height), this.director.getSafeArea());
      }
    } else {
      // Broadcast lens push-in on the striker from just before release (live, replays); none with reduced motion.
      const live = tl && (this.mode === "delivery" || this.mode === "sequence" || this.mode === "replay");
      this.director.push = live && !this.reducedMotion ? smooth((t - (tl.release - 250)) / 800) : 0;
      this.director.update(dt, this.focus);
    }
    this.stadium.update(this.clock, this.crowd, this.quality !== "low" && !this.reducedMotion);
    this.renderer.render(this.scene, this.director.camera);
  }

  /** Rigs, ball, trail and stumps of a timeline at time t. */
  private drawTimeline(tl: Timeline, t: number, dt: number, hideAll = false) {
    const seen = new Set<string>();
    for (const tr of tl.tracks) {
      const rig = this.rigFor(tr);
      seen.add(tr.id);
      evalTrack(tr, t, this.pose, this.root);
      rig.root.visible = !hideAll && !this.root.hidden && !(tr.id === "incoming" && tl.newBatter !== null && t < tl.newBatter);
      rig.blob.visible = rig.root.visible;
      if (!rig.root.visible) continue;
      rig.setPlayer(tr.player);
      rig.apply(this.pose, this.root.x, this.root.y, this.root.yaw, tr.mirror);
      // Presentation extras: height variety, standing on the stage, shirt numbers.
      if (tr.scale && tr.scale !== 1) rig.root.scale.multiplyScalar(tr.scale);
      if (tr.z) { rig.root.position.z += tr.z; rig.blob.position.z += tr.z; }
      const num = tr.number ?? null;
      if ((this.rigNumbers.get(tr.id) ?? null) !== num) { rig.setNumber(num, this.numberMat); this.rigNumbers.set(tr.id, num); }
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
    if (hideAll) this.bs.visible = false;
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
    if (q !== "low") this.assets.ensureHumans();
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
