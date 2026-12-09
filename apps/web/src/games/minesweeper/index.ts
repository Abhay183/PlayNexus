import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";

/** Mine Sweep – classic minesweeper with safe first click, flood fill, flags and chording. */
const W = 600;
const H = 680;
const AREA = 560;
const AREA_Y = 92;
const LONG_PRESS = 0.4;
const MOVE_CANCEL = 14;

const CFG = {
  EASY: { n: 9, mines: 10, par: 60 },
  NORMAL: { n: 12, mines: 22, par: 150 },
  HARD: { n: 16, mines: 40, par: 300 },
} as const;

const NUM_COLORS = ["", "#00D4FF", "#22C98A", "#FF4D6D", "#805CFF", "#FFB547", "#FF7AD9", "#F7F8FC", "#969EB3"];

interface Cell { mine: boolean; adj: number; open: boolean; flag: boolean }
interface Press { idx: number; held: number; sx: number; sy: number; fired: boolean; cancelled: boolean }
interface S {
  n: number;
  mines: number;
  par: number;
  cell: number;
  ox: number;
  oy: number;
  cells: Cell[];
  placed: boolean;
  revealed: number;
  flags: number;
  t: number;
  status: "play" | "won" | "lost";
  endDelay: number;
  exploded: number;
  press: Press | null;
  cursor: number;
  showCursor: boolean;
  score: number;
  sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[];
}

/**
 * The engine's Pointer has no button info, so we listen on the container in the
 * capture phase (fires before the canvas handler) to know whether a press was a
 * right-click, and suppress the context menu there. Registered once per container.
 */
const inputInfo = new WeakMap<HTMLElement, { button: number }>();
function hookInput(container: HTMLElement) {
  let info = inputInfo.get(container);
  if (info) return info;
  const created = { button: 0 };
  info = created;
  inputInfo.set(container, created);
  container.addEventListener("pointerdown", (e) => { created.button = e.button; }, { capture: true });
  container.addEventListener("contextmenu", (e) => e.preventDefault());
  return created;
}

function neighbors(s: S, i: number): number[] {
  const r = Math.floor(i / s.n), c = i % s.n, out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < s.n && cc >= 0 && cc < s.n) out.push(rr * s.n + cc);
    }
  }
  return out;
}

function placeMines(s: S, safe: number) {
  const banned = new Set([safe, ...neighbors(s, safe)]);
  const pool: number[] = [];
  for (let i = 0; i < s.cells.length; i++) if (!banned.has(i)) pool.push(i);
  for (let k = 0; k < s.mines; k++) {
    const j = k + Math.floor(Math.random() * (pool.length - k));
    [pool[k], pool[j]] = [pool[j], pool[k]];
    s.cells[pool[k]].mine = true;
  }
  for (let i = 0; i < s.cells.length; i++) s.cells[i].adj = neighbors(s, i).filter((j) => s.cells[j].mine).length;
  s.placed = true;
}

function center(s: S, i: number) {
  return { x: s.ox + (i % s.n) * s.cell + s.cell / 2, y: s.oy + Math.floor(i / s.n) * s.cell + s.cell / 2 };
}

function burst(s: S, i: number, color: string, count: number) {
  const { x, y } = center(s, i);
  for (let k = 0; k < count; k++) {
    const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 220;
    s.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.5, color });
  }
}

function lose(s: S, i: number, api: CanvasApi) {
  s.status = "lost";
  s.exploded = i;
  s.endDelay = 1.6;
  s.score = s.revealed;
  for (const c of s.cells) if (c.mine) c.open = true;
  burst(s, i, PALETTE.red, 40);
  api.ctx.sound.play("explode");
}

function checkWin(s: S, api: CanvasApi) {
  if (s.revealed !== s.n * s.n - s.mines) return;
  s.status = "won";
  s.endDelay = 1.6;
  for (const c of s.cells) if (c.mine && !c.flag) { c.flag = true; s.flags++; }
  s.score = s.mines * 100 + Math.max(0, s.par - Math.floor(s.t)) * 20;
  api.setScore(s.score);
  api.ctx.sound.play("win");
}

/** One sound per reveal action, scaled by how much of the board opened. */
function revealSound(s: S, i: number, opened: number, api: CanvasApi) {
  const snd = api.ctx.sound;
  if (opened === 1) snd.tone(560 + s.cells[i].adj * 70, 45, { type: "triangle", volume: 0.3 });
  else if (opened <= 6) snd.play("flip");
  else { snd.play("flip"); snd.tone(400, 260, { type: "sine", volume: 0.3, slideTo: Math.min(1600, 400 + opened * 12) }); }
}

/** Returns the number of safe cells opened. `silent` lets chording play one combined sound. */
function reveal(s: S, i: number, api: CanvasApi, silent = false): number {
  const c = s.cells[i];
  if (c.open || c.flag || s.status !== "play") return 0;
  if (!s.placed) placeMines(s, i);
  if (c.mine) { lose(s, i, api); return 0; }
  const stack = [i];
  let opened = 0;
  while (stack.length) {
    const j = stack.pop()!;
    const cj = s.cells[j];
    if (cj.open || cj.flag || cj.mine) continue;
    cj.open = true;
    opened++;
    if (cj.adj === 0) for (const k of neighbors(s, j)) if (!s.cells[k].open) stack.push(k);
  }
  s.revealed += opened;
  api.setScore(s.revealed);
  if (!silent) revealSound(s, i, opened, api);
  checkWin(s, api);
  return opened;
}

function chord(s: S, i: number, api: CanvasApi) {
  const c = s.cells[i];
  if (!c.open || c.adj === 0) return;
  const ns = neighbors(s, i);
  if (ns.filter((j) => s.cells[j].flag).length !== c.adj) {
    api.ctx.sound.tone(160, 70, { type: "triangle", volume: 0.2 }); // flags don't match the number yet
    return;
  }
  let opened = 0;
  for (const j of ns) if (s.status === "play") opened += reveal(s, j, api, true);
  if (opened && s.status === "play") revealSound(s, i, opened, api);
}

function toggleFlag(s: S, i: number, api: CanvasApi) {
  const c = s.cells[i];
  if (c.open || s.status !== "play") return;
  c.flag = !c.flag;
  s.flags += c.flag ? 1 : -1;
  if (c.flag) api.ctx.sound.play("place");
  else api.ctx.sound.tone(700, 60, { type: "sine", volume: 0.3, slideTo: 420 });
  if (c.flag) navigator.vibrate?.(15);
}

function activate(s: S, i: number, api: CanvasApi) {
  if (s.cells[i].open) chord(s, i, api);
  else if (s.cells[i].flag) api.ctx.sound.tone(160, 60, { type: "triangle", volume: 0.2 }); // flagged cells are protected
  else reveal(s, i, api);
}

function cellAt(s: S, x: number, y: number): number {
  const c = Math.floor((x - s.ox) / s.cell), r = Math.floor((y - s.oy) / s.cell);
  return c >= 0 && c < s.n && r >= 0 && r < s.n ? r * s.n + c : -1;
}

function drawFlag(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  g.strokeStyle = PALETTE.text;
  g.lineWidth = Math.max(1.5, size * 0.07);
  g.beginPath(); g.moveTo(x - size * 0.12, y + size * 0.3); g.lineTo(x - size * 0.12, y - size * 0.3); g.stroke();
  g.fillStyle = PALETTE.red;
  g.shadowColor = PALETTE.red; g.shadowBlur = 8;
  g.beginPath(); g.moveTo(x - size * 0.1, y - size * 0.3); g.lineTo(x + size * 0.28, y - size * 0.15); g.lineTo(x - size * 0.1, y); g.closePath(); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = PALETTE.muted;
  g.fillRect(x - size * 0.26, y + size * 0.28, size * 0.3, size * 0.06);
}

function drawMine(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const r = size * 0.22;
  g.strokeStyle = "#2a2f45"; g.lineWidth = size * 0.07;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI;
    g.beginPath(); g.moveTo(x - Math.cos(a) * r * 1.5, y - Math.sin(a) * r * 1.5); g.lineTo(x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5); g.stroke();
  }
  const grad = g.createRadialGradient(x - r * 0.4, y - r * 0.4, 1, x, y, r);
  grad.addColorStop(0, "#5a6080"); grad.addColorStop(1, "#0d0f18");
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    hookInput(api.ctx.container);
    const cfg = CFG[api.ctx.difficulty];
    const cell = Math.floor(AREA / cfg.n);
    const size = cell * cfg.n;
    return {
      n: cfg.n, mines: cfg.mines, par: cfg.par, cell,
      ox: (W - size) / 2, oy: AREA_Y + (AREA - size) / 2,
      cells: Array.from({ length: cfg.n * cfg.n }, () => ({ mine: false, adj: 0, open: false, flag: false })),
      placed: false, revealed: 0, flags: 0, t: 0, status: "play", endDelay: 0, exploded: -1,
      press: null, cursor: Math.floor((cfg.n * cfg.n) / 2), showCursor: false, score: 0, sparks: [],
    };
  },
  onKeyDown(s, key, api) {
    if (s.status !== "play") return;
    const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (d[key]) {
      if (s.showCursor) {
        const r = Math.min(s.n - 1, Math.max(0, Math.floor(s.cursor / s.n) + d[key][0]));
        const c = Math.min(s.n - 1, Math.max(0, (s.cursor % s.n) + d[key][1]));
        if (r * s.n + c !== s.cursor) api.ctx.sound.play("tick");
        s.cursor = r * s.n + c;
      }
      s.showCursor = true;
    } else if (key === " " || key === "Enter") {
      s.showCursor = true;
      activate(s, s.cursor, api);
    } else if (key === "f" || key === "F") {
      s.showCursor = true;
      toggleFlag(s, s.cursor, api);
    }
  },
  onPointerDown(s, p, api) {
    if (s.status !== "play") return;
    s.showCursor = false;
    const idx = cellAt(s, p.x, p.y);
    if (idx < 0) { s.press = null; return; }
    const info = inputInfo.get(api.ctx.container);
    if (info && info.button === 2) { toggleFlag(s, idx, api); s.press = null; return; }
    s.press = { idx, held: 0, sx: p.x, sy: p.y, fired: false, cancelled: false };
  },
  onPointerMove(s, p) {
    const pr = s.press;
    if (pr && !pr.fired && Math.hypot(p.x - pr.sx, p.y - pr.sy) > MOVE_CANCEL) pr.cancelled = true;
  },
  onPointerUp(s, p, api) {
    const pr = s.press;
    s.press = null;
    if (!pr || pr.fired || pr.cancelled || s.status !== "play") return;
    if (cellAt(s, p.x, p.y) === pr.idx) activate(s, pr.idx, api);
  },
  update(s, dt, api) {
    for (const sp of s.sparks) { sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 400 * dt; sp.life -= dt; }
    s.sparks = s.sparks.filter((sp) => sp.life > 0);
    if (s.status === "play") {
      if (s.placed) s.t += dt;
      const pr = s.press;
      if (pr && !pr.fired && !pr.cancelled && api.pointer.down) {
        pr.held += dt;
        if (pr.held >= LONG_PRESS) { pr.fired = true; toggleFlag(s, pr.idx, api); }
      }
      return;
    }
    s.endDelay -= dt;
    if (s.endDelay <= 0) api.end({ score: s.score, won: s.status === "won" });
  },
  render(s, g) {
    // HUD
    const pill = (x: number, w: number, color: string, text: string, icon: (cx: number, cy: number) => void) => {
      g.fillStyle = PALETTE.card;
      g.beginPath(); g.roundRect(x, 22, w, 50, 14); g.fill();
      g.strokeStyle = color; g.globalAlpha = 0.45; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
      icon(x + 28, 47);
      g.fillStyle = PALETTE.text; g.font = "700 22px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
      g.fillText(text, x + 52, 48);
    };
    pill(20, 150, PALETTE.red, String(s.mines - s.flags), (cx, cy) => drawFlag(g, cx, cy, 30));
    pill(W - 170, 150, PALETTE.cyan, `${Math.floor(s.t)}s`, (cx, cy) => {
      g.strokeStyle = PALETTE.cyan; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy, 10, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 6); g.moveTo(cx, cy); g.lineTo(cx + 5, cy + 2); g.stroke();
    });
    g.textAlign = "center"; g.font = "600 13px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
    g.fillText(s.status === "won" ? "FIELD CLEARED" : s.status === "lost" ? "BOOM!" : `${s.n}×${s.n} · ${s.mines} MINES`, W / 2, 48);

    // board frame
    const size = s.cell * s.n;
    g.shadowColor = "rgba(128,92,255,0.4)"; g.shadowBlur = 24;
    g.fillStyle = "#0E1222";
    g.beginPath(); g.roundRect(s.ox - 8, s.oy - 8, size + 16, size + 16, 14); g.fill();
    g.shadowBlur = 0;

    const pad = Math.max(1.5, s.cell * 0.05);
    const pressIdx = s.press && !s.press.cancelled && !s.press.fired ? s.press.idx : -1;
    for (let i = 0; i < s.cells.length; i++) {
      const c = s.cells[i];
      const x = s.ox + (i % s.n) * s.cell, y = s.oy + Math.floor(i / s.n) * s.cell;
      const cx = x + s.cell / 2, cy = y + s.cell / 2;
      if (c.open) {
        g.fillStyle = i === s.exploded ? "rgba(255,77,109,0.55)" : "#151A2C";
        g.beginPath(); g.roundRect(x + pad, y + pad, s.cell - pad * 2, s.cell - pad * 2, s.cell * 0.12); g.fill();
        if (c.mine) {
          if (c.flag) drawFlag(g, cx, cy, s.cell);
          else drawMine(g, cx, cy, s.cell);
        } else if (c.adj) {
          g.fillStyle = NUM_COLORS[c.adj];
          g.font = `800 ${Math.floor(s.cell * 0.52)}px system-ui, sans-serif`;
          g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText(String(c.adj), cx, cy + 1);
        }
      } else {
        const grad = g.createLinearGradient(x, y, x, y + s.cell);
        const pressed = i === pressIdx;
        grad.addColorStop(0, pressed ? "#2A2F55" : "#3A3380");
        grad.addColorStop(1, pressed ? "#20244A" : "#262A5C");
        g.fillStyle = grad;
        g.beginPath(); g.roundRect(x + pad, y + pad, s.cell - pad * 2, s.cell - pad * 2, s.cell * 0.14); g.fill();
        g.fillStyle = "rgba(255,255,255,0.08)";
        g.fillRect(x + pad * 2, y + pad * 2, s.cell - pad * 4, s.cell * 0.18);
        if (c.flag) {
          drawFlag(g, cx, cy, s.cell);
          if (s.status === "lost" && !c.mine) {
            g.strokeStyle = PALETTE.amber; g.lineWidth = 3;
            g.beginPath(); g.moveTo(x + s.cell * 0.2, y + s.cell * 0.2); g.lineTo(x + s.cell * 0.8, y + s.cell * 0.8);
            g.moveTo(x + s.cell * 0.8, y + s.cell * 0.2); g.lineTo(x + s.cell * 0.2, y + s.cell * 0.8); g.stroke();
          }
        }
        if (s.press && i === s.press.idx && !s.press.fired && !s.press.cancelled && s.press.held > 0.08) {
          const k = Math.min(1, s.press.held / LONG_PRESS);
          g.strokeStyle = PALETTE.amber; g.lineWidth = 3;
          g.beginPath(); g.arc(cx, cy, s.cell * 0.36, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); g.stroke();
        }
      }
    }
    if (s.showCursor && s.status === "play") {
      const x = s.ox + (s.cursor % s.n) * s.cell, y = s.oy + Math.floor(s.cursor / s.n) * s.cell;
      g.strokeStyle = PALETTE.cyan; g.lineWidth = 2.5; g.shadowColor = PALETTE.cyan; g.shadowBlur = 10;
      g.strokeRect(x + 1.5, y + 1.5, s.cell - 3, s.cell - 3);
      g.shadowBlur = 0;
    }
    for (const sp of s.sparks) {
      g.globalAlpha = Math.max(0, sp.life);
      g.fillStyle = sp.color;
      g.beginPath(); g.arc(sp.x, sp.y, 2.5, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  },
});
