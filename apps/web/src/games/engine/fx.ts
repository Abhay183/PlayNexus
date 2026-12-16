/**
 * Tiny shared "game feel" kit for canvas games: particle bursts, floating score pop-ups and screen shake.
 * Plain data + update/draw functions so a game keeps it inside its own state (pause, restart and the
 * reduced-effects preference all just work). No allocation-heavy abstractions; capped so it never grows unbounded.
 *
 * Usage:
 *   state.fx = createFx();
 *   burst(state.fx, x, y, { color: "#ff6b4a", count: 14 });
 *   popup(state.fx, x, y, "+10", "#ffc83d");
 *   shake(state.fx, 6);
 *   update: stepFx(state.fx, dt)
 *   render: const [sx, sy] = shakeOffset(state.fx); g.translate(sx, sy); …draw world…; drawFx(g, state.fx)
 */

export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; gravity: number; shape: "dot" | "spark" }
export interface Popup { x: number; y: number; text: string; color: string; life: number; max: number; size: number }
export interface Fx { parts: Particle[]; pops: Popup[]; shake: number; seed: number }

const MAX_PARTS = 260;
const MAX_POPS = 12;

export function createFx(): Fx {
  return { parts: [], pops: [], shake: 0, seed: 0 };
}

export interface BurstOptions {
  color: string | string[];
  count?: number;
  /** Initial speed range in px/s. */
  speed?: [number, number];
  /** Lifetime range in seconds. */
  life?: [number, number];
  size?: [number, number];
  /** px/s² pulling particles down (negative floats them up). */
  gravity?: number;
  /** Emission cone: centre angle and spread, in radians. Default: all directions. */
  angle?: number;
  spread?: number;
  shape?: "dot" | "spark";
}

const r = (a: number, b: number) => a + Math.random() * (b - a);

export function burst(fx: Fx, x: number, y: number, o: BurstOptions) {
  const n = o.count ?? 12;
  const colors = Array.isArray(o.color) ? o.color : [o.color];
  const [s0, s1] = o.speed ?? [60, 220];
  const [l0, l1] = o.life ?? [0.35, 0.75];
  const [z0, z1] = o.size ?? [2, 4.5];
  const spread = o.spread ?? Math.PI * 2;
  const centre = o.angle ?? 0;
  for (let i = 0; i < n; i++) {
    if (fx.parts.length >= MAX_PARTS) fx.parts.shift();
    const a = centre + (Math.random() - 0.5) * spread;
    const sp = r(s0, s1);
    const life = r(l0, l1);
    fx.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, size: r(z0, z1), color: colors[(fx.seed++) % colors.length], gravity: o.gravity ?? 260, shape: o.shape ?? "dot" });
  }
}

export function popup(fx: Fx, x: number, y: number, text: string, color = "#ffffff", size = 18) {
  if (fx.pops.length >= MAX_POPS) fx.pops.shift();
  fx.pops.push({ x, y, text, color, life: 0.9, max: 0.9, size });
}

/** Adds trauma (in px of peak offset); decays quickly. Repeated hits don't stack past a cap. */
export function shake(fx: Fx, amount: number) {
  fx.shake = Math.min(14, Math.max(fx.shake, amount));
}

export function stepFx(fx: Fx, dt: number) {
  for (let i = fx.parts.length - 1; i >= 0; i--) {
    const p = fx.parts[i];
    p.life -= dt;
    if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
    p.vy += p.gravity * dt;
    p.vx *= 1 - 1.6 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  for (let i = fx.pops.length - 1; i >= 0; i--) {
    const q = fx.pops[i];
    q.life -= dt;
    q.y -= 42 * dt;
    if (q.life <= 0) fx.pops.splice(i, 1);
  }
  fx.shake = Math.max(0, fx.shake - 38 * dt);
}

/** Current shake offset; translate the world by it before drawing. Honors the site's reduced-effects/motion settings. */
export function shakeOffset(fx: Fx): [number, number] {
  if (fx.shake <= 0.05 || reducedMotion()) return [0, 0];
  const t = performance.now() / 1000;
  return [Math.sin(t * 71) * fx.shake, Math.cos(t * 53) * fx.shake * 0.8];
}

export function drawFx(g: CanvasRenderingContext2D, fx: Fx) {
  g.save();
  for (const p of fx.parts) {
    const k = p.life / p.max;
    g.globalAlpha = Math.min(1, k * 1.6);
    g.fillStyle = p.color;
    g.strokeStyle = p.color;
    if (p.shape === "spark") {
      g.lineWidth = p.size * 0.6;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      g.stroke();
    } else {
      g.beginPath();
      g.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, Math.PI * 2);
      g.fill();
    }
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const q of fx.pops) {
    const k = q.life / q.max;
    const grow = k > 0.82 ? 1 + (k - 0.82) * 2.2 : 1;
    g.globalAlpha = Math.min(1, k * 2);
    g.font = `800 ${Math.round(q.size * grow)}px system-ui, sans-serif`;
    g.lineWidth = 4;
    g.strokeStyle = "rgba(10,8,20,0.75)";
    g.strokeText(q.text, q.x, q.y);
    g.fillStyle = q.color;
    g.fillText(q.text, q.x, q.y);
  }
  g.restore();
}

function reducedMotion() {
  if (typeof document === "undefined") return false;
  const html = document.documentElement;
  if (html.dataset.motion === "reduce" || html.dataset.effects === "reduced") return true;
  if (html.dataset.motion === "full") return false;
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
