import { canvasGame, clamp, PALETTE, rand } from "../engine/canvas-game";
import type { SoundApi } from "../types";

/** Brick Blitz – breakout with multi-hit bricks, power-ups and rotating layouts. */
const W = 480;
const H = 640;
const COLS = 10;
const BW = 42;
const BH = 18;
const GAP = 4;
const LEFT = (W - (COLS * BW + (COLS - 1) * GAP)) / 2;
const TOP = 90;
const PADDLE_Y = 590;
const PADDLE_H = 14;
const BASE_PW = 86;
const BALL_R = 7;

interface Ball { x: number; y: number; vx: number; vy: number; stuck: boolean }
interface Brick { x: number; y: number; hp: number; max: number; color: string }
interface Drop { x: number; y: number; kind: "wide" | "multi" }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface S {
  px: number;
  pw: number;
  wideT: number;
  target: number | null;
  balls: Ball[];
  bricks: Brick[];
  drops: Drop[];
  sparks: Spark[];
  lives: number;
  level: number;
  score: number;
  speed: number;
  banner: number;
  /** Bricks broken since the ball last touched the paddle (drives the rising pitch). */
  chain: number;
}

const ROW_COLORS = [PALETTE.red, PALETTE.amber, PALETTE.green, PALETTE.cyan, PALETTE.violet, "#FF7AD9"];

/** Each layout returns hp (0 = empty, 1, 2) for a grid cell. */
const LAYOUTS: ((r: number, c: number) => number)[] = [
  (r) => (r < 2 ? 2 : 1),
  (r, c) => (Math.abs(c - 4.5) <= r * 0.75 + 0.5 ? (r === 5 ? 2 : 1) : 0),
  (r, c) => ((r + c) % 2 === 0 ? 2 : 1),
  (r, c) => (c === 0 || c === 9 || r === 0 || r === 6 ? 2 : (c + r) % 3 === 0 ? 0 : 1),
  (r, c) => (Math.abs(c - 4.5) + Math.abs(r - 3) < 5 ? (Math.abs(c - 4.5) + Math.abs(r - 3) < 2 ? 2 : 1) : 0),
  (r, c) => (c % 3 === 1 ? 0 : r % 2 === 0 ? 2 : 1),
];

function buildLevel(level: number): Brick[] {
  const layout = LAYOUTS[(level - 1) % LAYOUTS.length];
  const rows = Math.min(8, 6 + Math.floor((level - 1) / LAYOUTS.length));
  const bricks: Brick[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      const hp = layout(r, c);
      if (hp > 0) bricks.push({ x: LEFT + c * (BW + GAP), y: TOP + r * (BH + GAP), hp, max: hp, color: ROW_COLORS[r % ROW_COLORS.length] });
    }
  }
  return bricks;
}

/** Per-effect cooldowns so multi-ball and sub-stepped collisions never stack the same sound. */
const lastSfx = new Map<string, number>();
function ready(key: string, ms: number) {
  const now = performance.now();
  if (now - (lastSfx.get(key) ?? -Infinity) < ms) return false;
  lastSfx.set(key, now);
  return true;
}

const stuckBall = (px: number): Ball => ({ x: px, y: PADDLE_Y - BALL_R - 1, vx: 0, vy: 0, stuck: true });

function burst(s: S, x: number, y: number, color: string, n: number) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const v = rand(60, 220);
    s.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.6), color });
  }
}

function launch(s: S, sound: SoundApi) {
  if (s.balls.some((b) => b.stuck)) sound.tone(330, 110, { type: "sine", volume: 0.4, slideTo: 880 });
  for (const b of s.balls) {
    if (!b.stuck) continue;
    const a = rand(-0.35, 0.35);
    b.stuck = false;
    b.vx = Math.sin(a) * s.speed;
    b.vy = -Math.cos(a) * s.speed;
  }
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const speed = 340 * (api.ctx.difficulty === "EASY" ? 0.85 : api.ctx.difficulty === "HARD" ? 1.2 : 1);
    return {
      px: W / 2, pw: BASE_PW, wideT: 0, target: null, balls: [stuckBall(W / 2)], bricks: buildLevel(1),
      drops: [], sparks: [], lives: 3, level: 1, score: 0, speed, banner: 1.5, chain: 0,
    };
  },
  onKeyDown(s, key, api) {
    if (key === " " || key === "ArrowUp") launch(s, api.ctx.sound);
    if (key === "ArrowLeft" || key === "ArrowRight") s.target = null;
  },
  onPointerDown(s, p, api) { s.target = p.x; launch(s, api.ctx.sound); },
  onPointerMove(s, p) { s.target = p.x; },
  update(s, dt, api) {
    const snd = api.ctx.sound;
    s.banner = Math.max(0, s.banner - dt);
    // paddle
    const dir = (api.held("ArrowRight", "d", "D") ? 1 : 0) - (api.held("ArrowLeft", "a", "A") ? 1 : 0);
    if (dir) s.px += dir * 560 * dt;
    else if (s.target !== null) s.px += clamp(s.target - s.px, -900 * dt, 900 * dt);
    if (s.wideT > 0) {
      s.wideT -= dt;
      if (s.wideT <= 0) { s.pw = BASE_PW; snd.tone(520, 220, { type: "triangle", volume: 0.3, slideTo: 260 }); }
    }
    s.px = clamp(s.px, s.pw / 2, W - s.pw / 2);

    // balls (sub-stepped to avoid tunnelling through bricks)
    const wall = () => { if (ready("wall", 70)) snd.tone(300, 35, { type: "triangle", volume: 0.18 }); };
    for (const b of s.balls) {
      if (b.stuck) { b.x = s.px; b.y = PADDLE_Y - BALL_R - 1; continue; }
      const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 5));
      const sdt = dt / steps;
      for (let i = 0; i < steps; i++) {
        b.x += b.vx * sdt;
        b.y += b.vy * sdt;
        if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx); wall(); }
        if (b.x > W - BALL_R) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx); wall(); }
        if (b.y < BALL_R + 40) { b.y = BALL_R + 40; b.vy = Math.abs(b.vy); wall(); }
        // paddle
        if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H && Math.abs(b.x - s.px) <= s.pw / 2 + BALL_R) {
          const off = clamp((b.x - s.px) / (s.pw / 2), -1, 1);
          const a = off * 1.05;
          const sp = Math.hypot(b.vx, b.vy);
          b.vx = Math.sin(a) * sp;
          b.vy = -Math.cos(a) * sp;
          b.y = PADDLE_Y - BALL_R;
          s.chain = 0;
          if (ready("paddle", 70)) snd.play("bounce");
        }
        // bricks: resolve at most one per sub-step
        for (let k = 0; k < s.bricks.length; k++) {
          const br = s.bricks[k];
          const nx = clamp(b.x, br.x, br.x + BW);
          const ny = clamp(b.y, br.y, br.y + BH);
          const dx = b.x - nx, dy = b.y - ny;
          if (dx * dx + dy * dy > BALL_R * BALL_R) continue;
          const overX = Math.min(b.x + BALL_R - br.x, br.x + BW - (b.x - BALL_R));
          const overY = Math.min(b.y + BALL_R - br.y, br.y + BH - (b.y - BALL_R));
          if (overX < overY) b.vx = b.x < br.x + BW / 2 ? -Math.abs(b.vx) : Math.abs(b.vx);
          else b.vy = b.y < br.y + BH / 2 ? -Math.abs(b.vy) : Math.abs(b.vy);
          br.hp--;
          if (br.hp <= 0) {
            s.bricks.splice(k, 1);
            s.score += 10 * br.max;
            burst(s, br.x + BW / 2, br.y + BH / 2, br.color, 12);
            s.chain++;
            if (ready("brick", 55)) {
              // Semitone up per brick broken without touching the paddle (capped at two octaves).
              const f = 330 * 2 ** (Math.min(s.chain - 1, 24) / 12);
              snd.tone(f, 80, { type: "square", volume: s.balls.length > 1 ? 0.22 : 0.3, slideTo: f * 1.5 });
            }
            if (s.chain === 8 || s.chain === 16) snd.play("combo");
            if (Math.random() < 0.12) {
              s.drops.push({ x: br.x + BW / 2, y: br.y + BH / 2, kind: Math.random() < 0.5 ? "wide" : "multi" });
              if (ready("drop", 120)) snd.play("pop");
            }
          } else {
            s.score += 5;
            burst(s, b.x, b.y, PALETTE.text, 5);
            // Armoured brick cracked: short metallic clink.
            if (ready("clink", 55)) snd.tone(1500, 45, { type: "square", volume: 0.22, slideTo: 1250 });
          }
          api.setScore(s.score);
          break;
        }
      }
    }
    // lost balls
    s.balls = s.balls.filter((b) => b.y - BALL_R < H);
    if (s.balls.length === 0) {
      s.lives--;
      s.drops = [];
      s.pw = BASE_PW;
      s.wideT = 0;
      s.chain = 0;
      if (s.lives <= 0) { snd.play("thud"); snd.play("lose"); api.end({ score: s.score }); return; }
      snd.play("thud");
      snd.tone(440, 320, { type: "triangle", volume: 0.4, slideTo: 110 });
      s.balls = [stuckBall(s.px)];
    }

    // power-up drops
    for (const d of s.drops) {
      d.y += 150 * dt;
      if (d.y + 10 >= PADDLE_Y && d.y - 10 <= PADDLE_Y + PADDLE_H && Math.abs(d.x - s.px) <= s.pw / 2 + 12) {
        d.y = H + 100;
        snd.play("powerup");
        if (d.kind === "wide") { s.pw = BASE_PW * 1.6; s.wideT = 12; }
        else {
          const src = s.balls.find((b) => !b.stuck) ?? s.balls[0];
          const sp = s.speed;
          for (const a of [-0.5, 0.5]) s.balls.push({ x: src.x, y: Math.min(src.y, PADDLE_Y - 20), vx: Math.sin(a) * sp, vy: -Math.cos(a) * sp, stuck: false });
        }
      }
    }
    s.drops = s.drops.filter((d) => d.y < H + 20);

    for (const p of s.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt; }
    s.sparks = s.sparks.filter((p) => p.life > 0);

    // level clear
    if (s.bricks.length === 0) {
      s.score += 100 * Math.min(s.level, 5);
      api.setScore(s.score);
      s.level++;
      s.speed *= 1.06;
      s.bricks = buildLevel(s.level);
      s.balls = [stuckBall(s.px)];
      s.drops = [];
      s.banner = 1.5;
      s.chain = 0;
      snd.play("levelup");
    }
  },
  render(s, g) {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0d1330");
    bg.addColorStop(1, PALETTE.bg);
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(128,92,255,0.06)";
    for (let y = 40; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.fillStyle = "rgba(128,92,255,0.35)";
    g.fillRect(0, 38, W, 2);

    // bricks
    for (const br of s.bricks) {
      g.shadowColor = br.color;
      g.shadowBlur = br.hp > 1 ? 14 : 8;
      const grad = g.createLinearGradient(0, br.y, 0, br.y + BH);
      grad.addColorStop(0, br.color);
      grad.addColorStop(1, br.hp > 1 ? br.color : "rgba(9,11,20,0.6)");
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(br.x, br.y, BW, BH, 4);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(255,255,255,0.25)";
      g.fillRect(br.x + 3, br.y + 2, BW - 6, 3);
      if (br.max > 1) {
        g.strokeStyle = br.hp > 1 ? PALETTE.text : "rgba(247,248,252,0.35)";
        g.lineWidth = 1.5;
        g.beginPath();
        g.roundRect(br.x + 1, br.y + 1, BW - 2, BH - 2, 4);
        g.stroke();
        if (br.hp === 1) { g.beginPath(); g.moveTo(br.x + 12, br.y + 3); g.lineTo(br.x + 20, br.y + 11); g.lineTo(br.x + 16, br.y + 16); g.stroke(); }
      }
    }
    // drops
    for (const d of s.drops) {
      const c = d.kind === "wide" ? PALETTE.green : PALETTE.amber;
      g.shadowColor = c; g.shadowBlur = 12; g.fillStyle = c;
      g.beginPath(); g.roundRect(d.x - 16, d.y - 9, 32, 18, 9); g.fill();
      g.shadowBlur = 0; g.fillStyle = PALETTE.bg;
      if (d.kind === "wide") { g.fillRect(d.x - 9, d.y - 1.5, 18, 3); g.fillRect(d.x - 9, d.y - 4, 2, 8); g.fillRect(d.x + 7, d.y - 4, 2, 8); }
      else for (const ox of [-6, 0, 6]) { g.beginPath(); g.arc(d.x + ox, d.y, 2.6, 0, Math.PI * 2); g.fill(); }
    }
    // paddle
    const pg = g.createLinearGradient(s.px - s.pw / 2, 0, s.px + s.pw / 2, 0);
    pg.addColorStop(0, PALETTE.violet); pg.addColorStop(0.5, PALETTE.cyan); pg.addColorStop(1, PALETTE.violet);
    g.shadowColor = PALETTE.cyan; g.shadowBlur = 16; g.fillStyle = pg;
    g.beginPath(); g.roundRect(s.px - s.pw / 2, PADDLE_Y, s.pw, PADDLE_H, 7); g.fill();
    // balls
    g.shadowColor = PALETTE.text; g.shadowBlur = 14; g.fillStyle = PALETTE.text;
    for (const b of s.balls) { g.beginPath(); g.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); g.fill(); }
    g.shadowBlur = 0;
    for (const p of s.sparks) {
      g.globalAlpha = clamp(p.life * 2, 0, 1); g.fillStyle = p.color; g.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    g.globalAlpha = 1;

    // HUD: lives + level
    for (let i = 0; i < s.lives; i++) {
      g.fillStyle = PALETTE.red; g.shadowColor = PALETTE.red; g.shadowBlur = 8;
      g.beginPath(); g.arc(20 + i * 20, 20, 6, 0, Math.PI * 2); g.fill();
    }
    g.shadowBlur = 0;
    g.fillStyle = PALETTE.muted; g.font = "600 14px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
    g.fillText(`LEVEL ${s.level}`, W - 14, 20);
    if (s.wideT > 0) { g.fillStyle = PALETTE.green; g.textAlign = "center"; g.fillText(`WIDE ${Math.ceil(s.wideT)}s`, W / 2, 20); }
    if (s.banner > 0) {
      g.globalAlpha = Math.min(1, s.banner);
      g.fillStyle = PALETTE.text; g.font = "800 34px system-ui, sans-serif"; g.textAlign = "center";
      g.shadowColor = PALETTE.violet; g.shadowBlur = 20;
      g.fillText(`LEVEL ${s.level}`, W / 2, 400);
      g.shadowBlur = 0; g.globalAlpha = 1;
    }
    if (s.balls.some((b) => b.stuck)) {
      g.fillStyle = PALETTE.muted; g.font = "500 14px system-ui, sans-serif"; g.textAlign = "center";
      g.fillText("Space / tap to launch", W / 2, 440);
    }
  },
});
