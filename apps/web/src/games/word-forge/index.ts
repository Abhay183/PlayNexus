/**
 * Word Forge – unscramble glowing letter tiles on the anvil, using a category hint.
 *
 * Rules: a run is 10 words. Easy = 4-5 letters, 45 s each, first letter given; Normal = 5-7 letters,
 * 35 s; Hard = 6-9 letters (rarer words allowed), 25 s. Solving scores 50 × length + 5 × whole
 * seconds left − 40 per hint (max 2 hints per word). Skip / time-out scores 0. Won = 7+ solved.
 *
 * Anti-cheat numbers in meta.json, derived from those rules:
 *  - Best single word: Easy 5×50 + 45×5 = 475, Normal 7×50 + 35×5 = 525, Hard 9×50 + 25×5 = 575.
 *    maxScore = 10 × 575 = 5750 (every word maxed on Hard with a full clock – unreachable in practice).
 *  - Fastest possible cycle per word: ≥ ~0.5 s to place 4+ tiles, plus the result panel, which cannot
 *    be dismissed before REVEAL_MIN (0.8 s) → ≥ 1.3 s per word. 475 / 1.3 s ≈ 365 pts/s, so
 *    maxScorePerSecond = 400 never rejects a genuinely superhuman run but rejects forged ones.
 *  - minSessionSec = 6: even skipping all 10 words instantly takes 10 × 0.8 s = 8 s of reveals.
 */
import type { Difficulty, GameContext, GameInstance, GameModule } from "../types";
import type { WordEntry } from "./words";
import { CONFIG, HINT_COST, MAX_HINTS, POINTS_PER_LETTER, RUN_WORDS, TIME_BONUS_PER_SEC, WIN_SOLVED, isAccepted, pickRun, scoreWord, scramble } from "./rules";
import { CSS } from "./style";

const REVEAL_MIN = 0.8;
const REVEAL_AUTO = 2.8;
const WRONG_CLEAR = 0.45;

type Phase = "idle" | "play" | "reveal" | "over";
type Outcome = "solved" | "timeout" | "skipped";

interface Tile { id: number; letter: string; el: HTMLButtonElement }

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function create(ctx: GameContext): GameInstance {
  const diff: Difficulty = ctx.difficulty;
  const cfg = CONFIG[diff];
  const sound = ctx.sound;

  /* ---------- DOM skeleton ---------- */
  const style = h("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = h("div", "pn-wforge");
  root.setAttribute("role", "application");
  root.setAttribute("aria-label", "Word Forge");
  const embers = h("div", "wf-embers");
  for (let i = 0; i < 16; i++) {
    const e = h("span", "wf-ember");
    e.style.left = `${(i * 6.3 + Math.random() * 5) % 100}%`;
    e.style.setProperty("--dx", `${Math.round(Math.random() * 80 - 40)}px`);
    e.style.animationDuration = `${6 + Math.random() * 6}s`;
    e.style.animationDelay = `${-Math.random() * 10}s`;
    embers.appendChild(e);
  }
  const wrap = h("div", "wf-wrap");
  // HUD
  const hud = h("div", "wf-hud");
  const prog = h("div", "wf-prog");
  const progText = h("div");
  progText.append(h("div", "wf-lbl", "Word"));
  const wordNo = h("div", "wf-big", "1 / 10");
  progText.append(wordNo);
  const pips = h("div", "wf-pips");
  const pipEls: HTMLElement[] = [];
  for (let i = 0; i < RUN_WORDS; i++) { const p = h("span", "wf-pip"); pipEls.push(p); pips.append(p); }
  prog.append(progText, pips);
  const stats = h("div", "wf-stats");
  const mkStat = (label: string, cls = "") => {
    const d = h("div", cls); d.append(h("div", "wf-lbl", label)); const b = h("div", "wf-big", "0"); d.append(b); stats.append(d); return b;
  };
  const solvedEl = mkStat("Solved");
  const scoreEl = mkStat("Score");
  hud.append(prog, stats);
  // Card
  const card = h("div", "wf-card");
  const metaRow = h("div", "wf-meta");
  const catChip = h("span", "wf-chip cat");
  catChip.append(h("span", "wf-lbl", "Category"));
  const catName = h("b");
  catChip.append(catName);
  const lenChip = h("span", "wf-chip");
  const lenNum = h("b");
  lenChip.append(lenNum, h("span", "wf-lbl", "letters"));
  const hintChip = h("span", "wf-chip wf-hide-sm");
  const hintNum = h("b");
  hintChip.append(hintNum, h("span", "wf-lbl", "hints left"));
  metaRow.append(catChip, lenChip, hintChip);
  const timer = h("div", "wf-timer");
  const bar = h("div", "wf-bar");
  const fill = h("div", "wf-fill");
  bar.append(fill);
  const secs = h("div", "wf-secs");
  timer.append(bar, secs);
  const board = h("div", "wf-board");
  const slotsRow = h("div", "wf-row wf-slots");
  const anvil = h("div", "wf-anvil");
  const poolRow = h("div", "wf-row");
  anvil.append(poolRow);
  board.append(slotsRow, anvil);
  const msg = h("div", "wf-msg");
  msg.setAttribute("aria-live", "polite");
  const actions = h("div", "wf-actions");
  const mkBtn = (label: string, key: string, cls = "") => {
    const b = h("button", `wf-btn ${cls}`);
    b.type = "button";
    const span = h("span", undefined, label);
    b.append(span);
    if (key) b.append(h("kbd", undefined, key));
    actions.append(b);
    return { b, span };
  };
  const hintBtn = mkBtn("Hint", "1", "hint");
  const hintCost = h("span", "cost", `−${HINT_COST}`);
  hintBtn.b.insertBefore(hintCost, hintBtn.b.lastChild);
  const shuffleBtn = mkBtn("Shuffle", "Space");
  const clearBtn = mkBtn("Clear", "Del");
  const skipBtn = mkBtn("Skip", "0");
  const forgeBtn = mkBtn("Forge it", "Enter", "go");
  // Reveal panel
  const reveal = h("div", "wf-reveal");
  const rTitle = h("div", "wf-rtitle");
  const rWord = h("div", "wf-rword");
  const rCat = h("div", "wf-rcat");
  const rAlt = h("div", "wf-alt");
  const rBreak = h("div", "wf-break");
  const rTotal = h("div", "wf-rtotal");
  const nextBtn = h("button", "wf-btn go wf-next");
  nextBtn.type = "button";
  const nextLabel = h("span");
  const nextKbd = h("kbd", undefined, "Enter");
  const nextProg = h("i");
  nextBtn.append(nextLabel, nextKbd, nextProg);
  reveal.append(rTitle, rWord, rCat, rAlt, rBreak, rTotal, nextBtn);
  const fx = h("div", "wf-fx");
  card.append(metaRow, timer, board, msg, actions, reveal);
  wrap.append(hud, card);
  root.append(embers, wrap, fx);
  ctx.container.innerHTML = "";
  ctx.container.appendChild(root);

  /* ---------- state ---------- */
  let phase: Phase = "idle";
  let paused = false;
  let destroyed = false;
  let ended = false;
  let words: WordEntry[] = [];
  const recent = new Set<string>();
  let idx = 0;
  let score = 0;
  let solved = 0;
  let streak = 0;
  const results: (Outcome | null)[] = [];
  // per word
  let target = "";
  let tiles: Tile[] = [];
  let slots: (number | null)[] = [];
  let locked: boolean[] = [];
  let pool: (number | null)[] = [];
  let slotEls: HTMLElement[] = [];
  let sockEls: HTMLElement[] = [];
  let timeLeft = 0;
  let hints = 0;
  let wrongClear = 0; // >0 while the wrong-answer shake plays (input blocked)
  let revealT = 0;
  let lastTickSec = -1;
  let lastPlaceSound = 0;

  const setMsg = (text: string, kind: "" | "bad" | "good" | "info" = "") => { msg.textContent = text; msg.className = `wf-msg ${kind}`; };
  const fmt = (n: number) => n.toLocaleString("en-US");

  const tileById = (id: number) => tiles[id];
  const current = () => slots.map((id) => (id === null ? "" : tileById(id).letter)).join("");
  const filled = () => slots.every((s) => s !== null);

  function pop(el: HTMLElement) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }

  function renderHud() {
    wordNo.textContent = `${Math.min(idx + 1, RUN_WORDS)} / ${RUN_WORDS}`;
    solvedEl.textContent = String(solved);
    scoreEl.textContent = fmt(score);
    pipEls.forEach((p, i) => {
      const r = results[i];
      p.className = `wf-pip${r === "solved" ? " ok" : r ? " miss" : i === idx && phase !== "over" ? " cur" : ""}`;
    });
  }

  function renderControls() {
    const live = phase === "play" && wrongClear <= 0;
    const canHint = live && hints < MAX_HINTS && slots.some((_, i) => !locked[i]);
    hintBtn.b.disabled = !canHint;
    hintNum.textContent = String(MAX_HINTS - hints);
    shuffleBtn.b.disabled = !live || pool.filter((p) => p !== null).length < 2;
    clearBtn.b.disabled = !live || !slots.some((s, i) => s !== null && !locked[i]);
    skipBtn.b.disabled = !live;
    forgeBtn.b.disabled = !live || !filled();
    const nextEmpty = slots.findIndex((s) => s === null);
    slotEls.forEach((el, i) => el.classList.toggle("next", live && i === nextEmpty));
  }

  function renderTimer() {
    const frac = Math.max(0, timeLeft / cfg.seconds);
    fill.style.transform = `scaleX(${frac})`;
    secs.textContent = `${Math.ceil(Math.max(0, timeLeft))}s`;
    timer.classList.toggle("warn", timeLeft <= 10 && timeLeft > 5);
    timer.classList.toggle("crit", timeLeft <= 5);
  }

  /* ---------- word setup ---------- */
  function setupWord() {
    const entry = words[idx];
    target = entry.word;
    const n = target.length;
    hints = 0;
    wrongClear = 0;
    timeLeft = cfg.seconds;
    lastTickSec = -1;
    const prefix = cfg.revealFirst ? 1 : 0;
    const order = scramble(target, prefix, Math.random);
    tiles = [];
    slotsRow.innerHTML = "";
    poolRow.innerHTML = "";
    slotsRow.className = "wf-row wf-slots";
    board.style.setProperty("--n", String(n));
    slotEls = [];
    sockEls = [];
    slots = new Array<number | null>(n).fill(null);
    locked = new Array<boolean>(n).fill(false);
    pool = [];
    const mkTile = (letter: string) => {
      const id = tiles.length;
      const el = h("button", "wf-tile", letter);
      el.type = "button";
      el.setAttribute("aria-label", `Letter ${letter}`);
      el.addEventListener("click", () => onTileClick(id));
      tiles.push({ id, letter, el });
      return id;
    };
    for (let i = 0; i < n; i++) {
      const s = h("div", "wf-slot");
      slotEls.push(s);
      slotsRow.append(s);
    }
    if (prefix) {
      const id = mkTile(target[0]);
      slots[0] = id;
      locked[0] = true;
      tiles[id].el.classList.add("lock");
      tiles[id].el.setAttribute("aria-disabled", "true");
      slotEls[0].append(tiles[id].el);
    }
    order.forEach((letter, i) => {
      const id = mkTile(letter);
      const sock = h("div", "wf-sock");
      sockEls.push(sock);
      poolRow.append(sock);
      pool[i] = id;
      sock.append(tiles[id].el);
      pop(tiles[id].el);
    });
    catName.textContent = entry.category;
    lenNum.textContent = String(n);
    setMsg(prefix ? "First letter is on the house. Forge the rest!" : "Tap tiles or type to fill the slots.", "");
    reveal.className = "wf-reveal";
    renderTimer();
    renderHud();
    renderControls();
  }

  /* ---------- tile movement ---------- */
  function placeTile(id: number): boolean {
    const slot = slots.findIndex((s) => s === null);
    const pos = pool.indexOf(id);
    if (slot < 0 || pos < 0) return false;
    pool[pos] = null;
    slots[slot] = id;
    slotEls[slot].append(tileById(id).el);
    pop(tileById(id).el);
    const now = performance.now();
    if (now - lastPlaceSound > 35) {
      lastPlaceSound = now;
      sound.tone(330 + slot * 55, 70, { type: "triangle", volume: 0.22, slideTo: 380 + slot * 55 });
    }
    if (filled()) submit(true);
    renderControls();
    return true;
  }

  function returnTile(slot: number, quiet = false) {
    const id = slots[slot];
    if (id === null || locked[slot]) return;
    slots[slot] = null;
    let pos = pool.indexOf(null);
    if (pos < 0) pos = pool.length;
    pool[pos] = id;
    sockEls[pos].append(tileById(id).el);
    pop(tileById(id).el);
    if (!quiet) sound.play("pop");
  }

  function canAct() { return phase === "play" && !paused && !ended && wrongClear <= 0; }

  function onTileClick(id: number) {
    if (!canAct()) return;
    const slot = slots.indexOf(id);
    if (slot >= 0) { returnTile(slot); renderControls(); return; }
    placeTile(id);
  }

  function typeLetter(letter: string) {
    const id = pool.find((p) => p !== null && tileById(p).letter === letter);
    if (id === undefined || id === null) {
      const now = performance.now();
      if (now - lastPlaceSound > 120) { lastPlaceSound = now; sound.tone(150, 60, { type: "square", volume: 0.08 }); }
      setMsg(`No “${letter}” tile left on the anvil.`, "bad");
      return;
    }
    placeTile(id);
  }

  function backspace() {
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i] !== null && !locked[i]) { returnTile(i); break; }
    }
    renderControls();
  }

  function clearAll(quiet = false) {
    let any = false;
    for (let i = slots.length - 1; i >= 0; i--) if (slots[i] !== null && !locked[i]) { returnTile(i, true); any = true; }
    if (any && !quiet) sound.play("swipe");
    renderControls();
  }

  function shuffle() {
    const ids = pool.filter((p): p is number => p !== null);
    if (ids.length < 2) return;
    const before = ids.join(",");
    let next = ids.slice();
    for (let t = 0; t < 10; t++) {
      next = ids.slice();
      for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
      if (next.join(",") !== before && new Set(ids.map((id) => tileById(id).letter)).size > 1) {
        if (next.map((id) => tileById(id).letter).join("") !== ids.map((id) => tileById(id).letter).join("")) break;
      }
    }
    let k = 0;
    pool = pool.map((p) => (p === null ? null : next[k++]));
    pool.forEach((p, i) => { if (p !== null) { sockEls[i].append(tileById(p).el); pop(tileById(p).el); } });
    sound.play("swipe");
  }

  function hint() {
    if (!canAct() || hints >= MAX_HINTS) return;
    const i = target.split("").findIndex((ch, k) => !(slots[k] !== null && tileById(slots[k]!).letter === ch));
    if (i < 0 || locked[i]) return;
    const letter = target[i];
    if (slots[i] !== null) returnTile(i, true);
    // Find a tile with the needed letter: in the pool first, then one sitting in a wrong slot.
    let id: number | null | undefined = pool.find((p) => p !== null && tileById(p).letter === letter);
    if (id === undefined || id === null) {
      const j = slots.findIndex((s, k) => s !== null && !locked[k] && k !== i && tileById(s).letter === letter && target[k] !== letter);
      const jj = j >= 0 ? j : slots.findIndex((s, k) => s !== null && !locked[k] && k !== i && tileById(s).letter === letter);
      if (jj < 0) return;
      id = slots[jj]!;
      slots[jj] = null;
    } else {
      pool[pool.indexOf(id)] = null;
    }
    slots[i] = id;
    locked[i] = true;
    const el = tileById(id).el;
    el.classList.add("lock");
    el.setAttribute("aria-disabled", "true");
    slotEls[i].append(el);
    pop(el);
    hints++;
    sound.play("powerup");
    setMsg(`Hint: letter ${i + 1} is “${letter}” (−${HINT_COST})`, "info");
    if (filled()) submit(true);
    renderControls();
  }

  /* ---------- submit / outcome ---------- */
  function submit(auto = false) {
    if (!canAct()) return;
    if (!filled()) {
      if (!auto) { setMsg(`Fill all ${target.length} slots first.`, "bad"); sound.play("error"); }
      return;
    }
    const attempt = current();
    if (isAccepted(target, attempt)) { endWord("solved", attempt); return; }
    sound.play("error");
    setMsg("Not quite – the metal cracked. Try again!", "bad");
    slotsRow.classList.remove("shake"); void slotsRow.offsetWidth; slotsRow.classList.add("shake");
    wrongClear = WRONG_CLEAR;
    streak = 0;
    renderControls();
  }

  function sparks() {
    const fr = fx.getBoundingClientRect();
    const sr = slotsRow.getBoundingClientRect();
    const cx = sr.left + sr.width / 2 - fr.left;
    const cy = sr.top + sr.height / 2 - fr.top;
    for (let i = 0; i < 26; i++) {
      const s = h("span", "wf-spark");
      const a = Math.random() * Math.PI * 2;
      const d = 60 + Math.random() * 160;
      s.style.left = `${cx + (Math.random() - 0.5) * sr.width}px`;
      s.style.top = `${cy}px`;
      s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      s.style.setProperty("--dy", `${Math.sin(a) * d - 40}px`);
      s.addEventListener("animationend", () => s.remove());
      fx.append(s);
    }
    return { cx, cy };
  }

  function floatText(text: string, x: number, y: number) {
    const f = h("div", "wf-float", text);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.addEventListener("animationend", () => f.remove());
    fx.append(f);
  }

  function endWord(outcome: Outcome, attempt = "") {
    phase = "reveal";
    revealT = 0;
    results[idx] = outcome;
    const n = target.length;
    const secsLeft = Math.max(0, Math.floor(timeLeft));
    const pts = outcome === "solved" ? scoreWord(n, secsLeft, hints) : 0;
    if (outcome === "solved") {
      solved++;
      streak++;
      score += pts;
      ctx.reportScore(score);
      [...slotsRow.querySelectorAll<HTMLElement>(".wf-tile")].forEach((t) => { const k = slotEls.findIndex((s) => s.contains(t)); t.style.setProperty("--i", String(k)); });
      slotsRow.classList.add("win");
      const { cx, cy } = sparks();
      floatText(`+${pts}`, cx, cy - 20);
      sound.play(streak >= 3 ? "combo" : "score");
      [523, 659, 784, 1047].forEach((f, i) => window.setTimeout(() => { if (!destroyed && !paused) sound.tone(f, 120, { type: "triangle", volume: 0.18 }); }, 90 + i * 70));
      setMsg("Forged!", "good");
    } else {
      streak = 0;
      if (outcome === "timeout") { sound.play("thud"); sound.tone(220, 260, { type: "sawtooth", volume: 0.12, slideTo: 110 }); }
      else sound.play("whoosh");
    }
    // Build the reveal panel.
    rTitle.textContent = outcome === "solved" ? "Forged!" : outcome === "timeout" ? "Time’s up" : "Skipped";
    rTitle.className = `wf-rtitle ${outcome === "solved" ? "good" : outcome === "timeout" ? "bad" : "skip"}`;
    rWord.innerHTML = "";
    rWord.className = `wf-rword${outcome === "solved" ? " good" : ""}`;
    rWord.style.setProperty("--n", String(n));
    rWord.style.setProperty("--d", outcome === "solved" ? "0.5s" : "0s");
    target.split("").forEach((ch, i) => { const l = h("span", "wf-rl", ch); l.style.setProperty("--i", String(i)); rWord.append(l); });
    rCat.innerHTML = "";
    rCat.append(h("b", undefined, words[idx].category), document.createTextNode(` · ${n} letters`));
    rAlt.textContent = attempt && attempt !== target ? `You forged ${attempt} – same letters, also accepted!` : "";
    rBreak.innerHTML = "";
    const line = (a: string, b: string, neg = false) => { rBreak.append(h("span", undefined, a)); const v = h("span", neg ? "neg" : undefined, b); rBreak.append(v); };
    if (outcome === "solved") {
      line(`${n} letters × ${POINTS_PER_LETTER}`, `${n * POINTS_PER_LETTER}`);
      line(`${secsLeft}s left × ${TIME_BONUS_PER_SEC}`, `+${secsLeft * TIME_BONUS_PER_SEC}`);
      if (hints) line(`${hints} hint${hints > 1 ? "s" : ""}`, `−${hints * HINT_COST}`, true);
    }
    rTotal.textContent = outcome === "solved" ? `+${fmt(pts)}` : "+0";
    rTotal.className = `wf-rtotal ${pts > 0 ? "pos" : "zero"}`;
    nextLabel.textContent = idx >= RUN_WORDS - 1 ? "See results" : "Next word";
    nextProg.style.transform = "scaleX(0)";
    reveal.className = `wf-reveal show${outcome === "solved" ? " late" : ""}`;
    renderHud();
    renderControls();
  }

  function next() {
    if (phase !== "reveal" || paused || ended || revealT < REVEAL_MIN) return;
    idx++;
    if (idx >= RUN_WORDS) { finish(); return; }
    phase = "play";
    sound.play("flip");
    setupWord();
  }

  function finish() {
    phase = "over";
    ended = true;
    renderHud();
    renderControls();
    const won = solved >= WIN_SOLVED;
    sound.play(won ? "win" : "lose");
    ctx.gameOver({ score, won });
  }

  /* ---------- loop ---------- */
  let raf = 0;
  let last = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (paused || ended || destroyed) return;
    if (phase === "play") {
      if (wrongClear > 0) {
        wrongClear -= dt;
        if (wrongClear <= 0) { wrongClear = 0; slotsRow.classList.remove("shake"); clearAll(true); }
      }
      timeLeft -= dt;
      const s = Math.ceil(timeLeft);
      if (s !== lastTickSec) {
        lastTickSec = s;
        if (s <= 5 && s > 0) sound.play("tick");
      }
      renderTimer();
      if (timeLeft <= 0) { timeLeft = 0; renderTimer(); endWord("timeout"); }
    } else if (phase === "reveal") {
      revealT += dt;
      nextProg.style.transform = `scaleX(${Math.min(1, revealT / REVEAL_AUTO)})`;
      if (revealT >= REVEAL_AUTO) next();
    }
  };

  /* ---------- input ---------- */
  const onKey = (e: KeyboardEvent) => {
    if (paused || ended || phase === "idle" || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const k = e.key;
    // A focused button (keyboard users tabbing) keeps its native Enter/Space activation.
    const onOwnButton = e.target instanceof HTMLButtonElement && root.contains(e.target);
    if (phase === "reveal") {
      // Swallow the key: the last "next" ends the run, and the launcher would treat the same Enter as "replay".
      if ((k === "Enter" || k === " ") && !onOwnButton) { e.preventDefault(); e.stopImmediatePropagation(); next(); }
      return;
    }
    if (/^[a-zA-Z]$/.test(k)) {
      // Letters belong to the game while a word is live (so P / M type letters instead of pausing / muting).
      e.preventDefault();
      e.stopImmediatePropagation();
      if (canAct()) typeLetter(k.toUpperCase());
      return;
    }
    if (onOwnButton && (k === "Enter" || k === " ")) return;
    let handled = true;
    if (!canAct()) handled = k === "Backspace" || k === " " || k === "Enter";
    else if (k === "Backspace") backspace();
    else if (k === "Delete") clearAll();
    else if (k === "Enter") submit();
    else if (k === " ") { shuffle(); renderControls(); }
    else if (k === "1" || k === "?" || k === "/") hint();
    else if (k === "0") endWord("skipped");
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener("keydown", onKey, true);
  // Mouse clicks must not leave focus on a button (Enter would re-click it instead of submitting).
  const noFocus = (e: PointerEvent) => { if ((e.target as HTMLElement).closest("button")) e.preventDefault(); };
  root.addEventListener("pointerdown", noFocus);
  hintBtn.b.addEventListener("click", () => hint());
  shuffleBtn.b.addEventListener("click", () => { if (canAct()) { shuffle(); renderControls(); } });
  clearBtn.b.addEventListener("click", () => { if (canAct()) clearAll(); });
  skipBtn.b.addEventListener("click", () => { if (canAct()) endWord("skipped"); });
  forgeBtn.b.addEventListener("click", () => submit());
  reveal.addEventListener("click", () => next());

  /* ---------- lifecycle ---------- */
  function reset() {
    words = pickRun(diff, Math.random, recent);
    for (const w of words) recent.add(w.word);
    if (recent.size > 120) { const keep = [...recent].slice(-60); recent.clear(); keep.forEach((w) => recent.add(w)); }
    idx = 0; score = 0; solved = 0; streak = 0; results.length = 0;
    ended = false; paused = false;
    root.classList.remove("is-paused");
    fx.innerHTML = "";
    ctx.reportScore(0);
    phase = "play";
    setupWord();
    last = 0;
  }

  return {
    start() {
      if (destroyed) return;
      reset();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    pause() { paused = true; root.classList.add("is-paused"); },
    resume() { paused = false; last = 0; root.classList.remove("is-paused"); },
    restart() {
      if (destroyed) return;
      reset();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("pointerdown", noFocus);
      root.remove();
      style.remove();
    },
  };
}

const WordForge: GameModule = { create };
export default WordForge;
