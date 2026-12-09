import type { GameContext, GameInstance, GameModule, SoundEffect } from "../types";
import {
  COMBO_CAP, COMBO_STEP, RUN_SECONDS, TARGETS, WRONG_PENALTY_SEC,
  nextProblem, pointsFor, type Problem,
} from "./problems";

/**
 * Math Sprint – 60-second mental-arithmetic sprint (DOM-rendered).
 *
 * Rules: answer as many generated problems as possible before the clock runs out.
 * The game clock only runs while playing (frozen while paused). A correct answer is
 * accepted the instant the typed value equals the answer; Enter / ✓ submits early so
 * wrong answers are possible. Wrong answer: −1 s, combo reset, the correct answer is
 * shown and a new problem appears. Score never decreases.
 *
 * Scoring: correct = 10 × tier (tier 1–3, ramps up during the run) + combo bonus
 * (+2 per consecutive correct answer before this one, capped at +20).
 * Win: reach TARGETS[difficulty] (EASY 700, NORMAL 550, HARD 350). Tuned with the
 * scratchpad simulation (mathsprint/test-problems.ts): a strong player using
 * tier-aware solve times (EASY 1.2–1.9 s, NORMAL 1.6–2.9 s, HARD 2.4–4.6 s, 90 % accuracy)
 * wins ~96 % / ~80 % / ~73 %; a player at twice those times essentially never does; a flat
 * 1.5 s-per-answer player always wins.
 *
 * Anti-cheat derivation (meta.json):
 *  - Max points per answer = 10 × 3 (tier 3) + 20 (combo cap) = 50.
 *  - Fastest humanly plausible answer ≈ 0.6 s (read + type + auto-accept), so at most
 *    60 / 0.6 = 100 correct answers in a run (the clock can only shrink, never grow).
 *  - maxScore = 100 × 50 = 5000 (hard cap).
 *  - maxScorePerSecond = 50 / 0.6 ≈ 83.3 → 84. Server time always includes the
 *    60 s game clock (+ countdown), so a capped run still passes 84 × 60 + 50 grace.
 *  - minSessionSec = 10: spamming wrong answers can end the clock early (−1 s each),
 *    which is legitimate but pointless; anything shorter than 10 s is not a real run.
 */

const ROOT = "pn-mathsprint";
const MAX_DIGITS = 4;
const END_DELAY = 1.3; // seconds of in-game "Time!" banner before gameOver
const RECENT = 8;
const REVEAL_SEC = 0.4; // correct answer stays on screen this long after a miss

const CSS = `
.${ROOT}{position:absolute;inset:0;container-type:size;overflow:hidden;color:#F7F8FC;font-family:var(--font-sans),system-ui,sans-serif;
  background:radial-gradient(80% 70% at 20% 10%,rgba(128,92,255,.16),transparent 60%),radial-gradient(70% 60% at 90% 100%,rgba(0,212,255,.12),transparent 60%),linear-gradient(180deg,#0b0e1b,#090B14);
  user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.${ROOT} *{box-sizing:border-box}
.${ROOT}.is-paused *,.${ROOT}.is-paused{animation-play-state:paused!important}
.${ROOT} .ms-sym{position:absolute;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;color:rgba(128,92,255,.07);pointer-events:none;animation:ms-drift 14s ease-in-out infinite alternate}
@keyframes ms-drift{from{transform:translateY(0) rotate(-8deg)}to{transform:translateY(-6cqh) rotate(8deg)}}
.${ROOT} .ms-wrap{position:absolute;inset:0;display:grid;grid-template-rows:auto minmax(0,1fr);gap:clamp(6px,1.8cqmin,18px);padding:clamp(8px,2.2cqmin,24px)}
/* HUD */
.${ROOT} .ms-hud{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:clamp(8px,2cqw,22px)}
.${ROOT} .ms-time{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-variant-numeric:tabular-nums;font-size:clamp(20px,min(6.5cqh,4.2cqw),46px);line-height:1;min-width:3.2ch;text-align:right;position:relative;transition:color .2s}
.${ROOT} .ms-time small{font-size:.45em;color:#969EB3;margin-left:2px;font-weight:600}
.${ROOT} .ms-barcol{display:flex;flex-direction:column;gap:clamp(4px,.9cqh,8px);min-width:0}
.${ROOT} .ms-bar{position:relative;height:clamp(8px,1.6cqh,14px);border-radius:99px;background:#171D2E;border:1px solid #252D44;overflow:hidden}
.${ROOT} .ms-bar i{position:absolute;inset:0;transform-origin:left;border-radius:99px;background:linear-gradient(90deg,#805CFF,#00D4FF);box-shadow:0 0 14px rgba(0,212,255,.55);transition:background .3s}
.${ROOT} .ms-goal{display:flex;align-items:center;gap:8px;font-size:clamp(10px,1.9cqh,13px);color:#969EB3;white-space:nowrap}
.${ROOT} .ms-goal .ms-gbar{position:relative;flex:1;height:5px;border-radius:9px;background:#171D2E;overflow:hidden;min-width:30px}
.${ROOT} .ms-goal .ms-gbar i{position:absolute;inset:0;transform-origin:left;background:linear-gradient(90deg,#FFB547,#22C98A);border-radius:9px;transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.${ROOT} .ms-goal b{color:#F7F8FC;font-variant-numeric:tabular-nums}
.${ROOT}.goal-hit .ms-goal{color:#22C98A}
.${ROOT} .ms-stats{display:flex;gap:clamp(4px,1cqw,10px)}
.${ROOT} .ms-stat{background:rgba(23,29,46,.85);border:1px solid #252D44;border-radius:12px;padding:clamp(3px,.8cqh,8px) clamp(7px,1.4cqw,14px);text-align:center;min-width:clamp(44px,8cqw,84px)}
.${ROOT} .ms-stat span{display:block;font-size:clamp(8px,1.6cqh,11px);letter-spacing:.08em;text-transform:uppercase;color:#969EB3;font-weight:600}
.${ROOT} .ms-stat b{display:block;font-family:var(--font-display),system-ui,sans-serif;font-variant-numeric:tabular-nums;font-size:clamp(13px,min(3.4cqh,2.4cqw),24px);line-height:1.15}
.${ROOT} .ms-stat.score b{color:#00D4FF}
.${ROOT} .ms-stat b.pop{animation:ms-pop .28s cubic-bezier(.3,1.6,.5,1)}
.${ROOT}.low .ms-bar i{background:linear-gradient(90deg,#FF4D6D,#FFB547);box-shadow:0 0 16px rgba(255,77,109,.7);animation:ms-pulse .5s ease-in-out infinite alternate}
.${ROOT}.low .ms-time{color:#FF4D6D;animation:ms-beat 1s ease-in-out infinite}
@keyframes ms-pulse{to{opacity:.65}}
@keyframes ms-beat{0%,100%{transform:scale(1)}12%{transform:scale(1.12)}}
/* Body */
.${ROOT} .ms-body{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:clamp(8px,2cqmin,22px);min-height:0}
.${ROOT} .ms-card{position:relative;min-height:0;border-radius:clamp(14px,3cqmin,26px);border:1px solid #252D44;
  background:radial-gradient(90% 80% at 50% 0%,rgba(128,92,255,.18),transparent 70%),linear-gradient(180deg,#171D2E,#121727);
  box-shadow:0 20px 60px -30px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.05);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:clamp(8px,2cqmin,24px);overflow:hidden;transition:border-color .25s,box-shadow .25s}
.${ROOT} .ms-card.fire{border-color:rgba(255,140,60,.55);box-shadow:0 0 0 1px rgba(255,140,60,.25),0 0 40px -6px rgba(255,120,40,.45),inset 0 1px 0 rgba(255,255,255,.05)}
.${ROOT} .ms-card.ok{animation:ms-ok .45s ease-out}
.${ROOT} .ms-card.bad{animation:ms-bad .42s ease-out}
@keyframes ms-ok{0%{box-shadow:0 0 0 2px #22C98A,0 0 50px rgba(34,201,138,.55)}100%{}}
@keyframes ms-bad{0%,100%{transform:translateX(0)}15%{transform:translateX(-10px)}30%{transform:translateX(9px)}45%{transform:translateX(-6px)}60%{transform:translateX(4px)}0%{box-shadow:0 0 0 2px #FF4D6D,0 0 50px rgba(255,77,109,.5)}}
.${ROOT} .ms-top{position:absolute;top:clamp(8px,1.8cqmin,18px);left:clamp(10px,2cqmin,20px);right:clamp(10px,2cqmin,20px);display:flex;justify-content:space-between;align-items:center;gap:8px}
.${ROOT} .ms-tier{display:flex;align-items:center;gap:6px;font-size:clamp(9px,1.8cqh,12px);letter-spacing:.1em;text-transform:uppercase;color:#969EB3;font-weight:700}
.${ROOT} .ms-tier i{width:clamp(6px,1.2cqh,9px);height:clamp(6px,1.2cqh,9px);border-radius:50%;background:#252D44;transition:background .2s,box-shadow .2s}
.${ROOT} .ms-tier i.on{background:#805CFF;box-shadow:0 0 8px #805CFF}
.${ROOT} .ms-tier.t3 i.on{background:#FFB547;box-shadow:0 0 8px #FFB547}
.${ROOT} .ms-combo{display:flex;align-items:center;gap:4px;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(12px,2.6cqh,20px);color:#969EB3;opacity:.55;transition:opacity .2s,color .2s}
.${ROOT} .ms-combo.hot{opacity:1;color:#FFB547}
.${ROOT} .ms-combo small{font-family:var(--font-sans),system-ui,sans-serif;font-weight:600;font-size:.62em;color:#969EB3;margin-left:2px}
.${ROOT} .ms-flame{width:clamp(14px,3cqh,24px);height:clamp(14px,3cqh,24px);display:none;filter:drop-shadow(0 0 6px rgba(255,120,40,.8));animation:ms-flick .35s ease-in-out infinite alternate;transform-origin:50% 90%}
.${ROOT} .ms-flame:nth-child(2){animation-delay:-.12s}.${ROOT} .ms-flame:nth-child(3){animation-delay:-.24s}
.${ROOT} .ms-flame.on{display:block}
@keyframes ms-flick{from{transform:scale(1,1) rotate(-3deg)}to{transform:scale(1.08,1.16) rotate(3deg)}}
.${ROOT} .ms-q{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(26px,min(12cqh,6.4cqw),104px);line-height:1.05;letter-spacing:-.01em;text-align:center;white-space:nowrap;
  background:linear-gradient(180deg,#fff,#c9d2ff);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 18px rgba(128,92,255,.45))}
.${ROOT} .ms-q .ms-sup{font-size:.5em;vertical-align:.95em;margin-left:.06em;line-height:0;color:#00D4FF;-webkit-text-fill-color:#00D4FF;text-shadow:0 0 14px rgba(0,212,255,.6)}
.${ROOT} .ms-q.in{animation:ms-in .32s cubic-bezier(.2,1.4,.4,1)}
@keyframes ms-in{from{opacity:0;transform:translateY(14px) scale(.86)}to{opacity:1;transform:none}}
.${ROOT} .ms-ans{display:flex;align-items:center;gap:.35em;margin-top:clamp(6px,2cqh,18px);font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(22px,min(9.5cqh,5.2cqw),80px);line-height:1}
.${ROOT} .ms-ans .eq{color:#969EB3}
.${ROOT} .ms-slot{position:relative;min-width:2.6ch;padding:.08em .3em .12em;border-radius:.22em;background:rgba(9,11,20,.6);border:2px solid #252D44;text-align:center;font-variant-numeric:tabular-nums;color:#00D4FF;transition:border-color .15s,box-shadow .15s}
.${ROOT} .ms-slot.typing{border-color:#00D4FF;box-shadow:0 0 22px -4px rgba(0,212,255,.7)}
.${ROOT} .ms-slot.good{border-color:#22C98A;color:#22C98A;box-shadow:0 0 24px -2px rgba(34,201,138,.8)}
.${ROOT} .ms-slot.wrong{border-color:#FF4D6D;color:#FF4D6D;text-decoration:line-through}
.${ROOT} .ms-slot.good .caret,.${ROOT} .ms-slot.wrong .caret{display:none}
.${ROOT} .ms-slot .caret{display:inline-block;width:.08em;height:.85em;margin-left:.04em;vertical-align:-.08em;background:#00D4FF;animation:ms-blink 1s steps(1) infinite}
@keyframes ms-blink{50%{opacity:0}}
.${ROOT} .ms-msg{min-height:1.4em;margin-top:clamp(6px,1.8cqh,16px);font-size:clamp(11px,2.4cqh,17px);color:#969EB3;text-align:center;font-weight:600}
.${ROOT} .ms-msg.ok{color:#22C98A}.${ROOT} .ms-msg.bad{color:#FF8BA0}.${ROOT} .ms-msg.gold{color:#FFB547}
.${ROOT} .ms-float{position:absolute;pointer-events:none;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;white-space:nowrap;animation:ms-float .9s cubic-bezier(.2,.8,.3,1) forwards;z-index:3}
.${ROOT} .ms-float.plus{color:#22C98A;text-shadow:0 0 14px rgba(34,201,138,.8);font-size:clamp(18px,5cqh,40px)}
.${ROOT} .ms-float.minus{color:#FF4D6D;text-shadow:0 0 14px rgba(255,77,109,.85);font-size:clamp(14px,3.6cqh,28px)}
@keyframes ms-float{0%{opacity:0;transform:translate(-50%,0) scale(.6)}15%{opacity:1;transform:translate(-50%,-8px) scale(1.15)}100%{opacity:0;transform:translate(-50%,-56px) scale(1)}}
.${ROOT} .ms-spark{position:absolute;width:7px;height:7px;border-radius:50%;pointer-events:none;background:var(--c);box-shadow:0 0 10px var(--c);animation:ms-spark .6s ease-out forwards;z-index:2}
@keyframes ms-spark{from{opacity:1;transform:translate(-50%,-50%) scale(1)}to{opacity:0;transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(.3)}}
.${ROOT} .ms-flash{position:absolute;inset:0;pointer-events:none;background:radial-gradient(60% 60% at 50% 50%,transparent 40%,rgba(255,77,109,.35));opacity:0;z-index:4}
.${ROOT} .ms-flash.on{animation:ms-flash .45s ease-out}
@keyframes ms-flash{0%{opacity:1}100%{opacity:0}}
.${ROOT} .ms-trail{position:absolute;left:0;right:0;bottom:clamp(8px,2cqmin,18px);display:flex;justify-content:center;gap:clamp(4px,1cqw,8px);padding:0 10px;overflow:hidden;flex-wrap:nowrap}
.${ROOT} .ms-chip{flex:none;display:flex;align-items:center;gap:5px;padding:3px 9px;border-radius:99px;background:rgba(9,11,20,.55);border:1px solid #252D44;font-size:clamp(9px,1.9cqh,13px);font-weight:600;color:#c9cfe0;font-variant-numeric:tabular-nums;white-space:nowrap;animation:ms-chip .3s ease-out}
.${ROOT} .ms-chip:nth-last-child(n+4){opacity:.55}
.${ROOT} .ms-chip i{width:6px;height:6px;border-radius:50%;background:#22C98A;box-shadow:0 0 6px #22C98A}
.${ROOT} .ms-chip.bad{border-color:rgba(255,77,109,.4)}.${ROOT} .ms-chip.bad i{background:#FF4D6D;box-shadow:0 0 6px #FF4D6D}
@keyframes ms-chip{from{opacity:0;transform:translateY(6px)}}
@container (max-height: 380px){ .${ROOT} .ms-trail{display:none} }
@container (max-width: 640px){ .${ROOT} .ms-chip:nth-last-child(n+4){display:none} }
/* Keypad */
.${ROOT} .ms-pad{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(4,1fr);gap:clamp(5px,1.3cqmin,12px);min-height:0;max-width:72cqh;width:100%;justify-self:center}
.${ROOT} .ms-key{appearance:none;border:1px solid #252D44;border-radius:clamp(10px,2cqmin,18px);background:linear-gradient(180deg,#1c2337,#151b2b);color:#F7F8FC;
  font-family:var(--font-display),system-ui,sans-serif;font-weight:700;font-size:clamp(18px,min(6cqh,4cqw),40px);cursor:pointer;min-height:0;min-width:0;
  box-shadow:0 4px 0 #0c1020,inset 0 1px 0 rgba(255,255,255,.06);transition:transform .06s,background .15s,box-shadow .06s,border-color .15s;display:grid;place-items:center;touch-action:manipulation}
.${ROOT} .ms-key:hover{border-color:#3a4566;background:linear-gradient(180deg,#222a42,#181f31)}
.${ROOT} .ms-key:focus-visible{outline:2px solid #00D4FF;outline-offset:2px}
.${ROOT} .ms-key.down{transform:translateY(3px);box-shadow:0 1px 0 #0c1020;background:linear-gradient(180deg,#2b2360,#211b48);border-color:#805CFF}
.${ROOT} .ms-key.go{background:linear-gradient(180deg,#26d99a,#17a874);border-color:#2fe3a3;color:#062016;box-shadow:0 4px 0 #0d5e41,0 0 22px -6px rgba(34,201,138,.8)}
.${ROOT} .ms-key.go.down{box-shadow:0 1px 0 #0d5e41}
.${ROOT} .ms-key.back{color:#969EB3;font-size:clamp(15px,min(4.6cqh,3.2cqw),30px)}
.${ROOT} .ms-key svg{width:1em;height:1em}
/* Banner */
.${ROOT} .ms-banner{position:absolute;inset:0;display:grid;place-items:center;z-index:6;pointer-events:none;opacity:0;transition:opacity .25s}
.${ROOT} .ms-banner.on{opacity:1;background:rgba(9,11,20,.55);backdrop-filter:blur(2px)}
.${ROOT} .ms-banner div{text-align:center;animation:ms-in .4s cubic-bezier(.2,1.4,.4,1)}
.${ROOT} .ms-banner h3{margin:0;font-family:var(--font-display),system-ui,sans-serif;font-weight:900;font-size:clamp(36px,14cqh,110px);letter-spacing:.02em;background:linear-gradient(180deg,#fff,#FFB547);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 22px rgba(255,181,71,.5))}
.${ROOT} .ms-banner p{margin:.3em 0 0;font-size:clamp(13px,3cqh,22px);color:#c9cfe0;font-weight:600}
.${ROOT} .ms-body{transition:opacity .35s,filter .35s}
.${ROOT}.ended .ms-body{opacity:.18;filter:blur(3px)}
.${ROOT} .ms-ready{color:#969EB3;font-size:clamp(14px,3.4cqh,24px);font-weight:600}
/* Portrait / tall: stack the keypad under the problem */
@container (max-aspect-ratio: 1/1){
  .${ROOT} .ms-body{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) minmax(0,1.15fr)}
  .${ROOT} .ms-pad{max-width:none}
  .${ROOT} .ms-hud{grid-template-columns:auto minmax(0,1fr);grid-template-areas:"time bar" "stats stats"}
  .${ROOT} .ms-time{grid-area:time}.${ROOT} .ms-barcol{grid-area:bar}
  .${ROOT} .ms-stats{grid-area:stats;justify-content:stretch}.${ROOT} .ms-stat{flex:1}
  .${ROOT} .ms-q{font-size:clamp(26px,min(10cqh,14cqw),96px)}
  .${ROOT} .ms-ans{font-size:clamp(22px,min(6.4cqh,9cqw),68px)}
  .${ROOT} .ms-key{font-size:clamp(20px,min(4.5cqh,8cqw),40px)}
}
@container (max-height: 300px){ .${ROOT} .ms-goal{display:none} }
@media (prefers-reduced-motion: reduce){ .${ROOT} *{animation-duration:.01ms!important;animation-iteration-count:1!important} }
`;

const FLAME_SVG = `<svg class="ms-flame" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="msfl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF4D2E"/><stop offset=".55" stop-color="#FF9A3C"/><stop offset="1" stop-color="#FFE27A"/></linearGradient></defs><path fill="url(#msfl)" d="M12 2c1 3.2-.6 5-2.2 6.8C8.3 10.4 7 12 7 14.6A5 5 0 0 0 12 20a5 5 0 0 0 5-5.2c0-2.3-1.2-3.7-2.1-4.8-.3 1.5-1 2.4-2 2.8.6-3.6-.1-7.3-.9-10.8z"/><path fill="#FFF3C4" opacity=".85" d="M12.2 12.5c.9 1.2 1.8 2.2 1.8 3.5a2 2 0 0 1-4 .1c0-1.2.9-2.1 2.2-3.6z"/></svg>`;
const BACK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="m15 9-5 6M10 9l5 6"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>`;

type Phase = "ready" | "play" | "ending" | "done";

function create(ctx: GameContext): GameInstance {
  const target = TARGETS[ctx.difficulty];

  /* ---------- DOM ---------- */
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.className = ROOT;
  const syms = ["+", "−", "×", "÷", "=", "%"]
    .map((s, i) => `<span class="ms-sym" style="left:${8 + i * 16}%;top:${i % 2 ? 62 : 14}%;font-size:${18 + (i % 3) * 7}cqh;animation-delay:-${i * 2.3}s">${s}</span>`).join("");
  root.innerHTML = `${syms}
  <div class="ms-wrap">
    <div class="ms-hud">
      <div class="ms-time" aria-label="Time left"><span data-r="time">60.0</span><small>s</small></div>
      <div class="ms-barcol">
        <div class="ms-bar" role="progressbar" aria-label="Time remaining"><i data-r="bar"></i></div>
        <div class="ms-goal"><span data-r="goaltxt">Goal</span><div class="ms-gbar"><i data-r="gbar"></i></div><b>${target}</b></div>
      </div>
      <div class="ms-stats">
        <div class="ms-stat score"><span>Score</span><b data-r="score">0</b></div>
        <div class="ms-stat"><span>Solved</span><b data-r="solved">0</b></div>
        <div class="ms-stat"><span>Accuracy</span><b data-r="acc">—</b></div>
      </div>
    </div>
    <div class="ms-body">
      <div class="ms-card" data-r="card">
        <div class="ms-top">
          <div class="ms-tier" data-r="tier"><span>Level</span><i></i><i></i><i></i></div>
          <div class="ms-combo" data-r="combo">${FLAME_SVG}${FLAME_SVG}${FLAME_SVG}<span data-r="combotxt">×0</span><small data-r="bonus"></small></div>
        </div>
        <div class="ms-q" data-r="q"><span class="ms-ready">Get ready…</span></div>
        <div class="ms-ans"><span class="eq">=</span><span class="ms-slot" data-r="slot"><span data-r="typed"></span><span class="caret"></span></span></div>
        <div class="ms-msg" data-r="msg" aria-live="polite">Type the answer – it locks in the moment it’s right</div>
        <div class="ms-trail" data-r="trail" aria-hidden="true"></div>
        <div class="ms-flash" data-r="flash"></div>
      </div>
      <div class="ms-pad" data-r="pad" role="group" aria-label="Number pad">
        ${[7, 8, 9, 4, 5, 6, 1, 2, 3].map((n) => `<button type="button" class="ms-key" data-k="${n}" aria-label="${n}">${n}</button>`).join("")}
        <button type="button" class="ms-key back" data-k="back" aria-label="Delete digit">${BACK_SVG}</button>
        <button type="button" class="ms-key" data-k="0" aria-label="0">0</button>
        <button type="button" class="ms-key go" data-k="enter" aria-label="Submit answer">${CHECK_SVG}</button>
      </div>
    </div>
  </div>
  <div class="ms-banner" data-r="banner"><div><h3>TIME!</h3><p data-r="bannertxt"></p></div></div>`;
  ctx.container.appendChild(root);

  const $ = <T extends HTMLElement = HTMLElement>(r: string) => root.querySelector(`[data-r="${r}"]`) as T;
  const el = {
    time: $("time"), bar: $("bar"), gbar: $("gbar"), goaltxt: $("goaltxt"), score: $("score"), solved: $("solved"), acc: $("acc"),
    card: $("card"), tier: $("tier"), combo: $("combo"), combotxt: $("combotxt"), bonus: $("bonus"), q: $("q"), slot: $("slot"),
    typed: $("typed"), msg: $("msg"), trail: $("trail"), flash: $("flash"), pad: $("pad"), banner: $("banner"), bannertxt: $("bannertxt"),
  };
  const flames = Array.from(root.querySelectorAll<SVGElement>(".ms-flame"));
  const tierDots = Array.from(el.tier.querySelectorAll("i"));

  /* ---------- state ---------- */
  let phase: Phase = "ready";
  let paused = false;
  let timeLeft = RUN_SECONDS;
  let endTimer = 0;
  let score = 0, streak = 0, bestStreak = 0, solved = 0, attempts = 0, index = 0;
  let typed = "";
  let problem: Problem | null = null;
  let recent: string[] = [];
  let lastTickSec = Math.ceil(RUN_SECONDS);
  let goalHit = false;
  let raf = 0;
  let last = 0;
  let reveal = 0; // game seconds left showing the correct answer after a miss (input locked)
  const lastSfx = new Map<string, number>();
  const timers = new Set<number>();

  const sfx = (name: SoundEffect, gapMs = 50) => {
    const now = performance.now();
    if (now - (lastSfx.get(name) ?? -1e9) < gapMs) return;
    lastSfx.set(name, now);
    ctx.sound.play(name);
  };
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
  };
  const retrigger = (node: Element, cls: string) => {
    node.classList.remove(cls);
    void (node as HTMLElement).offsetWidth;
    node.classList.add(cls);
  };

  /* ---------- rendering helpers ---------- */
  const renderTyped = () => {
    el.typed.textContent = typed;
    el.slot.classList.toggle("typing", typed.length > 0);
  };
  const renderStats = (popScore = false) => {
    el.score.textContent = String(score);
    if (popScore) retrigger(el.score, "pop");
    el.solved.textContent = String(solved);
    el.acc.textContent = attempts ? `${Math.round((solved / attempts) * 100)}%` : "—";
    el.gbar.style.transform = `scaleX(${Math.min(1, score / target)})`;
    const comboHot = streak >= 3;
    el.combo.classList.toggle("hot", comboHot);
    el.combotxt.textContent = `×${streak}`;
    const bonus = Math.min(COMBO_CAP, COMBO_STEP * streak); // bonus the NEXT correct answer earns
    el.bonus.textContent = streak > 0 ? `+${bonus}${bonus >= COMBO_CAP ? " max" : ""}` : "";
    const nFlames = streak >= 11 ? 3 : streak >= 6 ? 2 : streak >= 3 ? 1 : 0;
    flames.forEach((f, i) => f.classList.toggle("on", i < nFlames));
    el.card.classList.toggle("fire", streak >= 6);
  };
  const renderTime = () => {
    const t = Math.max(0, timeLeft);
    el.time.textContent = t.toFixed(1);
    el.bar.style.transform = `scaleX(${t / RUN_SECONDS})`;
    root.classList.toggle("low", phase === "play" && t <= 10);
  };
  /** Shrink the problem text if a long expression would overflow the card. */
  const fitProblem = () => {
    el.q.style.fontSize = "";
    const avail = el.card.clientWidth * 0.9;
    const w = el.q.scrollWidth;
    if (w > avail && w > 0) el.q.style.fontSize = `${parseFloat(getComputedStyle(el.q).fontSize) * (avail / w)}px`;
  };
  const resizeObs = new ResizeObserver(() => fitProblem());
  resizeObs.observe(el.card);
  const renderProblem = () => {
    if (!problem) return;
    // Squares: render the exponent as a real superscript (the ² glyph looks like a plain 2 in display fonts).
    const sq = /^(\d+)\u00B2$/.exec(problem.text);
    if (sq) {
      el.q.textContent = sq[1];
      const sup = document.createElement("sup");
      sup.className = "ms-sup";
      sup.textContent = "2";
      el.q.appendChild(sup);
      el.q.setAttribute("aria-label", `${sq[1]} squared`);
    } else {
      el.q.textContent = problem.text;
      el.q.removeAttribute("aria-label");
    }
    fitProblem();
    retrigger(el.q, "in");
    el.tier.classList.toggle("t3", problem.tier === 3);
    tierDots.forEach((d, i) => d.classList.toggle("on", i < problem!.tier));
  };

  const floatText = (host: HTMLElement, text: string, cls: string, x: number, y: number) => {
    const f = document.createElement("span");
    f.className = `ms-float ${cls}`;
    f.textContent = text;
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.addEventListener("animationend", () => f.remove());
    host.appendChild(f);
  };
  const sparks = (x: number, y: number, n: number) => {
    const colors = ["#22C98A", "#00D4FF", "#805CFF", "#FFB547"];
    for (let i = 0; i < n; i++) {
      const s = document.createElement("span");
      s.className = "ms-spark";
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const d = 40 + Math.random() * 50;
      s.style.left = `${x}px`;
      s.style.top = `${y}px`;
      s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
      s.style.setProperty("--c", colors[i % colors.length]);
      s.addEventListener("animationend", () => s.remove());
      el.card.appendChild(s);
    }
  };
  const slotCenter = () => {
    const c = el.card.getBoundingClientRect();
    const s = el.slot.getBoundingClientRect();
    return { x: s.left - c.left + s.width / 2, y: s.top - c.top + s.height / 2, top: s.top - c.top };
  };

  const addTrail = (p: Problem, ok: boolean) => {
    const c = document.createElement("span");
    c.className = `ms-chip${ok ? "" : " bad"}`;
    c.innerHTML = "<i></i>";
    c.append(`${p.text} = ${p.answer}`);
    el.trail.appendChild(c);
    while (el.trail.children.length > 5) el.trail.firstElementChild?.remove();
  };

  /* ---------- game logic ---------- */
  const newProblem = () => {
    problem = nextProblem(ctx.difficulty, index++, recent);
    recent.push(problem.text);
    if (recent.length > RECENT) recent.shift();
    typed = "";
    el.slot.classList.remove("good", "wrong");
    renderTyped();
    renderProblem();
  };

  const correct = () => {
    if (!problem) return;
    streak++;
    bestStreak = Math.max(bestStreak, streak);
    solved++;
    attempts++;
    const pts = pointsFor(problem.tier, streak);
    addTrail(problem, true);
    score += pts;
    ctx.reportScore(score);
    el.slot.classList.add("good");
    retrigger(el.card, "ok");
    const p = slotCenter();
    floatText(el.card, `+${pts}`, "plus", p.x, p.top - 6);
    sparks(p.x, p.y, streak >= 6 ? 14 : 9);
    // rising pitch with the combo; combo milestones get their own effect
    ctx.sound.tone(520 + Math.min(streak, 12) * 38, 90, { type: "triangle", volume: 0.5, slideTo: 760 + Math.min(streak, 12) * 45 });
    if (streak === 3 || streak === 6) sfx("combo", 0);
    else if (streak === 11) sfx("powerup", 0);
    else sfx("coin", 40);
    const bonus = pts - 10 * problem.tier;
    el.msg.className = "ms-msg ok";
    el.msg.textContent = streak >= 11 ? `On fire! Max combo bonus +${bonus}` : streak >= 3 ? `Combo ×${streak} – bonus +${bonus}` : "Correct!";
    if (!goalHit && score >= target) {
      goalHit = true;
      root.classList.add("goal-hit");
      el.goaltxt.textContent = "Goal reached!";
      el.msg.className = "ms-msg gold";
      el.msg.textContent = "Goal reached – keep going for a high score!";
      later(() => sfx("levelup", 0), 140);
    }
    renderStats(true);
    newProblem();
  };

  const wrong = () => {
    if (!problem) return;
    attempts++;
    streak = 0;
    timeLeft = Math.max(0, timeLeft - WRONG_PENALTY_SEC);
    addTrail(problem, false);
    sfx("error", 80);
    el.slot.classList.add("wrong");
    retrigger(el.card, "bad");
    retrigger(el.flash, "on");
    const tr = (el.time.parentElement ?? el.time).getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    floatText(root, `−${WRONG_PENALTY_SEC}s`, "minus", tr.right - rr.left + 22, tr.top - rr.top + tr.height * 0.1);
    el.msg.className = "ms-msg bad";
    el.msg.textContent = `${problem.text} = ${problem.answer}`;
    renderStats();
    renderTime();
    reveal = REVEAL_SEC; // counted in game time, so pausing freezes it too
  };

  const inputLocked = () => phase !== "play" || paused || !problem || reveal > 0;

  const press = (k: string) => {
    if (inputLocked() || !problem) return;
    if (k === "back") {
      if (!typed) return;
      typed = typed.slice(0, -1);
      sfx("click", 30);
      renderTyped();
      return;
    }
    if (k === "enter") {
      if (!typed) { sfx("tick", 120); retrigger(el.slot, "typing"); return; }
      if (Number(typed) === problem.answer) correct(); else wrong();
      return;
    }
    if (!/^\d$/.test(k)) return;
    if (typed === "0") typed = "";
    if (typed.length >= MAX_DIGITS) { sfx("tick", 120); return; }
    typed += k;
    renderTyped();
    if (Number(typed) === problem.answer) correct();
    else ctx.sound.tone(380 + Number(k) * 14, 28, { type: "sine", volume: 0.18 });
  };

  /* ---------- input ---------- */
  const onKey = (e: KeyboardEvent) => {
    if (phase !== "play" || paused || e.ctrlKey || e.metaKey || e.altKey) return;
    let k: string | null = null;
    if (/^\d$/.test(e.key)) k = e.key;
    else if (e.key === "Backspace" || e.key === "Delete") k = "back";
    else if (e.key === "Enter") k = "enter";
    if (!k) return;
    e.preventDefault();
    flashKey(k);
    press(k);
  };
  const flashKey = (k: string) => {
    const b = el.pad.querySelector(`[data-k="${k}"]`);
    if (!b) return;
    retrigger(b, "down");
    later(() => b.classList.remove("down"), 110);
  };
  const onPadDown = (e: PointerEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-k]");
    if (!b) return;
    e.preventDefault(); // keep focus where it is, no text selection, no ghost click delay
    b.classList.add("down");
    press(b.dataset.k!);
  };
  const onPadUp = () => el.pad.querySelectorAll(".down").forEach((b) => b.classList.remove("down"));
  // Keyboard activation of a focused key (Space) arrives as a click with detail 0.
  const onPadClick = (e: MouseEvent) => {
    if (e.detail !== 0) return;
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-k]");
    if (b) press(b.dataset.k!);
  };
  window.addEventListener("keydown", onKey);
  el.pad.addEventListener("pointerdown", onPadDown);
  window.addEventListener("pointerup", onPadUp);
  window.addEventListener("pointercancel", onPadUp);
  el.pad.addEventListener("click", onPadClick);

  /* ---------- loop ---------- */
  const finish = () => {
    phase = "ending";
    endTimer = END_DELAY;
    problem = null;
    root.classList.remove("low");
    el.bannertxt.textContent = goalHit
      ? `Goal reached – ${solved} solved, best combo ×${bestStreak}`
      : `${solved} solved · ${score} / ${target} points`;
    el.banner.classList.add("on");
    root.classList.add("ended");
    sfx(goalHit ? "win" : "whoosh", 0);
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (paused) return;
    if (phase === "play") {
      timeLeft -= dt;
      const sec = Math.ceil(timeLeft);
      if (sec < lastTickSec) {
        lastTickSec = sec;
        if (sec <= 10 && sec > 0) {
          if (sec <= 3) ctx.sound.tone(880, 70, { type: "square", volume: 0.35 });
          else sfx("tick", 0);
        }
      }
      if (reveal > 0) { reveal -= dt; if (reveal <= 0) { reveal = 0; newProblem(); } }
      if (timeLeft <= 0) { timeLeft = 0; finish(); }
      renderTime();
    } else if (phase === "ending") {
      endTimer -= dt;
      if (endTimer <= 0) {
        phase = "done";
        ctx.gameOver({ score, won: score >= target });
      }
    }
  };

  const reset = () => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
    phase = "ready";
    timeLeft = RUN_SECONDS;
    endTimer = 0;
    score = 0; streak = 0; bestStreak = 0; solved = 0; attempts = 0; index = 0;
    typed = ""; problem = null; recent = []; lastTickSec = Math.ceil(RUN_SECONDS); goalHit = false; reveal = 0;
    root.classList.remove("goal-hit", "low", "ended");
    el.goaltxt.textContent = "Goal";
    el.banner.classList.remove("on");
    el.card.classList.remove("ok", "bad", "fire");
    el.msg.className = "ms-msg";
    el.msg.textContent = "Type the answer – it locks in the moment it’s right";
    el.q.innerHTML = `<span class="ms-ready">Get ready…</span>`;
    tierDots.forEach((d) => d.classList.remove("on"));
    root.querySelectorAll(".ms-float,.ms-spark").forEach((n) => n.remove());
    el.trail.textContent = "";
    renderTyped();
    renderStats();
    renderTime();
    ctx.reportScore(0);
  };

  const begin = () => {
    phase = "play";
    paused = false;
    root.classList.remove("is-paused");
    newProblem();
    last = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };

  reset();

  return {
    start() { begin(); },
    pause() { paused = true; root.classList.add("is-paused"); onPadUp(); },
    resume() { if (!paused) return; paused = false; last = performance.now(); root.classList.remove("is-paused"); },
    restart() { cancelAnimationFrame(raf); reset(); begin(); },
    destroy() {
      cancelAnimationFrame(raf);
      resizeObs.disconnect();
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", onPadUp);
      window.removeEventListener("pointercancel", onPadUp);
      el.pad.removeEventListener("pointerdown", onPadDown);
      el.pad.removeEventListener("click", onPadClick);
      root.remove();
      style.remove();
    },
  };
}

const MathSprint: GameModule = { create };
export default MathSprint;
