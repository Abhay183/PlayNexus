import { canvasGame, clamp, PALETTE, pick, rand, randInt, rectsOverlap, type CanvasApi } from "../engine/canvas-game";

/** Neon Dash – synthwave endless runner: jump, double-jump, duck and collect orbs. */
const W = 800;
const H = 400;
const GY = 340;
const PX = 150;
const GRAVITY = 1900;
const JUMP = -640;
const DJUMP = -560;
const STAND_H = 52;
const DUCK_H = 28;
const BAR_CLEAR = 42;
const MAX_SPEED = 950;

type Kind = "block" | "spike" | "bar";
interface Obstacle { kind: Kind; x: number; w: number; h: number }
interface Orb { x: number; y: number; taken: boolean }
interface Trail { x: number; y: number; h: number; life: number }
interface Pop { x: number; y: number; life: number }
interface S {
  y: number; vy: number; jumps: number; ducking: boolean; pointerDuck: boolean;
  speed: number; accel: number; dist: number; orbPts: number; score: number; nextAt: number;
  obstacles: Obstacle[]; orbs: Orb[]; trail: Trail[]; pops: Pop[]; run: number; scroll: number;
  /** Orbs collected in quick succession (sound pitch only) and time left to extend the chain. */
  orbChain: number; orbT: number;
}

function jump(s: S, api: CanvasApi) {
  if (s.jumps >= 2) return;
  s.vy = s.jumps === 0 ? JUMP : DJUMP;
  s.jumps++;
  if (s.jumps === 1) api.ctx.sound.play("jump");
  else api.ctx.sound.tone(520, 140, { type: "square", volume: 0.28, slideTo: 1250 });
}

function spawn(s: S, x: number) {
  const kind: Kind = s.dist < 1500 ? pick(["block", "spike"] as const) : pick(["block", "spike", "bar", "block", "bar"] as const);
  if (kind === "block") s.obstacles.push({ kind, x, w: rand(34, 70), h: rand(34, 56) });
  else if (kind === "spike") s.obstacles.push({ kind, x, w: randInt(2, 3) * 22, h: rand(38, 62) });
  else s.obstacles.push({ kind, x, w: rand(60, 110), h: GY - BAR_CLEAR });
  if (Math.random() < 0.55) {
    const n = randInt(3, 5);
    const baseY = kind === "bar" ? GY - 16 : GY - rand(90, 150);
    for (let i = 0; i < n; i++) s.orbs.push({ x: x + 160 + i * 34, y: baseY, taken: false });
  }
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const d = api.ctx.difficulty;
    return {
      y: GY, vy: 0, jumps: 0, ducking: false, pointerDuck: false,
      speed: d === "EASY" ? 340 : d === "HARD" ? 440 : 380,
      accel: d === "EASY" ? 9 : d === "HARD" ? 16 : 12,
      dist: 0, orbPts: 0, score: 0, nextAt: W + 200,
      obstacles: [], orbs: [], trail: [], pops: [], run: 0, scroll: 0, orbChain: 0, orbT: 0,
    };
  },
  onKeyDown(s, key, api) { if (key === " " || key === "ArrowUp" || key === "w" || key === "W") jump(s, api); },
  onPointerDown(s, p, api) {
    if (p.y > H * 0.65) s.pointerDuck = true;
    else jump(s, api);
  },
  onPointerUp(s) { s.pointerDuck = false; },
  update(s, dt, api) {
    const snd = api.ctx.sound;
    s.speed = Math.min(MAX_SPEED, s.speed + s.accel * dt);
    const move = s.speed * dt;
    s.dist += move;
    s.scroll += move;
    const downHeld = api.held("ArrowDown", "s", "S") || s.pointerDuck;

    // physics
    const onGround = s.y >= GY && s.vy >= 0;
    const wasDucking = s.ducking;
    s.ducking = downHeld && onGround;
    if (s.ducking && !wasDucking) snd.tone(300, 70, { type: "triangle", volume: 0.18, slideTo: 180 });
    if (!onGround || s.vy < 0) {
      s.vy += GRAVITY * (downHeld ? 2.4 : 1) * dt;
      s.y += s.vy * dt;
      if (s.y >= GY) { s.y = GY; s.vy = 0; s.jumps = 0; snd.play("land"); }
    }
    s.orbT = Math.max(0, s.orbT - dt);
    if (s.orbT === 0) s.orbChain = 0;
    s.run += dt * s.speed / 40;

    // spawning (gap scales with speed so reaction time stays fair)
    s.nextAt -= move;
    if (s.nextAt <= W) {
      spawn(s, W + 40);
      s.nextAt = W + rand(380, 620) * Math.sqrt(s.speed / 380);
    }
    for (const o of s.obstacles) o.x -= move;
    for (const o of s.orbs) o.x -= move;
    s.obstacles = s.obstacles.filter((o) => o.x + o.w > -20);
    s.orbs = s.orbs.filter((o) => o.x > -20 && !o.taken);

    // collisions
    const ph = s.ducking ? DUCK_H : STAND_H;
    const pw = s.ducking ? 36 : 26;
    const me = { x: PX - pw / 2 + 3, y: s.y - ph + 3, w: pw - 6, h: ph - 4 };
    for (const o of s.obstacles) {
      const box = o.kind === "bar" ? { x: o.x, y: 0, w: o.w, h: o.h } : o.kind === "spike" ? { x: o.x + 5, y: GY - o.h + 10, w: o.w - 10, h: o.h - 10 } : { x: o.x, y: GY - o.h, w: o.w, h: o.h };
      if (rectsOverlap(me, box)) { snd.play("explode"); snd.play("lose"); api.end({ score: s.score }); return; }
    }
    for (const o of s.orbs) {
      if (Math.abs(o.x - PX) < 22 && o.y > me.y - 12 && o.y < me.y + me.h + 12) {
        o.taken = true; s.orbPts += 5; s.pops.push({ x: o.x, y: o.y, life: 0.4 });
        // Each orb in a quick run sounds a whole tone higher (capped at an octave).
        s.orbChain = Math.min(s.orbChain + 1, 7);
        s.orbT = 0.6;
        snd.tone(988 * 2 ** (((s.orbChain - 1) * 2) / 12), 70, { type: "triangle", volume: 0.3 });
      }
    }
    for (const p of s.pops) p.life -= dt;
    s.pops = s.pops.filter((p) => p.life > 0);
    s.trail.push({ x: PX, y: s.y, h: ph, life: 0.25 });
    for (const t of s.trail) { t.x -= move; t.life -= dt; }
    s.trail = s.trail.filter((t) => t.life > 0);

    const score = Math.floor(s.dist / 40) + s.orbPts;
    if (score !== s.score) {
      if (Math.floor(score / 250) > Math.floor(s.score / 250)) snd.play("levelup");
      s.score = score; api.setScore(score);
    }
  },
  render(s, g) {
    const sky = g.createLinearGradient(0, 0, 0, GY);
    sky.addColorStop(0, "#090B14"); sky.addColorStop(0.55, "#1d1145"); sky.addColorStop(1, "#4b1a5e");
    g.fillStyle = sky; g.fillRect(0, 0, W, GY);
    // sun
    const sun = g.createLinearGradient(0, 120, 0, 280);
    sun.addColorStop(0, PALETTE.amber); sun.addColorStop(1, "#FF4D9A");
    g.save();
    g.shadowColor = "#FF4D9A"; g.shadowBlur = 40; g.fillStyle = sun;
    g.beginPath(); g.arc(W * 0.68, 250, 105, Math.PI, 0); g.fill();
    g.restore();
    g.fillStyle = "#2c1352";
    for (let i = 0; i < 6; i++) g.fillRect(W * 0.68 - 110, 200 + i * 9, 220, 2 + i * 0.8);
    // mountains (parallax)
    for (let layer = 0; layer < 2; layer++) {
      const off = (s.scroll * (layer ? 0.1 : 0.04)) % 200;
      g.fillStyle = layer ? "#170e33" : "#241550";
      g.beginPath(); g.moveTo(0, GY);
      for (let k = 0; k <= W / 100 + 2; k++) g.lineTo(k * 100 - off, GY - (layer ? 40 : 100) - (k % 2 === 0 ? 40 : 0));
      g.lineTo(W, GY); g.closePath(); g.fill();
    }
    // floor grid
    g.fillStyle = "#0c0820"; g.fillRect(0, GY, W, H - GY);
    g.strokeStyle = "rgba(255,77,154,0.45)"; g.lineWidth = 1;
    for (let i = 1; i < 6; i++) { const y = GY + (i * i * (H - GY)) / 25; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const vOff = s.scroll % 60;
    for (let x = -vOff - 600; x < W + 600; x += 60) { g.beginPath(); g.moveTo(x, GY); g.lineTo(PX + (x - PX) * 3, H); g.stroke(); }
    g.strokeStyle = PALETTE.cyan; g.lineWidth = 2; g.shadowColor = PALETTE.cyan; g.shadowBlur = 12;
    g.beginPath(); g.moveTo(0, GY); g.lineTo(W, GY); g.stroke(); g.shadowBlur = 0;

    // obstacles
    for (const o of s.obstacles) {
      if (o.kind === "block") {
        g.fillStyle = "#1b1440"; g.strokeStyle = PALETTE.violet; g.lineWidth = 2; g.shadowColor = PALETTE.violet; g.shadowBlur = 14;
        g.beginPath(); g.roundRect(o.x, GY - o.h, o.w, o.h, 4); g.fill(); g.stroke();
        g.shadowBlur = 0; g.fillStyle = "rgba(128,92,255,0.35)"; g.fillRect(o.x + 4, GY - o.h + 4, o.w - 8, 4);
      } else if (o.kind === "spike") {
        g.fillStyle = PALETTE.red; g.shadowColor = PALETTE.red; g.shadowBlur = 14;
        const n = Math.round(o.w / 22);
        g.beginPath();
        for (let i = 0; i < n; i++) { g.moveTo(o.x + i * 22, GY); g.lineTo(o.x + i * 22 + 11, GY - o.h); g.lineTo(o.x + i * 22 + 22, GY); }
        g.fill(); g.shadowBlur = 0;
      } else {
        g.fillStyle = "rgba(255,181,71,0.12)"; g.fillRect(o.x, 0, o.w, o.h);
        g.fillStyle = PALETTE.amber; g.shadowColor = PALETTE.amber; g.shadowBlur = 16;
        g.fillRect(o.x, o.h - 10, o.w, 10);
        g.fillRect(o.x, 0, 4, o.h); g.fillRect(o.x + o.w - 4, 0, 4, o.h);
        g.shadowBlur = 0; g.fillStyle = PALETTE.bg;
        for (let x = o.x + 6; x < o.x + o.w - 10; x += 16) { g.beginPath(); g.moveTo(x, o.h - 10); g.lineTo(x + 8, o.h - 10); g.lineTo(x + 4, o.h); g.lineTo(x - 4, o.h); g.fill(); }
      }
    }
    // orbs
    const pulse = 1 + Math.sin(performance.now() / 120) * 0.15;
    g.fillStyle = PALETTE.cyan; g.shadowColor = PALETTE.cyan; g.shadowBlur = 14;
    for (const o of s.orbs) { g.beginPath(); g.arc(o.x, o.y, 6 * pulse, 0, Math.PI * 2); g.fill(); }
    g.shadowBlur = 0;
    for (const p of s.pops) { g.strokeStyle = `rgba(0,212,255,${p.life * 2.5})`; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, 8 + (0.4 - p.life) * 50, 0, Math.PI * 2); g.stroke(); }

    // runner trail + body
    for (const t of s.trail) { g.fillStyle = `rgba(128,92,255,${t.life * 1.2})`; g.fillRect(t.x - 10, t.y - t.h, 20, t.h); }
    const ph = s.ducking ? DUCK_H : STAND_H;
    const pw = s.ducking ? 36 : 26;
    g.save();
    g.translate(PX, s.y);
    const body = g.createLinearGradient(0, -ph, 0, 0);
    body.addColorStop(0, PALETTE.cyan); body.addColorStop(1, PALETTE.violet);
    g.fillStyle = body; g.shadowColor = PALETTE.cyan; g.shadowBlur = 18;
    g.beginPath(); g.roundRect(-pw / 2, -ph, pw, ph - 10, 9); g.fill();
    g.shadowBlur = 0; g.fillStyle = PALETTE.bg;
    g.beginPath(); g.roundRect(-pw / 2 + 8, -ph + 6, pw - 10, 8, 4); g.fill();
    g.fillStyle = PALETTE.text; g.fillRect(pw / 2 - 8, -ph + 8, 4, 4);
    // legs
    const air = s.y < GY;
    const a = air ? 0.6 : Math.sin(s.run) * 0.8;
    g.strokeStyle = PALETTE.text; g.lineWidth = 4; g.lineCap = "round";
    g.beginPath(); g.moveTo(-4, -10); g.lineTo(-4 + Math.sin(a) * 9, -1);
    g.moveTo(4, -10); g.lineTo(4 - Math.sin(a) * 9, -1); g.stroke();
    g.restore();

    // HUD: speed meter
    const k = clamp((s.speed - 300) / (MAX_SPEED - 300), 0, 1);
    g.fillStyle = "rgba(9,11,20,0.6)"; g.beginPath(); g.roundRect(14, 14, 150, 10, 5); g.fill();
    g.fillStyle = k > 0.75 ? PALETTE.red : PALETTE.cyan; g.beginPath(); g.roundRect(14, 14, 150 * Math.max(0.05, k), 10, 5); g.fill();
    g.fillStyle = PALETTE.muted; g.font = "600 12px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "top";
    g.fillText(`SPEED  •  ${s.jumps < 2 && s.y < GY ? "DOUBLE JUMP READY" : `${Math.floor(s.dist / 10)} m`}`, 14, 30);
  },
});
