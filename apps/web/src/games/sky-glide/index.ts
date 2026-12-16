import { canvasGame, clamp, PALETTE, rand, type CanvasApi } from "../engine/canvas-game";
import { burst, createFx, drawFx, popup, shake, shakeOffset, stepFx, type Fx } from "../engine/fx";

/** Sky Glide – guide a paper glider through gaps between neon towers. One button. */
const W = 360;
const H = 640;
const GROUND = H - 50;
const GX = 100;
const TOWER_W = 64;
const SPACING = 220;
const GRAVITY = 1150;
const FLAP = -360;

interface Tower { x: number; gapY: number; passed: boolean; hue: string; close?: boolean }
interface Building { x: number; w: number; h: number; layer: number }
interface Trail { x: number; y: number; life: number }
interface S {
  y: number; vy: number; started: boolean;
  towers: Tower[]; city: Building[]; trail: Trail[];
  speed: number; gap: number; score: number; scroll: number; flash: number;
  fx: Fx;
  /** Crash moment: seconds left before the run ends, and the glider's tumble spin (null while flying). */
  dying: number | null; spin: number;
}

const HUES = [PALETTE.violet, PALETTE.cyan, "#FF7AD9"];

function addTower(s: S, x: number) {
  const margin = 70;
  const prev = s.towers[s.towers.length - 1];
  const lo = margin + s.gap / 2, hi = GROUND - margin - s.gap / 2;
  const center = prev ? clamp(prev.gapY + rand(-170, 170), lo, hi) : (lo + hi) / 2;
  s.towers.push({ x, gapY: center, passed: false, hue: HUES[s.towers.length % HUES.length] });
}

function flap(s: S, api: CanvasApi) {
  if (s.dying !== null) return;
  s.started = true;
  // A little puff of air under the wings.
  burst(s.fx, GX - 10, s.y + 6, { color: ["rgba(201,207,240,0.9)", "rgba(0,212,255,0.7)"], count: 6, speed: [30, 90], angle: Math.PI * 0.65, spread: 1.2, life: [0.25, 0.45], gravity: 40, size: [1.5, 3] });
  s.vy = FLAP;
  // Soft flutter with a little pitch wobble so rapid flaps don't sound identical.
  const f = 420 + Math.random() * 60;
  api.ctx.sound.tone(f, 90, { type: "triangle", volume: 0.25, slideTo: f * 1.6 });
}

function drawTower(g: CanvasRenderingContext2D, x: number, top: number, bottom: number, hue: string, capDown: boolean) {
  const grad = g.createLinearGradient(x, 0, x + TOWER_W, 0);
  grad.addColorStop(0, "#1b2140"); grad.addColorStop(0.5, "#252c52"); grad.addColorStop(1, "#141932");
  g.fillStyle = grad;
  g.fillRect(x, top, TOWER_W, bottom - top);
  // windows
  g.fillStyle = "rgba(255,181,71,0.55)";
  for (let wy = top + 14; wy < bottom - 10; wy += 22) {
    for (let wx = 10; wx < TOWER_W - 10; wx += 16) if (((wx * 7 + wy * 3) | 0) % 5 !== 0) g.fillRect(x + wx, wy, 6, 9);
  }
  // neon edge cap at the gap
  const capY = capDown ? bottom - 10 : top;
  g.shadowColor = hue; g.shadowBlur = 16; g.fillStyle = hue;
  g.beginPath(); g.roundRect(x - 5, capY, TOWER_W + 10, 10, 4); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = hue; g.globalAlpha = 0.6; g.lineWidth = 1.5;
  g.strokeRect(x + 0.75, top, TOWER_W - 1.5, bottom - top);
  g.globalAlpha = 1;
}

function crash(s: S, api: CanvasApi, sound: "hit" | "thud") {
  api.ctx.sound.play(sound);
  api.ctx.sound.play("lose");
  shake(s.fx, 9);
  // Paper scraps and a few sparks where it hit.
  burst(s.fx, GX, s.y, { color: ["#F7F8FC", "#C9CFF0", PALETTE.cyan], count: 18, speed: [60, 220], gravity: 380, size: [1.5, 3.5], life: [0.5, 0.9] });
  burst(s.fx, GX + 10, s.y, { color: [PALETTE.amber, "#ffffff"], count: 8, speed: [120, 260], gravity: 200, shape: "spark", life: [0.2, 0.4] });
  s.vy = Math.min(s.vy, -120);
  s.dying = 0.8;
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const d = api.ctx.difficulty;
    const s: S = {
      y: H * 0.42, vy: 0, started: false, towers: [], city: [], trail: [],
      speed: d === "EASY" ? 135 : d === "HARD" ? 185 : 155,
      gap: d === "EASY" ? 190 : d === "HARD" ? 150 : 168,
      score: 0, scroll: 0, flash: 0, fx: createFx(), dying: null, spin: 0,
    };
    for (let i = 0; i < 4; i++) addTower(s, W + 120 + i * SPACING);
    for (let layer = 0; layer < 2; layer++) {
      let x = 0;
      while (x < W + 80) { const w = rand(30, 70); s.city.push({ x, w, h: rand(60, 200) * (layer ? 0.6 : 1), layer }); x += w + rand(2, 8); }
    }
    return s;
  },
  onKeyDown(s, key, api) { if (key === " " || key === "ArrowUp" || key === "w" || key === "W") flap(s, api); },
  onPointerDown(s, _p, api) { flap(s, api); },
  update(s, dt, api) {
    s.flash = Math.max(0, s.flash - dt);
    stepFx(s.fx, dt);
    if (s.dying !== null) {
      // Tumble down to the ground, then end the run.
      s.vy = Math.min(s.vy + GRAVITY * dt, 700);
      s.y = Math.min(GROUND - 8, s.y + s.vy * dt);
      s.spin += dt * 9;
      s.dying -= dt;
      if (s.dying <= 0) { s.dying = null; api.end({ score: s.score }); }
      return;
    }
    const t = performance.now() / 1000;
    if (!s.started) { s.y = H * 0.42 + Math.sin(t * 3) * 8; return; }
    s.vy = Math.min(s.vy + GRAVITY * dt, 620);
    s.y += s.vy * dt;
    if (s.y < 12) {
      if (s.vy < -120) api.ctx.sound.tone(220, 40, { type: "triangle", volume: 0.15 });
      s.y = 12; s.vy = Math.max(0, s.vy);
    }
    const move = s.speed * dt;
    s.scroll += move;
    for (const tw of s.towers) tw.x -= move;
    for (const b of s.city) {
      b.x -= move * (b.layer ? 0.15 : 0.35);
      if (b.x + b.w < 0) b.x += W + 120;
    }
    if (s.towers[0].x + TOWER_W < -10) { s.towers.shift(); addTower(s, s.towers[s.towers.length - 1].x + SPACING); }
    s.trail.push({ x: GX - 14, y: s.y + 2, life: 0.5 });
    for (const p of s.trail) { p.x -= move; p.life -= dt; }
    s.trail = s.trail.filter((p) => p.life > 0);

    // scoring + collision (glider hitbox approx 26x14 around its centre)
    const hx = GX - 13, hy = s.y - 7, hw = 26, hh = 14;
    for (const tw of s.towers) {
      if (!tw.passed && tw.x + TOWER_W < hx) {
        tw.passed = true;
        s.score++;
        s.flash = 0.25;
        const cy = tw.gapY;
        burst(s.fx, tw.x + TOWER_W / 2, cy, { color: [tw.hue, "#ffffff"], count: 10, speed: [50, 160], gravity: 0, shape: "spark", life: [0.25, 0.5] });
        popup(s.fx, GX + 28, s.y - 22, tw.close ? "Close one! +1" : "+1", tw.close ? PALETTE.amber : "#ffffff", tw.close ? 15 : 17);
        api.setScore(s.score);
        // Ascending notes within each block of five, then a level-up chime as the pace increases.
        if (s.score % 5 === 0) api.ctx.sound.play("levelup");
        else api.ctx.sound.tone(784 * 2 ** ((((s.score % 5) - 1) * 2) / 12), 110, { type: "triangle", volume: 0.35 });
        if (tw.close) api.ctx.sound.play("swipe");
        if (s.score % 5 === 0) { s.speed = Math.min(s.speed + 8, 280); s.gap = Math.max(s.gap - 4, 130); }
      }
      const inX = hx + hw > tw.x - 5 && hx < tw.x + TOWER_W + 5;
      const top = tw.gapY - s.gap / 2, bot = tw.gapY + s.gap / 2;
      if (inX && (hy < top || hy + hh > bot)) { crash(s, api, "hit"); return; }
      if (inX && Math.min(hy - top, bot - (hy + hh)) < 10) tw.close = true; // near miss: skimmed the gap edge
    }
    if (s.y + 7 >= GROUND) crash(s, api, "thud");
  },
  render(s, g) {
    const [shx, shy] = shakeOffset(s.fx);
    g.save();
    g.translate(shx, shy);
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0b0f2a"); sky.addColorStop(0.6, "#2a1450"); sky.addColorStop(1, "#4a1d5c");
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // moon + stars
    g.fillStyle = "rgba(247,248,252,0.7)";
    const tw0 = performance.now() / 1000;
    for (let i = 0; i < 40; i++) {
      g.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(tw0 * (0.6 + (i % 5) * 0.3) + i)); // gentle twinkle
      g.fillRect((i * 97 + 13) % W, (i * 53) % 300, 1.5, 1.5);
    }
    g.globalAlpha = 1;
    g.shadowColor = PALETTE.amber; g.shadowBlur = 40; g.fillStyle = "#FFE3B0";
    g.beginPath(); g.arc(W - 70, 110, 34, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // parallax skyline
    for (const b of s.city) {
      g.fillStyle = b.layer ? "rgba(128,92,255,0.18)" : "rgba(20,16,48,0.85)";
      g.fillRect(b.x, GROUND - b.h, b.w, b.h);
      if (!b.layer) { g.fillStyle = "rgba(0,212,255,0.25)"; g.fillRect(b.x, GROUND - b.h, b.w, 2); }
    }
    for (const tw of s.towers) {
      drawTower(g, tw.x, -10, tw.gapY - s.gap / 2, tw.hue, true);
      drawTower(g, tw.x, tw.gapY + s.gap / 2, GROUND, tw.hue, false);
    }
    // ground
    const gg = g.createLinearGradient(0, GROUND, 0, H);
    gg.addColorStop(0, "#1a1240"); gg.addColorStop(1, PALETTE.bg);
    g.fillStyle = gg; g.fillRect(0, GROUND, W, H - GROUND);
    g.strokeStyle = "rgba(0,212,255,0.6)"; g.lineWidth = 2; g.shadowColor = PALETTE.cyan; g.shadowBlur = 10;
    g.beginPath(); g.moveTo(0, GROUND); g.lineTo(W, GROUND); g.stroke(); g.shadowBlur = 0;
    g.strokeStyle = "rgba(128,92,255,0.35)"; g.lineWidth = 1;
    for (let x = -(s.scroll % 30); x < W; x += 30) { g.beginPath(); g.moveTo(x, GROUND); g.lineTo(x - 30, H); g.stroke(); }

    // trail
    for (const p of s.trail) { g.fillStyle = `rgba(0,212,255,${p.life * 0.8})`; g.beginPath(); g.arc(p.x, p.y, 2.5 * p.life + 0.5, 0, Math.PI * 2); g.fill(); }
    // paper glider
    g.save();
    g.translate(GX, s.y);
    g.rotate(s.dying !== null ? s.spin : clamp(s.vy / 900, -0.45, 0.7));
    g.shadowColor = PALETTE.cyan; g.shadowBlur = 14;
    g.fillStyle = "#F7F8FC";
    g.beginPath(); g.moveTo(18, 0); g.lineTo(-16, -11); g.lineTo(-8, 0); g.closePath(); g.fill();
    g.fillStyle = "#C9CFF0";
    g.beginPath(); g.moveTo(18, 0); g.lineTo(-8, 0); g.lineTo(-14, 9); g.closePath(); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = PALETTE.violet; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(18, 0); g.lineTo(-8, 0); g.stroke();
    g.restore();

    drawFx(g, s.fx);
    g.restore();
    if (s.flash > 0) { g.fillStyle = `rgba(0,212,255,${s.flash * 0.25})`; g.fillRect(0, 0, W, H); }
    if (!s.started) {
      g.fillStyle = PALETTE.text; g.font = "600 16px system-ui, sans-serif"; g.textAlign = "center";
      g.globalAlpha = 0.6 + Math.sin(performance.now() / 250) * 0.3;
      g.fillText("Tap / Space to glide", W / 2, H * 0.6);
      g.globalAlpha = 1;
    }
  },
});
