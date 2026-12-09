import { canvasGame, PALETTE, type CanvasApi, type Pointer } from "../engine/canvas-game";
import {
  MODES, VAULTS_PER_RUN, TIME_BONUS_MAX, TIME_BONUS_WINDOW_SEC,
  allCodes, feedback, filterCandidates, randomCode, timeBonus, vaultScore,
  type Code, type Feedback, type ModeConfig,
} from "./rules";

/**
 * Cipher Crack – crack 3 vault codes by deduction ("bulls and cows" family).
 *
 * Each guess returns two non-positional counters: EXACT (right symbol, right slot) and
 * PARTIAL (right symbol, wrong slot). 10 attempts per vault.
 *   EASY   4 slots, 6 symbols, no repeats   (factor 1)   + "possible codes left" learning aid
 *   NORMAL 4 slots, 6 symbols, repeats       (factor 1.5)
 *   HARD   5 slots, 8 symbols, repeats       (factor 2)
 * Vault score = (attempts remaining + 1) × 100 × factor + time bonus (200 → 0 linearly over 180 s).
 * A failed vault reveals the code and scores 0. won = all 3 vaults cracked.
 *
 * Anti-cheat derivation (meta.json):
 *  - maxScore 6600: best possible vault = HARD, cracked on guess 1 (9 remaining) in 0 s
 *    = (9 + 1) × 100 × 2 + 200 = 2200; × 3 vaults = 6600.
 *  - maxScorePerSecond 300: every vault ends with a door/lockdown interlude that cannot be skipped
 *    for the first 1.4 s, and the launcher countdown (~2 s) is inside the server-timed session.
 *    An extremely lucky but legit HARD run cracking all 3 vaults on guess 2 (≈1 in 750 per vault
 *    for a perfect logician) at 2.5 s per guess scores ≈ 3 × 1995 = 5985 in ≥ 3 × (5 + 1.4) + 2 ≈ 21 s
 *    ≈ 285/s. 300/s (+50 server grace) keeps that accepted; typical excellent runs are 10–40/s.
 *    The theoretical first-guess-every-vault run (p ≈ 1e-13 on Hard) would be rejected, as it should.
 *  - minSessionSec 6: the fastest conceivable run is 3 × (≈0.8 s input + 1.4 s interlude) ≈ 6.6 s.
 */

const W = 1280, H = 800;
const TAU = Math.PI * 2;

const SYMBOLS = [
  { name: "Triangle", color: "#00D4FF", light: "#9BEEFF" },
  { name: "Square", color: "#8B6BFF", light: "#CBBDFF" },
  { name: "Circle", color: "#22C98A", light: "#9CF0CF" },
  { name: "Diamond", color: "#FFB547", light: "#FFE0A8" },
  { name: "Star", color: "#FF4D6D", light: "#FFB0BF" },
  { name: "Hexagon", color: "#4F8BFF", light: "#B5CDFF" },
  { name: "Cross", color: "#A3E635", light: "#DCF7A8" },
  { name: "Crescent", color: "#F472D0", light: "#FBC2EC" },
] as const;
const SYM_TONES = [523, 587, 659, 698, 784, 880, 988, 1047];

// Layout (logical px)
const LP = { x: 24, y: 24, w: 300, h: 752 };
const CP = { x: 340, y: 24, w: 600, h: 752 };
const RP = { x: 956, y: 24, w: 300, h: 752 };
const ROW_X = 354, ROW_W = 572, ROW_Y0 = 140, ROW_H = 54, ROW_STEP = 61.4;
const SLOT = 46, SLOT_STEP = 56, SLOT_X0 = 412, SLOT_AREA = 272;
const PILL_EX = { x: 690, w: 110 }, PILL_PA = { x: 808, w: 112 };
const DOOR = { x: 640, y: 392, r: 168 };
const SKIP_AFTER = 1.4, AUTO_ADVANCE = 3.4, RESULT_DELAY = 0.65;

let FD = "system-ui, sans-serif";
let FB = "system-ui, sans-serif";
function loadFonts() {
  try {
    const cs = getComputedStyle(document.body);
    const r = cs.getPropertyValue("--font-rajdhani").trim();
    const j = cs.getPropertyValue("--font-jakarta").trim() || cs.getPropertyValue("--font-inter").trim();
    if (r) FD = `${r}, system-ui, sans-serif`;
    if (j) FB = `${j}, system-ui, sans-serif`;
  } catch { /* keep system fonts */ }
}

interface Row { guess: number[]; fb: Feedback; t: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface VaultResult { cracked: boolean; points: number }
type Phase = "play" | "cracked" | "failed";

interface S {
  mode: ModeConfig;
  easy: boolean;
  vault: number;
  secret: number[];
  rows: Row[];
  input: (number | null)[];
  slotPop: number[];
  vaultTime: number;
  score: number;
  shownScore: number;
  results: VaultResult[];
  phase: Phase;
  phaseT: number;
  gain: { base: number; bonus: number; total: number } | null;
  cands: Code[] | null;
  shownCands: number;
  totalCodes: number;
  msg: string;
  sub: string;
  msgColor: string;
  msgT: number;
  hover: string | null;
  press: { id: string; t: number } | null;
  shake: number;
  particles: Particle[];
  queue: { at: number; fn: () => void }[];
  t: number;
  doorSfx: number;
  finished: boolean;
  lastTone: number;
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const easeInOut = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
const pad2 = (n: number) => String(n).padStart(2, "0");

function slotX(mode: ModeConfig, i: number) {
  const off = (SLOT_AREA - (mode.slots * SLOT_STEP - (SLOT_STEP - SLOT))) / 2;
  return SLOT_X0 + off + i * SLOT_STEP;
}
const rowY = (i: number) => ROW_Y0 + i * ROW_STEP;

function keypadRects(mode: ModeConfig) {
  const cols = 2, rows = Math.ceil(mode.symbols / cols), gap = 12;
  const top = 204, areaH = 412;
  const bw = (RP.w - 32 - gap) / cols;
  const bh = Math.min(112, (areaH - gap * (rows - 1)) / rows);
  const startY = top + (areaH - (bh * rows + gap * (rows - 1))) / 2;
  return Array.from({ length: mode.symbols }, (_, i) => ({
    x: RP.x + 16 + (i % cols) * (bw + gap), y: startY + Math.floor(i / cols) * (bh + gap), w: bw, h: bh,
  }));
}
const CLEAR_BTN = { x: RP.x + 16, y: 676, w: 104, h: 84 };
const SUBMIT_BTN = { x: RP.x + 132, y: 676, w: 152, h: 84 };
const inRect = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/* ---------------- state ---------------- */

function newVault(s: S) {
  s.secret = randomCode(s.mode);
  s.rows = [];
  s.input = Array(s.mode.slots).fill(null);
  s.slotPop = Array(s.mode.slots).fill(0);
  s.vaultTime = 0;
  s.phase = "play";
  s.phaseT = 0;
  s.gain = null;
  s.cands = s.easy ? allCodes(s.mode) : null;
  s.shownCands = s.cands?.length ?? 0;
  setMsg(s, `Vault ${pad2(s.vault + 1)} online`, `Enter a ${s.mode.slots}-symbol code`, PALETTE.cyan);
}

function setMsg(s: S, msg: string, sub: string, color: string) {
  s.msg = msg; s.sub = sub; s.msgColor = color; s.msgT = 0;
}

function burst(s: S, x: number, y: number, n: number, colors: readonly string[], speed = 260) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = speed * (0.3 + Math.random() * 0.9);
    const max = 0.6 + Math.random() * 0.9;
    s.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color: colors[i % colors.length], size: 2 + Math.random() * 3.5 });
  }
  if (s.particles.length > 600) s.particles.splice(0, s.particles.length - 600);
}

function later(s: S, delay: number, fn: () => void) { s.queue.push({ at: s.t + delay, fn }); }

function error(s: S, api: CanvasApi, msg: string, sub: string) {
  setMsg(s, msg, sub, PALETTE.red);
  s.shake = 0.35;
  api.ctx.sound.play("error");
}

/* ---------------- input actions ---------------- */

function pickSymbol(s: S, api: CanvasApi, sym: number) {
  if (s.phase !== "play" || sym >= s.mode.symbols) return;
  const slot = s.input.indexOf(null);
  if (slot < 0) { error(s, api, "Code is full", "Press Enter / SUBMIT, or clear a slot"); return; }
  if (!s.mode.repeats && s.input.includes(sym)) { error(s, api, "No repeats on Easy", "Each symbol appears at most once"); return; }
  s.input[slot] = sym;
  s.slotPop[slot] = 1;
  s.press = { id: `sym:${sym}`, t: 0.18 };
  if (s.t - s.lastTone > 0.04) { api.ctx.sound.tone(SYM_TONES[sym], 80, { type: "triangle", volume: 0.32 }); s.lastTone = s.t; }
  if (!s.input.includes(null)) setMsg(s, "Code ready", "Press Enter or SUBMIT to try it", PALETTE.green);
  else if (s.msgColor === PALETTE.red) setMsg(s, `${s.mode.slots - s.input.filter((v) => v === null).length} of ${s.mode.slots} set`, "Keep entering symbols", PALETTE.cyan);
}

function clearSlot(s: S, api: CanvasApi, slot: number) {
  if (s.phase !== "play" || s.input[slot] === null) return;
  s.input[slot] = null;
  s.slotPop[slot] = -1;
  api.ctx.sound.play("pop");
}

function clearLast(s: S, api: CanvasApi) {
  if (s.phase !== "play") return;
  s.press = { id: "clear", t: 0.18 };
  for (let i = s.input.length - 1; i >= 0; i--) {
    if (s.input[i] !== null) { clearSlot(s, api, i); return; }
  }
  api.ctx.sound.play("tick");
}

function submit(s: S, api: CanvasApi) {
  if (s.phase !== "play") return;
  s.press = { id: "submit", t: 0.18 };
  const missing = s.input.filter((v) => v === null).length;
  if (missing) { error(s, api, "Code incomplete", `Fill all ${s.mode.slots} slots first (${missing} empty)`); return; }
  const guess = s.input as number[];
  const fb = feedback(guess, s.secret);
  s.rows.push({ guess: [...guess], fb, t: 0 });
  s.input = Array(s.mode.slots).fill(null);
  s.slotPop = Array(s.mode.slots).fill(0);
  api.ctx.sound.play("click");
  const ri = s.rows.length - 1;
  const py = rowY(ri) + ROW_H / 2;
  later(s, 0.18, () => {
    if (fb.exact > 0) { api.ctx.sound.tone(660 + fb.exact * 70, 120, { type: "square", volume: 0.2, slideTo: 760 + fb.exact * 90 }); burst(s, PILL_EX.x + 20, py, 6 + fb.exact * 3, [PALETTE.green, "#9CF0CF"], 140); }
    else api.ctx.sound.tone(240, 70, { type: "sine", volume: 0.25 });
  });
  later(s, 0.46, () => {
    if (fb.partial > 0) { api.ctx.sound.tone(520 + fb.partial * 50, 110, { type: "triangle", volume: 0.26 }); burst(s, PILL_PA.x + 20, py, 5 + fb.partial * 3, [PALETTE.amber, "#FFE0A8"], 130); }
    else api.ctx.sound.tone(200, 70, { type: "sine", volume: 0.22 });
  });

  if (s.cands) s.cands = filterCandidates(s.cands, guess, fb);

  if (fb.exact === s.mode.slots) {
    s.gain = vaultScore(s.mode, s.rows.length, s.vaultTime);
    s.score += s.gain.total;
    s.results.push({ cracked: true, points: s.gain.total });
    api.setScore(s.score);
    s.phase = "cracked";
    s.phaseT = -RESULT_DELAY;
    s.doorSfx = 0;
    setMsg(s, "ACCESS GRANTED", `+${fmt(s.gain.total)} · cracked in ${s.rows.length} ${s.rows.length === 1 ? "try" : "tries"}`, PALETTE.green);
    return;
  }
  const left = s.mode.attempts - s.rows.length;
  if (left <= 0) {
    s.results.push({ cracked: false, points: 0 });
    s.phase = "failed";
    s.phaseT = -RESULT_DELAY;
    s.doorSfx = 0;
    setMsg(s, "LOCKDOWN", "Out of attempts · code revealed", PALETTE.red);
    return;
  }
  const head = `${fb.exact} exact · ${fb.partial} partial`;
  if (left === 1) setMsg(s, head, "Final attempt! Make it count", PALETTE.amber);
  else if (s.cands && s.cands.length === 1) setMsg(s, head, "Only one code fits every clue", PALETTE.green);
  else setMsg(s, head, `${left} attempts left`, fb.exact + fb.partial ? PALETTE.cyan : PALETTE.muted);
  if (s.cands && s.cands.length === 1) later(s, 0.7, () => api.ctx.sound.play("coin"));
}

function advance(s: S, api: CanvasApi, fromInput = false) {
  if (s.finished) return;
  if (s.vault + 1 >= VAULTS_PER_RUN) {
    // Finish from the update loop, never inside the key/tap handler: the same Enter/tap would
    // otherwise reach the launcher's game-over screen and instantly trigger "Play again".
    if (fromInput) { s.phaseT = Math.max(s.phaseT, AUTO_ADVANCE - 0.25); return; }
    s.finished = true;
    const won = s.results.every((r) => r.cracked);
    api.ctx.sound.play(won ? "win" : "lose");
    api.end({ score: s.score, won });
    return;
  }
  s.vault++;
  newVault(s);
  api.ctx.sound.play("powerup");
}

function canSkip(s: S) { return s.phase !== "play" && s.phaseT >= SKIP_AFTER; }

function hitTest(s: S, p: { x: number; y: number }): string | null {
  if (s.phase !== "play") return null;
  const keys = keypadRects(s.mode);
  for (let i = 0; i < keys.length; i++) if (inRect(p, keys[i])) return `sym:${i}`;
  if (inRect(p, CLEAR_BTN)) return "clear";
  if (inRect(p, SUBMIT_BTN)) return "submit";
  const ri = s.rows.length;
  const y = rowY(ri);
  if (p.y >= y && p.y <= y + ROW_H) {
    for (let i = 0; i < s.mode.slots; i++) {
      const x = slotX(s.mode, i);
      if (p.x >= x - 4 && p.x <= x + SLOT + 4) return `slot:${i}`;
    }
    if (p.x >= PILL_EX.x && p.x <= PILL_PA.x + PILL_PA.w && !s.input.includes(null)) return "submit";
  }
  return null;
}

/* ---------------- drawing helpers ---------------- */

function glyphPath(g: CanvasRenderingContext2D, i: number, cx: number, cy: number, r: number) {
  g.beginPath();
  switch (i) {
    case 0: // triangle
      g.moveTo(cx, cy - r); g.lineTo(cx + r * 0.95, cy + r * 0.7); g.lineTo(cx - r * 0.95, cy + r * 0.7); g.closePath(); break;
    case 1: // square
      g.roundRect(cx - r * 0.76, cy - r * 0.76, r * 1.52, r * 1.52, r * 0.16); break;
    case 2: // circle
      g.arc(cx, cy, r * 0.86, 0, TAU); break;
    case 3: // diamond
      g.moveTo(cx, cy - r); g.lineTo(cx + r * 0.78, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r * 0.78, cy); g.closePath(); break;
    case 4: { // star
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.44 : r;
        if (k) g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); else g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath(); break;
    }
    case 5: { // hexagon
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3, rr = r * 0.9;
        if (k) g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); else g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath(); break;
    }
    case 6: { // cross / plus
      const a = r * 0.3, b = r * 0.88;
      const pts = [[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]];
      pts.forEach(([x, y], k) => (k ? g.lineTo(cx + x, cy + y) : g.moveTo(cx + x, cy + y)));
      g.closePath(); break;
    }
    default: { // crescent (rotated), built from two circle arcs
      const R = r * 0.92, R2 = r * 0.74, d = r * 0.46;
      const x = (d * d + R * R - R2 * R2) / (2 * d), h = Math.sqrt(Math.max(0, R * R - x * x));
      const rot = -0.55, c = Math.cos(rot), sn = Math.sin(rot);
      const tx = (px: number, py: number): [number, number] => [cx + px * c - py * sn, cy + px * sn + py * c];
      const th = Math.atan2(h, x);
      const steps = 28;
      for (let k = 0; k <= steps; k++) { // outer arc, through the left side
        const a = th + ((TAU - 2 * th) * k) / steps;
        const [px, py] = tx(Math.cos(a) * R, Math.sin(a) * R);
        if (k) g.lineTo(px, py); else g.moveTo(px, py);
      }
      const a0 = Math.atan2(-h, x - d), a1 = Math.atan2(h, x - d);
      const start = a0 < 0 ? a0 + TAU : a0;
      for (let k = 1; k <= steps; k++) { // inner arc, back along the left side of circle 2
        const a = start + ((a1 - start) * k) / steps;
        const [px, py] = tx(d + Math.cos(a) * R2, Math.sin(a) * R2);
        g.lineTo(px, py);
      }
      g.closePath();
    }
  }
}

function drawGlyph(g: CanvasRenderingContext2D, i: number, cx: number, cy: number, r: number, alpha = 1, glow = 14) {
  const sym = SYMBOLS[i];
  g.save();
  g.globalAlpha *= alpha;
  glyphPath(g, i, cx, cy, r);
  const grad = g.createLinearGradient(cx, cy - r, cx, cy + r);
  grad.addColorStop(0, sym.light);
  grad.addColorStop(0.55, sym.color);
  grad.addColorStop(1, sym.color);
  g.shadowColor = sym.color;
  g.shadowBlur = glow;
  g.fillStyle = grad;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = Math.max(1.2, r * 0.07);
  g.strokeStyle = "rgba(255,255,255,0.6)";
  g.stroke();
  g.restore();
}

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 18, accent?: string) {
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, "#141a2b");
  grad.addColorStop(1, "#0d1120");
  g.fillStyle = grad;
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.strokeStyle = accent ?? "#252D44";
  g.lineWidth = 1.5;
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.05)";
  g.beginPath(); g.moveTo(x + r, y + 1.5); g.lineTo(x + w - r, y + 1.5); g.stroke();
}

function card(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = "rgba(23,29,46,0.85)";
  g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
  g.strokeStyle = "rgba(37,45,68,0.9)";
  g.lineWidth = 1;
  g.stroke();
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string = PALETTE.muted, align: CanvasTextAlign = "left", size = 12) {
  g.font = `700 ${size}px ${FB}`;
  g.fillStyle = color;
  g.textAlign = align;
  g.letterSpacing = "1.5px";
  g.fillText(text, x, y);
  g.letterSpacing = "0px";
}

function big(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", glow = 0) {
  g.font = `700 ${size}px ${FD}`;
  g.fillStyle = color;
  g.textAlign = align;
  if (glow) { g.shadowColor = color; g.shadowBlur = glow; }
  g.fillText(text, x, y);
  g.shadowBlur = 0;
}

function exactIcon(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, on: boolean) {
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, TAU);
  g.fillStyle = on ? PALETTE.green : "rgba(34,201,138,0.18)";
  if (on) { g.shadowColor = PALETTE.green; g.shadowBlur = 12; }
  g.fill();
  g.shadowBlur = 0;
  // check mark: exact = solid disc with a tick
  g.strokeStyle = on ? "#06281b" : "rgba(34,201,138,0.6)";
  g.lineWidth = r * 0.28; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(cx - r * 0.45, cy + r * 0.02); g.lineTo(cx - r * 0.1, cy + r * 0.38); g.lineTo(cx + r * 0.48, cy - r * 0.36); g.stroke();
  g.restore();
}

function partialIcon(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, on: boolean) {
  g.save();
  // partial = hollow ring with a swap arrow-ish half fill
  g.beginPath(); g.arc(cx, cy, r - 1.5, 0, TAU);
  g.strokeStyle = on ? PALETTE.amber : "rgba(255,181,71,0.35)";
  g.lineWidth = 3;
  if (on) { g.shadowColor = PALETTE.amber; g.shadowBlur = 12; }
  g.stroke();
  g.shadowBlur = 0;
  g.beginPath(); g.arc(cx, cy, r * 0.42, 0, TAU);
  g.fillStyle = on ? PALETTE.amber : "rgba(255,181,71,0.3)";
  g.fill();
  g.restore();
}

function pill(g: CanvasRenderingContext2D, kind: "exact" | "partial", x: number, y: number, w: number, h: number, value: number | null, t: number) {
  const color = kind === "exact" ? PALETTE.green : PALETTE.amber;
  const reveal = value === null ? 0 : ease(t / 0.3);
  const on = value !== null && value > 0 && reveal > 0;
  g.save();
  g.fillStyle = on ? (kind === "exact" ? "rgba(34,201,138,0.12)" : "rgba(255,181,71,0.11)") : "rgba(9,11,20,0.55)";
  g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill();
  g.strokeStyle = on ? (kind === "exact" ? "rgba(34,201,138,0.55)" : "rgba(255,181,71,0.5)") : "rgba(37,45,68,0.9)";
  g.lineWidth = 1.2; g.stroke();
  if (on && t < 0.6) { // flash on reveal
    g.globalAlpha = 1 - t / 0.6;
    g.shadowColor = color; g.shadowBlur = 24;
    g.strokeStyle = color; g.lineWidth = 2; g.stroke();
    g.shadowBlur = 0; g.globalAlpha = 1;
  }
  const cy = y + h / 2;
  if (kind === "exact") exactIcon(g, x + 18, cy, 9, on); else partialIcon(g, x + 18, cy, 9, on);
  g.textAlign = "left";
  if (value === null) {
    big(g, "–", x + 34, cy + 8, 22, "rgba(150,158,179,0.35)");
  } else {
    g.globalAlpha = Math.max(0.15, reveal);
    const shown = Math.round(value * reveal);
    big(g, String(shown), x + 34, cy + 8, 24, on ? "#F7F8FC" : "rgba(150,158,179,0.6)");
    g.globalAlpha = 1;
  }
  label(g, kind === "exact" ? "EXACT" : "PARTIAL", x + 54, cy + 4.5, on ? color : "rgba(150,158,179,0.55)", "left", 10.5);
  g.restore();
}

/* ---------------- vault door ---------------- */

function drawDoorBody(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, accent: string, dialRot: number, bolts: number) {
  // bolts
  for (let k = 0; k < 12; k++) {
    const a = (k * TAU) / 12 + Math.PI / 12;
    const out = R * (0.98 + 0.1 * (1 - bolts));
    g.save();
    g.translate(cx + Math.cos(a) * out, cy + Math.sin(a) * out);
    g.rotate(a);
    const bg = g.createLinearGradient(-14, -8, -14, 8);
    bg.addColorStop(0, "#9aa6c4"); bg.addColorStop(1, "#4a5573");
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(-22, -8, 26, 16, 4); g.fill();
    g.restore();
  }
  // outer door plate
  const plate = g.createRadialGradient(cx - R * 0.3, cy - R * 0.4, R * 0.1, cx, cy, R);
  plate.addColorStop(0, "#56627f"); plate.addColorStop(0.6, "#2b3450"); plate.addColorStop(1, "#1a2036");
  g.fillStyle = plate;
  g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 2; g.stroke();
  // engraved rings
  for (const [f, a] of [[0.86, 0.35], [0.72, 0.25], [0.6, 0.18]] as const) {
    g.beginPath(); g.arc(cx, cy, R * f, 0, TAU);
    g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.arc(cx, cy + 1.5, R * f, 0, TAU);
    g.strokeStyle = `rgba(255,255,255,${a * 0.3})`; g.lineWidth = 1; g.stroke();
  }
  // dial ticks
  for (let k = 0; k < 40; k++) {
    const a = (k * TAU) / 40 + dialRot * 0.25;
    const r1 = R * 0.5, r2 = R * (k % 5 ? 0.54 : 0.57);
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    g.strokeStyle = "rgba(200,210,235,0.45)"; g.lineWidth = k % 5 ? 1.5 : 2.5; g.stroke();
  }
  // handle spokes
  g.save();
  g.translate(cx, cy); g.rotate(dialRot);
  for (let k = 0; k < 3; k++) {
    g.rotate(TAU / 3);
    const sg = g.createLinearGradient(0, -6, 0, 6);
    sg.addColorStop(0, "#c4cde3"); sg.addColorStop(1, "#5b6788");
    g.fillStyle = sg;
    g.beginPath(); g.roundRect(0, -6, R * 0.44, 12, 6); g.fill();
    g.beginPath(); g.arc(R * 0.44, 0, 11, 0, TAU); g.fill();
  }
  g.restore();
  // hub + status light
  const hub = g.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, R * 0.2);
  hub.addColorStop(0, "#d6deef"); hub.addColorStop(1, "#46516f");
  g.fillStyle = hub;
  g.beginPath(); g.arc(cx, cy, R * 0.2, 0, TAU); g.fill();
  g.beginPath(); g.arc(cx, cy, R * 0.09, 0, TAU);
  g.fillStyle = accent; g.shadowColor = accent; g.shadowBlur = 24; g.fill(); g.shadowBlur = 0;
}

function drawDoor(g: CanvasRenderingContext2D, s: S, t: number) {
  const { x: cx, y: cy, r: R } = DOOR;
  const cracked = s.phase === "cracked";
  const accent = cracked ? (t > 0.5 ? PALETTE.green : PALETTE.cyan) : PALETTE.red;
  const intro = ease(t / 0.35);
  const dialRot = cracked ? easeInOut(t / 0.75) * Math.PI * 2.5 : Math.sin(t * 30) * 0.06 * Math.max(0, 1 - t);
  const bolts = cracked ? 1 - easeInOut((t - 0.55) / 0.35) : 1;
  const open = cracked ? easeInOut((t - 0.95) / 0.8) : 0;

  g.save();
  g.globalAlpha = intro;
  // wall recess
  const wall = g.createRadialGradient(cx, cy, R * 0.8, cx, cy, R + 34);
  wall.addColorStop(0, "#05070d"); wall.addColorStop(1, "#1b2236");
  g.fillStyle = wall;
  g.beginPath(); g.arc(cx, cy, R + 30, 0, TAU); g.fill();
  g.strokeStyle = cracked ? "rgba(34,201,138,0.5)" : "rgba(255,77,109,0.6)";
  g.lineWidth = 3;
  g.shadowColor = accent; g.shadowBlur = 18;
  g.beginPath(); g.arc(cx, cy, R + 30, 0, TAU); g.stroke();
  g.shadowBlur = 0;

  if (open > 0) {
    // vault interior light
    g.save();
    g.beginPath(); g.arc(cx, cy, R + 28, 0, TAU); g.clip();
    const light = g.createRadialGradient(cx, cy, 0, cx, cy, R + 30);
    light.addColorStop(0, `rgba(255,255,255,${0.95 * open})`);
    light.addColorStop(0.25, `rgba(160,255,220,${0.8 * open})`);
    light.addColorStop(0.7, `rgba(34,201,138,${0.35 * open})`);
    light.addColorStop(1, "rgba(0,212,255,0.05)");
    g.fillStyle = light;
    g.fillRect(cx - R - 40, cy - R - 40, (R + 40) * 2, (R + 40) * 2);
    for (let k = 0; k < 14; k++) {
      const a = (k * TAU) / 14 + s.t * 0.4;
      g.beginPath(); g.moveTo(cx, cy);
      g.arc(cx, cy, R + 30, a, a + 0.09);
      g.closePath();
      g.fillStyle = `rgba(255,255,255,${0.12 * open})`;
      g.fill();
    }
    g.restore();
  }
  // door halves
  for (const side of [-1, 1]) {
    g.save();
    g.translate(side * open * (R + 50), 0);
    g.globalAlpha = intro * (1 - open * 0.25);
    g.beginPath();
    if (side < 0) g.rect(cx - R - 60, cy - R - 60, R + 60, (R + 60) * 2); else g.rect(cx, cy - R - 60, R + 60, (R + 60) * 2);
    g.clip();
    drawDoorBody(g, cx, cy, R, accent, dialRot, bolts);
    g.restore();
  }
  if (!cracked) { // lockdown bars
    const a = ease(t / 0.4);
    g.save();
    g.globalAlpha = a * 0.9;
    g.translate(cx, cy); g.rotate(-0.35);
    for (const dy of [-R * 0.36, R * 0.36]) {
      const bg = g.createLinearGradient(0, dy - 12, 0, dy + 12);
      bg.addColorStop(0, "#ff7a91"); bg.addColorStop(1, "#b3203d");
      g.fillStyle = bg;
      g.shadowColor = PALETTE.red; g.shadowBlur = 16;
      g.beginPath(); g.roundRect(-(R + 36) * (0.4 + 0.6 * a), dy - 11, (R + 36) * 2 * (0.4 + 0.6 * a), 22, 8); g.fill();
    }
    g.restore();
  }
  g.restore();
}

/* ---------------- render sections ---------------- */

function drawBackground(g: CanvasRenderingContext2D, s: S) {
  const bg = g.createRadialGradient(W / 2, H * 0.45, 60, W / 2, H / 2, W * 0.7);
  bg.addColorStop(0, "#111833"); bg.addColorStop(1, "#070914");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = "rgba(128,92,255,0.05)";
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // drifting scan band
  const sy = ((s.t * 60) % (H + 200)) - 100;
  const band = g.createLinearGradient(0, sy - 60, 0, sy + 60);
  band.addColorStop(0, "rgba(0,212,255,0)"); band.addColorStop(0.5, "rgba(0,212,255,0.035)"); band.addColorStop(1, "rgba(0,212,255,0)");
  g.fillStyle = band; g.fillRect(0, sy - 60, W, 120);
}

function drawLeft(g: CanvasRenderingContext2D, s: S, diff: string) {
  panel(g, LP.x, LP.y, LP.w, LP.h);
  const x = LP.x + 14, w = LP.w - 28;

  // Vaults card
  card(g, x, 38, w, 172);
  label(g, "VAULTS", x + 16, 64);
  label(g, "RUN SCORE", x + w - 16, 64, PALETTE.muted, "right");
  big(g, `${s.vault + 1} / ${VAULTS_PER_RUN}`, x + 16, 96, 30, PALETTE.text);
  big(g, fmt(s.shownScore), x + w - 16, 96, 30, PALETTE.amber, "right", 10);
  for (let k = 0; k < VAULTS_PER_RUN; k++) {
    const cx = x + w / 2 + (k - 1) * 84, cy = 144, r = 24;
    const res = s.results[k];
    const current = k === s.vault && !res;
    g.save();
    g.beginPath(); g.arc(cx, cy, r, 0, TAU);
    g.fillStyle = res ? (res.cracked ? "rgba(34,201,138,0.16)" : "rgba(255,77,109,0.14)") : current ? "rgba(0,212,255,0.1)" : "rgba(9,11,20,0.6)";
    g.fill();
    const col = res ? (res.cracked ? PALETTE.green : PALETTE.red) : current ? PALETTE.cyan : "#3a4462";
    g.strokeStyle = col; g.lineWidth = 3;
    if (current) { g.shadowColor = PALETTE.cyan; g.shadowBlur = 10 + Math.sin(s.t * 4) * 6; }
    g.stroke(); g.shadowBlur = 0;
    if (res?.cracked) { // open door: check
      g.strokeStyle = PALETTE.green; g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(cx - 10, cy); g.lineTo(cx - 3, cy + 8); g.lineTo(cx + 11, cy - 8); g.stroke();
    } else if (res) {
      g.strokeStyle = PALETTE.red; g.lineWidth = 4; g.lineCap = "round";
      g.beginPath(); g.moveTo(cx - 8, cy - 8); g.lineTo(cx + 8, cy + 8); g.moveTo(cx + 8, cy - 8); g.lineTo(cx - 8, cy + 8); g.stroke();
    } else { // dial
      g.save(); g.translate(cx, cy); g.rotate(current ? s.t * 0.8 : 0);
      g.strokeStyle = current ? PALETTE.cyan : "#3a4462"; g.lineWidth = 3; g.lineCap = "round";
      for (let i = 0; i < 3; i++) { g.rotate(TAU / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(12, 0); g.stroke(); }
      g.restore();
    }
    g.restore();
    label(g, res ? (res.cracked ? `+${fmt(res.points)}` : "LOCKED") : current ? "ACTIVE" : `VAULT ${k + 1}`, cx, cy + r + 20, res ? col : current ? PALETTE.cyan : PALETTE.muted, "center", 10.5);
  }

  // Time bonus
  const bonus = s.phase === "play" ? timeBonus(s.vaultTime) : s.gain?.bonus ?? 0;
  card(g, x, 222, w, 98);
  label(g, "TIME BONUS", x + 16, 248);
  label(g, mmss(s.vaultTime), x + w - 16, 248, PALETTE.muted, "right");
  const frac = bonus / TIME_BONUS_MAX;
  const bcol = frac > 0.5 ? PALETTE.cyan : frac > 0.2 ? PALETTE.amber : PALETTE.red;
  big(g, `+${bonus}`, x + 16, 284, 30, bcol, "left", 8);
  label(g, `of ${TIME_BONUS_MAX} · ${TIME_BONUS_WINDOW_SEC / 60} min`, x + w - 16, 282, "rgba(150,158,179,0.75)", "right", 10.5);
  g.fillStyle = "rgba(9,11,20,0.8)";
  g.beginPath(); g.roundRect(x + 16, 298, w - 32, 8, 4); g.fill();
  if (frac > 0) {
    const bg = g.createLinearGradient(x + 16, 0, x + w - 16, 0);
    bg.addColorStop(0, PALETTE.violet); bg.addColorStop(1, bcol);
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(x + 16, 298, (w - 32) * frac, 8, 4); g.fill();
  }

  // Attempts
  const used = s.rows.length;
  const left = s.mode.attempts - used;
  card(g, x, 332, w, 110);
  label(g, "ATTEMPTS LEFT", x + 16, 358);
  big(g, `${left}`, x + 16, 396, 34, left <= 2 ? PALETTE.red : left <= 4 ? PALETTE.amber : PALETTE.text);
  big(g, `/ ${s.mode.attempts}`, x + 16 + g.measureText(`${left}`).width + 6, 396, 20, PALETTE.muted);
  const pipW = (w - 32 - 9 * 5) / 10;
  for (let k = 0; k < s.mode.attempts; k++) {
    g.fillStyle = k < used ? "#2a3150" : left <= 2 ? PALETTE.red : PALETTE.cyan;
    g.globalAlpha = k < used ? 1 : 0.85;
    g.beginPath(); g.roundRect(x + 16 + k * (pipW + 5), 414, pipW, 12, 3); g.fill();
  }
  g.globalAlpha = 1;
  if (s.phase === "play") {
    const next = vaultScore(s.mode, used + 1, s.vaultTime).total;
    label(g, "CRACK NEXT TRY", x + w - 16, 374, PALETTE.muted, "right", 10);
    big(g, `+${fmt(next)}`, x + w - 16, 398, 22, PALETTE.green, "right");
  }

  // Possible codes (Easy) or mode card
  card(g, x, 454, w, 128);
  if (s.easy && s.cands) {
    label(g, "POSSIBLE CODES LEFT", x + 16, 480);
    label(g, "EASY AID", x + w - 16, 480, PALETTE.violet, "right", 10.5);
    const n = Math.round(s.shownCands);
    big(g, fmt(n), x + 16, 524, 38, n <= 1 ? PALETTE.green : PALETTE.text, "left", n <= 1 ? 10 : 0);
    big(g, `of ${fmt(s.totalCodes)}`, x + 22 + g.measureText(fmt(n)).width, 524, 18, PALETTE.muted);
    const lf = Math.log(Math.max(1, s.shownCands)) / Math.log(s.totalCodes);
    g.fillStyle = "rgba(9,11,20,0.8)";
    g.beginPath(); g.roundRect(x + 16, 538, w - 32, 8, 4); g.fill();
    g.fillStyle = PALETTE.violet;
    g.beginPath(); g.roundRect(x + 16, 538, Math.max(8, (w - 32) * lf), 8, 4); g.fill();
    label(g, "Codes that fit every clue so far", x + 16, 568, "rgba(150,158,179,0.8)", "left", 10.5);
  } else {
    label(g, "SECURITY LEVEL", x + 16, 480);
    label(g, diff, x + w - 16, 480, diff === "HARD" ? PALETTE.red : PALETTE.amber, "right", 10.5);
    big(g, `${s.mode.slots} slots · ${s.mode.symbols} symbols`, x + 16, 516, 24, PALETTE.text);
    label(g, s.mode.repeats ? "SYMBOLS MAY REPEAT" : "NO REPEATED SYMBOLS", x + 16, 542, PALETTE.cyan, "left", 11);
    label(g, `SCORE ×${s.mode.factor} · ${fmt(s.totalCodes)} POSSIBLE CODES`, x + 16, 566, "rgba(150,158,179,0.8)", "left", 10.5);
  }

  // Legend
  card(g, x, 594, w, 168);
  label(g, "CLUE KEY", x + 16, 620);
  exactIcon(g, x + 30, 652, 11, true);
  big(g, "EXACT", x + 50, 650, 18, PALETTE.green);
  g.font = `500 12px ${FB}`; g.fillStyle = PALETTE.muted; g.textAlign = "left";
  g.fillText("Right symbol, right slot", x + 50, 668);
  partialIcon(g, x + 30, 702, 11, true);
  big(g, "PARTIAL", x + 50, 700, 18, PALETTE.amber);
  g.font = `500 12px ${FB}`; g.fillStyle = PALETTE.muted;
  g.fillText("Right symbol, wrong slot", x + 50, 718);
  g.fillText("Counts are totals, not positions.", x + 16, 748);
}

function drawCenter(g: CanvasRenderingContext2D, s: S) {
  panel(g, CP.x, CP.y, CP.w, CP.h, 20, s.phase === "cracked" ? "rgba(34,201,138,0.5)" : s.phase === "failed" ? "rgba(255,77,109,0.5)" : "rgba(0,212,255,0.25)");

  // header: secret code
  g.fillStyle = "rgba(9,11,20,0.7)";
  g.beginPath(); g.roundRect(ROW_X, 40, ROW_W, 80, 14); g.fill();
  g.strokeStyle = "rgba(128,92,255,0.35)"; g.lineWidth = 1.2; g.stroke();
  label(g, "VAULT", ROW_X + 12, 68, PALETTE.violet, "left", 9);
  big(g, pad2(s.vault + 1), ROW_X + 12, 100, 28, PALETTE.text);
  const revealT = s.phase === "play" ? -1 : s.phaseT + RESULT_DELAY;
  for (let i = 0; i < s.mode.slots; i++) {
    const sx = slotX(s.mode, i), sy = 57, cx = sx + SLOT / 2, cy = sy + SLOT / 2;
    const flip = revealT < 0 ? 0 : ease((revealT - 0.15 - i * 0.1) / 0.25);
    g.save();
    g.translate(cx, cy); g.scale(1, Math.abs(Math.cos(flip * Math.PI)) || 0.02); g.translate(-cx, -cy);
    g.fillStyle = flip > 0.5 ? "rgba(23,29,46,0.95)" : "#121830";
    g.beginPath(); g.roundRect(sx, sy, SLOT, SLOT, 10); g.fill();
    g.strokeStyle = flip > 0.5 ? (s.phase === "cracked" ? PALETTE.green : PALETTE.red) : "rgba(128,92,255,0.5)";
    g.lineWidth = 1.5; g.stroke();
    if (flip > 0.5) drawGlyph(g, s.secret[i], cx, cy, 15);
    else { // lock glyph
      g.strokeStyle = "rgba(150,158,179,0.6)"; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy - 3, 6, Math.PI, 0); g.stroke();
      g.fillStyle = "rgba(150,158,179,0.6)";
      g.beginPath(); g.roundRect(cx - 9, cy - 3, 18, 13, 3); g.fill();
    }
    g.restore();
  }
  const status = s.phase === "cracked" ? "OPEN" : s.phase === "failed" ? "SEALED" : "ENCRYPTED";
  const scol = s.phase === "cracked" ? PALETTE.green : s.phase === "failed" ? PALETTE.red : PALETTE.violet;
  label(g, "LOCK STATUS", PILL_PA.x + PILL_PA.w, 68, PALETTE.muted, "right", 10.5);
  big(g, status, PILL_PA.x + PILL_PA.w, 100, 24, scol, "right", 8);

  // rows
  const active = s.phase === "play" ? s.rows.length : -1;
  for (let r = 0; r < s.mode.attempts; r++) {
    const y = rowY(r);
    const row = s.rows[r];
    const isActive = r === active;
    g.save();
    g.fillStyle = isActive ? "rgba(0,212,255,0.07)" : row ? "rgba(23,29,46,0.75)" : "rgba(15,19,34,0.55)";
    g.beginPath(); g.roundRect(ROW_X, y, ROW_W, ROW_H, 12); g.fill();
    if (isActive) {
      g.strokeStyle = PALETTE.cyan; g.lineWidth = 1.6;
      g.shadowColor = PALETTE.cyan; g.shadowBlur = 10 + Math.sin(s.t * 3) * 4;
      g.stroke(); g.shadowBlur = 0;
    } else { g.strokeStyle = row ? "rgba(37,45,68,0.9)" : "rgba(37,45,68,0.45)"; g.lineWidth = 1; g.stroke(); }
    big(g, pad2(r + 1), ROW_X + 16, y + ROW_H / 2 + 7, 19, isActive ? PALETTE.cyan : row ? PALETTE.muted : "rgba(150,158,179,0.3)");

    for (let i = 0; i < s.mode.slots; i++) {
      const sx = slotX(s.mode, i), sy = y + (ROW_H - SLOT) / 2, cx = sx + SLOT / 2, cy = sy + SLOT / 2;
      const sym = row ? row.guess[i] : isActive ? s.input[i] : null;
      const hovered = isActive && s.hover === `slot:${i}` && sym !== null;
      g.fillStyle = row ? "rgba(9,11,20,0.55)" : isActive ? (hovered ? "rgba(255,77,109,0.12)" : "rgba(9,11,20,0.75)") : "rgba(9,11,20,0.3)";
      g.beginPath(); g.roundRect(sx, sy, SLOT, SLOT, 10); g.fill();
      const cursor = isActive && s.input.indexOf(null) === i;
      if (cursor) {
        g.setLineDash([5, 4]); g.lineDashOffset = -s.t * 12;
        g.strokeStyle = `rgba(0,212,255,${0.55 + Math.sin(s.t * 6) * 0.35})`; g.lineWidth = 1.8; g.stroke();
        g.setLineDash([]);
      } else {
        g.strokeStyle = hovered ? PALETTE.red : isActive ? "rgba(0,212,255,0.3)" : "rgba(37,45,68,0.7)"; g.lineWidth = 1.2; g.stroke();
      }
      if (sym !== null && sym !== undefined) {
        const pop = isActive ? s.slotPop[i] : 0;
        const sc = pop > 0 ? 1 + Math.sin(pop * Math.PI) * 0.25 : 1;
        drawGlyph(g, sym, cx, cy, 15 * sc, row ? 0.95 : 1, row ? 8 : 14);
        if (hovered) { // clear hint
          g.strokeStyle = PALETTE.red; g.lineWidth = 2.5; g.lineCap = "round";
          g.beginPath(); g.moveTo(sx + SLOT - 13, sy + 7); g.lineTo(sx + SLOT - 7, sy + 13); g.moveTo(sx + SLOT - 7, sy + 7); g.lineTo(sx + SLOT - 13, sy + 13); g.stroke();
        }
      }
    }

    const py = y + 7, ph = ROW_H - 14;
    if (row) {
      pill(g, "exact", PILL_EX.x, py, PILL_EX.w, ph, row.t >= 0.18 ? row.fb.exact : null, row.t - 0.18);
      pill(g, "partial", PILL_PA.x, py, PILL_PA.w, ph, row.t >= 0.46 ? row.fb.partial : null, row.t - 0.46);
    } else if (isActive && !s.input.includes(null)) {
      const hov = s.hover === "submit";
      const gx = PILL_EX.x, gw = PILL_PA.x + PILL_PA.w - PILL_EX.x;
      const grad = g.createLinearGradient(gx, 0, gx + gw, 0);
      grad.addColorStop(0, "#00b8e6"); grad.addColorStop(1, PALETTE.violet);
      g.fillStyle = grad;
      g.globalAlpha = hov ? 1 : 0.85 + Math.sin(s.t * 5) * 0.1;
      g.beginPath(); g.roundRect(gx, py, gw, ph, 10); g.fill();
      g.globalAlpha = 1;
      big(g, "SUBMIT  ⏎", gx + gw / 2, py + ph / 2 + 7, 20, "#fff", "center");
    } else if (isActive) {
      label(g, `${s.input.filter((v) => v !== null).length} / ${s.mode.slots} SET`, PILL_EX.x + (PILL_PA.x + PILL_PA.w - PILL_EX.x) / 2, py + ph / 2 + 4, "rgba(0,212,255,0.7)", "center", 11);
    } else {
      pill(g, "exact", PILL_EX.x, py, PILL_EX.w, ph, null, 0);
      pill(g, "partial", PILL_PA.x, py, PILL_PA.w, ph, null, 0);
    }
    g.restore();
  }
}

function drawOverlay(g: CanvasRenderingContext2D, s: S) {
  if (s.phase === "play" || s.phaseT < 0) return;
  const t = s.phaseT;
  const fade = ease(t / 0.35);
  g.save();
  g.beginPath(); g.roundRect(CP.x + 1, 130, CP.w - 2, CP.h - 107, 18); g.clip();
  g.fillStyle = `rgba(7,9,20,${0.86 * fade})`;
  g.fillRect(CP.x, 130, CP.w, CP.h);
  if (s.phase === "failed") {
    g.fillStyle = `rgba(255,77,109,${0.1 * fade * (0.6 + 0.4 * Math.sin(t * 8))})`;
    g.fillRect(CP.x, 130, CP.w, CP.h);
  }
  drawDoor(g, s, t);
  const tf = ease((t - (s.phase === "cracked" ? 1.0 : 0.4)) / 0.4);
  g.globalAlpha = tf;
  if (s.phase === "cracked" && s.gain) {
    big(g, "ACCESS GRANTED", DOOR.x, 636 + (1 - tf) * 16, 40, PALETTE.green, "center", 18);
    big(g, `+${fmt(s.gain.total)}`, DOOR.x, 682, 30, PALETTE.amber, "center", 10);
    label(g, `${fmt(s.gain.base)} CRACK  ·  ${s.gain.bonus} TIME BONUS  ·  ${s.rows.length} ${s.rows.length === 1 ? "TRY" : "TRIES"}`, DOOR.x, 708, PALETTE.muted, "center", 11);
  } else if (s.phase === "failed") {
    big(g, "LOCKDOWN", DOOR.x, 622 + (1 - tf) * 16, 40, PALETTE.red, "center", 18);
    label(g, "THE CODE WAS", DOOR.x, 652, PALETTE.muted, "center", 11);
    const n = s.mode.slots, gap = 52, x0 = DOOR.x - ((n - 1) * gap) / 2;
    for (let i = 0; i < n; i++) {
      const a = ease((t - 0.6 - i * 0.12) / 0.3);
      drawGlyph(g, s.secret[i], x0 + i * gap, 684, 18 * a + 0.01, a);
    }
  }
  if (canSkip(s)) {
    g.globalAlpha = 0.6 + Math.sin(t * 4) * 0.3;
    const last = s.vault + 1 >= VAULTS_PER_RUN;
    label(g, last ? "TAP OR PRESS ENTER TO FINISH" : "TAP OR PRESS ENTER FOR NEXT VAULT", DOOR.x, 740, PALETTE.text, "center", 11);
  }
  g.restore();
}

function keyButton(g: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }, hover: boolean, pressed: boolean, disabled: boolean, fill: string, stroke: string) {
  g.save();
  const dy = pressed ? 2 : 0;
  g.fillStyle = "rgba(0,0,0,0.45)";
  g.beginPath(); g.roundRect(r.x, r.y + 4, r.w, r.h, 14); g.fill();
  const grad = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  grad.addColorStop(0, hover && !disabled ? "#232b45" : "#1b2238");
  grad.addColorStop(1, fill);
  g.fillStyle = grad;
  g.beginPath(); g.roundRect(r.x, r.y + dy, r.w, r.h, 14); g.fill();
  g.strokeStyle = stroke; g.lineWidth = hover && !disabled ? 2 : 1.2;
  if (hover && !disabled) { g.shadowColor = stroke; g.shadowBlur = 14; }
  g.stroke();
  g.restore();
}

function drawRight(g: CanvasRenderingContext2D, s: S) {
  panel(g, RP.x, RP.y, RP.w, RP.h);
  // terminal readout
  const tx = RP.x + 16, tw = RP.w - 32;
  g.fillStyle = "#05070e";
  g.beginPath(); g.roundRect(tx, 40, tw, 136, 12); g.fill();
  g.strokeStyle = "rgba(0,212,255,0.25)"; g.lineWidth = 1.2; g.stroke();
  g.save();
  g.beginPath(); g.roundRect(tx, 40, tw, 136, 12); g.clip();
  for (let y = 44; y < 176; y += 4) { g.fillStyle = "rgba(255,255,255,0.018)"; g.fillRect(tx, y, tw, 1); }
  g.restore();
  g.fillStyle = PALETTE.green;
  g.beginPath(); g.arc(tx + 18, 62, 4, 0, TAU); g.fill();
  label(g, "TERMINAL", tx + 30, 66, "rgba(150,158,179,0.85)", "left", 10.5);
  label(g, s.easy ? "EASY" : s.mode.slots === 5 ? "HARD" : "NORMAL", tx + tw - 14, 66, "rgba(150,158,179,0.6)", "right", 10.5);
  const typed = Math.min(s.msg.length, Math.floor(s.msgT * 60));
  g.font = `700 25px ${FD}`;
  let msg = s.msg.slice(0, typed);
  while (g.measureText(msg).width > tw - 28 && msg.length > 1) msg = msg.slice(0, -1);
  big(g, msg, tx + 14, 110, 25, s.msgColor, "left", 8);
  if (typed < s.msg.length || Math.sin(s.t * 6) > 0) {
    g.fillStyle = s.msgColor;
    g.fillRect(tx + 16 + g.measureText(msg).width, 92, 10, 20);
  }
  g.font = `500 13px ${FB}`;
  g.fillStyle = PALETTE.muted; g.textAlign = "left";
  const words = s.sub.split(" ");
  let line = "", ly = 140;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > tw - 28 && line) { g.fillText(line, tx + 14, ly); line = w; ly += 18; }
    else line = test;
  }
  if (line) g.fillText(line, tx + 14, ly);

  // keypad
  const keys = keypadRects(s.mode);
  label(g, "SYMBOL KEYS", RP.x + 16, Math.min(206, keys[0].y - 10), "rgba(150,158,179,0.7)", "left", 10.5);
  keys.forEach((r, i) => {
    const used = !s.mode.repeats && s.input.includes(i);
    const disabled = s.phase !== "play" || used;
    const hover = s.hover === `sym:${i}`;
    const pressed = s.press?.id === `sym:${i}`;
    keyButton(g, r, hover, pressed, disabled, "#121729", hover && !disabled ? SYMBOLS[i].color : "rgba(37,45,68,1)");
    const dy = pressed ? 2 : 0;
    const gr = Math.min(r.h, r.w) * 0.27;
    drawGlyph(g, i, r.x + r.w / 2, r.y + r.h / 2 + dy - 4, gr, disabled ? 0.3 : 1, hover ? 22 : 12);
    g.fillStyle = "rgba(9,11,20,0.75)";
    g.beginPath(); g.roundRect(r.x + 8, r.y + 8 + dy, 22, 22, 6); g.fill();
    big(g, String(i + 1), r.x + 19, r.y + 25 + dy, 16, disabled ? "rgba(150,158,179,0.4)" : PALETTE.text, "center");
    label(g, SYMBOLS[i].name.toUpperCase(), r.x + r.w / 2, r.y + r.h - 9 + dy, disabled ? "rgba(150,158,179,0.3)" : "rgba(150,158,179,0.8)", "center", 9.5);
  });

  label(g, `KEYS 1–${s.mode.symbols} · BACKSPACE · ENTER`, RP.x + RP.w / 2, 660, "rgba(150,158,179,0.55)", "center", 10);
  const filled = s.input.filter((v) => v !== null).length;
  const canClear = s.phase === "play" && filled > 0;
  keyButton(g, CLEAR_BTN, s.hover === "clear", s.press?.id === "clear", !canClear, "#1a1220", canClear && s.hover === "clear" ? PALETTE.red : "rgba(255,77,109,0.35)");
  const cdy = s.press?.id === "clear" ? 2 : 0;
  // backspace icon
  g.save();
  g.translate(CLEAR_BTN.x + CLEAR_BTN.w / 2, CLEAR_BTN.y + 34 + cdy);
  g.globalAlpha = canClear ? 1 : 0.4;
  g.strokeStyle = PALETTE.red; g.lineWidth = 2.5; g.lineJoin = "round"; g.lineCap = "round";
  g.beginPath(); g.moveTo(-18, 0); g.lineTo(-8, -11); g.lineTo(16, -11); g.lineTo(16, 11); g.lineTo(-8, 11); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(-1, -5); g.lineTo(9, 5); g.moveTo(9, -5); g.lineTo(-1, 5); g.stroke();
  g.restore();
  label(g, "CLEAR", CLEAR_BTN.x + CLEAR_BTN.w / 2, CLEAR_BTN.y + 68 + cdy, canClear ? PALETTE.text : "rgba(150,158,179,0.4)", "center", 11);

  const ready = s.phase === "play" && filled === s.mode.slots;
  const sb = SUBMIT_BTN, sdy = s.press?.id === "submit" ? 2 : 0;
  g.save();
  g.fillStyle = "rgba(0,0,0,0.45)";
  g.beginPath(); g.roundRect(sb.x, sb.y + 4, sb.w, sb.h, 14); g.fill();
  const sg = g.createLinearGradient(sb.x, sb.y, sb.x + sb.w, sb.y + sb.h);
  if (ready) { sg.addColorStop(0, "#00c2f0"); sg.addColorStop(1, PALETTE.violet); } else { sg.addColorStop(0, "#1b2238"); sg.addColorStop(1, "#141a2c"); }
  g.fillStyle = sg;
  if (ready) { g.shadowColor = PALETTE.cyan; g.shadowBlur = s.hover === "submit" ? 26 : 12 + Math.sin(s.t * 4) * 6; }
  g.beginPath(); g.roundRect(sb.x, sb.y + sdy, sb.w, sb.h, 14); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = ready ? "rgba(255,255,255,0.35)" : "rgba(37,45,68,1)"; g.lineWidth = 1.2; g.stroke();
  g.restore();
  big(g, "SUBMIT", sb.x + sb.w / 2, sb.y + 40 + sdy, 24, ready ? "#fff" : "rgba(150,158,179,0.5)", "center");
  label(g, "ENTER", sb.x + sb.w / 2, sb.y + 64 + sdy, ready ? "rgba(255,255,255,0.8)" : "rgba(150,158,179,0.35)", "center", 10);
}

/* ---------------- game ---------------- */

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    loadFonts();
    const diff = api.ctx.difficulty;
    const mode = MODES[diff] ?? MODES.NORMAL;
    const s: S = {
      mode, easy: diff === "EASY", vault: 0, secret: [], rows: [], input: [], slotPop: [],
      vaultTime: 0, score: 0, shownScore: 0, results: [], phase: "play", phaseT: 0, gain: null,
      cands: null, shownCands: 0, totalCodes: mode.repeats ? mode.symbols ** mode.slots : allCodes(mode).length,
      msg: "", sub: "", msgColor: PALETTE.cyan, msgT: 0, hover: null, press: null, shake: 0,
      particles: [], queue: [], t: 0, doorSfx: 0, finished: false, lastTone: -1,
    };
    newVault(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (s.phase !== "play") {
      if ((key === "Enter" || key === " ") && canSkip(s)) advance(s, api, true);
      return;
    }
    if (/^[1-8]$/.test(key)) {
      const sym = Number(key) - 1;
      if (sym < s.mode.symbols) pickSymbol(s, api, sym);
      else error(s, api, `Keys 1–${s.mode.symbols} only`, `This vault uses ${s.mode.symbols} symbols`);
    } else if (key === "Backspace" || key === "Delete") clearLast(s, api);
    else if (key === "Enter") submit(s, api);
  },
  onPointerDown(s, p: Pointer, api) {
    if (s.phase !== "play") { if (canSkip(s)) advance(s, api, true); return; }
    const id = hitTest(s, p);
    s.hover = id;
    if (!id) return;
    if (id.startsWith("sym:")) pickSymbol(s, api, Number(id.slice(4)));
    else if (id.startsWith("slot:")) clearSlot(s, api, Number(id.slice(5)));
    else if (id === "clear") clearLast(s, api);
    else if (id === "submit") submit(s, api);
  },
  onPointerMove(s, p: Pointer) {
    s.hover = hitTest(s, p);
  },
  update(s, dt, api) {
    s.t += dt;
    s.msgT += dt;
    if (s.shake > 0) s.shake = Math.max(0, s.shake - dt);
    if (s.press) { s.press.t -= dt; if (s.press.t <= 0) s.press = null; }
    for (let i = 0; i < s.slotPop.length; i++) {
      if (s.slotPop[i] > 0) s.slotPop[i] = Math.max(0, s.slotPop[i] - dt * 5);
      else if (s.slotPop[i] < 0) s.slotPop[i] = 0;
    }
    for (const r of s.rows) r.t += dt;
    s.shownScore += (s.score - s.shownScore) * Math.min(1, dt * 6);
    if (Math.abs(s.score - s.shownScore) < 0.5) s.shownScore = s.score;
    if (s.cands) {
      s.shownCands += (s.cands.length - s.shownCands) * Math.min(1, dt * 5);
      if (Math.abs(s.cands.length - s.shownCands) < 0.5) s.shownCands = s.cands.length;
    }
    // scheduled sound/particle events
    if (s.queue.length) {
      const due = s.queue.filter((q) => q.at <= s.t);
      s.queue = s.queue.filter((q) => q.at > s.t);
      for (const q of due) q.fn();
    }
    for (const p of s.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 1 - dt * 1.8; p.vy = p.vy * (1 - dt * 1.8) + 120 * dt;
      p.life -= dt;
    }
    s.particles = s.particles.filter((p) => p.life > 0);

    if (s.phase === "play") {
      s.vaultTime += dt;
      return;
    }
    s.phaseT += dt;
    const t = s.phaseT;
    if (s.phase === "cracked") {
      if (s.doorSfx === 0 && t >= 0) { s.doorSfx = 1; api.ctx.sound.play("levelup"); }
      if (s.doorSfx === 1 && t >= 0.55) { s.doorSfx = 2; api.ctx.sound.tone(180, 160, { type: "square", volume: 0.25, slideTo: 90 }); }
      if (s.doorSfx === 2 && t >= 0.95) {
        s.doorSfx = 3;
        api.ctx.sound.play("whoosh");
        burst(s, DOOR.x, DOOR.y, 70, [PALETTE.green, PALETTE.cyan, "#ffffff", PALETTE.amber], 420);
      }
      if (s.doorSfx === 3 && t >= 1.1) { s.doorSfx = 4; api.ctx.sound.play("coin"); }
    } else {
      if (s.doorSfx === 0 && t >= 0) {
        s.doorSfx = 1;
        api.ctx.sound.tone(220, 520, { type: "sawtooth", volume: 0.28, slideTo: 82 });
        burst(s, DOOR.x, DOOR.y, 30, [PALETTE.red, "#ff9aac"], 260);
      }
      if (s.doorSfx === 1 && t >= 0.35) { s.doorSfx = 2; api.ctx.sound.play("thud"); }
    }
    if (t >= AUTO_ADVANCE) advance(s, api);
  },
  render(s, g, api) {
    drawBackground(g, s);
    drawLeft(g, s, api.ctx.difficulty);
    g.save();
    if (s.shake > 0) g.translate(Math.sin(s.t * 90) * 7 * (s.shake / 0.35), 0);
    drawCenter(g, s);
    g.restore();
    drawRight(g, s);
    drawOverlay(g, s);
    for (const p of s.particles) {
      g.globalAlpha = Math.max(0, p.life / p.max);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    g.textAlign = "left";
  },
});
