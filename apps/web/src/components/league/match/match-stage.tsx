"use client";
/**
 * The match "stage": the 3D broadcast scene (three.js, lazily loaded) or – when WebGL is unavailable or its
 * context is lost for good – the classic 2D pitch scene. One promise-based API for the match centre, so the
 * delivery state machine drives either renderer the same way:
 *
 *   face(delivery)  → run-up + flight; resolves on the release frame with the swing-timing reference
 *   swing(shot,dir) → visual swing only
 *   resolve(event)  → plays the decided outcome of the ball in flight (never bowls it again)
 *   play(event)     → a whole ball from the run-up (user-bowled balls, AI balls)
 *   skip / stop / replay / camera / pause / trophy
 *
 * The renderers never decide anything: every event was decided by the engine / server first.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type { BallEvent, Delivery, Direction, Review, Shot } from "@/league/engine";
import { cn } from "@/lib/format";
import type { MatchQuality } from "@/lib/preferences";
import { H, PitchScene, W } from "./pitch-scene";
import type {
  AutoQualityOptions, CameraChoice, CameraMode, CricketScene, InningsBreakPresentation, MatchContext, MatchWinPresentation, OverlayKind, OverlayPayload, PresentationEvent,
  OverChangePresentation, PresentResult, ReviewPresentationOptions, SafeArea, SceneCallbacks, SceneConditions, SceneCue, SceneStats, SceneTeams, TossPresentation, TrophyPresentationOptions, WalkoutPresentation,
} from "./scene3d";
import { isWebGLAvailable, loadCricketScene, qualityFromDocument } from "./scene3d";

export type StageMode = "loading" | "3d" | "2d";
export interface StageTiming { releaseAt: number; arriveAt: number }
/** `provisional` (v5): the decision is still open to a DRS review – the scene stops after the on-field decision. */
export interface PlayOpts { next?: MatchContext; hatTrick?: boolean; lastWicket?: boolean; ai?: boolean; provisional?: boolean }
type Colors2D = { bat: string; batTrim: string; bowl: string; bowlTrim: string; crowdA: string; crowdB: string };

export interface StageHandle {
  mode(): StageMode;
  /** Players / kits / field for the next ball (3D) and the 2D camera end + colours. */
  setContext(ctx: MatchContext | null, view2d: { view: "bat" | "bowl"; hand: "L" | "R"; colors: Colors2D }): void;
  face(d: Delivery): Promise<StageTiming>;
  /**
   * The user's bowling (3D): start the bowler's run-up now, while the server decides the ball; `play` of that ball
   * then continues it. No-op in 2D (the 2D stage plays the whole ball on `play`).
   */
  previewBowl(d: Delivery): void;
  /** Live release / arrival times of the ball being faced as drawn (3D; null in 2D or when no ball is live). */
  clock(): StageTiming | null;
  swing(shot: Shot, dir: Direction): void;
  resolve(e: BallEvent, o?: PlayOpts): Promise<void>;
  play(e: BallEvent, o?: PlayOpts): Promise<void>;
  skip(): void;
  stop(): void;
  /** Is an outcome / replay sequence playing (input then means "skip")? */
  busy(): boolean;
  canReplay(): boolean;
  replay(speed: number, camera?: CameraMode): Promise<void>;
  setCamera(c: CameraChoice): void;
  pause(): void;
  resume(): void;
  presentTrophy(o: TrophyPresentationOptions): boolean;
  endTrophy(): void;
  stats(): SceneStats | null;
  /** HUD insets in CSS px (score bug at the bottom, toolbar at the top): the scene frames the action between them. */
  setSafeArea(insets: { top: number; bottom: number }): void;
  /**
   * Broadcast presentations (toss, walk-out, innings break, winning moment). Purely visual: they never decide or
   * start a ball. Resolve when finished or skipped; resolve at once when the renderer has no such presentation.
   */
  present(p: Presentation): Promise<void>;
  /**
   * `skip`: a playing presentation jumps to its end state (the scene then holds it). `exit`: leave any presentation
   * (or its hold) back to the normal tableau.
   */
  endPresentation(how: "skip" | "exit"): void;
  /** Is a presentation running? */
  presenting(): boolean;
  /** Replay progress 0..1 (null when no replay is playing). */
  replayProgress(): number | null;
  /** Engine v5 broadcast moments (scene API: overChange / thirdUmpire / drsReview) – does the renderer have it? */
  hasMoment(kind: Moment["kind"]): boolean;
  /**
   * Plays one v5 moment (purely visual). Resolves when it ends, is skipped (skip() / endPresentation) or after a
   * safety timeout; resolves at once when the renderer has no such moment (the match centre then shows its HUD card).
   */
  moment(m: Moment): Promise<void>;
}

/** v5 moments (scene3d/types.ts – end of over / change of ends, third umpire, DRS ball tracking). */
export type Moment =
  | { kind: "overChange"; o: OverChangePresentation }
  | { kind: "thirdUmpire"; review: Extract<Review, { kind: "third_umpire" }>; event: BallEvent; o?: ReviewPresentationOptions }
  | { kind: "drsReview"; review: Extract<Review, { kind: "drs" }>; event: BallEvent; o?: ReviewPresentationOptions };
const MOMENT_MAX_MS = 20000;

/** One broadcast moment (scene API v2 – see SCENE_API_V2 / scene3d/types.ts). */
export type Presentation =
  | { kind: "preMatch"; o: Parameters<NonNullable<SceneV2["showPreMatch"]>>[0] }
  | { kind: "toss"; o: TossPresentation }
  | { kind: "walkout"; o: WalkoutPresentation }
  | { kind: "inningsBreak"; o: InningsBreakPresentation }
  | { kind: "matchWin"; o: MatchWinPresentation };

interface Props {
  quality: MatchQuality;
  reducedMotion: boolean;
  reducedEffects: boolean;
  teams: SceneTeams;
  conditions: Partial<SceneConditions>;
  leagueName: string;
  leagueShort: string;
  camera: CameraChoice;
  onCue?: (c: SceneCue, v: number) => void;
  onOverlay?: (k: OverlayKind, p: OverlayPayload) => void;
  onMode?: (m: StageMode, reason?: string) => void;
  /** Presentation lifecycle (hide the score bug while `hudHidden`). */
  onPresentation?: (e: PresentationEvent) => void;
  onTap?: () => void;
  label: string;
  className?: string;
  children?: ReactNode;
}

const sceneQuality = (q: MatchQuality) => (q === "auto" ? undefined : q);

/** HUD insets (CSS px) → the scene's safe band (fractions of the canvas height). */
function applySafe(s: CricketScene | null, px: { top: number; bottom: number } | null, h: number) {
  const x = v2(s);
  if (!s || !x?.setSafeArea || !px || !h) return;
  x.setSafeArea({ top: Math.min(0.45, px.top / h), bottom: Math.min(0.45, px.bottom / h) });
}

/** Scene API v2 (additive). Feature-detected at runtime so the stage keeps working with an older scene build. */
type P = Promise<PresentResult>;
interface SceneV2 {
  setSafeArea?(a: SafeArea): void;
  setAutoQuality?(on: boolean, o?: AutoQualityOptions): void;
  setConditions?(c: Partial<SceneConditions>): void;
  showPreMatch?(o?: { context?: Partial<MatchContext>; teams?: Partial<SceneTeams>; conditions?: Partial<SceneConditions> }): P;
  presentToss?(o: TossPresentation): P;
  presentWalkout?(o: WalkoutPresentation): P;
  presentInningsBreak?(o: InningsBreakPresentation): P;
  presentMatchWin?(o: MatchWinPresentation): P;
  endPresentation?(): void;
  presentation?(): { kind: string; hudHidden: boolean; playing: boolean } | null;
  overChange?(o: OverChangePresentation): P | void;
  thirdUmpire?(review: Extract<Review, { kind: "third_umpire" }>, event: BallEvent, o?: ReviewPresentationOptions): P | void;
  drsReview?(review: Extract<Review, { kind: "drs" }>, event: BallEvent, o?: ReviewPresentationOptions): P | void;
}
const v2 = (s: CricketScene | null): SceneV2 | null => s as unknown as SceneV2 | null;

export const MatchStage = forwardRef<StageHandle, Props>(function MatchStage(props, ref) {
  const { quality, reducedMotion, reducedEffects, camera, onTap, label, className, children } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas2d = useRef<HTMLCanvasElement>(null);
  const s3 = useRef<CricketScene | null>(null);
  const s2 = useRef<PitchScene | null>(null);
  const [mode, setMode] = useState<StageMode>("loading");
  const modeRef = useRef<StageMode>("loading");
  /** The scene was created in auto mode and no manual quality was picked since (it is still self-tuning). */
  const autoAtStart = useRef(props.quality === "auto");
  const cb = useRef(props);
  useEffect(() => { cb.current = props; });
  const ctxRef = useRef<{ ctx: MatchContext | null; v2: Parameters<StageHandle["setContext"]>[1] | null }>({ ctx: null, v2: null });
  // Pending promises of the current ball, so a renderer switch / skip never leaves the match centre waiting forever.
  const pendingFace = useRef<((t: StageTiming) => void) | null>(null);
  const pendingDone = useRef<(() => void) | null>(null);
  const timer2d = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy2d = useRef(false);
  const safeRef = useRef<{ top: number; bottom: number } | null>(null);
  /** Resolver of the running presentation (so skip / unmount never leaves the caller waiting). */
  const presentDone = useRef<(() => void) | null>(null);
  const replayOn = useRef(false);

  const switchTo = useCallback((m: StageMode, reason?: string) => {
    modeRef.current = m;
    setMode(m);
    cb.current.onMode?.(m, reason);
  }, []);

  const settle = useCallback(() => {
    const now = performance.now();
    pendingFace.current?.({ releaseAt: now, arriveAt: now + 700 });
    pendingFace.current = null;
    pendingDone.current?.();
    pendingDone.current = null;
    presentDone.current?.();
    presentDone.current = null;
    if (timer2d.current) clearTimeout(timer2d.current);
    timer2d.current = null;
    busy2d.current = false;
  }, []);

  // 3D scene lifecycle (lazy chunk). Falls back to 2D when WebGL is missing or the context is lost for good.
  useEffect(() => {
    if (!wrap.current) return;
    // Coming from the (long) XI picker the page may be scrolled past the stage: bring the stage into view once.
    const r = wrap.current.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight * 0.6) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 80) });
    if (!isWebGLAvailable()) { queueMicrotask(() => switchTo("2d", "webgl-unavailable")); return; }
    let alive = true;
    let lostTimer: ReturnType<typeof setTimeout> | null = null;
    const c = document.createElement("canvas");
    c.className = "absolute inset-0 block h-full w-full touch-manipulation select-none";
    c.setAttribute("aria-hidden", "true");
    wrap.current.prepend(c);
    loadCricketScene().then((Scene) => {
      if (!alive) return;
      const p = cb.current;
      try {
        const s = new Scene(c, {
          quality: sceneQuality(p.quality), reducedMotion: p.reducedMotion, reducedEffects: p.reducedEffects, teams: p.teams, conditions: p.conditions,
          leagueName: p.leagueName, leagueShort: p.leagueShort,
          onCue: (k, v) => cb.current.onCue?.(k, v),
          onOverlay: (k, pl) => cb.current.onOverlay?.(k, pl),
          onContextLost: () => {
            // Give the browser a moment to restore the context; otherwise continue in 2D.
            lostTimer = setTimeout(() => {
              if (!alive) return;
              s3.current?.destroy(); s3.current = null; c.remove();
              settle();
              switchTo("2d", "context-lost");
            }, 2500);
          },
          onContextRestored: () => { if (lostTimer) clearTimeout(lostTimer); lostTimer = null; },
        });
        s3.current = s;
        if (ctxRef.current.ctx) s.setMatchContext(ctxRef.current.ctx);
        s.setCamera(p.camera);
        s.setCallbacks({ onPresentation: (e: PresentationEvent) => cb.current.onPresentation?.(e) } as SceneCallbacks);
        applySafe(s, safeRef.current, wrap.current?.clientHeight ?? 0);
        if (process.env.NODE_ENV !== "production") (window as unknown as { __pnScene?: CricketScene }).__pnScene = s;
        switchTo("3d");
      } catch {
        c.remove();
        switchTo("2d", "webgl-failed");
      }
    }).catch(() => { if (alive) { c.remove(); switchTo("2d", "load-failed"); } });
    return () => {
      alive = false;
      if (lostTimer) clearTimeout(lostTimer);
      s3.current?.destroy();
      s3.current = null;
      c.remove();
    };
    // Created once; quality / motion / camera are applied live below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2D fallback lifecycle.
  useEffect(() => {
    if (mode !== "2d" || !canvas2d.current) return;
    const s = new PitchScene(canvas2d.current, { reducedMotion, reducedEffects });
    s2.current = s;
    const v = ctxRef.current.v2;
    if (v) s.setup(v.view, v.hand, v.colors);
    const onResize = () => s.resize();
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("resize", onResize); s.destroy(); s2.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fx updates go through setFx below
  }, [mode]);

  useEffect(() => { s2.current?.setFx({ reducedMotion, reducedEffects }); s3.current?.setReducedMotion(reducedMotion); }, [reducedMotion, reducedEffects]);
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    // "auto": the scene starts on the device tier and keeps self-tuning (setQuality would switch tuning off).
    if (quality === "auto") {
      const x = v2(s);
      if (x?.setAutoQuality) x.setAutoQuality(true, { start: qualityFromDocument() });
      else if (!autoAtStart.current) s.setQuality(qualityFromDocument());
    } else {
      autoAtStart.current = false;
      s.setQuality(quality);
    }
  }, [quality, mode]);
  useEffect(() => { s3.current?.setCamera(camera); }, [camera, mode]);
  // Conditions known / changed after the scene was built (e.g. drawn at the toss): re-grade the stadium once.
  const condKey = `${props.conditions.pitch}|${props.conditions.weather}|${props.conditions.night}`;
  const condApplied = useRef<string | null>(null);
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    if (condApplied.current === null) { condApplied.current = condKey; return; } // built with these
    if (condApplied.current === condKey) return;
    condApplied.current = condKey;
    v2(s)?.setConditions?.(cb.current.conditions);
  }, [condKey, mode]);
  useEffect(() => () => settle(), [settle]);

  const wait2d = useCallback((end: number) => new Promise<void>((res) => {
    busy2d.current = true;
    pendingDone.current = res;
    timer2d.current = setTimeout(() => { busy2d.current = false; pendingDone.current = null; res(); }, Math.max(0, end - performance.now()) + 250);
  }), []);

  useImperativeHandle(ref, (): StageHandle => ({
    mode: () => modeRef.current,
    setContext(ctx, v2) {
      ctxRef.current = { ctx: ctx ?? ctxRef.current.ctx, v2 };
      if (ctx) s3.current?.setMatchContext(ctx);
      s2.current?.setup(v2.view, v2.hand, v2.colors);
    },
    face(d) {
      const s = s3.current;
      if (s && ctxRef.current.ctx) {
        return new Promise<StageTiming>((res) => {
          pendingFace.current = res;
          void s.playDelivery(d).then((t) => { if (pendingFace.current === res) { pendingFace.current = null; res(t); } });
        });
      }
      const p = s2.current;
      if (!p) return Promise.reject(new Error("stage not ready"));
      p.reset();
      return Promise.resolve(p.bowl(d));
    },
    clock: () => (s3.current && ctxRef.current.ctx ? s3.current.deliveryClock() : null),
    previewBowl(d) { if (s3.current && ctxRef.current.ctx) s3.current.previewRunup(d); },
    swing(shot, dir) { s3.current?.swing(shot, dir); s2.current?.swing(shot, dir); },
    resolve(e, o = {}) {
      const s = s3.current;
      if (s && ctxRef.current.ctx) {
        return new Promise<void>((res) => { pendingDone.current = res; void s.resolve(e, o).then(() => { if (pendingDone.current === res) pendingDone.current = null; res(); }); });
      }
      const p = s2.current;
      if (!p) return Promise.resolve();
      return wait2d(p.resolve(e, { autoSwing: false }));
    },
    play(e, o = {}) {
      const s = s3.current;
      if (s && ctxRef.current.ctx) {
        return new Promise<void>((res) => { pendingDone.current = res; void s.playEventStandalone(e, o).then(() => { if (pendingDone.current === res) pendingDone.current = null; res(); }); });
      }
      const p = s2.current;
      if (!p) return Promise.resolve();
      p.reset();
      return wait2d(p.resolve(e, { autoSwing: true }));
    },
    skip() {
      if (s3.current) { s3.current.skip(); return; }
      if (busy2d.current) { const d = pendingDone.current; settle(); d?.(); }
    },
    stop() {
      s3.current?.stop();
      s2.current?.reset();
      const f = pendingFace.current; pendingFace.current = null; void f;
      if (timer2d.current) clearTimeout(timer2d.current);
      timer2d.current = null; busy2d.current = false;
    },
    busy: () => (s3.current ? s3.current.busy : busy2d.current),
    canReplay: () => !!s3.current?.lastSequence(),
    replay(speed, cam) {
      const s = s3.current;
      if (!s) return Promise.resolve();
      replayOn.current = true;
      return s.replay(s.lastSequence(), { speed, camera: cam }).finally(() => { replayOn.current = false; });
    },
    setCamera(c) { s3.current?.setCamera(c); },
    pause() { s3.current?.pause(); },
    resume() { s3.current?.resume(); },
    presentTrophy(o) { const s = s3.current; if (!s) return false; void s.presentTrophy(o); return true; },
    endTrophy() { s3.current?.endTrophy(); },
    stats: () => s3.current?.getStats() ?? null,
    setSafeArea(i) {
      safeRef.current = i;
      applySafe(s3.current, i, wrap.current?.clientHeight ?? 0);
    },
    present(p) {
      const x = v2(s3.current);
      const run = (): P | undefined => {
        if (!x) return undefined;
        switch (p.kind) {
          case "preMatch": return x.showPreMatch?.(p.o);
          case "toss": return x.presentToss?.(p.o);
          case "walkout": return x.presentWalkout?.(p.o);
          case "inningsBreak": return x.presentInningsBreak?.(p.o);
          case "matchWin": return x.presentMatchWin?.(p.o);
        }
      };
      presentDone.current?.();
      let r: P | undefined;
      try { r = run(); } catch { r = undefined; }
      if (!r) return Promise.resolve();
      return new Promise<void>((res) => {
        const done = () => { if (presentDone.current === done) presentDone.current = null; res(); };
        presentDone.current = done;
        r.then(done, done);
      });
    },
    endPresentation(how) {
      const s = s3.current;
      const d = presentDone.current;
      presentDone.current = null;
      if (s) {
        if (how === "skip" && v2(s)?.presentation?.()?.playing) s.skip();
        else if (v2(s)?.endPresentation) v2(s)!.endPresentation!();
        else if (how === "skip") s.skip();
      }
      d?.();
    },
    presenting: () => !!presentDone.current,
    replayProgress() {
      const s = s3.current;
      if (!s || !replayOn.current) return null;
      const t = s.timelineInfo();
      return t && t.end > 0 ? Math.max(0, Math.min(1, t.time / t.end)) : null;
    },
    hasMoment(kind) {
      const x = v2(s3.current);
      return !!x && typeof x[kind] === "function";
    },
    moment(m) {
      const x = v2(s3.current);
      if (!x || typeof x[m.kind] !== "function") return Promise.resolve();
      let r: P | void | undefined;
      try {
        r = m.kind === "overChange" ? x.overChange!(m.o) : m.kind === "thirdUmpire" ? x.thirdUmpire!(m.review, m.event, m.o) : x.drsReview!(m.review, m.event, m.o);
      } catch { r = undefined; }
      if (!r || typeof (r as Promise<unknown>).then !== "function") return Promise.resolve();
      presentDone.current?.();
      return new Promise<void>((res) => {
        const t = setTimeout(() => done(), MOMENT_MAX_MS);
        const done = () => { clearTimeout(t); if (presentDone.current === done) presentDone.current = null; res(); };
        presentDone.current = done;
        (r as P).then(done, done);
      });
    },
  }), [settle, wait2d]);

  return (
    <div
      ref={wrap}
      className={cn("relative w-full overflow-hidden bg-[#0b0b0b]", className)}
      onPointerDown={(e) => { if (onTap && (e.target as HTMLElement).tagName === "CANVAS") { e.preventDefault(); onTap(); } }}
      data-stage={mode}
    >
      <span className="sr-only">{label}</span>
      {mode === "2d" && (
        <canvas ref={canvas2d} width={W} height={H} className="absolute inset-0 m-auto block h-full max-h-full w-auto max-w-full touch-manipulation select-none" aria-hidden="true" />
      )}
      {mode === "loading" && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
          <span className="flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-info border-t-transparent" /> Loading the stadium…</span>
        </div>
      )}
      {children}
    </div>
  );
});
