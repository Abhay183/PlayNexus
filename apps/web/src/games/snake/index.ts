import { canvasGame, PALETTE, randInt } from "../engine/canvas-game";
import { burst, createFx, drawFx, popup, shake, shakeOffset, stepFx, type Fx } from "../engine/fx";

/** Neon Serpent – classic snake. Walls and self-collision end the run. */
const CELL = 20;
const COLS = 24;
const ROWS = 24;

type P = { x: number; y: number };
interface S {
  snake: P[];
  dir: P;
  queue: P[];
  food: P;
  bonus: (P & { ttl: number }) | null;
  stepEvery: number;
  acc: number;
  score: number;
  eaten: number;
  flash: number;
  /** Segment positions before the last step, for smooth in-between drawing. */
  prev: P[];
  fx: Fx;
  /** Seconds left of the crash moment before the run ends (null while alive). */
  dying: number | null;
}

const DIRS: Record<string, P> = {
  ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, W: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, S: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, A: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 }, D: { x: 1, y: 0 },
};

function freeCell(s: Pick<S, "snake">, avoid?: P | null): P {
  for (;;) {
    const p = { x: randInt(0, COLS - 1), y: randInt(0, ROWS - 1) };
    if (s.snake.some((b) => b.x === p.x && b.y === p.y)) continue;
    if (avoid && avoid.x === p.x && avoid.y === p.y) continue;
    return p;
  }
}

function queueDir(s: S, d: P) {
  const lastDir = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
  if (d.x === -lastDir.x && d.y === -lastDir.y) return; // no reversing
  if (d.x === lastDir.x && d.y === lastDir.y) return;
  if (s.queue.length < 3) s.queue.push(d);
}

export default canvasGame<S>({
  width: COLS * CELL,
  height: ROWS * CELL,
  background: PALETTE.bg,
  init(api) {
    const base = api.ctx.difficulty === "EASY" ? 0.16 : api.ctx.difficulty === "HARD" ? 0.085 : 0.12;
    const snake = [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }];
    return {
      snake, dir: { x: 1, y: 0 }, queue: [], food: freeCell({ snake }), bonus: null,
      stepEvery: base, acc: 0, score: 0, eaten: 0, flash: 0,
      prev: snake.map((b) => ({ ...b })), fx: createFx(), dying: null,
    };
  },
  onKeyDown(s, key) {
    if (s.dying !== null) return;
    const d = DIRS[key];
    if (d) queueDir(s, d);
  },
  onPointerDown(s, p) {
    if (s.dying !== null) return;
    // Tap relative to the head turns the snake (touch play without a d-pad).
    const head = s.snake[0];
    const dx = p.x - (head.x + 0.5) * CELL;
    const dy = p.y - (head.y + 0.5) * CELL;
    if (s.dir.x !== 0) queueDir(s, { x: 0, y: dy < 0 ? -1 : 1 });
    else queueDir(s, { x: dx < 0 ? -1 : 1, y: 0 });
  },
  update(s, dt, api) {
    s.flash = Math.max(0, s.flash - dt);
    stepFx(s.fx, dt);
    if (s.dying !== null) {
      s.dying -= dt;
      if (s.dying <= 0) { s.dying = null; api.end({ score: s.score }); }
      return;
    }
    if (s.bonus) {
      s.bonus.ttl -= dt;
      if (s.bonus.ttl <= 0) { s.bonus = null; api.ctx.sound.tone(500, 200, { type: "triangle", volume: 0.2, slideTo: 250 }); }
    }
    s.acc += dt;
    while (s.acc >= s.stepEvery) {
      s.acc -= s.stepEvery;
      if (s.queue.length) {
        s.dir = s.queue.shift()!;
        api.ctx.sound.tone(440, 25, { type: "triangle", volume: 0.12 });
      }
      const head = { x: s.snake[0].x + s.dir.x, y: s.snake[0].y + s.dir.y };
      const hitsWall = head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS;
      // The tail moves away this step unless we eat, so exclude it from the self-check.
      const body = s.snake.slice(0, -1);
      if (hitsWall || body.some((b) => b.x === head.x && b.y === head.y)) {
        api.ctx.sound.play("thud");
        api.ctx.sound.play("lose");
        // A short crash moment: the body breaks apart and the screen jolts, then the run ends.
        s.prev = s.snake.map((b) => ({ ...b }));
        s.acc = 0;
        shake(s.fx, 10);
        s.snake.forEach((b, i) => {
          if (i % 2 === 0) burst(s.fx, (b.x + 0.5) * CELL, (b.y + 0.5) * CELL, { color: i === 0 ? PALETTE.cyan : PALETTE.violet, count: i === 0 ? 18 : 4, speed: [40, 200], life: [0.4, 0.9], gravity: 120 });
        });
        s.dying = 0.75;
        return;
      }
      s.prev = s.snake.map((b) => ({ ...b }));
      s.snake.unshift(head);
      let grew = false;
      if (head.x === s.food.x && head.y === s.food.y) {
        grew = true;
        s.eaten++;
        s.score += 10;
        const fx0 = (s.food.x + 0.5) * CELL, fy0 = (s.food.y + 0.5) * CELL;
        burst(s.fx, fx0, fy0, { color: [PALETTE.red, "#ffb3a6", "#ffffff"], count: 14, speed: [60, 190], gravity: 60 });
        popup(s.fx, fx0, fy0 - 8, "+10", "#ffd2c9", 16);
        s.food = freeCell(s, s.bonus);
        s.stepEvery = Math.max(0.05, s.stepEvery * 0.98);
        // Bite pitch climbs a whole tone per food, wrapping every 8 (an octave and a bit).
        const f = 587 * 2 ** ((((s.eaten - 1) % 8) * 2) / 12);
        api.ctx.sound.tone(f, 90, { type: "square", volume: 0.3, slideTo: f * 1.5 });
        if (s.eaten % 5 === 0 && !s.bonus) {
          s.bonus = { ...freeCell(s, s.food), ttl: 6 };
          api.ctx.sound.play("pop");
        }
      } else if (s.bonus && head.x === s.bonus.x && head.y === s.bonus.y) {
        grew = true;
        s.score += 50;
        burst(s.fx, (s.bonus.x + 0.5) * CELL, (s.bonus.y + 0.5) * CELL, { color: [PALETTE.amber, "#fff1c7", "#ffffff"], count: 26, speed: [80, 260], gravity: 40, shape: "spark" });
        popup(s.fx, (s.bonus.x + 0.5) * CELL, (s.bonus.y + 0.5) * CELL - 10, "+50", PALETTE.amber, 22);
        shake(s.fx, 3);
        s.bonus = null;
        s.flash = 0.3;
        api.ctx.sound.play("powerup");
      }
      if (!grew) s.snake.pop();
      api.setScore(s.score);
    }
  },
  render(s, g) {
    const W = COLS * CELL, H = ROWS * CELL;
    const [sx, sy] = shakeOffset(s.fx);
    g.save();
    g.translate(sx, sy);

    // Board: a soft two-tone checker with a gentle vignette, instead of hard grid lines.
    g.fillStyle = "#121026";
    g.fillRect(-20, -20, W + 40, H + 40);
    g.fillStyle = "#17143180";
    for (let y = 0; y < ROWS; y++) for (let x = (y % 2); x < COLS; x += 2) g.fillRect(x * CELL, y * CELL, CELL, CELL);
    const vig = g.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, W * 0.75);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.45)");
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(128,92,255,0.35)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, W - 2, H - 2);

    // Food: a glowing orb with a slow ring.
    const now = performance.now();
    const pulse = 0.7 + Math.sin(now / 150) * 0.3;
    const fx0 = (s.food.x + 0.5) * CELL, fy0 = (s.food.y + 0.5) * CELL;
    g.strokeStyle = `rgba(255,90,78,${0.5 - ((now / 900) % 1) * 0.5})`;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(fx0, fy0, CELL * (0.4 + ((now / 900) % 1) * 0.5), 0, Math.PI * 2);
    g.stroke();
    g.shadowColor = PALETTE.red;
    g.shadowBlur = 14 * pulse;
    const orb = g.createRadialGradient(fx0 - 2, fy0 - 2, 1, fx0, fy0, CELL * 0.36);
    orb.addColorStop(0, "#ffd2c9");
    orb.addColorStop(1, PALETTE.red);
    g.fillStyle = orb;
    g.beginPath();
    g.arc(fx0, fy0, CELL * 0.32, 0, Math.PI * 2);
    g.fill();
    if (s.bonus) {
      g.shadowColor = PALETTE.amber;
      g.fillStyle = s.bonus.ttl < 2 && Math.floor(s.bonus.ttl * 6) % 2 ? "transparent" : PALETTE.amber;
      g.beginPath();
      const cx = (s.bonus.x + 0.5) * CELL, cy = (s.bonus.y + 0.5) * CELL, r = CELL * (0.45 + Math.sin(now / 120) * 0.05);
      const spin = now / 700;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2 + spin;
        const rr = i % 2 ? r * 0.45 : r;
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
    }
    g.shadowBlur = 0;

    // Serpent: segment centres eased between the previous and current step, drawn as one continuous body.
    if (s.dying === null) {
      const t = Math.min(1, s.acc / s.stepEvery);
      const pts = s.snake.map((b, i) => {
        const a = s.prev[i] ?? b;
        // A tail segment that wraps a wall can't happen (walls end the run), so a straight lerp is safe.
        return { x: (a.x + (b.x - a.x) * t + 0.5) * CELL, y: (a.y + (b.y - a.y) * t + 0.5) * CELL };
      });
      g.lineCap = "round";
      g.lineJoin = "round";
      g.shadowColor = PALETTE.violet;
      g.shadowBlur = 12;
      for (let i = pts.length - 1; i > 0; i--) {
        const k = i / Math.max(1, pts.length - 1);
        g.strokeStyle = `rgba(${Math.round(128 - 60 * k)},${Math.round(92 + 60 * k)},255,${1 - k * 0.4})`;
        g.lineWidth = CELL * (0.72 - k * 0.22);
        g.beginPath();
        g.moveTo(pts[i].x, pts[i].y);
        g.lineTo(pts[i - 1].x, pts[i - 1].y);
        g.stroke();
      }
      // Head
      const h = pts[0];
      g.shadowColor = PALETTE.cyan;
      g.shadowBlur = 16;
      g.fillStyle = PALETTE.cyan;
      g.beginPath();
      g.arc(h.x, h.y, CELL * 0.44, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      const px = -s.dir.y, py = s.dir.x; // perpendicular to travel
      for (const side of [-1, 1]) {
        const ex = h.x + s.dir.x * 3 + px * side * 4.5, ey = h.y + s.dir.y * 3 + py * side * 4.5;
        g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(ex, ey, 3, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#121026";
        g.beginPath(); g.arc(ex + s.dir.x * 1.2, ey + s.dir.y * 1.2, 1.6, 0, Math.PI * 2); g.fill();
      }
    }

    drawFx(g, s.fx);
    g.restore();

    if (s.flash > 0) {
      g.fillStyle = `rgba(255,181,71,${s.flash})`;
      g.fillRect(0, 0, W, H);
    }
  },
});
