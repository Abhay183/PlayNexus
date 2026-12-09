import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";

/** Memory Match – flip cards to find pairs of procedurally drawn symbols. */
const W = 720;
const H = 600;
const TOP = 70;
const GAP = 12;
const FLIP_SPEED = 7;
const MISMATCH_WAIT = 0.75;

const CFG = {
  EASY: { cols: 4, rows: 3 },
  NORMAL: { cols: 4, rows: 4 },
  HARD: { cols: 6, rows: 4 },
} as const;

const SYMBOL_COLORS = [
  PALETTE.amber, PALETTE.red, PALETTE.cyan, PALETTE.green, PALETTE.violet, "#FF7AD9",
  "#7CF5FF", "#FFE066", "#9B8CFF", "#4DA3FF", "#FF9F5A", "#5CFFB0",
];

interface Card { sym: number; up: boolean; matched: boolean; flip: number; glow: number; shake: number }
interface S {
  cols: number;
  rows: number;
  cw: number;
  ch: number;
  ox: number;
  oy: number;
  cards: Card[];
  first: number;
  pending: [number, number] | null;
  wait: number;
  moves: number;
  pairs: number;
  found: number;
  t: number;
  score: number;
  done: boolean;
  endDelay: number;
  cursor: number;
  showCursor: boolean;
  /** Consecutive matches without a miss (sound only). */
  streak: number;
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, points: number, inner: number) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

function poly(g: CanvasRenderingContext2D, x: number, y: number, r: number, sides: number, rot: number) {
  g.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
}

/** Draws one of 12 symbols centred at (x, y) with radius r. */
function drawSymbol(g: CanvasRenderingContext2D, sym: number, x: number, y: number, r: number) {
  const color = SYMBOL_COLORS[sym];
  g.fillStyle = color;
  g.strokeStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.lineWidth = r * 0.22;
  g.lineCap = "round";
  g.lineJoin = "round";
  switch (sym) {
    case 0: star(g, x, y, r, 5, 0.45); g.fill(); break;
    case 1: // heart
      g.beginPath();
      g.moveTo(x, y + r * 0.85);
      g.bezierCurveTo(x - r * 1.3, y - r * 0.1, x - r * 0.6, y - r * 1.05, x, y - r * 0.4);
      g.bezierCurveTo(x + r * 0.6, y - r * 1.05, x + r * 1.3, y - r * 0.1, x, y + r * 0.85);
      g.fill(); break;
    case 2: poly(g, x, y, r, 4, 0); g.fill(); break; // diamond
    case 3: poly(g, x, y + r * 0.15, r, 3, -Math.PI / 2); g.fill(); break;
    case 4: poly(g, x, y, r * 0.95, 6, 0); g.fill(); break;
    case 5: // plus
      g.beginPath(); g.roundRect(x - r * 0.28, y - r, r * 0.56, r * 2, r * 0.15); g.roundRect(x - r, y - r * 0.28, r * 2, r * 0.56, r * 0.15); g.fill(); break;
    case 6: // crescent moon
      g.beginPath(); g.arc(x, y, r, Math.PI * 0.3, Math.PI * 1.7, false);
      g.arc(x + r * 0.45, y - r * 0.1, r * 0.78, Math.PI * 1.55, Math.PI * 0.45, true); g.closePath(); g.fill(); break;
    case 7: // lightning bolt
      g.beginPath();
      g.moveTo(x + r * 0.25, y - r); g.lineTo(x - r * 0.55, y + r * 0.15); g.lineTo(x - r * 0.02, y + r * 0.15);
      g.lineTo(x - r * 0.25, y + r); g.lineTo(x + r * 0.55, y - r * 0.15); g.lineTo(x + r * 0.02, y - r * 0.15);
      g.closePath(); g.fill(); break;
    case 8: // ring with core
      g.beginPath(); g.arc(x, y, r * 0.82, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(x, y, r * 0.28, 0, Math.PI * 2); g.fill(); break;
    case 9: // water drop
      g.beginPath(); g.moveTo(x, y - r);
      g.bezierCurveTo(x + r * 0.2, y - r * 0.5, x + r * 0.8, y, x + r * 0.8, y + r * 0.3);
      g.arc(x, y + r * 0.3, r * 0.8, 0, Math.PI, false);
      g.bezierCurveTo(x - r * 0.8, y, x - r * 0.2, y - r * 0.5, x, y - r);
      g.fill(); break;
    case 10: // flower
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.42, r * 0.26, a, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = PALETTE.text; g.beginPath(); g.arc(x, y, r * 0.24, 0, Math.PI * 2); g.fill(); break;
    default: // orbit
      g.beginPath(); g.ellipse(x, y, r, r * 0.4, -0.5, 0, Math.PI * 2); g.lineWidth = r * 0.12; g.stroke();
      g.beginPath(); g.arc(x, y, r * 0.38, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x + r * 0.85, y - r * 0.48, r * 0.14, 0, Math.PI * 2); g.fill();
  }
  g.shadowBlur = 0;
}

function finishScore(s: S): number {
  const movesBonus = Math.max(0, Math.round(s.pairs * 2.5 - s.moves)) * 50;
  const timeBonus = Math.max(0, Math.round(s.pairs * 6 - s.t)) * 10;
  return s.pairs * 100 + movesBonus + timeBonus;
}

function hideMismatch(s: S, api: CanvasApi) {
  if (!s.pending) return;
  api.ctx.sound.tone(520, 70, { type: "sine", volume: 0.15, slideTo: 340 });
  for (const i of s.pending) s.cards[i].up = false;
  s.pending = null;
  s.wait = 0;
}

function pick(s: S, i: number, api: CanvasApi) {
  if (s.done || i < 0) return;
  if (s.pending) hideMismatch(s, api);
  const c = s.cards[i];
  if (c.up || c.matched) return;
  c.up = true;
  api.ctx.sound.play("flip");
  if (s.first < 0) { s.first = i; return; }
  const a = s.cards[s.first];
  s.moves++;
  if (a.sym === c.sym) {
    a.matched = c.matched = true;
    a.glow = c.glow = 1;
    s.found++;
    s.score = s.found * 100;
    api.setScore(s.score);
    s.streak++;
    if (s.found < s.pairs) {
      // Match chime climbs with each consecutive match; three in a row adds a combo flourish.
      const f = 784 * 2 ** ((Math.min(s.streak - 1, 8) * 2) / 12);
      api.ctx.sound.tone(f, 160, { type: "triangle", volume: 0.45, slideTo: f * 1.5 });
      if (s.streak >= 3) api.ctx.sound.play("combo");
    }
    if (s.found === s.pairs) {
      s.done = true;
      s.endDelay = 1.2;
      s.score = finishScore(s);
      api.setScore(s.score);
      api.ctx.sound.play("win");
    }
  } else {
    s.pending = [s.first, i];
    s.wait = MISMATCH_WAIT;
    a.shake = c.shake = 0.35;
    s.streak = 0;
    api.ctx.sound.tone(300, 160, { type: "triangle", volume: 0.35, slideTo: 190 });
  }
  s.first = -1;
}

function cardRect(s: S, i: number) {
  return { x: s.ox + (i % s.cols) * (s.cw + GAP), y: s.oy + Math.floor(i / s.cols) * (s.ch + GAP) };
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const { cols, rows } = CFG[api.ctx.difficulty];
    const pairs = (cols * rows) / 2;
    const syms = Array.from({ length: 12 }, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, pairs);
    const deck = [...syms, ...syms];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const availW = W - 40, availH = H - TOP - 20;
    const ch = Math.min((availH - GAP * (rows - 1)) / rows, ((availW - GAP * (cols - 1)) / cols) / 0.78);
    const cw = ch * 0.78;
    const gw = cols * cw + (cols - 1) * GAP, gh = rows * ch + (rows - 1) * GAP;
    return {
      cols, rows, cw, ch, ox: (W - gw) / 2, oy: TOP + (availH - gh) / 2,
      cards: deck.map((sym) => ({ sym, up: false, matched: false, flip: 0, glow: 0, shake: 0 })),
      first: -1, pending: null, wait: 0, moves: 0, pairs, found: 0, t: 0, score: 0,
      done: false, endDelay: 0, cursor: 0, showCursor: false, streak: 0,
    };
  },
  onKeyDown(s, key, api) {
    const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (d[key]) {
      if (s.showCursor) {
        const r = (Math.floor(s.cursor / s.cols) + d[key][0] + s.rows) % s.rows;
        const c = ((s.cursor % s.cols) + d[key][1] + s.cols) % s.cols;
        s.cursor = r * s.cols + c;
        api.ctx.sound.play("tick");
      }
      s.showCursor = true;
    } else if (key === " " || key === "Enter") {
      s.showCursor = true;
      pick(s, s.cursor, api);
    }
  },
  onPointerDown(s, p, api) {
    s.showCursor = false;
    for (let i = 0; i < s.cards.length; i++) {
      const r = cardRect(s, i);
      if (p.x >= r.x && p.x <= r.x + s.cw && p.y >= r.y && p.y <= r.y + s.ch) { pick(s, i, api); return; }
    }
  },
  update(s, dt, api) {
    for (const c of s.cards) {
      const target = c.up || c.matched ? 1 : 0;
      if (c.flip < target) c.flip = Math.min(target, c.flip + dt * FLIP_SPEED);
      else if (c.flip > target) c.flip = Math.max(target, c.flip - dt * FLIP_SPEED);
      c.glow = Math.max(0, c.glow - dt * 1.2);
      c.shake = Math.max(0, c.shake - dt);
    }
    if (s.pending) {
      s.wait -= dt;
      if (s.wait <= 0) hideMismatch(s, api);
    }
    if (!s.done) { s.t += dt; return; }
    s.endDelay -= dt;
    if (s.endDelay <= 0) api.end({ score: s.score, won: true });
  },
  render(s, g) {
    // HUD
    const stat = (x: number, label: string, value: string, color: string) => {
      g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "600 12px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
      g.fillText(label, x, 22);
      g.font = "800 22px system-ui, sans-serif"; g.fillStyle = color;
      g.fillText(value, x, 46);
    };
    stat(W * 0.2, "MOVES", String(s.moves), PALETTE.violet);
    stat(W * 0.5, "PAIRS", `${s.found} / ${s.pairs}`, PALETTE.green);
    stat(W * 0.8, "TIME", `${Math.floor(s.t)}s`, PALETTE.cyan);

    const now = performance.now() / 1000;
    for (let i = 0; i < s.cards.length; i++) {
      const c = s.cards[i];
      const r = cardRect(s, i);
      const cx = r.x + s.cw / 2 + (c.shake > 0 ? Math.sin(c.shake * 60) * 5 * c.shake : 0);
      const cy = r.y + s.ch / 2;
      const sx = Math.abs(Math.cos(c.flip * Math.PI));
      const faceUp = c.flip > 0.5;
      g.save();
      g.translate(cx, cy);
      g.scale(Math.max(0.02, sx), 1 + 0.06 * Math.sin(c.flip * Math.PI));
      const x0 = -s.cw / 2, y0 = -s.ch / 2;
      if (faceUp) {
        const color = SYMBOL_COLORS[c.sym];
        g.shadowColor = color;
        g.shadowBlur = c.matched ? 10 + c.glow * 30 : 8;
        const grad = g.createLinearGradient(0, y0, 0, -y0);
        grad.addColorStop(0, "#1E2540"); grad.addColorStop(1, "#141A2E");
        g.fillStyle = grad;
        g.beginPath(); g.roundRect(x0, y0, s.cw, s.ch, 12); g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = color; g.globalAlpha = c.matched ? 0.9 : 0.5; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1;
        drawSymbol(g, c.sym, 0, 0, Math.min(s.cw, s.ch) * 0.3);
      } else {
        const grad = g.createLinearGradient(x0, y0, -x0, -y0);
        grad.addColorStop(0, "#5B3FE0"); grad.addColorStop(1, "#2A2470");
        g.fillStyle = grad;
        g.beginPath(); g.roundRect(x0, y0, s.cw, s.ch, 12); g.fill();
        g.strokeStyle = "rgba(0,212,255,0.35)"; g.lineWidth = 1.5;
        g.beginPath(); g.roundRect(x0 + 6, y0 + 6, s.cw - 12, s.ch - 12, 8); g.stroke();
        g.globalAlpha = 0.55 + 0.15 * Math.sin(now * 2 + i);
        g.fillStyle = PALETTE.cyan;
        poly(g, 0, 0, Math.min(s.cw, s.ch) * 0.16, 4, 0); g.fill();
        g.strokeStyle = "rgba(247,248,252,0.25)"; g.lineWidth = 1;
        poly(g, 0, 0, Math.min(s.cw, s.ch) * 0.28, 4, 0); g.stroke();
        g.globalAlpha = 1;
      }
      g.restore();
      if (s.showCursor && i === s.cursor && !s.done) {
        g.strokeStyle = PALETTE.amber; g.lineWidth = 3; g.shadowColor = PALETTE.amber; g.shadowBlur = 12;
        g.beginPath(); g.roundRect(r.x - 4, r.y - 4, s.cw + 8, s.ch + 8, 14); g.stroke();
        g.shadowBlur = 0;
      }
    }
  },
});
