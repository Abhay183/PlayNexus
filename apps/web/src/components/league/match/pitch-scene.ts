/**
 * NPL broadcast pitch view – a small perspective renderer written for the league (original art).
 * Two cameras: "bat" (behind the striker, looking at the bowler) and "bowl" (behind the bowler).
 *
 * World units are metres: x = lateral (+ = the batter's OFF side), y = distance from the striker's
 * stumps towards the bowler (bowler's stumps at 20.12), z = height. The camera flips the world so the
 * same trajectories render from either end, and mirrors x for left-handers (off side on screen-left).
 *
 * Timing contract: `bowl()` returns `arriveAt` – the performance.now() moment the ball reaches the
 * bat line. The UI's timing error is (press time − arriveAt): negative = early, positive = late.
 */
import type { BallEvent, Delivery, Direction, Hand, Shot } from "@/league/engine";
import { debugRunup } from "./state/debug";

export const W = 800;
export const H = 500;
const PITCH = 20.12;
const BAT_LINE = 0.55;

export type View = "bat" | "bowl";
interface Colors { bat: string; batTrim: string; bowl: string; bowlTrim: string; crowdA: string; crowdB: string }
type V3 = [number, number, number];

const LENGTH_PITCH: Record<Delivery["length"], number> = { yorker: 1.1, full: 3.4, good: 6, short: 8.6, bouncer: 10.8, full_toss: -1 };
const LENGTH_ARRIVE_Z: Record<Delivery["length"], number> = { yorker: 0.08, full: 0.45, good: 0.8, short: 1.15, bouncer: 1.75, full_toss: 0.95 };
const LINE_X: Record<Delivery["line"], number> = { "wide-off": 1.05, off: 0.38, middle: 0.02, leg: -0.25, "down-leg": -0.95 };

/** Region → angle from straight in degrees (+ = off side). */
const REGION_ANGLE: Record<string, number> = {
  "the sightscreen": 0, "long-off": 16, "mid-off": 22, "long-on": -16, "mid-on": -22, "extra cover": 40, "deep extra cover": 40,
  cover: 55, "deep cover": 55, point: 85, "deep point": 85, "backward point": 110, "third man": 145, midwicket: -58, "deep midwicket": -58,
  "cow corner": -42, "square leg": -90, "deep square leg": -90, "backward square leg": -115, "fine leg": -150, "short fine leg": -150,
};

/** True when two deliveries describe the same ball (value equality – survives JSON round-trips). */
export function sameDelivery(a: Delivery, b: Delivery): boolean {
  return a.kind === b.kind && a.aim === b.aim && a.line === b.line && a.length === b.length
    && a.speed === b.speed && a.quality === b.quality && a.extra === b.extra && a.label === b.label;
}

/** Flight time (release → bat line) in ms for a delivery speed. Shared with the UI's timing hints. */
export const flightMs = (speedKmh: number) => Math.round(Math.max(620, Math.min(1150, 700 + (150 - speedKmh) * 5)));
export const RUNUP_MS = 950;

interface Flight { t0: number; release: V3; bounce: V3 | null; arrive: V3; tArrive: number; d: Delivery }
interface Outcome { t0: number; from: V3; to: V3; peak: number; dur: number; kind: "air" | "ground" | "dead" }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; c: string }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => 1 - (1 - t) * (1 - t);

export class PitchScene {
  private g: CanvasRenderingContext2D;
  private raf = 0;
  private running = false;
  private destroyed = false;
  private view: View = "bat";
  private offSign = 1;
  private colors: Colors = { bat: "#0EA5A4", batTrim: "#FB7185", bowl: "#4338CA", bowlTrim: "#22D3EE", crowdA: "#0EA5A4", crowdB: "#4338CA" };
  private flight: Flight | null = null;
  private outcome: Outcome | null = null;
  private swingAt = 0;
  private swingShot: Shot = "ground";
  private swingDir: Direction = "straight";
  private stumpsHitAt = 0;
  private cheerUntil = 0;
  private flash: { at: number; c: string } | null = null;
  private particles: Particle[] = [];
  private seats: { a: number; r: number; c: number; ph: number }[] = [];
  private until = 0;
  private last = 0;

  constructor(private canvas: HTMLCanvasElement, private fx: { reducedMotion: boolean; reducedEffects: boolean }) {
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Canvas unsupported");
    this.g = g;
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 520; i++) this.seats.push({ a: rnd(), r: rnd(), c: rnd(), ph: rnd() * 6.28 });
    this.resize();
  }

  setFx(fx: { reducedMotion: boolean; reducedEffects: boolean }) { this.fx = fx; this.kick(200); }

  resize() {
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (this.canvas.width !== w) { this.canvas.width = w; this.canvas.height = h; }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.kick(50);
  }

  /** Camera end + striker's hand (mirrors the off side for left-handers). */
  setup(view: View, strikerHand: Hand, colors: Colors) {
    this.view = view;
    this.offSign = strikerHand === "L" ? -1 : 1;
    this.colors = colors;
    this.kick(50);
  }

  reset() { this.flight = null; this.outcome = null; this.swingAt = 0; this.stumpsHitAt = 0; this.particles = []; this.kick(50); }

  destroy() { cancelAnimationFrame(this.raf); this.running = false; this.destroyed = true; }

  /* ------------------------------------------------------------ actions */

  /** Starts a delivery after `runupMs`. Returns performance.now() timestamps. */
  bowl(d: Delivery, runupMs = RUNUP_MS): { releaseAt: number; arriveAt: number } {
    debugRunup(); // dev-only counter: exactly one run-up per delivery
    const now = performance.now();
    const releaseAt = now + runupMs;
    const tArrive = releaseAt + flightMs(d.speed);
    const x = LINE_X[d.line] + (d.line === "wide-off" && d.extra === "wd" ? 0.25 : 0);
    const pitchY = LENGTH_PITCH[d.length];
    const releaseX = x * 0.15 + (d.speed < 100 ? 0.05 : -0.15);
    this.flight = {
      t0: releaseAt, d, tArrive,
      release: [releaseX, PITCH - 1.2, 2.15],
      bounce: pitchY > 0 ? [lerp(releaseX, x, (PITCH - 1.2 - pitchY) / (PITCH - 1.2 - BAT_LINE)), pitchY, 0] : null,
      arrive: [x, BAT_LINE, LENGTH_ARRIVE_Z[d.length]],
    };
    this.outcome = null;
    this.swingAt = 0;
    this.stumpsHitAt = 0;
    this.kick(runupMs + 2600);
    return { releaseAt, arriveAt: tArrive };
  }

  swing(shot: Shot, dir: Direction) {
    this.swingAt = performance.now();
    this.swingShot = shot;
    this.swingDir = dir;
    this.kick(900);
  }

  /** Animates the result of a ball. If no delivery is in flight (AI / bowling), plays it from the start. */
  resolve(e: BallEvent, opts: { autoSwing?: boolean } = {}): number {
    let now = performance.now();
    // The server returns a fresh copy of the delivery, so compare by value, never by object identity
    // (identity made every user-faced ball bowl twice). A flight that already has an outcome is never reused.
    if (!this.flight || this.outcome || !sameDelivery(this.flight.d, e.delivery)) {
      const { arriveAt } = this.bowl(e.delivery, opts.autoSwing ? 650 : RUNUP_MS);
      now = arriveAt;
    }
    const f = this.flight!;
    const start = Math.max(now, f.tArrive);
    const delay = start - performance.now();
    const contactShot: Shot = e.boundary === 6 ? "loft" : e.runs > 0 ? "ground" : "defend";
    if (opts.autoSwing || !this.swingAt) {
      const dir = this.dirFromRegion(e.region);
      window.setTimeout(() => this.swing(contactShot, dir), Math.max(0, delay - 120));
    }
    const at = this.pointAt(f, start);
    const wk = e.wicket && !e.freeHitSaved ? e.wicket.kind : null;
    if (e.extras?.kind === "wd") {
      this.outcome = { t0: start, from: at, to: [at[0] * 1.3, -4, 0.6], peak: 0, dur: 500, kind: "dead" };
    } else if (wk === "bowled") {
      this.outcome = { t0: start, from: at, to: [0, 0, 0.35], peak: 0, dur: 160, kind: "dead" };
      this.stumpsHitAt = start + 160;
    } else if (wk === "lbw") {
      this.outcome = { t0: start, from: at, to: [at[0] * 0.4, 0.9, 0], peak: 0.15, dur: 380, kind: "air" };
    } else if (wk === "stumped") {
      this.outcome = { t0: start, from: at, to: [0.05, -1.6, 0.5], peak: 0, dur: 300, kind: "dead" };
      this.stumpsHitAt = start + 520;
    } else if (wk === "caught") {
      const ang = this.angle(e.region ?? (Math.random() < 0.5 ? "cover" : "midwicket"));
      const dist = e.wicket?.fielder === e.wicket?.bowler ? 14 : 24 + Math.random() * 14;
      this.outcome = { t0: start, from: at, to: this.ground(ang, dist, 1.6), peak: 14, dur: 1300, kind: "air" };
    } else if (e.runs > 0 || wk === "run_out") {
      const ang = this.angle(e.region ?? "cover");
      const dist = e.boundary ? 78 : e.runs >= 2 ? 48 : 22;
      const lofted = e.boundary === 6;
      this.outcome = { t0: start, from: at, to: this.ground(ang, dist, 0), peak: lofted ? 26 : e.runs >= 2 ? 2 : 0.4, dur: lofted ? 1500 : e.boundary ? 1100 : 900, kind: lofted ? "air" : "ground" };
    } else if ((e.contact ?? 0) > 0.15 || (e.input && "shot" in e.input && e.input.shot === "defend" && (e.contact ?? 0) > 0)) {
      this.outcome = { t0: start, from: at, to: [at[0] + (Math.random() - 0.5) * 2, 3.5, 0], peak: 0.3, dur: 700, kind: "ground" };
    } else {
      this.outcome = { t0: start, from: at, to: [at[0] * 0.8, -3.2, Math.max(0.3, at[2] * 0.9)], peak: 0, dur: 330, kind: "dead" };
    }
    if (e.boundary && !this.fx.reducedEffects) this.cheerUntil = start + 2600;
    if (e.boundary || (wk && !e.freeHitSaved)) this.flash = { at: start + (wk ? 150 : 0), c: wk ? "rgba(255,77,109,0.22)" : e.boundary === 6 ? "rgba(255,181,71,0.22)" : "rgba(0,212,255,0.18)" };
    const end = start + this.outcome.dur;
    this.kick(end - performance.now() + 1800);
    return end;
  }

  /* ------------------------------------------------------------ geometry */

  private angle(region: string | null) { return ((REGION_ANGLE[region ?? ""] ?? 0) * Math.PI) / 180; }
  private dirFromRegion(region: string | null): Direction {
    const a = REGION_ANGLE[region ?? ""] ?? 0;
    return a > 25 ? "off" : a < -25 ? "leg" : "straight";
  }
  private ground(ang: number, dist: number, z: number): V3 { return [Math.sin(ang) * dist, Math.cos(ang) * dist + BAT_LINE, z]; }

  private pointAt(f: Flight, t: number): V3 {
    if (t <= f.t0) return f.release;
    const T = f.tArrive - f.t0;
    const u = (t - f.t0) / T; // 0..1 to the bat line, continues beyond
    const y = lerp(f.release[1], f.arrive[1], u);
    if (f.bounce) {
      const ub = (f.release[1] - f.bounce[1]) / (f.release[1] - f.arrive[1]);
      if (u <= ub) {
        const k = u / ub;
        return [lerp(f.release[0], f.bounce[0], k), y, lerp(f.release[2], 0, k * k)];
      }
      const k = (u - ub) / (1 - ub);
      const z = k <= 1 ? f.arrive[2] * (2 * k - k * k) : f.arrive[2] - (k - 1) * 0.4;
      return [lerp(f.bounce[0], f.arrive[0], k), y, Math.max(0, z)];
    }
    return [lerp(f.release[0], f.arrive[0], u), y, lerp(f.release[2], f.arrive[2], u) + Math.sin(Math.PI * clamp01(u)) * 0.25];
  }

  private cam(p: V3): V3 {
    // world → camera world (flip for the bowler's end, mirror for left-handers)
    const x = p[0] * this.offSign * (this.view === "bowl" ? -1 : 1);
    const y = this.view === "bowl" ? PITCH - p[1] : p[1];
    return [x, y, p[2]];
  }

  private project(p: V3) {
    const c = this.cam(p);
    const camY = this.view === "bat" ? -5.4 : -6.2, camZ = this.view === "bat" ? 1.9 : 2.5, f = this.view === "bat" ? 640 : 600, hor = 150;
    const d = Math.max(0.25, c[1] - camY);
    const s = f / d;
    return { x: W / 2 + c[0] * s, y: hor + (camZ - c[2]) * s, s, d };
  }

  /* ------------------------------------------------------------ loop */

  private kick(ms: number) {
    if (this.destroyed) return; // a late timer (e.g. auto-swing) must not restart the loop after unmount
    this.until = Math.max(this.until, performance.now() + ms);
    if (!this.running) {
      this.running = true;
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private frame = (t: number) => {
    const dt = Math.min(50, t - (this.last || t));
    this.last = t;
    this.draw(t, dt);
    if (t < this.until || (!this.fx.reducedEffects && !this.fx.reducedMotion && t < this.cheerUntil)) this.raf = requestAnimationFrame(this.frame);
    else { this.running = false; this.last = 0; }
  };

  /* ------------------------------------------------------------ drawing */

  private draw(t: number, dt: number) {
    const g = this.g;
    const calm = this.fx.reducedMotion || this.fx.reducedEffects;
    // sky
    const sky = g.createLinearGradient(0, 0, 0, 170);
    sky.addColorStop(0, "#04060F");
    sky.addColorStop(1, "#0E1A33");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    // floodlights
    for (const lx of [70, 730]) {
      if (!this.fx.reducedEffects) {
        const glow = g.createRadialGradient(lx, 26, 2, lx, 26, 120);
        glow.addColorStop(0, "rgba(255,248,220,0.35)");
        glow.addColorStop(1, "rgba(255,248,220,0)");
        g.fillStyle = glow;
        g.fillRect(lx - 120, 0, 240, 150);
      }
      g.fillStyle = "#2A3350";
      g.fillRect(lx - 1.5, 30, 3, 70);
      g.fillStyle = "#FFF6D8";
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(lx - 14 + i * 7, 16 + j * 6, 5, 4);
    }
    // stands
    g.fillStyle = "#121A31";
    g.beginPath(); g.moveTo(0, 150); g.lineTo(0, 92); g.quadraticCurveTo(W / 2, 58, W, 92); g.lineTo(W, 150); g.fill();
    g.fillStyle = "#18223F";
    g.beginPath(); g.moveTo(0, 150); g.lineTo(0, 116); g.quadraticCurveTo(W / 2, 92, W, 116); g.lineTo(W, 150); g.fill();
    const cheering = t < this.cheerUntil;
    const neutral = ["#5B6B8C", "#46557A", "#8FA3C7", "#F7F8FC"];
    for (const s of this.seats) {
      const x = s.a * W;
      const top = 92 - Math.sin(s.a * Math.PI) * 30;
      const y = top + s.r * (150 - top - 8) + 4;
      const bounce = cheering && !calm ? Math.max(0, Math.sin(t / 70 + s.ph)) * 3 : 0;
      g.fillStyle = s.c < 0.34 ? this.colors.crowdA : s.c < 0.62 ? this.colors.crowdB : neutral[Math.floor(s.c * 10) % 4];
      g.globalAlpha = 0.45 + s.r * 0.4;
      g.fillRect(x, y - bounce, 2.2, 2.2);
    }
    g.globalAlpha = 1;
    // advertising-free boundary board (league wordmark only)
    g.fillStyle = "#0B1022";
    g.fillRect(0, 146, W, 10);
    g.fillStyle = "rgba(128,92,255,0.65)";
    g.font = "700 8px sans-serif";
    g.textAlign = "center";
    for (let i = 0; i < 6; i++) g.fillText("NEXUS PREMIER LEAGUE", 70 + i * 135, 154);
    // outfield + mowing stripes
    const grass = g.createLinearGradient(0, 156, 0, H);
    grass.addColorStop(0, "#1B5B33");
    grass.addColorStop(1, "#2E8A4A");
    g.fillStyle = grass;
    g.fillRect(0, 156, W, H - 156);
    g.fillStyle = "rgba(255,255,255,0.04)";
    for (let k = -2; k < 30; k += 2) {
      const a = this.project([-80, k * 4, 0]), b = this.project([-80, k * 4 + 4, 0]);
      const y0 = Math.max(156, Math.min(a.y, b.y)), y1 = Math.min(H, Math.max(a.y, b.y));
      if (y1 > y0) g.fillRect(0, y0, W, y1 - y0);
    }
    // 30-yard circle hint
    g.strokeStyle = "rgba(255,255,255,0.16)";
    g.setLineDash([4, 6]);
    g.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const p = this.project([Math.cos(a) * 27, PITCH / 2 + Math.sin(a) * 27, 0]);
      if (p.d < 1) continue;
      if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
    }
    g.stroke();
    g.setLineDash([]);
    // pitch strip
    this.poly([[-1.6, -1.8, 0], [1.6, -1.8, 0], [1.6, PITCH + 1.8, 0], [-1.6, PITCH + 1.8, 0]], "#C9B48A");
    this.poly([[-1.6, 4, 0], [1.6, 4, 0], [1.6, 16, 0], [-1.6, 16, 0]], "rgba(120,100,60,0.12)");
    // creases
    g.strokeStyle = "rgba(255,255,255,0.85)";
    g.lineWidth = 1.5;
    for (const y of [1.22, PITCH - 1.22]) this.line([-1.6, y, 0], [1.6, y, 0]);
    for (const y of [0, PITCH]) { this.line([-1.32, y - 1.22, 0], [-1.32, y + 1.22, 0]); this.line([1.32, y - 1.22, 0], [1.32, y + 1.22, 0]); this.line([-1.32, y, 0], [1.32, y, 0]); }
    // wide guide lines
    for (const s of [-1, 1]) this.line([s * 0.89, 0.2, 0], [s * 0.89, 1.22, 0]);

    // far-end things first (painter's order depends on the camera)
    const farStumps = this.view === "bat" ? PITCH : 0;
    const nearStumps = this.view === "bat" ? 0 : PITCH;
    this.stumps(farStumps, t, this.view === "bowl");
    if (this.view === "bat") this.bowler(t); else this.batter(t, true);

    // ball shadow + ball (drawn before near figures when it is beyond them)
    const ball = this.ballPos(t);
    const ballBehind = ball && this.cam(ball)[1] > (this.view === "bat" ? 0.8 : PITCH - 0.8);
    if (ball && ballBehind) this.drawBall(ball);
    this.stumps(nearStumps, t, this.view === "bat");
    if (this.view === "bat") this.batter(t, false); else this.bowler(t);
    if (ball && !ballBehind) this.drawBall(ball);

    // particles (bails, dust)
    if (this.particles.length) {
      for (const p of this.particles) {
        p.x += p.vx * dt / 16; p.y += p.vy * dt / 16; p.vy += 0.35 * dt / 16; p.life -= dt;
        g.fillStyle = p.c; g.globalAlpha = clamp01(p.life / 400); g.fillRect(p.x, p.y, 4, 2);
      }
      g.globalAlpha = 1;
      this.particles = this.particles.filter((p) => p.life > 0);
    }
    // flash
    if (this.flash && !calm) {
      const k = 1 - (t - this.flash.at) / 500;
      if (k > 0 && t >= this.flash.at) { g.fillStyle = this.flash.c; g.globalAlpha = k; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
    }
  }

  private poly(pts: V3[], fill: string) {
    const g = this.g;
    g.beginPath();
    pts.forEach((p, i) => { const q = this.project(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }

  private line(a: V3, b: V3) {
    const p = this.project(a), q = this.project(b);
    this.g.beginPath(); this.g.moveTo(p.x, p.y); this.g.lineTo(q.x, q.y); this.g.stroke();
  }

  private stumps(y: number, t: number, isStriker: boolean) {
    const g = this.g;
    const hit = isStriker && this.stumpsHitAt && t >= this.stumpsHitAt;
    if (hit && this.particles.length === 0 && t - this.stumpsHitAt < 60) {
      const top = this.project([0, y, 0.72]);
      for (let i = 0; i < 6; i++) this.particles.push({ x: top.x, y: top.y, vx: (Math.random() - 0.5) * 6, vy: -3 - Math.random() * 4, life: 900, c: i < 2 ? "#F5E6C8" : "#E8D9B0" });
    }
    for (const sx of [-0.115, 0, 0.115]) {
      const k = hit ? clamp01((t - this.stumpsHitAt) / 260) : 0;
      const lean = hit ? sx * 3 * k + 0.12 * k : 0;
      const b = this.project([sx, y, 0]), top = this.project([sx + lean, y - (hit ? 0.25 * k : 0), 0.71 - (hit ? 0.12 * k : 0)]);
      g.strokeStyle = "#F2E6CC";
      g.lineWidth = Math.max(1.2, 0.04 * b.s);
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(top.x, top.y); g.stroke();
    }
    if (!hit) {
      const l = this.project([-0.12, y, 0.73]), r = this.project([0.12, y, 0.73]);
      g.strokeStyle = "#E8D9B0"; g.lineWidth = Math.max(1, 0.025 * l.s);
      g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke();
    }
  }

  private figure(base: { x: number; y: number; s: number }, kit: string, trim: string, pose: { lean: number; arm: number; legs: number }, scale = 1) {
    const g = this.g;
    const u = base.s * scale; // pixels per metre
    const x = base.x, y = base.y;
    // shadow
    g.fillStyle = "rgba(0,0,0,0.28)";
    g.beginPath(); g.ellipse(x, y, 0.42 * u, 0.1 * u, 0, 0, Math.PI * 2); g.fill();
    // legs
    g.strokeStyle = "#E9ECF5"; g.lineCap = "round"; g.lineWidth = 0.14 * u;
    g.beginPath(); g.moveTo(x - 0.1 * u, y - 0.9 * u); g.lineTo(x - 0.14 * u - pose.legs * 0.2 * u, y - 0.05 * u);
    g.moveTo(x + 0.1 * u, y - 0.9 * u); g.lineTo(x + 0.14 * u + pose.legs * 0.2 * u, y - 0.05 * u); g.stroke();
    // torso
    const sx = x + pose.lean * 0.25 * u;
    g.fillStyle = kit;
    g.beginPath();
    g.moveTo(x - 0.2 * u, y - 0.88 * u); g.lineTo(sx - 0.24 * u, y - 1.48 * u); g.lineTo(sx + 0.24 * u, y - 1.48 * u); g.lineTo(x + 0.2 * u, y - 0.88 * u);
    g.closePath(); g.fill();
    g.fillStyle = trim; g.fillRect(sx - 0.24 * u, y - 1.3 * u, 0.48 * u, 0.06 * u);
    // head / helmet
    g.fillStyle = "#1B2236";
    g.beginPath(); g.arc(sx, y - 1.62 * u, 0.13 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = kit; g.fillRect(sx - 0.14 * u, y - 1.66 * u, 0.28 * u, 0.05 * u);
    // arm
    g.strokeStyle = kit; g.lineWidth = 0.1 * u;
    const ax = Math.cos(pose.arm) * 0.55 * u, ay = Math.sin(pose.arm) * 0.55 * u;
    g.beginPath(); g.moveTo(sx + 0.18 * u, y - 1.42 * u); g.lineTo(sx + 0.18 * u + ax, y - 1.42 * u - ay); g.stroke();
    return { sx, sy: y - 1.42 * u, u };
  }

  private bowler(t: number) {
    const f = this.flight;
    let yb = PITCH + 1.1, arm = -1.4, legs = 0;
    if (f) {
      const start = f.t0 - RUNUP_MS;
      const k = clamp01((t - start) / RUNUP_MS);
      yb = lerp(PITCH + 9, PITCH + 1.1, ease(k));
      legs = k < 1 ? Math.sin(t / 60) : 0;
      arm = k < 0.75 ? -1.4 + Math.sin(t / 80) * 0.3 : lerp(-1.4, 4.2, clamp01((t - (f.t0 - RUNUP_MS * 0.25)) / (RUNUP_MS * 0.4)));
      if (t > f.t0 + 300) { yb = PITCH + 0.2; arm = 4.4; }
    }
    const near = this.view === "bowl";
    const base = this.project([near ? -1.0 : -0.55, near ? Math.max(yb, PITCH + 0.9) : yb, 0]);
    this.figure(base, this.colors.bowl, this.colors.bowlTrim, { lean: 0.2, arm, legs }, near ? 0.6 : 1);
  }

  private batter(t: number, far: boolean) {
    const g = this.g;
    const base = this.project([far ? -0.42 : -0.62, -0.3, 0]);
    const swingK = this.swingAt ? clamp01((t - this.swingAt) / (this.fx.reducedMotion ? 90 : 220)) : 0;
    const { sx, sy, u } = this.figure(base, this.colors.bat, this.colors.batTrim, { lean: 0.15 + swingK * 0.15, arm: -0.6, legs: 0.15 + swingK * 0.15 }, far ? 1 : 0.6);
    // bat: rest angle → swing end angle by shot & direction (screen space; mirrored for lefties/bowl view)
    const mirror = this.offSign * (this.view === "bowl" ? -1 : 1);
    const dirK = this.swingDir === "off" ? 1 : this.swingDir === "leg" ? -1 : 0;
    const endA = this.swingShot === "defend" ? 1.85 : this.swingShot === "loft" ? -1.2 - dirK * 0.6 : -0.1 - dirK * 0.5;
    const restA = 2.5;
    const a = lerp(restA, endA, ease(swingK)) * 1;
    const len = 0.86 * u;
    const hx = sx + 0.22 * u * mirror, hy = sy + 0.25 * u;
    const ex = hx + Math.cos(a) * len * mirror, ey = hy + Math.sin(a) * len * (this.swingShot === "loft" && swingK > 0.5 ? 1 : 1);
    g.strokeStyle = "#D8B98A"; g.lineCap = "round"; g.lineWidth = 0.11 * u;
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = "#1B2236"; g.lineWidth = 0.06 * u;
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + Math.cos(a) * len * 0.3 * mirror, hy + Math.sin(a) * len * 0.3); g.stroke();
  }

  private ballPos(t: number): V3 | null {
    const o = this.outcome;
    if (o && t >= o.t0) {
      const k = clamp01((t - o.t0) / o.dur);
      const kk = o.kind === "ground" ? ease(k) : k;
      const z = lerp(o.from[2], o.to[2], kk) + (o.peak ? 4 * o.peak * kk * (1 - kk) : 0);
      if (k >= 1 && o.kind === "air" && o.to[1] > 60) return null; // gone into the stands
      return [lerp(o.from[0], o.to[0], kk), lerp(o.from[1], o.to[1], kk), Math.max(0, z)];
    }
    const f = this.flight;
    if (!f || t < f.t0) return null;
    const p = this.pointAt(f, t);
    if (p[1] < -4) return null;
    return p;
  }

  private drawBall(p: V3) {
    const g = this.g;
    const sh = this.project([p[0], p[1], 0]);
    const b = this.project(p);
    const r = Math.max(1.6, 0.036 * b.s);
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath(); g.ellipse(sh.x, sh.y, r, r * 0.4, 0, 0, Math.PI * 2); g.fill();
    if (!this.fx.reducedEffects) {
      g.fillStyle = "rgba(255,255,255,0.18)";
      g.beginPath(); g.arc(b.x, b.y, r * 2.2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "#FFFFFF";
    g.beginPath(); g.arc(b.x, b.y, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#E11D48"; g.lineWidth = Math.max(0.6, r * 0.25);
    g.beginPath(); g.arc(b.x, b.y, r * 0.7, -0.6, 0.6); g.stroke();
  }
}
