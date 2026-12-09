/**
 * Mind Quest – general-knowledge trivia. A run is 15 multiple-choice questions (mixed topics,
 * ordered easy -> hard). DOM-rendered for crisp text and real, accessible buttons.
 *
 * Scoring (see rules.ts): correct = base (tier 1/2/3: 100/150/200) + time bonus (0..100, proportional
 * to the time left, capped at the per-question limit), times the streak multiplier
 * (x1.0, x1.2 from 3 in a row, x1.5 from 5, x2 from 8). Wrong / timeout = 0 and resets the streak.
 * Won = at least 10 of 15 correct.
 *
 * Anti-cheat derivation (meta.json):
 *  - maxScore 7470: the best conceivable run is 15 tier-3 answers with a full time bonus and a perfect
 *    streak: 300 x (1 + 1 + 1.2 + 1.2 + 1.5 + 1.5 + 1.5 + 2 x 8) = 300 x 24.9 = 7470.
 *    (HARD runs hold at most 7 tier-3 questions, so real runs stay well below this.)
 *  - Pacing is enforced in code: every question has a 0.6 s intro during which answers are locked
 *    (and the clock does not run), and the explanation card cannot be dismissed for 1.2 s after
 *    answering. A run therefore takes >= 15 x 1.8 s = 27 s even with instant answers; a very fast human
 *    (~1 s per answer) needs >= 15 x 2.8 s = 42 s.
 *  - minSessionSec 25: below the 27 s structural floor, leaving room for clock/latency jitter.
 *  - maxScorePerSecond 300: the score is only submitted at the end of a full run, so the rate is at most
 *    7470 / 27 s = 277/s for an instant-answer bot and ~178/s for the fastest human run.
 */
import type { GameContext, GameInstance, GameModule, SoundEffect } from "../types";
import { QUESTIONS, TOPIC_COLOR, TOPIC_LABEL, type Question } from "./questions";
import { DIFFICULTY, EXTRA_TIME_SEC, RUN_LENGTH, WIN_CORRECT, multiplierFor, pickRun, scoreCorrect, shuffle, type Award } from "./rules";
import { CSS } from "./style";

const INTRO_LOCK = 0.6; // s: options animate in, answers locked, clock paused
const CARD_DELAY = 0.65; // s: feedback on the options before the explanation card slides in
const REVEAL_LOCK = 1.2; // s: minimum time before Continue works
const AUTO_CONTINUE = 6; // s the explanation card stays before moving on automatically
const KEYS = ["A", "B", "C", "D"];
const TIER_NAME = ["", "Easy", "Medium", "Hard"];

type Phase = "intro" | "answer" | "reveal" | "done";
type Outcome = "ok" | "bad" | "timeout";

interface RunQuestion { q: Question; opts: string[]; correct: number }

const ICON = {
  flame: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.6 2.2c.3 2.6-.7 4.4-2.2 6C8.8 9.9 7 11.6 7 14.6A5 5 0 0 0 12 20a5 5 0 0 0 5-5.1c0-1.6-.6-2.9-1.4-4-.2 1.3-.9 2.2-1.9 2.6.6-3.6-.2-8-1.1-11.3Z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.5 4.5L19 7.5"/></svg>`,
  cross: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M6.5 6.5l11 11m0-11-11 11"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 9v4.5l3 2M9.5 2.8h5"/></svg>`,
  half: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path fill="currentColor" d="M12 3.5a8.5 8.5 0 0 1 0 17Z"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5a7 7 0 0 0-4 12.7V17a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 16 17v-1.8a7 7 0 0 0-4-12.7ZM9.5 20.2h5a.8.8 0 0 1 0 1.6h-5a.8.8 0 0 1 0-1.6Z"/></svg>`,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function create(ctx: GameContext): GameInstance {
  const spec = DIFFICULTY[ctx.difficulty];
  const LIMIT = spec.time;

  /* ---------------- DOM ---------------- */
  const style = el("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = el("div", "pn-mindquest");
  root.tabIndex = -1;
  root.setAttribute("role", "application");
  root.setAttribute("aria-label", "Mind Quest trivia");
  const inner = el("div", "mq-inner");
  root.append(el("div", "mq-orb mq-orb-a"), el("div", "mq-orb mq-orb-b"), inner);

  // HUD
  const hud = el("header", "mq-hud");
  const progLabel = el("div", "mq-prog-label");
  const segs = el("div", "mq-segs");
  const segEls: HTMLElement[] = [];
  for (let i = 0; i < RUN_LENGTH; i++) { const s = el("i", "mq-seg"); segEls.push(s); segs.append(s); }
  const prog = el("div", "mq-prog");
  prog.append(progLabel, segs);
  const streakEl = el("div", "mq-stat mq-streak");
  const correctEl = el("div", "mq-stat mq-correct");
  const scoreEl = el("div", "mq-stat mq-score");
  const stats = el("div", "mq-stats");
  stats.append(streakEl, correctEl, scoreEl);
  hud.append(prog, stats);

  // Question card
  const main = el("main", "mq-main");
  const qcard = el("section", "mq-qcard");
  const chip = el("span", "mq-chip");
  const tierEl = el("span", "mq-tier");
  const meta = el("div", "mq-qmeta");
  meta.append(chip, tierEl);
  const qText = el("h2", "mq-q");
  qText.id = "mq-qtext";
  const qBody = el("div", "mq-qbody");
  qBody.append(meta, qText);
  const timer = el("div", "mq-timer");
  timer.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="mq-ring-bg" cx="24" cy="24" r="20"/><circle class="mq-ring" cx="24" cy="24" r="20"/></svg><b class="mq-secs"></b>`;
  timer.setAttribute("role", "timer");
  const ring = timer.querySelector(".mq-ring") as SVGCircleElement;
  const secsEl = timer.querySelector(".mq-secs") as HTMLElement;
  const timeBar = el("div", "mq-timebar", "<i></i>");
  const timeFill = timeBar.firstElementChild as HTMLElement;
  qcard.append(qBody, timer, timeBar);

  // Options + explanation overlay
  const optWrap = el("div", "mq-optwrap");
  const opts = el("div", "mq-opts");
  opts.setAttribute("role", "group");
  opts.setAttribute("aria-labelledby", "mq-qtext");
  const optEls: HTMLButtonElement[] = [];
  for (let i = 0; i < 4; i++) {
    const b = el("button", "mq-opt");
    b.type = "button";
    b.style.setProperty("--i", String(i));
    b.setAttribute("aria-keyshortcuts", `${i + 1} ${KEYS[i]}`);
    b.innerHTML = `<kbd>${KEYS[i]}</kbd><span class="mq-opt-text"></span><span class="mq-opt-mark"></span>`;
    b.addEventListener("click", () => answer(i));
    optEls.push(b);
    opts.append(b);
  }
  const card = el("div", "mq-explain");
  card.setAttribute("role", "status");
  card.setAttribute("aria-live", "polite");
  const toast = el("div", "mq-toast");
  optWrap.append(opts, toast);
  main.append(qcard, optWrap, card);

  // Footer: lifelines
  const foot = el("footer", "mq-foot");
  const fiftyBtn = el("button", "mq-life", `${ICON.half}<span>50 : 50</span><kbd>F</kbd>`);
  fiftyBtn.type = "button";
  fiftyBtn.setAttribute("aria-keyshortcuts", "F");
  fiftyBtn.setAttribute("aria-label", "Lifeline 50:50, removes two wrong answers (F)");
  fiftyBtn.addEventListener("click", () => applyFifty());
  const timeBtn = el("button", "mq-life", `${ICON.clock}<span>+${EXTRA_TIME_SEC}s</span><kbd>T</kbd>`);
  timeBtn.type = "button";
  timeBtn.setAttribute("aria-keyshortcuts", "T");
  timeBtn.setAttribute("aria-label", `Lifeline: add ${EXTRA_TIME_SEC} seconds (T)`);
  timeBtn.addEventListener("click", () => applyTime());
  const lifeLabel = el("span", "mq-life-label", "Lifelines");
  const hint = el("div", "mq-hint", `Answer with <kbd>1</kbd>–<kbd>4</kbd> or <kbd>A</kbd>–<kbd>D</kbd>`);
  foot.append(lifeLabel, fiftyBtn, timeBtn, hint);

  const fx = el("div", "mq-fx");
  inner.append(hud, main, foot);
  root.append(fx);
  ctx.container.appendChild(root);

  /* ---------------- state ---------------- */
  const recent = new Set<Question>();
  let run: RunQuestion[] = [];
  let idx = 0;
  let phase: Phase = "intro";
  let t = 0; // time in the current phase
  let timeLeft = LIMIT;
  let timeMax = LIMIT;
  let score = 0;
  let correctCount = 0;
  let streak = 0;
  let bestStreak = 0;
  let usedFifty = false;
  let usedTime = false;
  let removed = new Set<number>();
  let results: Outcome[] = [];
  let lastAward: Award | null = null;
  let lastOutcome: Outcome = "ok";
  let cardShown = false;
  let lastTickSec = -1;
  let continueBtn: HTMLButtonElement | null = null;
  let continueFill: HTMLElement | null = null;

  let running = false;
  let ended = false;
  let raf = 0;
  let last = 0;
  const lastSfx = new Map<string, number>();

  const sfx = (e: SoundEffect) => {
    const now = performance.now();
    if (now - (lastSfx.get(e) ?? -1e9) < 70) return;
    lastSfx.set(e, now);
    ctx.sound.play(e);
  };

  /* ---------------- rendering helpers ---------------- */
  const fmt = (n: number) => n.toLocaleString("en-US");

  function renderHud() {
    const n = Math.min(idx + 1, RUN_LENGTH);
    progLabel.innerHTML = `<span>Question</span> <b>${n}</b><em>/ ${RUN_LENGTH}</em>`;
    segEls.forEach((s, i) => {
      s.className = "mq-seg" + (results[i] === "ok" ? " is-ok" : results[i] ? " is-bad" : i === idx && phase !== "done" ? " is-cur" : "");
    });
    const mult = multiplierFor(streak + 1);
    streakEl.classList.toggle("is-hot", streak >= 3);
    streakEl.innerHTML = `${ICON.flame}<b>${streak}</b><span class="mq-mult" title="Multiplier for your next correct answer">×${mult.toFixed(1)}</span>`;
    streakEl.setAttribute("aria-label", `Streak ${streak}, next multiplier ${mult.toFixed(1)}`);
    correctEl.innerHTML = `${ICON.check}<b>${correctCount}</b>`;
    correctEl.setAttribute("aria-label", `${correctCount} correct`);
    scoreEl.innerHTML = `<span>Score</span><b>${fmt(score)}</b>`;
    fiftyBtn.classList.toggle("is-used", usedFifty);
    timeBtn.classList.toggle("is-used", usedTime);
    fiftyBtn.disabled = usedFifty || phase !== "answer";
    timeBtn.disabled = usedTime || phase !== "answer";
  }

  function renderTimer() {
    const frac = Math.max(0, Math.min(1, timeLeft / timeMax));
    const C = 2 * Math.PI * 20;
    ring.style.strokeDasharray = `${C}`;
    ring.style.strokeDashoffset = `${C * (1 - frac)}`;
    const secs = Math.max(0, Math.ceil(timeLeft - 1e-6));
    secsEl.textContent = String(secs);
    timeFill.style.transform = `scaleX(${frac})`;
    const urgent = phase === "answer" && timeLeft <= 3;
    const warn = timeLeft / LIMIT <= 0.5;
    timer.classList.toggle("is-urgent", urgent);
    timer.classList.toggle("is-warn", warn && !urgent);
    timeBar.classList.toggle("is-urgent", urgent);
    timeBar.classList.toggle("is-warn", warn && !urgent);
    timer.setAttribute("aria-label", `${secs} seconds left`);
  }

  function burst(from: HTMLElement, color: string, count = 18) {
    const r = from.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    const cx = r.left - rr.left + r.width / 2, cy = r.top - rr.top + r.height / 2;
    for (let i = 0; i < count; i++) {
      const p = el("i", "mq-particle");
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const d = 50 + Math.random() * 90;
      p.style.left = `${cx}px`;
      p.style.top = `${cy}px`;
      p.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      p.style.setProperty("--dy", `${Math.sin(a) * d}px`);
      p.style.setProperty("--c", color);
      p.style.setProperty("--s", `${4 + Math.random() * 5}px`);
      p.addEventListener("animationend", () => p.remove());
      fx.append(p);
    }
  }

  function popup(from: HTMLElement, text: string, cls: string) {
    const r = from.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    const p = el("div", `mq-pop ${cls}`, text);
    p.style.left = `${r.left - rr.left + r.width / 2}px`;
    p.style.top = `${r.top - rr.top + r.height / 2}px`;
    p.addEventListener("animationend", () => p.remove());
    fx.append(p);
  }

  function showToast(text: string) {
    toast.textContent = text;
    toast.classList.remove("is-on");
    void toast.offsetWidth; // restart the CSS animation
    toast.classList.add("is-on");
  }

  /* ---------------- flow ---------------- */
  function newRun() {
    run = pickRun(QUESTIONS, ctx.difficulty, recent).map((q) => {
      const options = shuffle([q.a, ...q.w]);
      return { q, opts: options, correct: options.indexOf(q.a) };
    });
    // Remember what was shown so a quick replay prefers fresh questions; forget once most of the bank is used.
    if (recent.size > QUESTIONS.length * 0.6) recent.clear();
    run.forEach((r) => recent.add(r.q));
    idx = 0; score = 0; correctCount = 0; streak = 0; bestStreak = 0;
    usedFifty = false; usedTime = false; results = [];
    fx.innerHTML = "";
    root.classList.remove("is-done");
    ctx.reportScore(0);
    startQuestion(0);
  }

  function startQuestion(i: number) {
    idx = i;
    phase = "intro";
    root.dataset.phase = phase;
    t = 0;
    timeLeft = LIMIT;
    timeMax = LIMIT;
    removed = new Set();
    cardShown = false;
    lastTickSec = -1;
    lastAward = null;
    const r = run[i];
    const color = TOPIC_COLOR[r.q.topic];
    root.style.setProperty("--topic", color);
    chip.textContent = TOPIC_LABEL[r.q.topic];
    tierEl.innerHTML = `<i class="${r.q.tier >= 1 ? "on" : ""}"></i><i class="${r.q.tier >= 2 ? "on" : ""}"></i><i class="${r.q.tier >= 3 ? "on" : ""}"></i>${TIER_NAME[r.q.tier]}`;
    tierEl.setAttribute("aria-label", `Difficulty: ${TIER_NAME[r.q.tier]}`);
    qText.textContent = r.q.q;
    qcard.classList.remove("is-ok", "is-bad", "mq-enter");
    void qcard.offsetWidth;
    qcard.classList.add("mq-enter");
    optEls.forEach((b, k) => {
      b.className = "mq-opt mq-enter";
      b.disabled = true;
      (b.querySelector(".mq-opt-text") as HTMLElement).textContent = r.opts[k];
      (b.querySelector(".mq-opt-mark") as HTMLElement).innerHTML = "";
      b.setAttribute("aria-label", `Option ${KEYS[k]}: ${r.opts[k]}`);
    });
    card.classList.remove("is-on", "is-ok", "is-bad", "is-timeout");
    root.classList.remove("is-card");
    card.innerHTML = "";
    continueBtn = null;
    continueFill = null;
    if (root.contains(document.activeElement) && document.activeElement !== root) root.focus({ preventScroll: true });
    renderHud();
    renderTimer();
    if (i > 0) sfx("whoosh");
  }

  function beginAnswering() {
    phase = "answer";
    root.dataset.phase = phase;
    t = 0;
    optEls.forEach((b, k) => { b.disabled = removed.has(k); b.classList.remove("mq-enter"); });
    renderHud();
  }

  function answer(choice: number) {
    if (!running || ended || phase !== "answer" || removed.has(choice)) return;
    resolve(choice);
  }

  function resolve(choice: number) {
    const r = run[idx];
    phase = "reveal";
    root.dataset.phase = phase;
    t = 0;
    const ok = choice === r.correct;
    lastOutcome = choice < 0 ? "timeout" : ok ? "ok" : "bad";
    results[idx] = ok ? "ok" : "bad";
    optEls.forEach((b, k) => {
      b.disabled = true;
      b.classList.remove("mq-enter");
      const mark = b.querySelector(".mq-opt-mark") as HTMLElement;
      if (k === r.correct) { b.classList.add(ok ? "is-ok" : "is-answer"); mark.innerHTML = ICON.check; }
      else if (k === choice) { b.classList.add("is-bad"); mark.innerHTML = ICON.cross; }
      else b.classList.add("is-dim");
    });
    qcard.classList.add(ok ? "is-ok" : "is-bad");
    if (ok) {
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
      correctCount += 1;
      lastAward = scoreCorrect(r.q.tier, timeLeft, LIMIT, streak);
      score += lastAward.points;
      ctx.reportScore(score);
      const btn = optEls[choice];
      burst(btn, "#22C98A");
      popup(btn, `+${lastAward.points}`, "is-ok");
      if (streak === 3 || streak === 5 || streak === 8) {
        sfx("combo");
        showToast(`${streak} in a row! Multiplier ×${multiplierFor(streak).toFixed(1)}`);
      } else sfx("score");
    } else {
      const lostStreak = streak;
      streak = 0;
      if (choice >= 0) { sfx("error"); popup(optEls[choice], "0", "is-bad"); }
      else { sfx("thud"); popup(timer, "Time!", "is-bad"); }
      if (lostStreak >= 3) showToast(`Streak of ${lostStreak} lost`);
    }
    renderHud();
    renderTimer();
  }

  function showCard() {
    cardShown = true;
    const r = run[idx];
    const title = lastOutcome === "ok" ? "Correct!" : lastOutcome === "timeout" ? "Time's up" : "Not quite";
    const icon = lastOutcome === "ok" ? ICON.check : lastOutcome === "timeout" ? ICON.clock : ICON.cross;
    const a = lastAward;
    const pts = a ? `+${fmt(a.points)}` : "+0";
    const breakdown = a
      ? `${a.base} base + ${a.bonus} speed${a.mult > 1 ? ` × ${a.mult.toFixed(1)} streak` : ""}`
      : lastOutcome === "timeout" ? "No answer in time. Streak reset." : "Streak reset.";
    const isLast = idx >= RUN_LENGTH - 1;
    card.className = `mq-explain is-${lastOutcome}`;
    card.innerHTML = `
      <div class="mq-ex-head">
        <span class="mq-ex-icon">${icon}</span>
        <div class="mq-ex-title"><b>${title}</b><small>${breakdown}</small></div>
        <span class="mq-ex-pts">${pts}</span>
      </div>
      ${lastOutcome === "ok" ? "" : `<p class="mq-ex-answer">Answer: <b></b></p>`}
      <div class="mq-ex-body"><span class="mq-ex-dyk">${ICON.bulb} Did you know?</span><p></p></div>
      <div class="mq-ex-foot">
        <span class="mq-ex-hint">Next in a few seconds</span>
        <button type="button" class="mq-continue" disabled><i class="mq-continue-fill"></i><span>${isLast ? "See results" : "Continue"}</span><kbd>Enter</kbd></button>
      </div>`;
    const ans = card.querySelector(".mq-ex-answer b");
    if (ans) ans.textContent = r.q.a;
    (card.querySelector(".mq-ex-body p") as HTMLElement).textContent = r.q.x;
    continueBtn = card.querySelector(".mq-continue");
    continueFill = card.querySelector(".mq-continue-fill");
    continueBtn?.addEventListener("click", () => next());
    placeCard();
    root.classList.add("is-card");
    void card.offsetWidth;
    card.classList.add("is-on");
  }

  /** Cover the options with the card; when they are too short to hold it (small screens), cover the question too. */
  function placeCard() {
    const top = optWrap.offsetTop;
    const room = main.clientHeight - top;
    card.style.top = `${room < 200 ? 0 : top}px`;
  }

  function next() {
    if (!running || ended || phase !== "reveal" || t < REVEAL_LOCK) return;
    sfx("click");
    if (idx + 1 < RUN_LENGTH) startQuestion(idx + 1);
    else finish();
  }

  function finish() {
    phase = "done";
    root.dataset.phase = phase;
    ended = true;
    const won = correctCount >= WIN_CORRECT;
    card.classList.remove("is-on");
    root.classList.add("is-done");
    card.className = `mq-explain mq-summary is-on ${won ? "is-ok" : "is-bad"}`;
    card.style.top = "0px";
    card.innerHTML = `
      <div class="mq-sum-score"><b>${correctCount}</b><span>/ ${RUN_LENGTH} correct</span></div>
      <p class="mq-sum-line">${won ? "Quest complete!" : `You needed ${WIN_CORRECT} correct to win. Try again!`}</p>
      <div class="mq-sum-stats"><span>Score <b>${fmt(score)}</b></span><span>Best streak <b>${bestStreak}</b></span></div>`;
    renderHud();
    sfx(won ? "win" : "lose");
    ctx.gameOver({ score, won });
  }

  function applyFifty() {
    if (!running || ended || phase !== "answer") return;
    if (usedFifty) { sfx("error"); return; }
    usedFifty = true;
    const r = run[idx];
    const wrong = shuffle([0, 1, 2, 3].filter((k) => k !== r.correct)).slice(0, 2);
    wrong.forEach((k) => { removed.add(k); optEls[k].classList.add("is-gone"); optEls[k].disabled = true; });
    if (wrong.some((k) => optEls[k] === document.activeElement)) root.focus({ preventScroll: true });
    sfx("powerup");
    popup(fiftyBtn, "50 : 50", "is-life");
    renderHud();
  }

  function applyTime() {
    if (!running || ended || phase !== "answer") return;
    if (usedTime) { sfx("error"); return; }
    usedTime = true;
    timeLeft += EXTRA_TIME_SEC;
    timeMax = Math.max(timeMax, timeLeft);
    sfx("powerup");
    popup(timer, `+${EXTRA_TIME_SEC}s`, "is-life");
    renderHud();
    renderTimer();
  }

  /* ---------------- loop ---------------- */
  function update(dt: number) {
    t += dt;
    if (phase === "intro") {
      if (t >= INTRO_LOCK) beginAnswering();
    } else if (phase === "answer") {
      timeLeft -= dt;
      const s = Math.ceil(timeLeft);
      if (timeLeft > 0 && s <= 3 && s !== lastTickSec) { lastTickSec = s; sfx("tick"); }
      if (timeLeft <= 0) { timeLeft = 0; resolve(-1); }
      renderTimer();
    } else if (phase === "reveal") {
      if (!cardShown && t >= CARD_DELAY) showCard();
      if (continueBtn) {
        if (continueBtn.disabled && t >= REVEAL_LOCK) {
          continueBtn.disabled = false;
          if (root.contains(document.activeElement) || document.activeElement === document.body) continueBtn.focus({ preventScroll: true });
        }
        const f = Math.min(1, (t - CARD_DELAY) / AUTO_CONTINUE);
        if (continueFill) continueFill.style.transform = `scaleX(${f})`;
      }
      if (t >= CARD_DELAY + AUTO_CONTINUE) next();
    }
  }

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (running && !ended) update(dt);
  };

  /* ---------------- input ---------------- */
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT" || tgt.isContentEditable)) return;
    if (!running || ended) return;
    const k = e.key;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    let n = -1;
    if (k >= "1" && k <= "4" && k.length === 1) n = Number(k) - 1;
    else if (lower >= "a" && lower <= "d" && lower.length === 1) n = lower.charCodeAt(0) - 97;
    if (n >= 0) {
      e.preventDefault();
      if (phase === "answer") answer(n);
      return;
    }
    if (lower === "f") { e.preventDefault(); applyFifty(); return; }
    if (lower === "t") { e.preventDefault(); applyTime(); return; }
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      if (e.repeat) return;
      if (phase === "reveal") { next(); return; }
      const active = document.activeElement;
      if (phase === "answer" && active instanceof HTMLButtonElement && root.contains(active) && !active.disabled) active.click();
    }
  };
  window.addEventListener("keydown", onKey);
  const ro = new ResizeObserver(() => { if (cardShown && phase === "reveal") placeCard(); });
  ro.observe(root);

  root.style.setProperty("--topic", "#805CFF");
  newRun();
  last = performance.now();
  raf = requestAnimationFrame(frame);

  return {
    start() {
      running = true;
      last = performance.now();
      root.classList.remove("is-paused");
      root.focus({ preventScroll: true });
    },
    pause() {
      running = false;
      root.classList.add("is-paused");
    },
    resume() {
      if (ended) return;
      running = true;
      last = performance.now();
      root.classList.remove("is-paused");
    },
    restart() {
      ended = false;
      newRun();
      running = true;
      last = performance.now();
      root.classList.remove("is-paused");
      root.focus({ preventScroll: true });
    },
    destroy() {
      running = false;
      ended = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      ro.disconnect();
      root.remove();
      style.remove();
    },
  };
}

const game: GameModule = { create };
export default game;
