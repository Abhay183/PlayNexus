import { canvasGame, clamp, difficultyFactor, PALETTE, rand, randInt, type CanvasApi } from "../engine/canvas-game";
import { createFx, shake, shakeOffset, stepFx, type Fx } from "../engine/fx";

/** Fruit Slash – swipe to slice tossed fruit, dodge bombs, chain multi-slices for combos. */
const W = 640;
const H = 480;
const GRAVITY = 700;
const MAX_MISSES = 3;

interface FruitKind { skin: string; dark: string; flesh: string; r: number }
const KINDS: FruitKind[] = [
  { skin: "#FFB547", dark: "#C46A12", flesh: "#FFE0A3", r: 26 }, // orange
  { skin: "#22C98A", dark: "#0E6B48", flesh: "#FF4D6D", r: 34 }, // melon
  { skin: "#805CFF", dark: "#3F2A99", flesh: "#E6D9FF", r: 24 }, // plum
  { skin: "#B6F24A", dark: "#5E8E14", flesh: "#EEFFC8", r: 22 }, // lime
  { skin: "#FF7AD9", dark: "#A3207F", flesh: "#FFFFFF", r: 28 }, // dragonfruit
  { skin: "#FF4D6D", dark: "#9E1631", flesh: "#FFD3DB", r: 25 }, // apple
];

interface Item { x: number; y: number; vx: number; vy: number; rot: number; vr: number; kind: number; bomb: boolean; dead: boolean }
interface Half { x: number; y: number; vx: number; vy: number; rot: number; vr: number; kind: number; flip: boolean; life: number }
interface Drop { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Splat { x: number; y: number; r: number; color: string; life: number; seed: number }
interface TrailPt { x: number; y: number; age: number }
interface Popup { x: number; y: number; text: string; life: number; color: string }
interface S {
  items: Item[]; halves: Half[]; drops: Drop[]; trail: TrailPt[]; popups: Popup[];
  last: { x: number; y: number } | null; swipeCount: number; swipeT: number;
  blade: { x: number; y: number }; keyBlade: boolean; kbUsed: boolean;
  score: number; misses: number; spawnT: number; elapsed: number; diff: number; flash: number;
  splats: Splat[]; fx: Fx;
  /** Seconds left in the bomb explosion before the run ends (null while playing). */
  dying: number | null; boom: { x: number; y: number; t: number } | null;
}

/** Per-effect cooldowns so fast blade movement never stacks the same sound. */
const lastSfx = new Map<string, number>();
function ready(key: string, ms: number) {
  const now = performance.now();
  if (now - (lastSfx.get(key) ?? -Infinity) < ms) return false;
  lastSfx.set(key, now);
  return true;
}

function launch(s: S, api: CanvasApi) {
  const first = s.items.length;
  const lvl = Math.min(1 + s.elapsed / 60, 2.2);
  const n = randInt(1, Math.min(5, 1 + Math.floor(lvl * 1.6)));
  const bombChance = clamp(0.08 + s.elapsed / 600, 0.08, 0.22) * s.diff;
  for (let i = 0; i < n; i++) {
    const x = rand(90, W - 90);
    const rise = rand(260, 400);
    s.items.push({
      x, y: H + 40, vx: (W / 2 - x) * rand(0.25, 0.6) + rand(-40, 40), vy: -Math.sqrt(2 * GRAVITY * (rise + 40)),
      rot: rand(0, 6), vr: rand(-3, 3), kind: randInt(0, KINDS.length - 1), bomb: i > 0 && Math.random() < bombChance, dead: false,
    });
  }
  if (n === 1 && s.elapsed > 20 && Math.random() < bombChance) {
    s.items.push({ x: rand(120, W - 120), y: H + 40, vx: rand(-60, 60), vy: -Math.sqrt(2 * GRAVITY * rand(300, 420)), rot: 0, vr: 2, kind: 0, bomb: true, dead: false });
  }
  // Soft toss for the volley, plus a low fizz warning when it carries a bomb.
  api.ctx.sound.tone(180, 160, { type: "sine", volume: 0.25, slideTo: 360 });
  if (s.items.slice(first).some((it) => it.bomb)) api.ctx.sound.tone(140, 260, { type: "sawtooth", volume: 0.12, slideTo: 110 });
}

function endSwipe(s: S, api: CanvasApi) {
  if (s.swipeCount >= 3) {
    const bonus = s.swipeCount * 10;
    s.score += bonus;
    api.setScore(s.score);
    s.popups.push({ x: s.blade.x, y: s.blade.y - 20, text: `COMBO x${s.swipeCount}  +${bonus}`, life: 1.1, color: PALETTE.amber });
    api.ctx.sound.play("combo");
  }
  s.swipeCount = 0;
}

/** Distance from point (px,py) to segment a→b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function cut(s: S, x: number, y: number, api: CanvasApi) {
  if (s.dying !== null) return;
  const from = s.last ?? { x, y };
  s.last = { x, y };
  s.blade = { x, y };
  s.trail.push({ x, y, age: 0 });
  const step = Math.hypot(x - from.x, y - from.y);
  if (step < 3) return;
  if (step > 28 && ready("blade", 220)) api.ctx.sound.play("swipe");
  for (const it of s.items) {
    if (it.dead) continue;
    const r = it.bomb ? 22 : KINDS[it.kind].r;
    if (segDist(it.x, it.y, from.x, from.y, x, y) > r) continue;
    it.dead = true;
    if (it.bomb) {
      s.flash = 1;
      for (let i = 0; i < 40; i++) { const a = rand(0, 6.28), v = rand(80, 400); s.drops.push({ x: it.x, y: it.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.4, 1), color: i % 2 ? PALETTE.amber : PALETTE.red }); }
      api.ctx.sound.play("explode");
      api.ctx.sound.play("lose");
      shake(s.fx, 14);
      // Hold on the explosion for a beat so the player sees what happened, then end.
      s.dying = 1.1;
      s.boom = { x: it.x, y: it.y, t: 0 };
      s.trail = [];
      return;
    }
    const ang = Math.atan2(y - from.y, x - from.x);
    const nx = -Math.sin(ang) * 90, ny = Math.cos(ang) * 90;
    for (const flip of [false, true]) {
      const sgn = flip ? -1 : 1;
      s.halves.push({ x: it.x, y: it.y, vx: it.vx + nx * sgn, vy: it.vy * 0.4 + ny * sgn, rot: ang, vr: sgn * rand(2, 4), kind: it.kind, flip, life: 2 });
    }
    for (let i = 0; i < 14; i++) { const a = rand(0, 6.28), v = rand(40, 220); s.drops.push({ x: it.x, y: it.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: rand(0.3, 0.7), color: KINDS[it.kind].flesh }); }
    // Juice stain left on the board where the fruit was cut.
    if (s.splats.length > 18) s.splats.shift();
    s.splats.push({ x: it.x, y: it.y, r: KINDS[it.kind].r * rand(1.1, 1.5), color: KINDS[it.kind].flesh, life: 2.5, seed: Math.random() * 6 });
    shake(s.fx, 1.5);
    s.score += 10;
    s.swipeCount++;
    s.swipeT = 0.35;
    api.setScore(s.score);
    // Juicy slice; pitch climbs with each fruit in the same swipe (capped so long combos stay pleasant).
    const n = Math.min(s.swipeCount, 8);
    api.ctx.sound.tone(500 + n * 90, 70, { type: "triangle", volume: 0.45, slideTo: 900 + n * 90 });
  }
}

function drawFruit(g: CanvasRenderingContext2D, k: FruitKind) {
  const grad = g.createRadialGradient(-k.r * 0.35, -k.r * 0.35, k.r * 0.1, 0, 0, k.r);
  grad.addColorStop(0, "#FFFFFF"); grad.addColorStop(0.18, k.skin); grad.addColorStop(1, k.dark);
  g.fillStyle = grad; g.shadowColor = k.skin; g.shadowBlur = 16;
  g.beginPath(); g.arc(0, 0, k.r, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "#22C98A";
  g.beginPath(); g.ellipse(k.r * 0.25, -k.r * 0.95, k.r * 0.32, k.r * 0.14, -0.5, 0, Math.PI * 2); g.fill();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    return {
      items: [], halves: [], drops: [], trail: [], popups: [],
      last: null, swipeCount: 0, swipeT: 0, blade: { x: W / 2, y: H / 2 }, keyBlade: false, kbUsed: false,
      score: 0, misses: 0, spawnT: 0.8, elapsed: 0, diff: difficultyFactor(api.ctx.difficulty), flash: 0,
      splats: [], fx: createFx(), dying: null, boom: null,
    };
  },
  onPointerDown(s, p) { s.last = { x: p.x, y: p.y }; s.blade = { x: p.x, y: p.y }; s.trail = [{ x: p.x, y: p.y, age: 0 }]; },
  onPointerMove(s, p, api) { if (api.pointer.down) cut(s, p.x, p.y, api); },
  onPointerUp(s, _p, api) { s.last = null; endSwipe(s, api); },
  onKeyDown(s, key) { if (key === " ") { s.keyBlade = true; s.kbUsed = true; s.last = { ...s.blade }; } },
  onKeyUp(s, key, api) { if (key === " ") { s.keyBlade = false; s.last = null; endSwipe(s, api); } },
  update(s, dt, api) {
    stepFx(s.fx, dt);
    for (const sp of s.splats) sp.life -= dt;
    s.splats = s.splats.filter((sp) => sp.life > 0);
    if (s.dying !== null) {
      // Slow-motion explosion: debris keeps drifting, nothing new spawns.
      const slow = dt * 0.25;
      s.flash = Math.max(0, s.flash - dt * 1.2);
      if (s.boom) s.boom.t += dt;
      for (const it of s.items) { it.vy += GRAVITY * slow; it.x += it.vx * slow; it.y += it.vy * slow; it.rot += it.vr * slow; }
      for (const d of s.drops) { d.vy += GRAVITY * 0.6 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
      s.drops = s.drops.filter((d) => d.life > 0);
      s.dying -= dt;
      if (s.dying <= 0) { s.dying = null; api.end({ score: s.score }); }
      return;
    }
    s.elapsed += dt;
    s.flash = Math.max(0, s.flash - dt * 2);
    // keyboard blade
    const mx = (api.held("ArrowRight") ? 1 : 0) - (api.held("ArrowLeft") ? 1 : 0);
    const my = (api.held("ArrowDown") ? 1 : 0) - (api.held("ArrowUp") ? 1 : 0);
    if (mx || my) {
      s.kbUsed = true;
      const nx = clamp(s.blade.x + mx * 620 * dt, 0, W), ny = clamp(s.blade.y + my * 620 * dt, 0, H);
      if (s.keyBlade) cut(s, nx, ny, api); else s.blade = { x: nx, y: ny };
      if (!api.pointer.down && !s.keyBlade) s.trail = [];
    }
    if (s.swipeCount > 0) { s.swipeT -= dt; if (s.swipeT <= 0) endSwipe(s, api); }

    s.spawnT -= dt;
    if (s.spawnT <= 0) {
      launch(s, api);
      s.spawnT = Math.max(0.75, 2 - s.elapsed / 45) / s.diff;
    }
    for (const it of s.items) {
      it.vy += GRAVITY * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.rot += it.vr * dt;
      if (!it.dead && it.vy > 0 && it.y > H + 50) {
        it.dead = true;
        if (!it.bomb) {
          s.misses++;
          s.popups.push({ x: clamp(it.x, 40, W - 40), y: H - 30, text: "MISS", life: 0.9, color: PALETTE.red });
          if (s.misses >= MAX_MISSES) { api.ctx.sound.play("lose"); api.end({ score: s.score }); return; }
          api.ctx.sound.play("error");
          shake(s.fx, 4);
        }
      }
    }
    s.items = s.items.filter((it) => !it.dead);
    for (const h of s.halves) { h.vy += GRAVITY * dt; h.x += h.vx * dt; h.y += h.vy * dt; h.rot += h.vr * dt; h.life -= dt; }
    s.halves = s.halves.filter((h) => h.life > 0 && h.y < H + 80);
    for (const d of s.drops) { d.vy += GRAVITY * 0.6 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
    s.drops = s.drops.filter((d) => d.life > 0);
    for (const t of s.trail) t.age += dt;
    s.trail = s.trail.filter((t) => t.age < 0.18).slice(-24);
    for (const p of s.popups) { p.y -= 40 * dt; p.life -= dt; }
    s.popups = s.popups.filter((p) => p.life > 0);
  },
  render(s, g) {
    const bg = g.createRadialGradient(W / 2, H * 0.4, 40, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, "#1c1840"); bg.addColorStop(1, PALETTE.bg);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(128,92,255,0.07)"; g.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }

    const [shx, shy] = shakeOffset(s.fx);
    g.save();
    g.translate(shx, shy);
    // Juice stains: a soft blob with a few droplets, fading out.
    for (const sp of s.splats) {
      g.globalAlpha = clamp(sp.life / 2.5, 0, 1) * 0.28;
      g.fillStyle = sp.color;
      g.beginPath(); g.ellipse(sp.x, sp.y, sp.r, sp.r * 0.8, sp.seed, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 5; i++) {
        const a = sp.seed + i * 1.3, d = sp.r * (1.15 + (i % 3) * 0.25);
        g.beginPath(); g.arc(sp.x + Math.cos(a) * d, sp.y + Math.sin(a) * d, 3 + (i % 2) * 2, 0, Math.PI * 2); g.fill();
      }
    }
    g.globalAlpha = 1;

    for (const h of s.halves) {
      const k = KINDS[h.kind];
      g.save(); g.translate(h.x, h.y); g.rotate(h.rot + (h.flip ? Math.PI : 0));
      g.globalAlpha = clamp(h.life, 0, 1);
      g.fillStyle = k.dark; g.beginPath(); g.arc(0, 0, k.r, 0, Math.PI); g.fill();
      g.fillStyle = k.flesh; g.beginPath(); g.ellipse(0, 1, k.r * 0.88, k.r * 0.22, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    for (const it of s.items) {
      g.save(); g.translate(it.x, it.y); g.rotate(it.rot);
      if (it.bomb) {
        g.fillStyle = "#1b1f2e"; g.shadowColor = PALETTE.red; g.shadowBlur = 18;
        g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.fill();
        g.shadowBlur = 0; g.strokeStyle = PALETTE.red; g.lineWidth = 3;
        g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(-6, -6); g.lineTo(6, 6); g.moveTo(6, -6); g.lineTo(-6, 6); g.stroke();
        g.strokeStyle = PALETTE.muted; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -22); g.quadraticCurveTo(8, -32, 14, -28); g.stroke();
        g.fillStyle = Math.floor(performance.now() / 90) % 2 ? PALETTE.amber : "#FFFFFF";
        g.beginPath(); g.arc(14, -28, 4, 0, Math.PI * 2); g.fill();
      } else drawFruit(g, KINDS[it.kind]);
      g.restore();
    }
    for (const d of s.drops) { g.globalAlpha = clamp(d.life * 2, 0, 1); g.fillStyle = d.color; g.beginPath(); g.arc(d.x, d.y, 3, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    if (s.boom) {
      // Expanding shockwave ring from the bomb.
      const k = clamp(s.boom.t / 0.6, 0, 1);
      g.strokeStyle = `rgba(255,200,61,${1 - k})`; g.lineWidth = 10 * (1 - k) + 2;
      g.beginPath(); g.arc(s.boom.x, s.boom.y, 20 + k * 220, 0, Math.PI * 2); g.stroke();
    }
    g.restore();

    // blade trail
    if (s.trail.length > 1) {
      g.lineCap = "round"; g.lineJoin = "round"; g.shadowColor = PALETTE.cyan; g.shadowBlur = 16;
      for (let i = 1; i < s.trail.length; i++) {
        const a = s.trail[i - 1], b = s.trail[i];
        const k = 1 - b.age / 0.18;
        g.strokeStyle = `rgba(200,245,255,${k})`; g.lineWidth = 2 + 7 * k * (i / s.trail.length);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      g.shadowBlur = 0;
    }
    if (s.kbUsed) {
      g.strokeStyle = s.keyBlade ? PALETTE.cyan : "rgba(150,158,179,0.6)"; g.lineWidth = 2;
      g.beginPath(); g.arc(s.blade.x, s.blade.y, 8, 0, Math.PI * 2); g.stroke();
    }
    g.font = "800 18px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (const p of s.popups) { g.globalAlpha = clamp(p.life * 1.5, 0, 1); g.fillStyle = p.color; g.fillText(p.text, clamp(p.x, 100, W - 100), p.y); }
    g.globalAlpha = 1;
    // HUD: misses as crosses
    for (let i = 0; i < MAX_MISSES; i++) {
      const x = W - 24 - i * 26, y = 22;
      g.strokeStyle = i < s.misses ? PALETTE.red : "rgba(150,158,179,0.35)"; g.lineWidth = 4; g.lineCap = "round";
      g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke();
    }
    if (s.flash > 0) { g.fillStyle = `rgba(255,77,109,${s.flash * 0.35})`; g.fillRect(0, 0, W, H); }
  },
});
