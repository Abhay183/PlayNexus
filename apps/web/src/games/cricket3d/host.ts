/**
 * 3D presentation host for the canvas cricket games (no three.js in this module).
 *
 * `with3d(base, load)` wraps a canvasGame() module without touching its rules:
 *  - on create() it starts downloading the game's three.js view (code-split) and layers a WebGL canvas
 *    under the game's own 2D canvas (which then only draws the broadcast HUD, see the game's render()),
 *  - start() waits (bounded) for the 3D view so the first ball is never shown in the wrong renderer,
 *  - WebGL unavailable, a failed download or a lost context → the game keeps (or switches back to) its
 *    original 2D renderer for the rest of the run.
 * Game logic, input windows, scoring and the launcher contract are untouched: the base module's update()
 * keeps running on its own fixed clock; the view only reads the state every frame.
 */
import type { GameContext, GameInstance, GameModule } from "../types";
import { isWebGLAvailable, qualityFromDocument } from "../../components/league/match/scene3d/webgl";

export type GfxMode = "loading" | "3d" | "2d";
export type SceneQualityTier = "high" | "medium" | "low";

export interface View3D<F> {
  /** Called every animation frame with the game's frame snapshot and the game clock (s, paused time excluded). */
  frame(f: F, timeS: number): void;
  /** Wicket Hunter style input: ground point under a client position (world metres) or null. */
  groundAt?(clientX: number, clientY: number): { x: number; y: number } | null;
  stats?(): unknown;
  dispose(): void;
}

export interface ViewOptions {
  quality: SceneQualityTier;
  reducedMotion: boolean;
  onContextLost: () => void;
}

export type ViewFactory<F> = (host: HTMLElement, opts: ViewOptions) => View3D<F>;
export type ViewLoader<F> = () => Promise<ViewFactory<F>>;

/** Site preference → scene tier ("performance" → low, "balanced" → medium). */
export function tierFor(q: GameContext["quality"]): SceneQualityTier {
  if (!q) return qualityFromDocument();
  return q === "performance" ? "low" : q === "balanced" ? "medium" : "high";
}

const LOAD_TIMEOUT_MS = 9000;

/** A tappable HUD control in stage CSS pixels (hit-tested by the game's own pointer handlers). */
export interface HudButton { id: string; x: number; y: number; w: number; h: number }
export type HudDraw = (g: CanvasRenderingContext2D, w: number, h: number) => HudButton[] | void;

/**
 * In 3D mode the game's own canvas becomes a transparent input surface over the whole stage (so taps and
 * pitch drags work anywhere on the 3D view, not only inside the letterboxed box); the HUD is drawn on a
 * separate full-stage canvas laid out in CSS pixels. Keyed on data-gfx, so the 2D fallback is untouched.
 */
const STYLE_ID = "pn-cricket3d-style";
function injectStyle() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = 'canvas[data-gfx="3d"]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;margin:0!important;opacity:0;z-index:2!important;touch-action:none}';
  document.head.appendChild(el);
}

export class Gfx3d<F> {
  mode: GfxMode;
  view: View3D<F> | null = null;
  /** Why the 2D renderer is in use (diagnostics: "no-webgl" | "load-failed" | "timeout" | "context-lost" | "error"). */
  reason = "";
  private waiters: (() => void)[] = [];
  private destroyed = false;
  private c2d: HTMLCanvasElement | null = null;
  private hudCanvas: HTMLCanvasElement | null = null;
  private hudG: CanvasRenderingContext2D | null = null;
  private buttons: HudButton[] = [];
  /** Presentation-only HUD state (help chip dismissed, field map open…); never read by game rules. */
  readonly ui: Record<string, boolean | number> = {};

  constructor(private ctx: GameContext, load: ViewLoader<F>) {
    const forced2d = typeof window !== "undefined" && /(?:\?|&)gfx=2d\b/.test(window.location.search);
    if (forced2d || !isWebGLAvailable()) { this.mode = "2d"; this.reason = forced2d ? "forced" : "no-webgl"; return; }
    this.mode = "loading";
    const timer = window.setTimeout(() => this.fallback("timeout"), LOAD_TIMEOUT_MS);
    load()
      .then((make) => {
        window.clearTimeout(timer);
        if (this.destroyed || this.mode !== "loading") return;
        try {
          this.view = make(ctx.container, { quality: tierFor(ctx.quality), reducedMotion: !!ctx.reducedMotion, onContextLost: () => this.fallback("context-lost") });
          this.mode = "3d";
          if (this.c2d) this.c2d.dataset.gfx = "3d";
          this.flush();
        } catch (e) {
          console.warn("3D view unavailable, using the 2D renderer", e);
          this.fallback("error");
        }
      })
      .catch(() => { window.clearTimeout(timer); this.fallback("load-failed"); });
  }

  /** The game's own 2D canvas sits above the WebGL canvas (HUD layer). */
  attach(canvas: HTMLCanvasElement | null) {
    injectStyle();
    this.c2d = canvas;
    if (!canvas) return;
    canvas.style.position = "relative";
    canvas.style.zIndex = "1";
    canvas.dataset.gfx = this.mode;
  }

  /** Resolves once the renderer is decided (3D ready or 2D fallback). */
  ready(): Promise<void> {
    if (this.mode !== "loading") return Promise.resolve();
    return new Promise((res) => this.waiters.push(res));
  }

  private flush() { const w = this.waiters; this.waiters = []; for (const f of w) f(); }

  /** Draws the 3D-mode HUD (stage CSS pixels); `fn` returns its tappable controls. */
  drawHud(fn: HudDraw) {
    if (this.mode !== "3d") return;
    if (!this.hudCanvas) {
      const c = document.createElement("canvas");
      c.dataset.hud3d = "";
      c.setAttribute("aria-hidden", "true");
      c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1";
      this.ctx.container.appendChild(c);
      this.hudCanvas = c;
      this.hudG = c.getContext("2d");
    }
    const c = this.hudCanvas, g = this.hudG;
    if (!g) return;
    const w = Math.max(1, c.clientWidth), h = Math.max(1, c.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.save();
    this.buttons = fn(g, w, h) ?? [];
    g.restore();
  }

  /** A virtual-canvas pointer (the game's coordinates) → stage CSS pixels. */
  css(p: { x: number; y: number }, vw: number, vh: number) {
    const c = this.c2d;
    const w = c?.clientWidth || vw, h = c?.clientHeight || vh;
    return { x: (p.x / vw) * w, y: (p.y / vh) * h, w, h };
  }

  /** The HUD control under a virtual-canvas pointer, or null. */
  hit(p: { x: number; y: number }, vw: number, vh: number): string | null {
    if (this.mode !== "3d") return null;
    const q = this.css(p, vw, vh);
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i];
      if (q.x >= b.x - 4 && q.x <= b.x + b.w + 4 && q.y >= b.y - 4 && q.y <= b.y + b.h + 4) return b.id;
    }
    return null;
  }

  private dropHud() { this.hudCanvas?.remove(); this.hudCanvas = null; this.hudG = null; this.buttons = []; }

  fallback(reason: string) {
    if (this.mode === "2d") return;
    this.dropHud();
    this.reason = reason;
    this.mode = "2d";
    if (this.c2d) this.c2d.dataset.gfx = "2d";
    const v = this.view;
    this.view = null;
    try { v?.dispose(); } catch { /* already gone */ }
    this.flush();
  }

  destroy() {
    this.destroyed = true;
    this.dropHud();
    this.flush();
    try { this.view?.dispose(); } catch { /* ignore */ }
    this.view = null;
  }
}

const HOSTS = new WeakMap<GameContext, Gfx3d<unknown>>();

/** The 3D host of a game instance (inside canvasGame callbacks: `gfxOf(api.ctx)`). */
export function gfxOf<F>(ctx: GameContext): Gfx3d<F> | null {
  return (HOSTS.get(ctx) as Gfx3d<F> | undefined) ?? null;
}

/** Wraps a canvas game module with the lazily loaded 3D view (see the file comment). */
export function with3d<F>(base: GameModule, load: ViewLoader<F>): GameModule {
  return {
    create(ctx: GameContext): GameInstance {
      const gfx = new Gfx3d<F>(ctx, load);
      HOSTS.set(ctx, gfx as Gfx3d<unknown>);
      const inst = base.create(ctx);
      gfx.attach(ctx.container.querySelector<HTMLCanvasElement>("canvas:not([data-cricket3d])"));
      let started = false, wantStart = false, pausedEarly = false, destroyed = false;
      return {
        start() {
          wantStart = true;
          void gfx.ready().then(() => {
            if (destroyed || started || !wantStart) return;
            started = true;
            inst.start();
            if (pausedEarly) inst.pause();
          });
        },
        pause() { if (started) inst.pause(); else pausedEarly = true; },
        resume() { pausedEarly = false; if (started) inst.resume(); },
        restart() {
          if (started) { inst.restart(); return; }
          wantStart = true;
          void gfx.ready().then(() => { if (destroyed || started) return; started = true; inst.restart(); if (pausedEarly) inst.pause(); });
        },
        destroy() {
          destroyed = true;
          inst.destroy();
          gfx.destroy();
          HOSTS.delete(ctx);
        },
      };
    },
  };
}
