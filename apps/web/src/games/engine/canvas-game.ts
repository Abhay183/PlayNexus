import type { GameContext, GameInstance, GameModule, GameQuality, GameResult } from "../types";

/**
 * Helper for canvas games with a fixed virtual resolution.
 * Handles DPR scaling, letterboxing, the RAF loop (clamped dt), pause/resume,
 * keyboard + pointer input mapped to virtual coordinates, and cleanup.
 */
export interface Pointer { x: number; y: number; down: boolean }

export interface CanvasApi {
  readonly ctx: GameContext;
  readonly width: number;
  readonly height: number;
  /** Keys currently held, using KeyboardEvent.key values (e.g. "ArrowLeft", " ", "a"). */
  readonly keys: Set<string>;
  readonly pointer: Pointer;
  /** Seconds since the run started (paused time excluded). */
  readonly time: number;
  setScore(score: number): void;
  /** End the run. Further updates stop; the launcher shows the game-over screen. */
  end(result: GameResult): void;
  /** True if any of the keys are held. */
  held(...keys: string[]): boolean;
}

export interface CanvasGameSpec<S> {
  width: number;
  height: number;
  background?: string;
  init(api: CanvasApi): S;
  update(state: S, dt: number, api: CanvasApi): void;
  render(state: S, g: CanvasRenderingContext2D, api: CanvasApi): void;
  onKeyDown?(state: S, key: string, api: CanvasApi): void;
  onKeyUp?(state: S, key: string, api: CanvasApi): void;
  onPointerDown?(state: S, p: Pointer, api: CanvasApi): void;
  onPointerMove?(state: S, p: Pointer, api: CanvasApi): void;
  onPointerUp?(state: S, p: Pointer, api: CanvasApi): void;
}

/** Maximum backing-store pixel ratio per quality mode (fewer pixels = cheaper fills and blits). */
export const DPR_CAP: Record<GameQuality, number> = { high: 2, balanced: 1.5, performance: 1 };
export const pixelRatioFor = (quality: GameQuality | undefined, deviceRatio: number) => Math.min(deviceRatio || 1, DPR_CAP[quality ?? "high"]);

/**
 * The launcher can turn the whole game view 90° clockwise (a landscape game on a phone held upright – see
 * GameLauncher `turned`). Screen rectangles of turned elements are rotated, so sizes come from layout boxes and
 * pointer positions are turned back here.
 */
export function isTurned(el: Element): boolean {
  return !!el.closest("[data-stage-rotated]");
}

/** Client (screen) point → CSS px in `el`'s own, unturned box. */
export function clientToLocal(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  if (!isTurned(el)) return { x: clientX - r.left, y: clientY - r.top };
  // Turned 90° clockwise: the element's x axis runs down the screen, its y axis right-to-left.
  return { x: clientY - r.top, y: r.right - clientX };
}

const GAME_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Spacebar"]);

export function canvasGame<S>(spec: CanvasGameSpec<S>): GameModule {
  return {
    create(ctx: GameContext): GameInstance {
      const canvas = document.createElement("canvas");
      canvas.style.display = "block";
      canvas.style.touchAction = "none";
      canvas.style.margin = "0 auto";
      canvas.setAttribute("aria-label", "Game canvas");
      canvas.tabIndex = 0;
      canvas.dataset.quality = ctx.quality ?? "high";
      ctx.container.appendChild(canvas);
      const g = canvas.getContext("2d")!;

      const keys = new Set<string>();
      const pointer: Pointer = { x: 0, y: 0, down: false };
      let running = false;
      let ended = false;
      let raf = 0;
      let last = 0;
      let time = 0;
      let scale = 1;

      const api: CanvasApi = {
        ctx,
        width: spec.width,
        height: spec.height,
        keys,
        pointer,
        get time() { return time; },
        setScore: (s) => ctx.reportScore(Math.floor(s)),
        end: (result) => {
          if (ended) return;
          ended = true;
          running = false;
          ctx.gameOver({ ...result, score: Math.max(0, Math.floor(result.score)) });
        },
        held: (...k) => k.some((key) => keys.has(key)),
      };

      let state: S = spec.init(api);

      const fit = () => {
        // Layout size (not the screen rectangle, which is rotated when the launcher turns the view).
        const rect = { width: ctx.container.clientWidth, height: ctx.container.clientHeight };
        if (!rect.width || !rect.height) return;
        scale = Math.min(rect.width / spec.width, rect.height / spec.height);
        const cssW = Math.floor(spec.width * scale);
        const cssH = Math.floor(spec.height * scale);
        const dpr = pixelRatioFor(ctx.quality, window.devicePixelRatio);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        // Portrait touch screens: the on-screen pad overlays the bottom of the stage – centre the board in the space
        // above it (when it fits there) instead of in the whole stage, so there's no dead band at the top.
        let room = rect.height;
        const pad = rect.height > rect.width ? ctx.container.closest("[data-game-stage]")?.querySelector<HTMLElement>("[data-touch-controls]") : null;
        if (pad) {
          const padTop = pad.offsetTop - ctx.container.offsetTop;
          if (padTop > 0 && padTop - 8 >= cssH) room = padTop - 8;
        }
        canvas.style.marginTop = `${Math.max(0, Math.floor((room - cssH) / 2))}px`;
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
        g.setTransform(canvas.width / spec.width, 0, 0, canvas.height / spec.height, 0, 0);
        draw();
      };

      const draw = () => {
        g.save();
        g.fillStyle = spec.background ?? "#090B14";
        g.fillRect(0, 0, spec.width, spec.height);
        spec.render(state, g, api);
        g.restore();
      };

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - last) / 1000 || 0);
        last = now;
        if (running && !ended) {
          time += dt;
          spec.update(state, dt, api);
        }
        draw();
      };

      const toVirtual = (e: PointerEvent) => {
        const l = clientToLocal(canvas, e.clientX, e.clientY);
        pointer.x = (l.x / Math.max(1, canvas.offsetWidth)) * spec.width;
        pointer.y = (l.y / Math.max(1, canvas.offsetHeight)) * spec.height;
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        if (GAME_KEYS.has(e.key)) e.preventDefault();
        if (!running || ended) return;
        if (!keys.has(e.key)) {
          keys.add(e.key);
          spec.onKeyDown?.(state, e.key, api);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        keys.delete(e.key);
        if (running && !ended) spec.onKeyUp?.(state, e.key, api);
      };
      const onDown = (e: PointerEvent) => {
        toVirtual(e);
        pointer.down = true;
        canvas.setPointerCapture?.(e.pointerId);
        if (running && !ended) spec.onPointerDown?.(state, pointer, api);
      };
      const onMove = (e: PointerEvent) => {
        toVirtual(e);
        if (running && !ended) spec.onPointerMove?.(state, pointer, api);
      };
      const onUp = (e: PointerEvent) => {
        toVirtual(e);
        pointer.down = false;
        if (running && !ended) spec.onPointerUp?.(state, pointer, api);
      };
      const onBlur = () => keys.clear();

      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      const ro = new ResizeObserver(fit);
      ro.observe(ctx.container);
      // Re-centre when the touch pad mounts / unmounts (it doesn't change the container's size).
      const stageEl = ctx.container.closest("[data-game-stage]");
      const mo = stageEl ? new MutationObserver(fit) : null;
      if (stageEl) mo!.observe(stageEl, { childList: true });
      // Re-render the backing store when the pixel ratio changes at the same CSS size (browser zoom,
      // moving the window to another screen) so the canvas stays crisp.
      let dprQuery: MediaQueryList | null = null;
      const watchDpr = () => {
        dprQuery?.removeEventListener("change", onDpr);
        dprQuery = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) ?? null;
        dprQuery?.addEventListener("change", onDpr);
      };
      const onDpr = () => { fit(); watchDpr(); };
      watchDpr();
      fit();
      raf = requestAnimationFrame((t) => { last = t; frame(t); });

      const reset = () => {
        keys.clear();
        ended = false;
        time = 0;
        state = spec.init(api);
        ctx.reportScore(0);
      };

      return {
        start() { running = true; canvas.focus({ preventScroll: true }); },
        pause() { running = false; keys.clear(); },
        resume() { if (!ended) { running = true; canvas.focus({ preventScroll: true }); } },
        restart() { reset(); running = true; canvas.focus({ preventScroll: true }); },
        destroy() {
          cancelAnimationFrame(raf);
          ro.disconnect();
          mo?.disconnect();
          dprQuery?.removeEventListener("change", onDpr);
          window.removeEventListener("keydown", onKeyDown);
          window.removeEventListener("keyup", onKeyUp);
          window.removeEventListener("blur", onBlur);
          canvas.remove();
        },
      };
    },
  };
}

/* ---------- small shared helpers for games ---------- */

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1));
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

export function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Brand palette for procedural art. */
export const PALETTE = {
  bg: "#090B14",
  bg2: "#101525",
  card: "#171D2E",
  violet: "#805CFF",
  cyan: "#00D4FF",
  green: "#22C98A",
  text: "#F7F8FC",
  muted: "#969EB3",
  red: "#FF4D6D",
  amber: "#FFB547",
} as const;

export const difficultyFactor = (d: GameContext["difficulty"]) => (d === "EASY" ? 0.75 : d === "HARD" ? 1.35 : 1);
