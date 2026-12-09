import { canvasGame, PALETTE, randInt } from "../engine/canvas-game";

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
    };
  },
  onKeyDown(s, key) {
    const d = DIRS[key];
    if (d) queueDir(s, d);
  },
  onPointerDown(s, p) {
    // Tap relative to the head turns the snake (touch play without a d-pad).
    const head = s.snake[0];
    const dx = p.x - (head.x + 0.5) * CELL;
    const dy = p.y - (head.y + 0.5) * CELL;
    if (s.dir.x !== 0) queueDir(s, { x: 0, y: dy < 0 ? -1 : 1 });
    else queueDir(s, { x: dx < 0 ? -1 : 1, y: 0 });
  },
  update(s, dt, api) {
    s.flash = Math.max(0, s.flash - dt);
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
        api.end({ score: s.score });
        return;
      }
      s.snake.unshift(head);
      let grew = false;
      if (head.x === s.food.x && head.y === s.food.y) {
        grew = true;
        s.eaten++;
        s.score += 10;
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
        s.bonus = null;
        s.flash = 0.3;
        api.ctx.sound.play("powerup");
      }
      if (!grew) s.snake.pop();
      api.setScore(s.score);
    }
  },
  render(s, g) {
    // grid
    g.strokeStyle = "rgba(128,92,255,0.07)";
    g.lineWidth = 1;
    for (let i = 1; i < COLS; i++) { g.beginPath(); g.moveTo(i * CELL, 0); g.lineTo(i * CELL, ROWS * CELL); g.stroke(); }
    for (let i = 1; i < ROWS; i++) { g.beginPath(); g.moveTo(0, i * CELL); g.lineTo(COLS * CELL, i * CELL); g.stroke(); }

    // food
    const pulse = 0.7 + Math.sin(performance.now() / 150) * 0.3;
    g.shadowColor = PALETTE.red;
    g.shadowBlur = 12 * pulse;
    g.fillStyle = PALETTE.red;
    g.beginPath();
    g.arc((s.food.x + 0.5) * CELL, (s.food.y + 0.5) * CELL, CELL * 0.32, 0, Math.PI * 2);
    g.fill();
    if (s.bonus) {
      g.shadowColor = PALETTE.amber;
      g.fillStyle = s.bonus.ttl < 2 && Math.floor(s.bonus.ttl * 6) % 2 ? "transparent" : PALETTE.amber;
      g.beginPath();
      const cx = (s.bonus.x + 0.5) * CELL, cy = (s.bonus.y + 0.5) * CELL, r = CELL * 0.45;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const rr = i % 2 ? r * 0.45 : r;
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
    }

    // snake
    g.shadowBlur = 10;
    s.snake.forEach((b, i) => {
      const t = i / Math.max(1, s.snake.length - 1);
      g.shadowColor = i === 0 ? PALETTE.cyan : PALETTE.violet;
      g.fillStyle = i === 0 ? PALETTE.cyan : `rgba(${Math.round(128 - 60 * t)},${Math.round(92 + 60 * t)},255,${1 - t * 0.45})`;
      g.beginPath();
      g.roundRect(b.x * CELL + 2, b.y * CELL + 2, CELL - 4, CELL - 4, i === 0 ? 6 : 4);
      g.fill();
    });
    g.shadowBlur = 0;
    // eyes
    const h = s.snake[0];
    g.fillStyle = PALETTE.bg;
    const ex = s.dir.y !== 0 ? [5, 15] : [s.dir.x > 0 ? 13 : 7, s.dir.x > 0 ? 13 : 7];
    const ey = s.dir.x !== 0 ? [5, 15] : [s.dir.y > 0 ? 13 : 7, s.dir.y > 0 ? 13 : 7];
    for (let i = 0; i < 2; i++) { g.beginPath(); g.arc(h.x * CELL + ex[i], h.y * CELL + ey[i], 2, 0, Math.PI * 2); g.fill(); }

    if (s.flash > 0) {
      g.fillStyle = `rgba(255,181,71,${s.flash})`;
      g.fillRect(0, 0, COLS * CELL, ROWS * CELL);
    }
  },
});
