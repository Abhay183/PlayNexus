/**
 * Chroma Clash – an original shedding card game: you against 1–3 CPU players, one round per run.
 * DOM-rendered (crisp SVG cards, real buttons) with WAAPI flights; rules live in engine.ts.
 *
 * Rules: 108-card deck (per colour: 0 ×1, 1–9 ×2, Skip ×2, Reverse ×2, +2 ×2; Wild ×4, Wild +4 ×4),
 * 7 cards each, match the colour or the number/symbol, wilds name a colour (Wild +4 only when you
 * hold no card of the current colour), draw one if you can't or won't play (the drawn card may be
 * played), Reverse = Skip with two players, +2/+4 make the next player draw and lose their turn
 * (optional stacking house rule). Call "Last card!" with one card left or be caught and draw 2.
 *
 * Scoring: if you go out, you score every card left in the CPU hands (number = face value,
 * Skip/Reverse/+2 = 20, wilds = 50). If a CPU goes out you score 0 (won = false).
 *
 * Anti-cheat: the round is dealt from the server-issued session seed and the full action log is
 * submitted with the score. The API re-plays it with a byte-identical copy of engine.ts
 * (apps/api/src/sessions/replays) and only accepts the score that replay produces.
 * meta.json bounds are a secondary plausibility net:
 *  - maxScore 1240: the whole deck is worth 360 (numbers) + 480 (24 action cards × 20) + 400
 *    (8 wilds × 50) = 1240, and the winner holds no cards, so no round can score more.
 *  - minSessionSec 5: dealing alone takes ~1.5 s; the shortest legal win (seven straight
 *    Skip/+2/+4 plays against one CPU) still needs several seconds of input and animation.
 *  - maxScorePerSecond 150: even that freak seven-card chain against one CPU leaves it at most
 *    ~29 cards (≤ ~730 points) after ≥ 6 s → ~120/s (+50 grace). Typical wins are 2–10 points/s.
 */
import type { GameContext, GameInstance, GameModule, SoundEffect } from "../types";
import {
  apply, CALL_NAME, card, cardLabel, GAME_NAME, handPoints, humanScore, isWild, legalPlays, makeProof, newGame,
  normaliseConfig, RuleError, SUIT_NAMES, whyIllegal, type Ev, type State, type Suit,
} from "./engine";
import { backSvg, faceSvg, shapeSvg, spriteSvg, SUIT_COLORS } from "./cards";
import { CSS } from "./style";

const CPU = [
  { name: "Astra", a1: "#00D4FF", a2: "#805CFF" },
  { name: "Bolt", a1: "#FFB547", a2: "#FF4D6D" },
  { name: "Mira", a1: "#22C98A", a2: "#00D4FF" },
];
const SETUP_KEY = "pn:chroma-clash:setup";
const THINK = { EASY: 650, NORMAL: 760, HARD: 860 } as const;
const KIND_ORDER = { num: 0, skip: 1, rev: 2, draw2: 3, wild: 4, wild4: 5 } as const;
const DIFF_LABEL = { EASY: "Easy", NORMAL: "Medium", HARD: "Hard" } as const;

interface View { hands: number[][]; discard: number[]; color: Suit; dir: 1 | -1; drawCount: number; pending: number }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const sortKey = (id: number) => { const c = card(id); return (c.suit < 0 ? 4 : c.suit) * 1000 + KIND_ORDER[c.kind] * 100 + Math.max(0, c.value) * 10 + (id % 10) / 10; };

function avatarSvg(i: number): string {
  const eyes = [
    `<circle cx="18" cy="24" r="3.4"/><circle cx="30" cy="24" r="3.4"/>`,
    `<rect x="14" y="22" width="8" height="4" rx="2"/><rect x="26" y="22" width="8" height="4" rx="2"/>`,
    `<path d="M14.5 26a3.5 3.5 0 0 1 7 0M26.5 26a3.5 3.5 0 0 1 7 0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,
  ][i];
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#0e1328"/>
<path d="M24 5v5" stroke="${CPU[i].a1}" stroke-width="2.4" stroke-linecap="round"/><circle cx="24" cy="5" r="2.6" fill="${CPU[i].a2}"/>
<rect x="9" y="13" width="30" height="22" rx="11" fill="#1b2240" stroke="${CPU[i].a1}" stroke-opacity=".6" stroke-width="1.5"/>
<g fill="${CPU[i].a1}" style="color:${CPU[i].a1}">${eyes}</g><path d="M19 31h10" stroke="${CPU[i].a2}" stroke-width="2" stroke-linecap="round" opacity=".8"/></svg>`;
}

/** setTimeout that honours pause. */
class Clock {
  private timers = new Set<{ left: number; at: number; id: number; done: () => void }>();
  paused = false;
  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = { left: ms, at: 0, id: 0, done: resolve };
      this.timers.add(t);
      if (!this.paused) this.arm(t);
    });
  }
  private arm(t: { left: number; at: number; id: number; done: () => void }) {
    t.at = performance.now();
    t.id = window.setTimeout(() => { this.timers.delete(t); t.done(); }, t.left);
  }
  pause() { this.paused = true; const now = performance.now(); for (const t of this.timers) { clearTimeout(t.id); t.left = Math.max(0, t.left - (now - t.at)); } }
  resume() { this.paused = false; for (const t of this.timers) this.arm(t); }
  clear() { for (const t of this.timers) clearTimeout(t.id); this.timers.clear(); }
}

function create(ctx: GameContext): GameInstance {
  const rm = !!ctx.reducedMotion;
  const diff = ctx.difficulty;

  /* ---------------- setup (remembered per browser) ---------------- */
  let setup = { players: 4, stacking: false };
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "null") as { players?: number; stacking?: boolean } | null;
    if (saved && [2, 3, 4].includes(saved.players ?? 0)) setup = { players: saved.players!, stacking: !!saved.stacking };
  } catch { /* storage unavailable */ }
  const saveSetup = () => { try { localStorage.setItem(SETUP_KEY, JSON.stringify(setup)); } catch { /* ignore */ } };

  /* ---------------- DOM ---------------- */
  const style = el("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = el("div", `pn-chroma q-${ctx.quality ?? "high"}${rm ? " is-rm" : ""}`);
  root.tabIndex = -1;
  root.setAttribute("role", "application");
  root.setAttribute("aria-label", `${GAME_NAME} card table`);
  root.innerHTML = spriteSvg();
  const felt = el("div", "cc-felt");
  const glow = el("div", "cc-glow");
  const table = el("div", "cc-table");
  root.append(felt, glow, table);

  // Bar
  const bar = el("header", "cc-bar");
  const status = el("div", "cc-status", "<i></i><span></span>");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const statusText = status.querySelector("span")!;
  const setupEl = el("div", "cc-setup");
  const seg = el("div", "cc-seg", "<span>CPUs</span>");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", "Number of CPU opponents");
  const segBtns = [1, 2, 3].map((n) => {
    const b = el("button", "", String(n));
    b.type = "button";
    b.setAttribute("aria-label", `${n} CPU opponent${n > 1 ? "s" : ""}`);
    b.addEventListener("click", () => { changeSetup({ players: n + 1 }); root.focus({ preventScroll: true }); });
    seg.append(b);
    return b;
  });
  const stackBtn = el("button", "cc-chip", "Stacking <b></b>");
  stackBtn.type = "button";
  stackBtn.title = "House rule: answer a +2/+4 with another to pass the penalty on";
  stackBtn.addEventListener("click", () => { changeSetup({ stacking: !setup.stacking }); root.focus({ preventScroll: true }); });
  setupEl.append(seg, stackBtn);
  bar.append(status, setupEl);
  table.append(bar);

  // Seats
  const seatEls = [1, 2, 3].map((i) => {
    const s = el("section", `cc-seat s${i}`);
    s.innerHTML = `<div class="cc-avatar" style="--a1:${CPU[i - 1].a1};--a2:${CPU[i - 1].a2}">${avatarSvg(i - 1)}<span class="cc-count">0</span></div>
<div class="cc-info"><b>${CPU[i - 1].name}</b><small>CPU · ${DIFF_LABEL[diff]}</small><span class="cc-think" aria-hidden="true"><i></i><i></i><i></i></span></div>
<div class="cc-mini"></div><span class="cc-pts" hidden></span><div class="cc-bubble"></div>`;
    table.append(s);
    return {
      root: s, count: s.querySelector(".cc-count") as HTMLElement, mini: s.querySelector(".cc-mini") as HTMLElement,
      bubble: s.querySelector(".cc-bubble") as HTMLElement, pts: s.querySelector(".cc-pts") as HTMLElement,
      avatar: s.querySelector(".cc-avatar") as HTMLElement,
    };
  });

  // Centre
  const center = el("section", "cc-center");
  const dirEl = el("div", "cc-dir");
  const chevron = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5 8.5 6 3 10.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  dirEl.innerHTML = `<svg viewBox="0 0 200 80" preserveAspectRatio="none" aria-hidden="true">
<ellipse cx="100" cy="40" rx="97" ry="37" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="6" vector-effect="non-scaling-stroke"/>
<ellipse class="cc-dir-flow" cx="100" cy="40" rx="97" ry="37" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.4" stroke-dasharray="3 9" vector-effect="non-scaling-stroke"/></svg>
<i class="cc-chev cc-chev-t">${chevron}</i><i class="cc-chev cc-chev-b">${chevron}</i>`;
  dirEl.setAttribute("aria-hidden", "true");
  const drawPile = el("button", "cc-pile cc-drawpile");
  drawPile.type = "button";
  drawPile.innerHTML = `<div class="cc-pcard">${backSvg()}</div><div class="cc-pcard">${backSvg()}</div><div class="cc-pcard">${backSvg()}</div><span class="cc-pcount"></span>`;
  drawPile.addEventListener("click", () => onDrawKey());
  const drawCountEl = drawPile.querySelector(".cc-pcount") as HTMLElement;
  const discardEl = el("div", "cc-pile cc-discard");
  const halo = el("div", "cc-halo");
  const discardCards = el("div", "");
  discardCards.style.cssText = "position:absolute;inset:0";
  const colorPill = el("div", "cc-colorpill");
  const pendingEl = el("div", "cc-pending");
  discardEl.append(halo, discardCards, colorPill, pendingEl);
  discardEl.setAttribute("aria-label", "Discard pile");
  center.append(dirEl, drawPile, discardEl);
  table.append(center);

  // Controls
  const ctrl = el("div", "cc-ctrl");
  const hint = el("p", "cc-hint");
  // Controls hand focus back to the table so arrow keys / Enter keep driving the hand afterwards.
  const mkBtn = (cls: string, html: string, fn: () => void) => {
    const b = el("button", `cc-btn ${cls}`, html);
    b.type = "button";
    b.addEventListener("click", () => { fn(); root.focus({ preventScroll: true }); });
    return b;
  };
  const drawBtn = mkBtn("b-primary", "", () => onDrawKey());
  const callBtn = mkBtn("b-call", "", () => onCallKey());
  const catchBtn = mkBtn("b-catch", "", () => onCatchKey());
  ctrl.append(drawBtn, callBtn, catchBtn, hint);
  table.append(ctrl);

  // Hand
  const handEl = el("div", "cc-hand");
  handEl.setAttribute("role", "group");
  handEl.setAttribute("aria-label", "Your hand");
  table.append(handEl);

  // Overlays
  const tip = el("div", "cc-tip");
  const toastEl = el("div", "cc-toast");
  toastEl.setAttribute("role", "alert");
  const picker = el("div", "cc-picker");
  picker.hidden = true;
  const pickCard = el("div", "cc-pick-card");
  pickCard.setAttribute("role", "dialog");
  pickCard.setAttribute("aria-label", "Choose a colour");
  pickCard.innerHTML = `<h3>Choose a colour</h3><p>Arrow keys or 1–4, Enter to confirm</p>`;
  const pickGrid = el("div", "cc-pick-grid");
  const pickBtns = ([0, 1, 2, 3] as Suit[]).map((s) => {
    const b = el("button", "cc-pick", `${shapeSvg(s)}${SUIT_NAMES[s]}<kbd>${s + 1}</kbd>`);
    b.type = "button";
    b.style.setProperty("--pcol", SUIT_COLORS[s]);
    b.addEventListener("click", () => pickColor(s));
    pickGrid.append(b);
    return b;
  });
  const pickCancel = el("button", "cc-btn cc-pick-cancel", "Cancel <kbd>Backspace</kbd>");
  pickCancel.type = "button";
  pickCancel.addEventListener("click", () => closePicker());
  pickCard.append(pickGrid, pickCancel);
  picker.append(pickCard);
  const summary = el("div", "cc-summary");
  summary.setAttribute("role", "status");
  const waitEl = el("div", "cc-wait", "<span>Shuffling the deck…</span>");
  const flyLayer = el("div", "");
  root.append(tip, toastEl, picker, summary, waitEl, flyLayer);
  ctx.container.append(root);

  /* ---------------- state ---------------- */
  let state: State | null = null;
  let seed = "";
  let view: View = { hands: [[]], discard: [], color: 0, dir: 1, drawCount: 108, pending: 0 };
  let run = 0;
  let destroyed = false;
  let paused = false;
  let ended = false;
  let dealing = false;
  let pumping = false;
  let settleId = 0;
  let armed = false;
  let sel = 0;
  let kbd = false;
  let pickFor: number | null = null;
  let pickSel: Suit = 0;
  let cpuTurn: number | null = null;
  let newIds = new Set<number>();
  let finishNow: (() => void) | null = null;
  const queue: Ev[][] = [];
  const fromRects = new Map<number, DOMRect>();
  const clock = new Clock();
  const anims = new Set<Animation>();
  const cardEls = new Map<number, HTMLButtonElement>();
  const lastSfx = new Map<string, number>();

  const alive = (my: number) => !destroyed && my === run;
  const players = () => state?.cfg.players ?? setup.players;
  const seatName = (i: number) => (i === 0 ? "You" : CPU[i - 1].name);
  const settled = () => !!state && !pumping && queue.length === 0 && !dealing;
  const yourTurn = () => !!state && settled() && state.phase !== "over" && state.turn === 0 && !ended;

  function sfx(e: SoundEffect, gap = 70) {
    const now = performance.now();
    if (now - (lastSfx.get(e) ?? 0) < gap) return;
    lastSfx.set(e, now);
    ctx.sound.play(e);
  }
  function chime(s: Suit) {
    const base = [523, 587, 659, 784][s];
    ctx.sound.tone(base, 120, { type: "triangle", volume: 0.12 });
    window.setTimeout(() => { if (!destroyed && !paused) ctx.sound.tone(base * 1.5, 160, { type: "sine", volume: 0.1 }); }, 90);
  }

  /* ---------------- sizing ---------------- */
  function measure() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    const handH = clamp(H * 0.27, 92, 236);
    const ch = Math.max(60, Math.min(handH * 0.8, W * 0.36, 190));
    const pc = clamp(Math.min(H * 0.19, W * 0.24), 56, 150);
    const mc = clamp(H * 0.075, 22, 46);
    root.style.setProperty("--handH", `${handH}px`);
    root.style.setProperty("--ch", `${ch}px`);
    root.style.setProperty("--pc", `${pc}px`);
    root.style.setProperty("--mc", `${mc}px`);
    layoutHand();
    renderSeats();
  }
  const ro = new ResizeObserver(() => measure());
  ro.observe(root);

  /* ---------------- animation helpers ---------------- */
  const rootRect = () => root.getBoundingClientRect();
  function track(a: Animation): Promise<void> {
    anims.add(a);
    if (paused) a.pause();
    return a.finished.then(() => { anims.delete(a); }, () => { anims.delete(a); });
  }
  function bump(node: Element, frames: Keyframe[], ms: number) {
    if (rm) return Promise.resolve();
    return track(node.animate(frames, { duration: ms, easing: "ease-out" }));
  }

  /** Fly a card from one rect to another (centre to centre), optionally flipping it face up half-way. */
  async function fly(html: string, from: DOMRect, to: DOMRect, opts: { ms?: number; r0?: number; r1?: number; faceAt?: string } = {}) {
    if (rm || !from.width || !to.width) return;
    const rr = rootRect();
    const node = el("div", "cc-fly", html);
    node.style.width = `${to.width}px`;
    node.style.height = `${to.height}px`;
    flyLayer.append(node);
    const fx = from.left - rr.left + from.width / 2, fy = from.top - rr.top + from.height / 2;
    const tx = to.left - rr.left + to.width / 2, ty = to.top - rr.top + to.height / 2;
    const s0 = from.width / to.width;
    const ms = opts.ms ?? 360, r0 = opts.r0 ?? 0, r1 = opts.r1 ?? 0;
    const at = (x: number, y: number, r: number, s: number, ry = 0) => `translate(${x}px,${y}px) rotate(${r}deg) scale(${s}) rotateY(${ry}deg) translate(-50%,-50%)`;
    try {
      if (opts.faceAt) {
        const mx = (fx + tx) / 2, my = (fy + ty) / 2 - 18, ms2 = (s0 + 1) / 2, mr = (r0 + r1) / 2;
        await track(node.animate([{ transform: at(fx, fy, r0, s0) }, { transform: at(mx, my, mr, ms2, 90) }], { duration: ms / 2, easing: "ease-in", fill: "forwards" }));
        node.innerHTML = opts.faceAt;
        await track(node.animate([{ transform: at(mx, my, mr, ms2, -90) }, { transform: at(tx, ty, r1, 1) }], { duration: ms / 2, easing: "ease-out", fill: "forwards" }));
      } else {
        await track(node.animate([
          { transform: at(fx, fy, r0, s0) },
          { transform: at((fx + tx) / 2, (fy + ty) / 2 - 24, (r0 + r1) / 2, (s0 + 1) / 2 * 1.06), offset: 0.55 },
          { transform: at(tx, ty, r1, 1) },
        ], { duration: ms, easing: "cubic-bezier(.3,.7,.2,1)", fill: "forwards" }));
      }
    } finally { node.remove(); }
  }

  let bubbleTimers = new Map<HTMLElement, number>();
  function bubble(seat: number, text: string, tone: "call" | "bad" | "info") {
    if (seat === 0) { toast(text, tone === "bad" ? "bad" : "good"); return; }
    const b = seatEls[seat - 1].bubble;
    b.textContent = text;
    b.className = `cc-bubble t-${tone} is-on`;
    clearTimeout(bubbleTimers.get(b));
    bubbleTimers.set(b, window.setTimeout(() => b.classList.remove("is-on"), 1400));
  }
  let toastTimer = 0;
  function toast(text: string, kind: "bad" | "good" = "bad") {
    toastEl.textContent = text;
    toastEl.className = `cc-toast is-on${kind === "good" ? " is-good" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove("is-on"), 1800);
  }
  function say(text: string, mode: "you" | "cpu" | "" = "") {
    statusText.textContent = text;
    status.className = `cc-status${mode ? ` is-${mode}` : ""}`;
  }

  /* ---------------- rendering ---------------- */
  function sortedHand() { return view.hands[0].slice().sort((a, b) => sortKey(a) - sortKey(b)); }

  function renderHand() {
    const ids = sortedHand();
    const live = yourTurn();
    root.classList.toggle("is-yourturn", live);
    const keep = new Set(ids);
    for (const [id, node] of cardEls) if (!keep.has(id)) { node.remove(); cardEls.delete(id); }
    if (sel >= ids.length) sel = Math.max(0, ids.length - 1);
    ids.forEach((id, i) => {
      let node = cardEls.get(id);
      if (!node) {
        node = el("button", "cc-card", faceSvg(id));
        node.type = "button";
        node.tabIndex = -1;
        const c = card(id);
        node.style.setProperty("--sc", isWild(c) ? "#ffffff" : SUIT_COLORS[c.suit as Suit]);
        node.addEventListener("click", (e) => onCardClick(id, e));
        node.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") showTip(id); });
        node.addEventListener("pointerleave", () => hideTip());
        cardEls.set(id, node);
        handEl.append(node);
      }
      const why = state ? whyIllegal(state, 0, id) : "Wait";
      node.classList.toggle("is-legal", live && !why);
      node.classList.toggle("is-dim", live && !!why);
      node.classList.toggle("is-sel", kbd && live && i === sel);
      node.classList.toggle("is-new", newIds.has(id));
      node.setAttribute("aria-label", `${cardLabel(card(id))}${live ? (why ? ` – can't play: ${why}` : " – playable") : ""}`);
      node.style.zIndex = String(10 + i);
    });
    layoutHand();
  }

  function layoutHand() {
    const ids = sortedHand();
    const W = handEl.clientWidth;
    const ch = parseFloat(getComputedStyle(root).getPropertyValue("--ch")) || 150;
    const cw = ch / 1.5;
    const n = ids.length;
    const avail = W - 12;
    const step = n > 1 ? Math.max(6, Math.min(cw * 0.7, (avail - cw) / (n - 1))) : 0;
    const total = cw + step * (n - 1);
    const x0 = (W - total) / 2;
    const spread = Math.min(26, n * 3.2);
    ids.forEach((id, i) => {
      const node = cardEls.get(id);
      if (!node) return;
      const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      node.style.setProperty("--x", `${x0 + i * step}px`);
      node.style.setProperty("--y", `${-ch * 0.12 + t * t * ch * 0.05}px`);
      node.style.setProperty("--r", `${t * spread / 2}deg`);
    });
  }

  function miniFan(seat: number, reveal: boolean) {
    const s = seatEls[seat - 1];
    const ids = view.hands[seat] ?? [];
    const shown = reveal ? ids : ids.slice(0, Math.min(ids.length, 9));
    s.mini.classList.toggle("is-reveal", reveal);
    const mc = parseFloat(getComputedStyle(root).getPropertyValue("--mc")) || 34;
    const ch = parseFloat(getComputedStyle(root).getPropertyValue("--ch")) || 150;
    const h = reveal ? ch * 0.42 : mc;
    const maxW = Math.max(60, (s.root.clientWidth || 160) * (reveal ? 0.9 : 0.55));
    const n = Math.max(1, shown.length);
    const step = n > 1 ? Math.min(h / 1.5 * (reveal ? 0.55 : 0.32), (maxW - h / 1.5) / (n - 1)) : 0;
    s.mini.style.setProperty("--mn", String(n));
    s.mini.style.setProperty("--mstep", `${Math.max(2, step)}px`);
    if (s.mini.childElementCount !== shown.length || s.mini.dataset.reveal !== String(reveal)) {
      s.mini.innerHTML = shown.map((id) => `<div class="cc-mcard">${reveal ? faceSvg(id) : backSvg()}</div>`).join("");
      s.mini.dataset.reveal = String(reveal);
    }
    [...s.mini.children].forEach((c, i) => {
      const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      (c as HTMLElement).style.transform = `translateX(${i * Math.max(2, step)}px) rotate(${t * (reveal ? 4 : 10)}deg)`;
    });
  }

  function renderSeats(reveal = false) {
    const n = players();
    table.classList.remove("n1", "n2", "n3");
    table.classList.add(`n${n - 1}`);
    seatEls.forEach((s, k) => {
      const seat = k + 1;
      const on = seat < n;
      s.root.hidden = !on;
      if (!on) return;
      const count = view.hands[seat]?.length ?? 0;
      s.count.textContent = String(count);
      s.count.className = `cc-count${count === 1 ? " is-one" : count === 2 ? " is-low" : ""}`;
      s.root.classList.toggle("is-turn", cpuTurn === seat && !ended);
      s.root.setAttribute("aria-label", `${CPU[k].name}, ${count} card${count === 1 ? "" : "s"}`);
      miniFan(seat, reveal);
    });
  }

  function renderCenter() {
    const col = SUIT_COLORS[view.color];
    root.style.setProperty("--cur", col);
    const top = view.discard.slice(-4);
    discardCards.innerHTML = top.map((id, i) => {
      const r = ((id * 37) % 21) - 10;
      const dx = ((id * 13) % 9) - 4;
      const last = i === top.length - 1;
      return `<div class="cc-dcard" style="transform:translate(${last ? 0 : dx}px,${last ? 0 : -dx / 2}px) rotate(${last ? r / 3 : r}deg)">${faceSvg(id)}</div>`;
    }).join("");
    colorPill.innerHTML = view.discard.length ? `${shapeSvg(view.color)}${SUIT_NAMES[view.color]}` : "";
    colorPill.style.visibility = view.discard.length ? "visible" : "hidden";
    colorPill.setAttribute("aria-label", `Current colour: ${SUIT_NAMES[view.color]}`);
    drawCountEl.textContent = `${view.drawCount} left`;
    drawPile.classList.toggle("is-empty", view.drawCount === 0);
    pendingEl.textContent = `+${view.pending}`;
    pendingEl.classList.toggle("is-on", view.pending > 0);
    dirEl.classList.toggle("is-ccw", view.dir === -1);
  }

  function renderCtrl() {
    const live = yourTurn() && !paused;
    const s = state;
    drawPile.classList.toggle("is-live", live && s?.phase === "play");
    drawPile.disabled = !(live && s?.phase === "play");
    drawPile.setAttribute("aria-label", `Draw pile, ${view.drawCount} cards${live ? " – press D to draw" : ""}`);
    if (s && live && s.phase === "drawn") drawBtn.innerHTML = `Keep card <kbd>D</kbd>`;
    else if (s && s.pending > 0) drawBtn.innerHTML = `Take +${s.pending} <kbd>D</kbd>`;
    else drawBtn.innerHTML = `Draw <kbd>D</kbd>`;
    drawBtn.disabled = !live;
    // Last card!: arm it before playing your second-to-last card, or call it right after.
    const canArm = live && s!.seats[0].hand.length === 2 && legalPlays(s!, 0).length > 0;
    const mustCall = !!s && s.uncalled === 0 && s.phase !== "over";
    callBtn.hidden = !(canArm || mustCall);
    callBtn.classList.toggle("is-armed", armed && canArm);
    callBtn.innerHTML = mustCall ? `${CALL_NAME} <kbd>L</kbd>` : armed ? `${CALL_NAME} ✓ <kbd>L</kbd>` : `${CALL_NAME} <kbd>L</kbd>`;
    callBtn.setAttribute("aria-pressed", String(armed && canArm));
    const catchable = !!s && s.uncalled !== null && s.uncalled !== 0 && s.phase !== "over" && !ended;
    catchBtn.hidden = !catchable;
    if (catchable) catchBtn.innerHTML = `Catch ${CPU[s!.uncalled! - 1].name}! <kbd>C</kbd>`;
    // Hint
    if (!s || ended) hint.innerHTML = "";
    else if (live) {
      const legal = legalPlays(s, 0);
      const shape = shapeSvg(s.color).replace("<svg", `<svg style="width:12px;height:12px;vertical-align:-1px;color:${SUIT_COLORS[s.color]}"`);
      if (s.phase === "drawn") hint.innerHTML = `Play the card you drew, or <b>keep</b> it`;
      else if (s.pending > 0) hint.innerHTML = legal.length ? `Stack a card or take <b>+${s.pending}</b>` : `Nothing to stack – take <b>+${s.pending}</b>`;
      else if (!legal.length) hint.innerHTML = `No match for ${shape} <b>${SUIT_NAMES[s.color]}</b> – draw a card`;
      else hint.innerHTML = `Match ${shape} <b>${SUIT_NAMES[s.color]}</b> or the symbol · ←/→ + Enter`;
    } else hint.innerHTML = "";
    // Setup
    const locked = !s || s.log.length > 0 || dealing || ended;
    segBtns.forEach((b, i) => { b.setAttribute("aria-pressed", String(i + 2 === setup.players)); b.disabled = locked; });
    stackBtn.setAttribute("aria-pressed", String(setup.stacking));
    stackBtn.querySelector("b")!.textContent = setup.stacking ? "On" : "Off";
    stackBtn.disabled = locked;
    setupEl.classList.toggle("is-locked", locked);
    setupEl.title = locked ? "Table settings can be changed before your first move" : "";
  }

  function render(reveal = false) {
    renderSeats(reveal);
    renderCenter();
    renderHand();
    renderCtrl();
  }

  function syncView() {
    if (!state) return;
    view = {
      hands: state.seats.map((s) => s.hand.slice()), discard: state.discard.slice(), color: state.color,
      dir: state.dir, drawCount: state.drawPile.length, pending: state.pending,
    };
  }

  /* ---------------- tooltips ---------------- */
  function showTip(id: number) {
    const node = cardEls.get(id);
    if (!node || !state) return;
    const live = yourTurn();
    const why = whyIllegal(state, 0, id);
    tip.textContent = live ? (why ? why : `Play ${cardLabel(card(id))}`) : cardLabel(card(id));
    tip.className = `cc-tip is-on${live ? (why ? " is-bad" : " is-ok") : ""}`;
    const r = node.getBoundingClientRect(), rr = rootRect();
    tip.style.left = `${clamp(r.left - rr.left + r.width / 2, 120, rr.width - 120)}px`;
    tip.style.top = `${Math.max(40, r.top - rr.top - 4)}px`;
  }
  const hideTip = () => tip.classList.remove("is-on");

  /* ---------------- event animation ---------------- */
  function seatRect(seat: number): DOMRect {
    if (seat === 0) return handEl.getBoundingClientRect();
    const s = seatEls[seat - 1];
    const m = s.mini.getBoundingClientRect();
    return m.width ? m : s.avatar.getBoundingClientRect();
  }
  function miniCardRect(seat: number): DOMRect {
    const r = seatRect(seat);
    const mc = parseFloat(getComputedStyle(root).getPropertyValue("--mc")) || 34;
    const h = Math.min(r.height || mc, mc * 1.3), w = h / 1.5;
    return new DOMRect(r.left + r.width / 2 - w / 2, r.top + r.height / 2 - h / 2, w, h);
  }
  const discardRect = () => discardEl.getBoundingClientRect();
  const drawRect = () => (drawPile.lastElementChild!.previousElementSibling as HTMLElement).getBoundingClientRect();

  async function animate(ev: Ev, my: number) {
    switch (ev.k) {
      case "play": {
        const seat = ev.seat;
        const from = seat === 0 ? (fromRects.get(ev.card) ?? cardEls.get(ev.card)?.getBoundingClientRect() ?? seatRect(0)) : miniCardRect(seat);
        fromRects.delete(ev.card);
        const hand = view.hands[seat];
        const at = hand.indexOf(ev.card);
        if (at >= 0) hand.splice(at, 1); else hand.pop();
        if (seat === 0) { cardEls.get(ev.card)?.remove(); cardEls.delete(ev.card); }
        renderSeats(); renderHand();
        sfx("swipe", 40);
        const r = ((ev.card * 37) % 21) - 10;
        await fly(faceSvg(ev.card), from, discardRect(), { ms: 380, r0: seat === 0 ? 0 : -20, r1: r / 3 });
        if (!alive(my)) return;
        view.discard.push(ev.card);
        const changed = view.color !== ev.color;
        view.color = ev.color;
        renderCenter();
        const c = card(ev.card);
        sfx(c.kind === "draw2" || c.kind === "wild4" ? "powerup" : c.kind === "skip" ? "hit" : c.kind === "rev" ? "whoosh" : "place", 40);
        if (isWild(c)) chime(ev.color);
        if (changed || isWild(c)) { halo.classList.remove("is-pulse"); void halo.offsetWidth; halo.classList.add("is-pulse"); }
        void bump(discardCards.lastElementChild ?? discardEl, [{ transform: "scale(1.08)" }, { transform: "scale(1)" }], 220);
        say(`${seatName(seat)} played ${cardLabel(c)}${isWild(c) ? ` → ${SUIT_NAMES[ev.color]}` : ""}`, seat === 0 ? "you" : "cpu");
        await clock.sleep(rm ? 260 : 120);
        break;
      }
      case "draw": {
        const seat = ev.seat;
        if (!ev.cards.length) { if (seat !== 0) bubble(seat, "Pile empty", "info"); break; }
        const flights: Promise<void>[] = [];
        for (let i = 0; i < ev.cards.length; i++) {
          const id = ev.cards[i];
          view.drawCount = Math.max(0, view.drawCount - 1);
          view.hands[seat].push(id);
          if (seat === 0) newIds.add(id);
          renderCenter();
          if (seat === 0) {
            renderHand();
            const node = cardEls.get(id)!;
            node.classList.add("is-incoming");
            const to = node.getBoundingClientRect();
            flights.push(fly(backSvg(), drawRect(), to, { ms: 420, faceAt: faceSvg(id) }).then(() => node.classList.remove("is-incoming")));
          } else {
            renderSeats();
            flights.push(fly(backSvg(), drawRect(), miniCardRect(seat), { ms: 320 }));
          }
          sfx("flip", 50);
          await clock.sleep(rm ? 40 : 110);
          if (!alive(my)) return;
        }
        await Promise.all(flights);
        if (!alive(my)) return;
        if (ev.why === "penalty") { view.pending = 0; renderCenter(); }
        if (ev.why !== "turn") say(`${seatName(seat)} ${seat === 0 ? "draw" : "draws"} ${ev.cards.length}`, seat === 0 ? "you" : "cpu");
        else if (seat !== 0) say(`${seatName(seat)} draws a card`, "cpu");
        if (seat === 0 && ev.why !== "turn") sfx("thud");
        window.setTimeout(() => { for (const id of ev.cards) newIds.delete(id); }, 1300);
        await clock.sleep(rm ? 120 : 160);
        break;
      }
      case "skip":
        bubble(ev.seat, ev.seat === 0 ? "You're skipped" : "Skipped!", "bad");
        if (ev.seat !== 0) void bump(seatEls[ev.seat - 1].avatar, [{ transform: "translateX(0)" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "translateX(0)" }], 300);
        await clock.sleep(rm ? 200 : 380);
        break;
      case "reverse":
        view.dir = ev.dir;
        renderCenter();
        dirEl.classList.remove("is-flip"); void dirEl.offsetWidth; if (!rm) dirEl.classList.add("is-flip");
        say(`Direction reversed – now ${ev.dir === 1 ? "clockwise" : "anticlockwise"}`);
        await clock.sleep(rm ? 200 : 380);
        break;
      case "pass":
        if (ev.seat !== 0) bubble(ev.seat, "Pass", "info");
        await clock.sleep(rm ? 120 : 220);
        break;
      case "call":
        bubble(ev.seat, CALL_NAME, "call");
        sfx("combo");
        if (ev.seat === 0) armed = false;
        await clock.sleep(rm ? 200 : 420);
        break;
      case "catch":
        if (ev.target === 0) { toast(`${seatName(ev.by)} caught you – you didn't call "${CALL_NAME}" (+2)`); sfx("error"); }
        else {
          bubble(ev.target, "Caught! +2", "bad");
          if (ev.by === 0) { toast(`You caught ${seatName(ev.target)}! They draw 2`, "good"); sfx("coin"); } else sfx("hit");
        }
        await clock.sleep(rm ? 200 : 420);
        break;
      case "stack":
        view.pending = ev.pending;
        renderCenter();
        if (!rm) void bump(pendingEl, [{ transform: "scale(1.5)" }, { transform: "scale(1)" }], 300);
        await clock.sleep(rm ? 120 : 260);
        break;
      case "reshuffle": {
        view.drawCount += Math.max(0, view.discard.length - 1);
        view.discard = view.discard.slice(-1);
        renderCenter();
        sfx("swipe");
        say("Discards shuffled into a new draw pile");
        void bump(drawPile, [{ transform: "rotate(0)" }, { transform: "rotate(-6deg)" }, { transform: "rotate(6deg)" }, { transform: "rotate(0)" }], 420);
        await clock.sleep(rm ? 150 : 420);
        break;
      }
      case "over":
        break;
    }
  }

  function enqueue(evs: Ev[]) {
    queue.push(evs);
    renderCtrl();
    if (!pumping) void pump(run);
  }

  async function pump(my: number) {
    pumping = true;
    hideTip();
    renderHand();
    while (alive(my) && queue.length) {
      const evs = queue.shift()!;
      for (const ev of evs) {
        await animate(ev, my);
        if (!alive(my)) return;
      }
    }
    if (!alive(my)) return;
    pumping = false;
    void settle(my);
  }

  /** Everything shown has caught up with the engine: hand control to you, or let the next CPU think. */
  async function settle(my: number) {
    if (!state || !alive(my)) return;
    const id = ++settleId;
    syncView();
    if (state.phase === "over") { cpuTurn = null; render(); void endRound(my); return; }
    if (state.turn === 0) {
      cpuTurn = null;
      render();
      say(state.pending > 0 ? `Your turn – a +${state.pending} is coming your way` : state.phase === "drawn" ? "You drew a playable card" : "Your turn", "you");
      sfx("tick");
      return;
    }
    cpuTurn = state.turn;
    render();
    say(`${seatName(state.turn)} is thinking…`, "cpu");
    await clock.sleep(THINK[diff]);
    const now = state as State | null; // may have changed while we waited
    if (!alive(my) || id !== settleId || pumping || queue.length || !now || now.phase === "over" || now.turn === 0) return;
    enqueue(apply(now, "a"));
  }

  /* ---------------- player actions ---------------- */
  function act(entry: string): Ev[] | null {
    if (!state) return null;
    try { return apply(state, entry); }
    catch (e) {
      if (e instanceof RuleError) { toast(e.message); sfx("error"); return null; }
      throw e;
    }
  }
  const canAct = () => yourTurn() && !paused && pickFor === null;

  function onCardClick(id: number, e?: MouseEvent) {
    if (e && e.detail > 0) kbd = false;
    if (!state || paused || ended) return;
    if (!canAct()) {
      if (settled() && state.turn !== 0) { toast(`Wait for your turn – ${seatName(state.turn)} is playing`); sfx("error"); }
      return;
    }
    const why = whyIllegal(state, 0, id);
    if (why) {
      toast(why); sfx("error");
      const node = cardEls.get(id);
      if (node) void bump(node, [{ translate: "0 0" }, { translate: "-6px 0" }, { translate: "6px 0" }, { translate: "0 0" }], 260);
      return;
    }
    if (isWild(card(id))) { openPicker(id); return; }
    playNow(id, null);
  }

  function playNow(id: number, color: Suit | null) {
    if (!state) return;
    const node = cardEls.get(id);
    if (node) fromRects.set(id, node.getBoundingClientRect());
    hideTip();
    const evs = act(`p${id}${color !== null ? `.${color}` : ""}`);
    if (!evs) return;
    if (armed && state.uncalled === 0) { const more = act("l"); if (more) evs.push(...more); }
    if (state.seats[0].hand.length !== 1) armed = false;
    enqueue(evs);
    root.focus({ preventScroll: true });
  }

  function onDrawKey() {
    if (!state || !canAct()) return;
    sfx("click");
    const evs = act(state.phase === "drawn" ? "s" : "d");
    if (evs) enqueue(evs);
  }

  function onCallKey() {
    if (!state || paused || ended) return;
    if (state.uncalled === 0) { const evs = act("l"); if (evs) enqueue(evs); return; }
    if (canAct() && state.seats[0].hand.length === 2 && legalPlays(state, 0).length) {
      armed = !armed;
      sfx(armed ? "select" : "click");
      if (armed) toast(`"${CALL_NAME}" ready – it's called as you play`, "good");
      renderCtrl();
      return;
    }
    sfx("error");
    toast(`Call "${CALL_NAME}" when you're down to your last card`);
  }

  function onCatchKey() {
    if (!state || paused || ended) return;
    if (state.uncalled === null || state.uncalled === 0) { sfx("error"); return; }
    const evs = act("k");
    if (evs) enqueue(evs);
  }

  /* ---------------- colour picker ---------------- */
  function openPicker(id: number) {
    if (!state) return;
    pickFor = id;
    const counts = [0, 0, 0, 0];
    for (const h of state.seats[0].hand) { const c = card(h); if (h !== id && c.suit >= 0) counts[c.suit]++; }
    pickSel = counts.indexOf(Math.max(...counts)) as Suit;
    picker.hidden = false;
    syncPick();
    sfx("select");
    pickBtns[pickSel].focus({ preventScroll: true });
  }
  function syncPick() { pickBtns.forEach((b, i) => b.classList.toggle("is-sel", i === pickSel)); }
  function closePicker() {
    pickFor = null;
    picker.hidden = true;
    root.focus({ preventScroll: true });
  }
  function pickColor(s: Suit) {
    if (pickFor === null) return;
    const id = pickFor;
    closePicker();
    chime(s);
    playNow(id, s);
  }

  /* ---------------- keyboard ---------------- */
  function onKey(e: KeyboardEvent) {
    if (destroyed || paused || !root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const onOwnButton = e.target instanceof HTMLButtonElement && root.contains(e.target) && !e.target.classList.contains("cc-card");
    const k = e.key;
    if (pickFor !== null) {
      if (/^[1-4]$/.test(k)) { e.preventDefault(); pickColor((Number(k) - 1) as Suit); }
      else if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); pickSel = (pickSel ^ 1) as Suit; syncPick(); pickBtns[pickSel].focus({ preventScroll: true }); }
      else if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); pickSel = (pickSel ^ 2) as Suit; syncPick(); pickBtns[pickSel].focus({ preventScroll: true }); }
      else if ((k === "Enter" || k === " ") && !onOwnButton) { e.preventDefault(); pickColor(pickSel); }
      else if (k === "Backspace" || k === "x" || k === "X") { e.preventDefault(); closePicker(); }
      return;
    }
    if (ended) return;
    if (k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      const n = view.hands[0].length;
      if (!n) return;
      if (kbd) sel = (sel + (k === "ArrowRight" ? 1 : -1) + n) % n;
      kbd = true;
      sfx("move", 40);
      renderHand();
      const id = sortedHand()[sel];
      if (id !== undefined && yourTurn()) showTip(id);
    } else if ((k === "Enter" || k === " ") && !onOwnButton) {
      e.preventDefault();
      if (!kbd) { kbd = true; renderHand(); return; }
      const id = sortedHand()[sel];
      if (id !== undefined) onCardClick(id);
    } else if (k === "d" || k === "D") { e.preventDefault(); onDrawKey(); }
    else if (k === "l" || k === "L") { e.preventDefault(); onCallKey(); }
    else if (k === "c" || k === "C") { e.preventDefault(); onCatchKey(); }
  }
  window.addEventListener("keydown", onKey);
  const onMouseMove = () => { if (kbd) { kbd = false; renderHand(); } };
  handEl.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") onMouseMove(); });

  /* ---------------- round flow ---------------- */
  async function deal(my: number) {
    if (!state) return;
    dealing = true;
    const n = state.cfg.players;
    view = { hands: state.seats.map(() => []), discard: [], color: state.color, dir: 1, drawCount: 108, pending: 0 };
    render();
    say("Dealing…");
    if (!rm) {
      const flights: Promise<void>[] = [];
      for (let r = 0; r < 7; r++) {
        for (let seat = 0; seat < n; seat++) {
          const id = state.seats[seat].hand[r];
          view.hands[seat].push(id);
          view.drawCount--;
          renderCenter();
          if (seat === 0) {
            renderHand();
            const node = cardEls.get(id)!;
            node.classList.add("is-incoming");
            flights.push(fly(backSvg(), drawRect(), node.getBoundingClientRect(), { ms: 380, faceAt: faceSvg(id) }).then(() => node.classList.remove("is-incoming")));
          } else {
            renderSeats();
            flights.push(fly(backSvg(), drawRect(), miniCardRect(seat), { ms: 300 }));
          }
          if ((r * n + seat) % 2 === 0) sfx("flip", 30);
          await clock.sleep(45);
          if (!alive(my)) return;
        }
      }
      await Promise.all(flights);
      if (!alive(my)) return;
      const start = state.discard[0];
      view.drawCount = state.drawPile.length + 1;
      renderCenter();
      await fly(backSvg(), drawRect(), discardRect(), { ms: 420, faceAt: faceSvg(start) });
      if (!alive(my)) return;
    }
    syncView();
    for (const id of view.hands[0]) newIds.delete(id);
    dealing = false;
    render();
    sfx("place");
    chime(state.color);
    void settle(my);
  }

  function changeSetup(p: Partial<typeof setup>) {
    if (!state || state.log.length > 0 || dealing || ended || paused || pumping) return;
    const next = { ...setup, ...p };
    if (next.players === setup.players && next.stacking === setup.stacking) return;
    setup = next;
    saveSetup();
    sfx("click");
    if (p.players !== undefined) {
      // A different table size means a fresh deal (same seed, so nothing to fish for beyond the table choice).
      state = newGame(seed, normaliseConfig(setup.players, diff, setup.stacking));
      void deal(run);
    } else {
      state.cfg.stacking = setup.stacking; // no move made yet: only the house rule changes
      renderCtrl();
      toast(setup.stacking ? "Stacking on: answer +2/+4 with another to pass it on" : "Stacking off", "good");
    }
  }

  async function endRound(my: number) {
    if (!state || ended) return;
    ended = true;
    const s = state;
    const won = s.winner === 0;
    const score = humanScore(s);
    cpuTurn = null;
    render(true);
    for (let i = 1; i < s.cfg.players; i++) {
      const pts = seatEls[i - 1].pts;
      pts.hidden = false;
      pts.textContent = s.winner === i ? "Out!" : `${handPoints(s.seats[i].hand)} pts`;
    }
    ctx.reportScore(score);
    const lines = s.seats.map((seat, i) => ({ i, n: seat.hand.length, pts: handPoints(seat.hand) }));
    const breakdown: { label: string; value: string }[] = [];
    if (won) {
      for (const l of lines) if (l.i !== 0) breakdown.push({ label: `${seatName(l.i)} – ${l.n} card${l.n === 1 ? "" : "s"} left`, value: `+${l.pts}` });
    } else {
      breakdown.push({ label: "Round won by", value: s.winner === null ? "Nobody (turn limit)" : seatName(s.winner) });
      breakdown.push({ label: `Your hand – ${lines[0].n} card${lines[0].n === 1 ? "" : "s"}`, value: `${lines[0].pts} pts` });
    }
    breakdown.push({ label: "Table", value: `${s.cfg.players - 1} CPU${s.cfg.players > 2 ? "s" : ""} · ${DIFF_LABEL[diff]} · Stacking ${s.cfg.stacking ? "on" : "off"}` });

    summary.className = `cc-summary is-on ${won ? "is-win" : "is-loss"}`;
    summary.innerHTML = won
      ? `<h3>You went out!</h3><div class="cc-big">+${score}</div><p>Points from the cards left in ${s.cfg.players - 1} CPU hand${s.cfg.players > 2 ? "s" : ""}</p>`
      : `<h3>${s.winner === null ? "Round drawn" : `${seatName(s.winner)} went out`}</h3><p>You had ${lines[0].n} card${lines[0].n === 1 ? "" : "s"} left. Go out first to score.</p>`;
    const btn = el("button", "cc-btn b-primary", "See results");
    btn.type = "button";
    summary.append(btn);
    say(won ? "You win the round!" : s.winner === null ? "Round drawn" : `${seatName(s.winner!)} wins the round`, won ? "you" : "");
    sfx(won ? "win" : "lose");
    await new Promise<void>((resolve) => {
      finishNow = resolve;
      btn.addEventListener("click", () => resolve());
      void clock.sleep(3200).then(() => resolve());
    });
    finishNow = null;
    if (!alive(my)) return;
    summary.classList.remove("is-on");
    ctx.gameOver({ score, won, proof: makeProof(s), breakdown });
  }

  function reset() {
    run++;
    clock.clear();
    for (const a of anims) a.cancel();
    anims.clear();
    flyLayer.innerHTML = "";
    queue.length = 0;
    fromRects.clear();
    pumping = false; dealing = false; ended = false; armed = false; sel = 0; cpuTurn = null; finishNow = null;
    newIds = new Set();
    for (const t of bubbleTimers.values()) clearTimeout(t);
    bubbleTimers = new Map();
    closePicker();
    summary.className = "cc-summary";
    summary.innerHTML = "";
    seatEls.forEach((s) => { s.pts.hidden = true; s.bubble.className = "cc-bubble"; });
    for (const node of cardEls.values()) node.remove();
    cardEls.clear();
    state = null;
    ctx.reportScore(0);
  }

  async function boot() {
    reset();
    const my = run;
    waitEl.hidden = false;
    say("Shuffling the deck…");
    render();
    measure();
    let s: string | null = null;
    try {
      const got = ctx.sessionSeed?.();
      s = got ? await Promise.race([got, new Promise<null>((r) => window.setTimeout(() => r(null), 6000))]) : null;
    } catch { s = null; }
    if (!alive(my)) return;
    // Without a server session (offline) the round is still playable, just not verifiable.
    seed = s ?? `local-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
    waitEl.hidden = true;
    state = newGame(seed, normaliseConfig(setup.players, diff, setup.stacking));
    root.focus({ preventScroll: true });
    void deal(my);
  }

  return {
    start() { void boot(); },
    pause() {
      if (paused) return;
      paused = true;
      clock.pause();
      for (const a of anims) a.pause();
      root.classList.add("is-paused");
      hideTip();
      renderCtrl();
    },
    resume() {
      if (!paused) return;
      paused = false;
      clock.resume();
      for (const a of anims) a.play();
      root.classList.remove("is-paused");
      renderCtrl();
    },
    restart() {
      paused = false;
      clock.paused = false;
      root.classList.remove("is-paused");
      void boot();
    },
    destroy() {
      destroyed = true;
      run++;
      finishNow?.();
      clock.clear();
      for (const a of anims) a.cancel();
      ro.disconnect();
      clearTimeout(toastTimer);
      for (const t of bubbleTimers.values()) clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      style.remove();
      root.remove();
    },
  };
}

const mod: GameModule = { create };
export default mod;
