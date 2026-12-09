import { canvasGame, clamp, PALETTE, rand, type CanvasApi } from "../engine/canvas-game";

/** Hoop Shot – 60-second shooting challenge with arc physics, rim and backboard bounces. */
const W = 800;
const H = 500;
const FLOOR = 468;
const GRAV = 1100;
const R = 15;
const RIM_HALF = 34;
const RIM_R = 4;
const DURATION = 60;
const DRAG_K = 5.2;
const MIN_SPEED = 220;
const MAX_SPEED = 1100;

const CFG = {
  EASY: { preview: 16, moveFrom: 3 },
  NORMAL: { preview: 9, moveFrom: 3 },
  HARD: { preview: 5, moveFrom: 1 },
} as const;

interface Ball { x: number; y: number; vx: number; vy: number; spin: number }
interface S {
  cfg: (typeof CFG)[keyof typeof CFG];
  hard: boolean;
  timeLeft: number;
  ball: Ball;
  flying: boolean;
  touched: boolean;
  scored: boolean;
  shotT: number;
  bounces: number;
  cool: number;
  start: { x: number; y: number };
  hoop: { x: number; y: number; bx: number; by: number; t: number };
  drag: { x: number; y: number } | null;
  kAngle: number;
  kPower: number;
  score: number;
  streak: number;
  made: number;
  stage: number;
  banner: { text: string; color: string; t: number } | null;
  netT: number;
  hitSoundCd: number;
  done: boolean;
}

const rimFront = (s: S) => ({ x: s.hoop.x - RIM_HALF, y: s.hoop.y });
const rimBack = (s: S) => ({ x: s.hoop.x + RIM_HALF, y: s.hoop.y });
const board = (s: S) => ({ x: s.hoop.x + RIM_HALF + 8, y: s.hoop.y - 105, w: 7, h: 122 });

function aimVelocity(s: S, api: CanvasApi): { vx: number; vy: number } {
  if (s.drag) {
    let vx = (s.drag.x - api.pointer.x) * DRAG_K, vy = (s.drag.y - api.pointer.y) * DRAG_K;
    const sp = Math.hypot(vx, vy);
    if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }
    return { vx, vy };
  }
  const sp = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * s.kPower;
  const a = (s.kAngle * Math.PI) / 180;
  return { vx: Math.cos(a) * sp, vy: -Math.sin(a) * sp };
}

function placeBall(s: S) {
  s.ball = { x: s.start.x, y: s.start.y, vx: 0, vy: 0, spin: 0 };
  s.flying = false;
}

function shoot(s: S, v: { vx: number; vy: number }, api: CanvasApi) {
  if (s.flying || s.cool > 0 || s.timeLeft <= 0) return;
  if (Math.hypot(v.vx, v.vy) < MIN_SPEED) return;
  s.ball.vx = v.vx; s.ball.vy = v.vy;
  s.flying = true; s.touched = false; s.scored = false; s.shotT = 0; s.bounces = 0;
  api.ctx.sound.play("swipe");
}

function collidePoint(s: S, px: number, py: number, pr: number, rest: number): boolean {
  const b = s.ball;
  const dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy);
  if (d >= R + pr || d === 0) return false;
  const nx = dx / d, ny = dy / d;
  b.x = px + nx * (R + pr); b.y = py + ny * (R + pr);
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + rest) * vn * nx; b.vy -= (1 + rest) * vn * ny;
    b.vx *= 0.92; b.vy *= 0.92;
    b.spin += vn * 0.01;
  }
  return true;
}

function endShot(s: S, api: CanvasApi) {
  if (!s.scored) {
    s.streak = 0;
    api.ctx.sound.tone(260, 180, { type: "triangle", volume: 0.2, slideTo: 180 }); // missed shot
  }
  s.cool = 0.25;
  placeBall(s);
}

function stepBall(s: S, dt: number, api: CanvasApi) {
  const b = s.ball;
  const steps = 4, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const prevY = b.y;
    b.vy += GRAV * h;
    b.x += b.vx * h; b.y += b.vy * h;
    b.spin += b.vx * h * 0.02;
    let rim = false, boardHit = false;
    const f = rimFront(s), k = rimBack(s);
    rim = collidePoint(s, f.x, f.y, RIM_R, 0.5) || rim;
    rim = collidePoint(s, k.x, k.y, RIM_R, 0.5) || rim;
    const bd = board(s);
    const nx = clamp(b.x, bd.x, bd.x + bd.w), ny = clamp(b.y, bd.y, bd.y + bd.h);
    if (Math.hypot(b.x - nx, b.y - ny) < R) boardHit = collidePoint(s, nx, ny, 0, 0.6);
    if (rim || boardHit) {
      s.touched = true;
      if (s.hitSoundCd <= 0) {
        // Rim: bright metallic clank. Backboard: duller, lower knock.
        if (rim) api.ctx.sound.tone(520 + Math.random() * 80, 90, { type: "square", volume: 0.3, slideTo: 480 });
        else api.ctx.sound.tone(170 + Math.random() * 30, 70, { type: "triangle", volume: 0.45 });
        s.hitSoundCd = 0.12;
      }
    }
    if (!s.scored && prevY < s.hoop.y && b.y >= s.hoop.y && b.vy > 0 && b.x > f.x + RIM_R && b.x < k.x - RIM_R) score(s, api);
    if (b.y + R > FLOOR) {
      b.y = FLOOR - R; b.vy = -b.vy * 0.55; b.vx *= 0.8; s.bounces++;
      if (Math.abs(b.vy) > 80) api.ctx.sound.tone(110, 60, { type: "sine", volume: clamp(Math.abs(b.vy) / 900, 0.2, 0.5), slideTo: 80 });
    }
  }
  s.shotT += dt;
  if ((s.scored && b.y > s.hoop.y + 70) || b.x < -60 || b.x > W + 60 || s.shotT > 3.5 || s.bounces >= 2) endShot(s, api);
}

function score(s: S, api: CanvasApi) {
  s.scored = true;
  const swish = !s.touched;
  const mult = Math.min(4, 1 + Math.floor(s.streak / 3));
  const pts = (swish ? 150 : 100) * mult;
  s.streak++;
  s.made++;
  s.score += pts;
  s.netT = 1;
  api.setScore(s.score);
  if (swish) { api.ctx.sound.play("swipe"); api.ctx.sound.play("coin"); } // clean net swish
  else api.ctx.sound.play("score");
  if (mult < 4 && Math.min(4, 1 + Math.floor(s.streak / 3)) > mult) api.ctx.sound.play("combo"); // multiplier goes up next shot
  s.banner = { text: `${swish ? "SWISH! " : ""}+${pts}${mult > 1 ? `  x${mult}` : ""}`, color: swish ? PALETTE.cyan : PALETTE.green, t: 1.1 };
  const stage = 1 + Math.floor(s.made / 5);
  if (stage !== s.stage) {
    s.stage = stage;
    s.start = { x: rand(80, 280), y: rand(330, 400) };
    s.banner = { text: `STAGE ${stage}`, color: PALETTE.amber, t: 1.4 };
    api.ctx.sound.play("levelup");
  }
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: "#0A0C1C",
  init(api) {
    const start = { x: 140, y: 380 };
    const s: S = {
      cfg: CFG[api.ctx.difficulty], hard: api.ctx.difficulty === "HARD", timeLeft: DURATION,
      ball: { x: start.x, y: start.y, vx: 0, vy: 0, spin: 0 }, flying: false, touched: false, scored: false,
      shotT: 0, bounces: 0, cool: 0, start, hoop: { x: 640, y: 210, bx: 640, by: 210, t: 0 }, drag: null,
      kAngle: 55, kPower: 0.55, score: 0, streak: 0, made: 0, stage: 1, banner: null, netT: 0, hitSoundCd: 0, done: false,
    };
    placeBall(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (key === " " || key === "Enter") shoot(s, aimVelocity(s, api), api);
  },
  onPointerDown(s, p) {
    if (!s.flying && s.timeLeft > 0) s.drag = { x: p.x, y: p.y };
  },
  onPointerUp(s, p, api) {
    if (!s.drag) return;
    const v = aimVelocity(s, api);
    const len = Math.hypot(s.drag.x - p.x, s.drag.y - p.y);
    s.drag = null;
    if (len > 12) shoot(s, v, api);
  },
  update(s, dt, api) {
    s.hitSoundCd -= dt;
    s.netT = Math.max(0, s.netT - dt * 2);
    s.cool = Math.max(0, s.cool - dt);
    if (s.banner) { s.banner.t -= dt; if (s.banner.t <= 0) s.banner = null; }
    if (s.timeLeft > 0) {
      const before = Math.ceil(s.timeLeft);
      s.timeLeft = Math.max(0, s.timeLeft - dt);
      if (s.timeLeft <= 0) {
        s.drag = null;
        api.ctx.sound.tone(196, 650, { type: "sawtooth", volume: 0.35 }); // final buzzer
      } else if (s.timeLeft <= 5 && Math.ceil(s.timeLeft) !== before) api.ctx.sound.tone(1000, 60, { type: "square", volume: 0.2 });
    }
    // keyboard aim
    if (!s.drag) {
      const notch = Math.floor(s.kAngle / 5) * 100 + Math.floor(s.kPower * 10);
      if (api.held("ArrowUp", "w", "W")) s.kAngle = clamp(s.kAngle + 50 * dt, 15, 85);
      if (api.held("ArrowDown", "s", "S")) s.kAngle = clamp(s.kAngle - 50 * dt, 15, 85);
      if (api.held("ArrowRight", "d", "D")) s.kPower = clamp(s.kPower + 0.5 * dt, 0, 1);
      if (api.held("ArrowLeft", "a", "A")) s.kPower = clamp(s.kPower - 0.5 * dt, 0, 1);
      if (Math.floor(s.kAngle / 5) * 100 + Math.floor(s.kPower * 10) !== notch) api.ctx.sound.play("tick");
    }
    // moving hoop on later stages (from the start on HARD)
    if (s.stage >= s.cfg.moveFrom) {
      s.hoop.t += dt;
      const amp = Math.min(70, 30 + (s.stage - s.cfg.moveFrom) * 12);
      s.hoop.y = s.hoop.by + Math.sin(s.hoop.t * (0.8 + s.stage * 0.08)) * amp;
      if (s.hard && s.stage >= 3) s.hoop.x = s.hoop.bx + Math.sin(s.hoop.t * 0.6) * 45;
    }
    if (s.flying) stepBall(s, dt, api);
    if (s.timeLeft <= 0 && !s.flying && !s.done) {
      s.done = true;
      api.ctx.sound.play("win");
      api.end({ score: s.score });
    }
  },
  render(s, g, api) {
    // arena backdrop
    const bg = g.createLinearGradient(0, 0, 0, FLOOR);
    bg.addColorStop(0, "#0B0E24"); bg.addColorStop(1, "#1C1640");
    g.fillStyle = bg; g.fillRect(0, 0, W, FLOOR);
    for (let i = 0; i < 70; i++) {
      const x = (i * 131) % W, y = 250 + ((i * 37) % 120);
      g.fillStyle = i % 3 ? "rgba(128,92,255,0.18)" : "rgba(0,212,255,0.14)";
      g.beginPath(); g.arc(x, y, 10, Math.PI, 0); g.fill();
      g.beginPath(); g.arc(x, y - 16, 6, 0, Math.PI * 2); g.fill();
    }
    for (const lx of [160, 400, 640]) {
      const lg = g.createRadialGradient(lx, 0, 0, lx, 0, 220);
      lg.addColorStop(0, "rgba(128,92,255,0.25)"); lg.addColorStop(1, "rgba(128,92,255,0)");
      g.fillStyle = lg; g.fillRect(lx - 220, 0, 440, 260);
    }
    // floor
    const fl = g.createLinearGradient(0, FLOOR, 0, H);
    fl.addColorStop(0, "#C7803F"); fl.addColorStop(1, "#8A5226");
    g.fillStyle = fl; g.fillRect(0, FLOOR, W, H - FLOOR);
    g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 1;
    for (let x = 0; x < W; x += 46) { g.beginPath(); g.moveTo(x, FLOOR); g.lineTo(x - 10, H); g.stroke(); }
    g.strokeStyle = "rgba(247,248,252,0.6)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, FLOOR + 1); g.lineTo(W, FLOOR + 1); g.stroke();

    // hoop: pole, board, rim, net
    const bd = board(s), f = rimFront(s), k = rimBack(s);
    g.fillStyle = "#2A2F4A"; g.fillRect(bd.x + 24, bd.y + 40, 12, FLOOR - bd.y - 40);
    g.fillRect(bd.x + bd.w, s.hoop.y - 40, 26, 8);
    g.fillStyle = "rgba(247,248,252,0.85)"; g.shadowColor = PALETTE.cyan; g.shadowBlur = 16;
    g.fillRect(bd.x, bd.y, bd.w, bd.h);
    g.shadowBlur = 0;
    g.fillStyle = PALETTE.red; g.fillRect(bd.x - 2, s.hoop.y - 34, 3, 30);
    const stretch = s.netT * 14;
    g.strokeStyle = "rgba(247,248,252,0.75)"; g.lineWidth = 1.5;
    const netB = s.hoop.y + 46 + stretch;
    for (let i = 0; i <= 6; i++) {
      const tx = f.x + (k.x - f.x) * (i / 6), bx = s.hoop.x - 18 + 36 * (i / 6);
      g.beginPath(); g.moveTo(tx, s.hoop.y); g.lineTo(bx, netB); g.stroke();
    }
    for (let j = 1; j <= 3; j++) {
      const yy = s.hoop.y + (netB - s.hoop.y) * (j / 3), half = RIM_HALF - (RIM_HALF - 18) * (j / 3);
      g.beginPath(); g.moveTo(s.hoop.x - half, yy); g.lineTo(s.hoop.x + half, yy); g.stroke();
    }

    // aim preview
    if (!s.flying && s.timeLeft > 0 && s.cool <= 0) {
      const v = aimVelocity(s, api);
      if (Math.hypot(v.vx, v.vy) >= MIN_SPEED) {
        for (let i = 1; i <= s.cfg.preview; i++) {
          const t = i * 0.05;
          const x = s.ball.x + v.vx * t, y = s.ball.y + v.vy * t + 0.5 * GRAV * t * t;
          g.fillStyle = `rgba(255,181,71,${1 - i / (s.cfg.preview + 2)})`;
          g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // ball
    const b = s.ball;
    const shadowW = R * clamp(1 - (FLOOR - b.y) / 400, 0.3, 1);
    g.fillStyle = "rgba(0,0,0,0.3)"; g.beginPath(); g.ellipse(b.x, FLOOR + 2, shadowW, 4, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = s.cool > 0 ? 1 - s.cool / 0.25 : 1;
    const bgd = g.createRadialGradient(b.x - 5, b.y - 5, 2, b.x, b.y, R);
    bgd.addColorStop(0, "#FFB066"); bgd.addColorStop(1, "#D9601E");
    g.shadowColor = "#FF8A3D"; g.shadowBlur = 12;
    g.fillStyle = bgd; g.beginPath(); g.arc(b.x, b.y, R, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    g.save(); g.translate(b.x, b.y); g.rotate(b.spin);
    g.strokeStyle = "rgba(40,20,10,0.8)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-R, 0); g.lineTo(R, 0); g.moveTo(0, -R); g.lineTo(0, R); g.stroke();
    g.beginPath(); g.arc(-R * 1.1, 0, R * 0.8, -0.9, 0.9); g.stroke();
    g.beginPath(); g.arc(R * 1.1, 0, R * 0.8, Math.PI - 0.9, Math.PI + 0.9); g.stroke();
    g.restore();
    g.globalAlpha = 1;

    // rim drawn over the ball's back half for depth
    g.strokeStyle = PALETTE.red; g.lineWidth = RIM_R * 2; g.lineCap = "round";
    g.shadowColor = PALETTE.red; g.shadowBlur = 10;
    g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(k.x, k.y); g.stroke();
    g.shadowBlur = 0;

    // HUD
    const tl = Math.ceil(s.timeLeft);
    const low = s.timeLeft <= 10;
    g.fillStyle = "rgba(9,11,20,0.65)"; g.beginPath(); g.roundRect(16, 14, 210, 62, 14); g.fill();
    g.strokeStyle = low ? PALETTE.red : PALETTE.cyan; g.lineWidth = 4;
    g.beginPath(); g.arc(48, 45, 20, -Math.PI / 2, -Math.PI / 2 + (s.timeLeft / DURATION) * Math.PI * 2); g.stroke();
    g.fillStyle = low ? PALETTE.red : PALETTE.text; g.font = "800 16px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(tl), 48, 46);
    g.textAlign = "left"; g.font = "700 14px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
    g.fillText(`STAGE ${s.stage}`, 80, 34);
    const mult = Math.min(4, 1 + Math.floor(s.streak / 3));
    g.fillStyle = s.streak ? PALETTE.green : PALETTE.muted;
    g.fillText(`STREAK ${s.streak}  ·  x${mult}`, 80, 56);
    if (!s.flying && s.made === 0 && s.timeLeft > DURATION - 6) {
      g.textAlign = "center"; g.font = "600 14px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
      g.fillText("Drag back and release to shoot · or arrows to aim + Space", W / 2, 110);
    }
    if (s.banner) {
      g.globalAlpha = Math.min(1, s.banner.t * 3);
      g.textAlign = "center"; g.font = "900 40px system-ui, sans-serif";
      g.fillStyle = s.banner.color; g.shadowColor = s.banner.color; g.shadowBlur = 20;
      g.fillText(s.banner.text, W / 2, 160 - (1.1 - s.banner.t) * 20);
      g.shadowBlur = 0; g.globalAlpha = 1;
    }
    if (s.timeLeft <= 0 && s.flying) {
      g.textAlign = "center"; g.font = "800 28px system-ui, sans-serif"; g.fillStyle = PALETTE.red;
      g.fillText("BUZZER!", W / 2, 210);
    }
  },
});
