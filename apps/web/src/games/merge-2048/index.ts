import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";

/** Merge 2048 – slide tiles on a 4×4 board, merge equal values, reach 2048 and beyond. */
const W = 480;
const H = 560;
const N = 4;
const BOARD = 440;
const BX = (W - BOARD) / 2;
const BY = 100;
const GAP = 12;
const TILE = (BOARD - GAP * (N + 1)) / N;
const SLIDE = 0.11;
const SWIPE_MIN = 24;

interface Tile {
  id: number;
  v: number;
  r: number;
  c: number;
  pr: number;
  pc: number;
  /** Seconds until the tile becomes visible (merge results / spawns wait for the slide). */
  delay: number;
  age: number;
  kind: "base" | "spawn" | "merge";
  dead: boolean;
}

interface S {
  tiles: Tile[];
  slide: number;
  score: number;
  moves: number;
  best: number;
  reached: boolean;
  banner: number;
  over: boolean;
  overDelay: number;
  nextId: number;
  swipe: { x: number; y: number } | null;
  floats: { x: number; y: number; v: number; t: number }[];
}

type Dir = { dr: number; dc: number };
const KEYS: Record<string, Dir> = {
  ArrowUp: { dr: -1, dc: 0 }, w: { dr: -1, dc: 0 }, W: { dr: -1, dc: 0 },
  ArrowDown: { dr: 1, dc: 0 }, s: { dr: 1, dc: 0 }, S: { dr: 1, dc: 0 },
  ArrowLeft: { dr: 0, dc: -1 }, a: { dr: 0, dc: -1 }, A: { dr: 0, dc: -1 },
  ArrowRight: { dr: 0, dc: 1 }, d: { dr: 0, dc: 1 }, D: { dr: 0, dc: 1 },
};

const COLORS: Record<number, [string, string]> = {
  2: ["#2B3352", "#232A45"], 4: ["#3A3F7A", "#2E3266"], 8: ["#6A4DFF", "#5536E8"], 16: ["#9B5CFF", "#7E3FEA"],
  32: ["#C04DFF", "#9A2EE0"], 64: ["#FF4D9A", "#E0307C"], 128: ["#FF4D6D", "#E33352"], 256: ["#FF7A47", "#E85E2C"],
  512: ["#FFB547", "#EE9A22"], 1024: ["#22C98A", "#14A86F"], 2048: ["#00D4FF", "#00A8D6"],
};

const live = (s: S) => s.tiles.filter((t) => !t.dead);
const cellX = (c: number) => BX + GAP + c * (TILE + GAP);
const cellY = (r: number) => BY + GAP + r * (TILE + GAP);

function spawn(s: S, delay: number) {
  const occupied = new Set(live(s).map((t) => t.r * N + t.c));
  const free: number[] = [];
  for (let i = 0; i < N * N; i++) if (!occupied.has(i)) free.push(i);
  if (!free.length) return;
  const i = free[Math.floor(Math.random() * free.length)];
  const r = Math.floor(i / N), c = i % N;
  s.tiles.push({ id: s.nextId++, v: Math.random() < 0.9 ? 2 : 4, r, c, pr: r, pc: c, delay, age: 0, kind: "spawn", dead: false });
}

function canMove(s: S): boolean {
  const grid: number[] = new Array<number>(N * N).fill(0);
  for (const t of live(s)) grid[t.r * N + t.c] = t.v;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const v = grid[r * N + c];
      if (!v) return true;
      if (c < N - 1 && grid[r * N + c + 1] === v) return true;
      if (r < N - 1 && grid[(r + 1) * N + c] === v) return true;
    }
  }
  return false;
}

function move(s: S, dir: Dir, api: CanvasApi) {
  if (s.over) return;
  // Fast-forward any running animation so input always feels instant.
  s.tiles = live(s);
  for (const t of s.tiles) { t.pr = t.r; t.pc = t.c; t.delay = 0; }
  const cell: (Tile | null)[] = new Array<Tile | null>(N * N).fill(null);
  for (const t of s.tiles) cell[t.r * N + t.c] = t;
  const merged = new Set<number>();
  const rows = [0, 1, 2, 3], cols = [0, 1, 2, 3];
  if (dir.dr > 0) rows.reverse();
  if (dir.dc > 0) cols.reverse();
  let moved = false;
  let gained = 0;
  let topMerge = 0;
  let merges = 0;
  const prevBest = s.best;
  for (const r of rows) {
    for (const c of cols) {
      const t = cell[r * N + c];
      if (!t) continue;
      let nr = r, nc = c;
      let mergeInto: Tile | null = null;
      for (;;) {
        const tr = nr + dir.dr, tc = nc + dir.dc;
        if (tr < 0 || tr >= N || tc < 0 || tc >= N) break;
        const o = cell[tr * N + tc];
        if (!o) { nr = tr; nc = tc; continue; }
        if (o.v === t.v && !merged.has(tr * N + tc)) { mergeInto = o; nr = tr; nc = tc; }
        break;
      }
      if (nr === r && nc === c) continue;
      moved = true;
      cell[r * N + c] = null;
      t.r = nr; t.c = nc;
      if (mergeInto) {
        t.dead = true;
        mergeInto.dead = true;
        const v = t.v * 2;
        const nt: Tile = { id: s.nextId++, v, r: nr, c: nc, pr: nr, pc: nc, delay: SLIDE, age: 0, kind: "merge", dead: false };
        s.tiles.push(nt);
        cell[nr * N + nc] = nt;
        merged.add(nr * N + nc);
        gained += v;
        topMerge = Math.max(topMerge, v);
        merges++;
        s.best = Math.max(s.best, v);
        s.floats.push({ x: cellX(nc) + TILE / 2, y: cellY(nr), v, t: 0 });
      } else {
        cell[nr * N + nc] = t;
      }
    }
  }
  if (!moved) {
    // Blocked direction: dull knock so the input still feels acknowledged.
    api.ctx.sound.tone(130, 70, { type: "triangle", volume: 0.25, slideTo: 95 });
    return;
  }
  s.moves++;
  s.slide = SLIDE;
  spawn(s, SLIDE);
  if (gained) {
    s.score += gained;
    api.setScore(s.score);
    // Merge note rises a whole tone per doubling of the biggest tile merged (4 -> ~370 Hz, 2048 -> ~1 kHz).
    const f = 330 * 2 ** (((Math.log2(topMerge) - 1) * 2) / 12);
    api.ctx.sound.tone(f, 110, { type: "triangle", volume: 0.45, slideTo: f * 1.25 });
    if (merges >= 3) api.ctx.sound.play("pop");
  } else {
    api.ctx.sound.tone(240, 60, { type: "sine", volume: 0.25, slideTo: 190 });
  }
  if (!s.reached && s.best >= 2048) {
    s.reached = true;
    s.banner = 2.5;
    api.ctx.sound.play("win");
  } else if (s.best > prevBest && s.best >= 128) {
    api.ctx.sound.play("levelup"); // new highest tile
  }
  if (!canMove(s)) { s.over = true; s.overDelay = 1.1; }
}

function drawTile(g: CanvasRenderingContext2D, v: number, x: number, y: number, scale: number) {
  const [c1, c2] = COLORS[v] ?? ["#F7F8FC", "#C9CEE0"];
  const size = TILE * scale;
  const cx = x + TILE / 2, cy = y + TILE / 2;
  const grad = g.createLinearGradient(cx, cy - size / 2, cx, cy + size / 2);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.shadowColor = c1;
  g.shadowBlur = v >= 128 ? 18 + Math.min(14, Math.log2(v) - 7) * 2 : 4;
  g.fillStyle = grad;
  g.beginPath(); g.roundRect(cx - size / 2, cy - size / 2, size, size, 12 * scale); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "rgba(255,255,255,0.10)";
  g.beginPath(); g.roundRect(cx - size / 2 + 4, cy - size / 2 + 4, size - 8, size * 0.38, 9 * scale); g.fill();
  const digits = String(v).length;
  const fs = (digits <= 2 ? 44 : digits === 3 ? 38 : digits === 4 ? 30 : 24) * scale;
  g.font = `800 ${fs}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = v > 2048 ? PALETTE.bg : PALETTE.text;
  g.fillText(String(v), cx, cy + 2 * scale);
}

const ease = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init() {
    const s: S = {
      tiles: [], slide: 0, score: 0, moves: 0, best: 2, reached: false, banner: 0,
      over: false, overDelay: 0, nextId: 1, swipe: null, floats: [],
    };
    spawn(s, 0);
    spawn(s, 0);
    s.best = Math.max(...s.tiles.map((t) => t.v));
    return s;
  },
  onKeyDown(s, key, api) {
    const d = KEYS[key];
    if (d) move(s, d, api);
  },
  onPointerDown(s, p) {
    s.swipe = { x: p.x, y: p.y };
  },
  onPointerUp(s, p, api) {
    if (!s.swipe) return;
    const dx = p.x - s.swipe.x, dy = p.y - s.swipe.y;
    s.swipe = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
    if (Math.abs(dx) > Math.abs(dy)) move(s, { dr: 0, dc: dx > 0 ? 1 : -1 }, api);
    else move(s, { dr: dy > 0 ? 1 : -1, dc: 0 }, api);
  },
  update(s, dt, api) {
    if (s.slide > 0) {
      s.slide = Math.max(0, s.slide - dt);
      if (s.slide === 0) s.tiles = live(s);
    }
    for (const t of s.tiles) {
      if (t.delay > 0) t.delay = Math.max(0, t.delay - dt);
      else t.age += dt;
    }
    for (const f of s.floats) f.t += dt;
    s.floats = s.floats.filter((f) => f.t < 0.8);
    s.banner = Math.max(0, s.banner - dt);
    if (s.over && s.slide === 0) {
      s.overDelay -= dt;
      if (s.overDelay <= 0) {
        api.ctx.sound.play(s.reached ? "win" : "lose");
        api.end({ score: s.score, won: s.reached });
      }
    }
  },
  render(s, g) {
    // header chips
    const chip = (x: number, label: string, value: string, color: string) => {
      g.fillStyle = PALETTE.card;
      g.beginPath(); g.roundRect(x, 24, 132, 56, 12); g.fill();
      g.strokeStyle = color; g.globalAlpha = 0.5; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "600 11px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
      g.fillText(label, x + 66, 40);
      g.font = "800 20px system-ui, sans-serif"; g.fillStyle = color;
      g.fillText(value, x + 66, 62);
    };
    chip(BX, "BEST TILE", String(s.best), PALETTE.cyan);
    chip(BX + 154, "MOVES", String(s.moves), PALETTE.violet);
    chip(BX + 308, "GOAL", s.reached ? "BEYOND" : "2048", PALETTE.amber);

    // board
    const bg = g.createLinearGradient(BX, BY, BX + BOARD, BY + BOARD);
    bg.addColorStop(0, "#171D33");
    bg.addColorStop(1, "#11162A");
    g.shadowColor = "rgba(128,92,255,0.45)";
    g.shadowBlur = 28;
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(BX, BY, BOARD, BOARD, 18); g.fill();
    g.shadowBlur = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        g.fillStyle = "rgba(9,11,20,0.55)";
        g.beginPath(); g.roundRect(cellX(c), cellY(r), TILE, TILE, 12); g.fill();
      }
    }

    const p = s.slide > 0 ? ease(1 - s.slide / SLIDE) : 1;
    const ordered = [...s.tiles].sort((a, b) => Number(b.dead) - Number(a.dead));
    for (const t of ordered) {
      if (t.delay > 0) continue;
      if (t.dead && s.slide === 0) continue;
      const r = t.pr + (t.r - t.pr) * p, c = t.pc + (t.c - t.pc) * p;
      let scale = 1;
      if (t.kind === "spawn") scale = Math.min(1, 0.2 + t.age / 0.14);
      else if (t.kind === "merge" && t.age < 0.18) scale = 1 + Math.sin((t.age / 0.18) * Math.PI) * 0.14;
      drawTile(g, t.v, cellX(c), cellY(r), scale);
    }

    for (const f of s.floats) {
      g.globalAlpha = 1 - f.t / 0.8;
      g.fillStyle = PALETTE.amber;
      g.font = "800 18px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText(`+${f.v}`, f.x, f.y - f.t * 40);
    }
    g.globalAlpha = 1;

    if (s.banner > 0) {
      const a = Math.min(1, s.banner);
      g.globalAlpha = a;
      g.fillStyle = "rgba(9,11,20,0.75)";
      g.beginPath(); g.roundRect(BX + 40, BY + BOARD / 2 - 40, BOARD - 80, 80, 16); g.fill();
      g.shadowColor = PALETTE.cyan; g.shadowBlur = 20;
      g.fillStyle = PALETTE.cyan;
      g.font = "800 28px system-ui, sans-serif";
      g.fillText("2048 REACHED!", W / 2, BY + BOARD / 2 - 8);
      g.shadowBlur = 0;
      g.fillStyle = PALETTE.muted;
      g.font = "600 14px system-ui, sans-serif";
      g.fillText("Keep merging for a higher score", W / 2, BY + BOARD / 2 + 22);
      g.globalAlpha = 1;
    }
    if (s.over) {
      g.fillStyle = "rgba(255,77,109,0.10)";
      g.beginPath(); g.roundRect(BX, BY, BOARD, BOARD, 18); g.fill();
    }
    g.textAlign = "center";
    g.font = "600 12px system-ui, sans-serif";
    g.fillStyle = PALETTE.muted;
    g.fillText("Swipe or use arrow keys / WASD", W / 2, BY + BOARD + 22);
  },
});
