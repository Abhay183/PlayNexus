import { canvasGame, clamp, PALETTE, pick, rand, randInt, rectsOverlap, type CanvasApi } from "../engine/canvas-game";
import { burst, createFx, drawFx, popup, shake, shakeOffset, stepFx, type Fx } from "../engine/fx";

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
  fx: Fx; dustT: number;
  /** Seconds left in the crash moment before the run ends (null while running). */
  dying: number | null;
}

function jump(s: S, api: CanvasApi) {
  if (s.jumps >= 2 || s.dying !== null) return;
  s.vy = s.jumps === 0 ? JUMP : DJUMP;
  s.jumps++;
  if (s.jumps === 1) api.ctx.sound.play("jump");
  else {
    api.ctx.sound.tone(520, 140, { type: "square", volume: 0.28, slideTo: 1250 });
    // A ring of sparks pushes off from under the feet on the double jump.
    burst(s.fx, PX, s.y, { color: [PALETTE.cyan, "#ffffff"], count: 12, speed: [90, 200], angle: Math.PI / 2, spread: Math.PI * 1.1, gravity: 0, shape: "spark", life: [0.2, 0.35] });
  }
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
      fx: createFx(), dustT: 0, dying: null,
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
    stepFx(s.fx, dt);
    if (s.dying !== null) {
      // World stops; debris settles; then the results screen.
      for (const t of s.trail) t.life -= dt;
      s.trail = s.trail.filter((t) => t.life > 0);
      s.dying -= dt;
      if (s.dying <= 0) { s.dying = null; api.end({ score: s.score }); }
      return;
    }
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
      if (s.y >= GY) {
        const hard = s.vy > 700;
        s.y = GY; s.vy = 0; s.jumps = 0; snd.play("land");
        burst(s.fx, PX, GY, { color: ["rgba(255,77,154,0.8)", "rgba(201,207,240,0.7)"], count: hard ? 12 : 7, speed: [40, hard ? 170 : 110], angle: -Math.PI / 2, spread: Math.PI * 0.9, gravity: 320, size: [1.5, 3], life: [0.25, 0.45] });
      }
    }
    s.orbT = Math.max(0, s.orbT - dt);
    if (s.orbT === 0) s.orbChain = 0;
    s.run += dt * s.speed / 40;
    // Kick up a little dust behind the runner while on the ground.
    s.dustT -= dt;
    if (onGround && !s.ducking && s.dustT <= 0) {
      s.dustT = 0.09;
      burst(s.fx, PX - 10, GY - 2, { color: "rgba(201,207,240,0.45)", count: 1, speed: [40, 90], angle: Math.PI * 1.1, spread: 0.6, gravity: -30, size: [1.5, 2.5], life: [0.2, 0.35] });
    }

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
      if (rectsOverlap(me, box)) {
        snd.play("explode"); snd.play("lose");
        shake(s.fx, 11);
        const cy = s.y - ph / 2;
        burst(s.fx, PX, cy, { color: [PALETTE.cyan, PALETTE.violet, "#ffffff"], count: 26, speed: [80, 320], gravity: 700, size: [2, 4.5], life: [0.5, 0.9] });
        burst(s.fx, PX + 10, cy, { color: [PALETTE.amber, "#FF4D9A"], count: 10, speed: [150, 300], gravity: 0, shape: "spark", life: [0.2, 0.4] });
        s.dying = 0.85;
        return;
      }
    }
    for (const o of s.orbs) {
      if (Math.abs(o.x - PX) < 22 && o.y > me.y - 12 && o.y < me.y + me.h + 12) {
        o.taken = true; s.orbPts += 5; s.pops.push({ x: o.x, y: o.y, life: 0.4 });
        burst(s.fx, o.x, o.y, { color: [PALETTE.cyan, "#ffffff"], count: 6, speed: [40, 120], gravity: 0, shape: "spark", life: [0.15, 0.3] });
        popup(s.fx, o.x, o.y - 18, "+5", PALETTE.cyan, 14);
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
      if (Math.floor(score / 250) > Math.floor(s.score / 250)) {
        snd.play("levelup");
        popup(s.fx, W / 2, 90, `${Math.floor(score / 250) * 250}!`, PALETTE.amber, 26);
      }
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

    const [shx, shy] = shakeOffset(s.fx);
    g.save();
    g.translate(shx, shy);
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
    // Once the runner has shattered, only its debris is drawn.
    if (s.dying === null) {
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
    }
    drawFx(g, s.fx);
    g.restore();

    // HUD: speed meter
    const k = clamp((s.speed - 300) / (MAX_SPEED - 300), 0, 1);
    g.fillStyle = "rgba(9,11,20,0.6)"; g.beginPath(); g.roundRect(14, 14, 150, 10, 5); g.fill();
    g.fillStyle = k > 0.75 ? PALETTE.red : PALETTE.cyan; g.beginPath(); g.roundRect(14, 14, 150 * Math.max(0.05, k), 10, 5); g.fill();
    g.fillStyle = PALETTE.muted; g.font = "600 12px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "top";
    g.fillText(`SPEED  •  ${s.jumps < 2 && s.y < GY ? "DOUBLE JUMP READY" : `${Math.floor(s.dist / 10)} m`}`, 14, 30);
  },
});
