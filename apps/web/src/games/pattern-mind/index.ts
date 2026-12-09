/**
 * Pattern Mind – 12 procedurally generated pattern rounds (number sequences, 3x3 shape
 * matrices, odd one out). Rendered with plain DOM + inline SVG inside ctx.container.
 *
 * Scoring (per correct answer, wrong / timed-out answers score 0 and reset the streak):
 *   points = round((100 × tier + speedBonus) × streakMultiplier)
 *   tier: EASY 1, NORMAL 2, HARD 3 · speedBonus = round(100 × timeLeft / roundTime) ∈ [0, 100]
 *   streakMultiplier (streak counted including this answer): ×1.25 at 3, ×1.5 at 5, ×2 at 8+.
 *   won = at least 9 of 12 correct.
 *
 * Anti-cheat numbers (meta.json) derived from these rules:
 *  - maxScore 7600: best possible run is HARD, all 12 correct with a full speed bonus:
 *    (300 + 100) × Σ multipliers, where the multipliers for rounds 1..12 are
 *    1,1,1.25,1.25,1.5,1.5,1.5,2,2,2,2,2 = 19 → 400 × 19 = 7600 (rounding never exceeds it).
 *  - minSessionSec 15: each round enforces a 0.6 s reveal before answers unlock and a 0.9 s
 *    minimum on the result card before "Next" works, so even instant answers need
 *    12 × 1.5 s = 18 s of game time (the session starts with the game, after the countdown).
 *    15 s leaves margin for clock / network differences.
 *  - maxScorePerSecond 450: the fastest possible perfect run is 7600 / 18 s ≈ 422 points/s,
 *    so a genuinely flawless, superhumanly fast run still passes; anything faster is forged.
 */
import type { Difficulty, GameContext, GameInstance, GameModule } from "../types";
import { figureSVG, oddShapeSVG, SVG_DEFS } from "./art";
import { formatNumber, generateQuestion, planRun, type Question, type RoundKind } from "./puzzles";

const ROUNDS = 12;
const WIN_AT = 9;
const INTRO_LOCK = 0.6;
const FEEDBACK_LOCK = 0.9;
const CFG: Record<Difficulty, { time: number; tier: number }> = {
  EASY: { time: 30, tier: 1 },
  NORMAL: { time: 25, tier: 2 },
  HARD: { time: 20, tier: 3 },
};
const KIND_LABEL: Record<RoundKind, string> = { sequence: "Number sequence", matrix: "Shape matrix", odd: "Odd one out" };
const KIND_PROMPT: Record<RoundKind, string> = {
  sequence: "What comes next?",
  matrix: "Complete the grid",
  odd: "Which one doesn’t belong?",
};
const KEYS = ["1", "2", "3", "4", "5", "6"];
const LETTERS = ["a", "b", "c", "d", "e", "f"];

export function streakMultiplier(streak: number): number {
  return streak >= 8 ? 2 : streak >= 5 ? 1.5 : streak >= 3 ? 1.25 : 1;
}

const CSS = `
.pn-pm{position:relative;width:100%;height:100%;overflow:hidden;container-type:size;color:#F7F8FC;font-family:var(--font-sans),system-ui,sans-serif;
  background:radial-gradient(120% 80% at 12% -10%,rgba(128,92,255,.22),transparent 55%),radial-gradient(90% 70% at 105% 110%,rgba(0,212,255,.14),transparent 55%),linear-gradient(180deg,#0c1020,#090B14);
  user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
.pn-pm::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;
  background-image:linear-gradient(rgba(150,158,179,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(150,158,179,.07) 1px,transparent 1px);
  background-size:40px 40px;-webkit-mask-image:radial-gradient(ellipse at 50% 40%,#000 20%,transparent 75%);mask-image:radial-gradient(ellipse at 50% 40%,#000 20%,transparent 75%)}
.pn-pm *{box-sizing:border-box}
.pn-pm .pm-wrap{--u:min(.625cqw,1cqh);position:absolute;inset:0;display:flex;flex-direction:column;gap:max(6px,1.5cqh);padding:max(8px,2.2cqh) max(10px,2.6cqw) max(8px,2.2cqh)}
.pn-pm.pm-paused .pm-wrap{pointer-events:none}
.pn-pm.pm-paused *,.pn-pm.pm-paused *::before,.pn-pm.pm-paused *::after{animation-play-state:paused!important}
.pn-pm .pm-hud{display:flex;align-items:center;gap:max(8px,1.8cqw);min-height:max(26px,6cqh)}
.pn-pm .pm-round{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:max(12px,calc(var(--u)*2.6));letter-spacing:.06em;text-transform:uppercase;color:#969EB3;white-space:nowrap}
.pn-pm .pm-round b{color:#F7F8FC;font-size:1.25em}
.pn-pm .pm-prog{flex:1;display:grid;grid-template-columns:repeat(12,1fr);gap:max(3px,calc(var(--u)*.6))}
.pn-pm .pm-seg{height:max(6px,calc(var(--u)*1.2));border-radius:99px;background:#252D44;transition:background .3s,box-shadow .3s}
.pn-pm .pm-seg.ok{background:#22C98A;box-shadow:0 0 10px rgba(34,201,138,.55)}
.pn-pm .pm-seg.bad{background:#FF4D6D;box-shadow:0 0 10px rgba(255,77,109,.45)}
.pn-pm .pm-seg.cur{background:linear-gradient(90deg,#805CFF,#00D4FF);animation:pm-glowpulse 1.4s ease-in-out infinite}
.pn-pm .pm-pill{display:flex;align-items:center;gap:6px;height:max(26px,calc(var(--u)*5.4));padding:0 max(8px,calc(var(--u)*1.6));border-radius:99px;background:#171D2E;border:1px solid #252D44;
  font-family:var(--font-display),system-ui,sans-serif;font-weight:700;font-size:max(12px,calc(var(--u)*2.4));white-space:nowrap;transition:border-color .3s,box-shadow .3s,color .3s}
.pn-pm .pm-pill svg{width:1.15em;height:1.15em}
.pn-pm .pm-pill .pm-mult{color:#FFB547}
.pn-pm .pm-streak.hot{border-color:rgba(255,181,71,.6);box-shadow:0 0 18px -4px rgba(255,181,71,.7);color:#FFD08A}
.pn-pm .pm-streak.bump{animation:pm-pop .45s cubic-bezier(.2,1.6,.4,1)}
.pn-pm .pm-hits{color:#8FF0C8}
.pn-pm .pm-timer{position:relative;height:max(6px,calc(var(--u)*1.2));border-radius:99px;background:#171D2E;overflow:hidden;box-shadow:inset 0 0 0 1px #252D44}
.pn-pm .pm-timer i{position:absolute;inset:0;transform-origin:left center;border-radius:99px;background:linear-gradient(90deg,#805CFF,#00D4FF);box-shadow:0 0 14px rgba(0,212,255,.6);will-change:transform}
.pn-pm .pm-timer.low i{background:linear-gradient(90deg,#FFB547,#FF4D6D);box-shadow:0 0 14px rgba(255,77,109,.7)}
.pn-pm .pm-head{display:flex;align-items:center;gap:max(8px,1.6cqw);min-height:max(24px,5cqh)}
.pn-pm .pm-chip{flex:none;padding:max(3px,calc(var(--u)*.6)) max(8px,calc(var(--u)*1.4));border-radius:99px;font-size:max(10px,calc(var(--u)*1.9));font-weight:700;letter-spacing:.08em;text-transform:uppercase;border:1px solid}
.pn-pm .pm-chip.k-sequence{color:#7FE6FF;border-color:rgba(0,212,255,.45);background:rgba(0,212,255,.1)}
.pn-pm .pm-chip.k-matrix{color:#C3B2FF;border-color:rgba(128,92,255,.55);background:rgba(128,92,255,.14)}
.pn-pm .pm-chip.k-odd{color:#FFD08A;border-color:rgba(255,181,71,.5);background:rgba(255,181,71,.1)}
.pn-pm .pm-prompt{margin:0;flex:1;min-width:0;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:max(15px,calc(var(--u)*3.6));line-height:1.1;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pn-pm .pm-secs{font-family:var(--font-gaming),var(--font-display),sans-serif;font-weight:700;font-size:max(15px,calc(var(--u)*3.4));font-variant-numeric:tabular-nums;color:#969EB3;min-width:3ch;text-align:right}
.pn-pm .pm-secs.low{color:#FF4D6D;animation:pm-beat 1s ease-in-out infinite}
.pn-pm .pm-body{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.pn-pm .pm-foot{position:relative;display:flex;align-items:center;gap:max(8px,1.6cqw);min-height:max(52px,11cqh);padding:max(6px,calc(var(--u)*1.2)) max(10px,calc(var(--u)*2));border-radius:max(12px,calc(var(--u)*2.2));
  background:linear-gradient(180deg,rgba(23,29,46,.92),rgba(16,21,37,.92));border:1px solid #252D44;transition:border-color .3s,box-shadow .3s}
.pn-pm .pm-foot.ok{border-color:rgba(34,201,138,.6);box-shadow:0 0 30px -12px rgba(34,201,138,.8)}
.pn-pm .pm-foot.bad{border-color:rgba(255,77,109,.55);box-shadow:0 0 30px -12px rgba(255,77,109,.8)}
.pn-pm .pm-hint{color:#969EB3;font-size:max(12px,calc(var(--u)*2.2))}
.pn-pm .pm-hint kbd{display:inline-block;min-width:1.7em;padding:1px 5px;margin:0 1px;border-radius:5px;background:#252D44;color:#F7F8FC;font:600 .92em var(--font-sans),sans-serif;text-align:center}
.pn-pm .pm-fb{display:flex;align-items:center;gap:max(8px,1.4cqw);flex:1;min-width:0;animation:pm-rise .35s cubic-bezier(.2,.9,.3,1)}
.pn-pm .pm-fbicon{flex:none;display:grid;place-items:center;width:max(30px,calc(var(--u)*6));height:max(30px,calc(var(--u)*6));border-radius:50%}
.pn-pm .pm-fbicon svg{width:58%;height:58%}
.pn-pm .ok .pm-fbicon{background:rgba(34,201,138,.16);color:#22C98A;box-shadow:0 0 0 1px rgba(34,201,138,.5)}
.pn-pm .bad .pm-fbicon{background:rgba(255,77,109,.14);color:#FF4D6D;box-shadow:0 0 0 1px rgba(255,77,109,.5)}
.pn-pm .pm-fbtext{min-width:0;flex:1}
.pn-pm .pm-fbtitle{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:max(13px,calc(var(--u)*2.7));line-height:1.15}
.pn-pm .ok .pm-fbtitle{color:#5FE3AC}
.pn-pm .bad .pm-fbtitle{color:#FF7A92}
.pn-pm .pm-fbtitle small{font-weight:600;color:#969EB3;font-size:.78em;margin-left:.5em}
.pn-pm .pm-fbexp{color:#D5D9E6;font-size:max(12px,calc(var(--u)*2.15));line-height:1.3;margin-top:2px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.pn-pm .pm-next{flex:none;display:flex;align-items:center;gap:6px;height:max(36px,calc(var(--u)*6.6));padding:0 max(12px,calc(var(--u)*2.4));border:0;border-radius:max(10px,calc(var(--u)*1.8));cursor:pointer;
  font:700 max(13px,calc(var(--u)*2.4)) var(--font-display),system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#805CFF,#5C7CFF 60%,#00B8E6);box-shadow:0 8px 24px -10px rgba(128,92,255,.9);transition:transform .15s,filter .15s,opacity .25s}
.pn-pm .pm-next:hover{transform:translateY(-1px);filter:brightness(1.12)}
.pn-pm .pm-next:focus-visible{outline:2px solid #00D4FF;outline-offset:3px}
.pn-pm .pm-next[aria-disabled="true"]{opacity:.45;cursor:default}
.pn-pm .pm-next kbd{font:600 .8em var(--font-sans),sans-serif;opacity:.75;padding:1px 5px;border-radius:5px;background:rgba(0,0,0,.25)}
.pn-pm .pm-opt{position:relative;display:grid;place-items:center;padding:0;border:1px solid #2A3350;border-radius:max(10px,calc(var(--u)*2));cursor:pointer;color:#F7F8FC;
  background:linear-gradient(180deg,#1C2338,#141A2B);box-shadow:0 10px 24px -16px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.05);
  transition:transform .16s cubic-bezier(.2,.9,.3,1),border-color .2s,box-shadow .2s,opacity .3s;animation:pm-in .45s cubic-bezier(.2,.9,.3,1) backwards}
.pn-pm .pm-opt:hover{transform:translateY(-3px);border-color:#805CFF;box-shadow:0 0 0 1px rgba(128,92,255,.5),0 14px 30px -12px rgba(128,92,255,.75)}
.pn-pm .pm-opt:active{transform:translateY(0) scale(.97)}
.pn-pm .pm-opt:focus-visible{outline:none;border-color:#00D4FF;box-shadow:0 0 0 2px #00D4FF,0 14px 30px -12px rgba(0,212,255,.7)}
.pn-pm .pm-opt svg{width:84%;height:84%;overflow:visible}
.pn-pm .pm-key{position:absolute;top:max(4px,calc(var(--u)*.8));left:max(4px,calc(var(--u)*.8));min-width:max(17px,calc(var(--u)*3));height:max(17px,calc(var(--u)*3));padding:0 4px;border-radius:6px;display:grid;place-items:center;
  font:700 max(10px,calc(var(--u)*1.8)) var(--font-sans),sans-serif;color:#969EB3;background:rgba(9,11,20,.65);border:1px solid #252D44}
.pn-pm .pm-locked .pm-opt{pointer-events:none}
.pn-pm .pm-done .pm-opt{cursor:default}
.pn-pm .pm-done .pm-opt:hover{transform:none;border-color:#2A3350;box-shadow:none}
.pn-pm .pm-opt.ok{border-color:#22C98A!important;background:linear-gradient(180deg,#123A33,#0F2A27);box-shadow:0 0 0 2px rgba(34,201,138,.7),0 0 34px -4px rgba(34,201,138,.75)!important;animation:pm-pop .5s cubic-bezier(.2,1.6,.4,1)}
.pn-pm .pm-opt.bad{border-color:#FF4D6D!important;background:linear-gradient(180deg,#3A1424,#2A0F1B);box-shadow:0 0 0 2px rgba(255,77,109,.7)!important;animation:pm-shake .45s ease}
.pn-pm .pm-opt.dim{opacity:.32}
.pn-pm .pm-num{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.pn-pm .pm-glow{filter:drop-shadow(0 0 4px currentColor)}
/* sequence */
.pn-pm .pm-seqwrap{width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;gap:max(12px,5cqh)}
.pn-pm .pm-seq{display:flex;justify-content:center;align-items:center;gap:max(5px,calc(var(--u)*1.3))}
.pn-pm .pm-term{flex:1 1 0;min-width:0;max-width:calc(var(--u)*15);height:max(46px,calc(var(--u)*13));display:grid;place-items:center;border-radius:max(10px,calc(var(--u)*2));
  background:linear-gradient(180deg,#1A2033,#131829);border:1px solid #252D44;font-size:max(15px,calc(var(--u)*4.6));animation:pm-in .4s cubic-bezier(.2,.9,.3,1) backwards}
.pn-pm .pm-term.q{border:2px dashed rgba(0,212,255,.75);color:#00D4FF;background:rgba(0,212,255,.07);box-shadow:0 0 26px -6px rgba(0,212,255,.65),inset 0 0 18px -6px rgba(0,212,255,.5);text-shadow:0 0 12px rgba(0,212,255,.9)}
.pn-pm .pm-term.q span{animation:pm-beat 1.6s ease-in-out infinite;display:inline-block}
.pn-pm .pm-term.reveal{border:2px solid #22C98A;color:#8FF0C8;background:rgba(34,201,138,.12);box-shadow:0 0 26px -4px rgba(34,201,138,.7);text-shadow:none;animation:pm-pop .5s cubic-bezier(.2,1.6,.4,1)}
.pn-pm .pm-seqopts{display:grid;grid-template-columns:repeat(4,1fr);gap:max(8px,calc(var(--u)*2));width:100%;max-width:calc(var(--u)*112);margin:0 auto}
.pn-pm .pm-seqopts .pm-opt{height:max(54px,calc(var(--u)*15));font-size:max(18px,calc(var(--u)*5.2))}
/* matrix */
.pn-pm .pm-mx{display:flex;align-items:center;justify-content:center;gap:var(--g);width:100%;height:100%}
.pn-pm .pm-grid{flex:none;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);gap:max(4px,calc(var(--u)*1.1));padding:max(5px,calc(var(--u)*1.3));border-radius:max(12px,calc(var(--u)*2.4));
  background:linear-gradient(180deg,#121729,#0E1222);border:1px solid #252D44;box-shadow:0 20px 50px -30px rgba(128,92,255,.6)}
.pn-pm .pm-cell{display:grid;place-items:center;border-radius:max(7px,calc(var(--u)*1.5));background:#171D2E;border:1px solid rgba(37,45,68,.8);animation:pm-in .4s cubic-bezier(.2,.9,.3,1) backwards;min-width:0;min-height:0}
.pn-pm .pm-cell svg{width:86%;height:86%;overflow:visible}
.pn-pm .pm-cell.q{border:2px dashed rgba(0,212,255,.75);background:rgba(0,212,255,.06);box-shadow:0 0 26px -6px rgba(0,212,255,.65),inset 0 0 22px -8px rgba(0,212,255,.6)}
.pn-pm .pm-cell.q span{font:800 calc(var(--cell)*.42) var(--font-display),sans-serif;color:#00D4FF;text-shadow:0 0 14px rgba(0,212,255,.95);animation:pm-beat 1.6s ease-in-out infinite}
.pn-pm .pm-cell.reveal{border:2px solid #22C98A;background:rgba(34,201,138,.1);box-shadow:0 0 26px -4px rgba(34,201,138,.7);animation:pm-pop .5s cubic-bezier(.2,1.6,.4,1)}
.pn-pm .pm-mxopts{flex:none;display:grid;grid-template-columns:repeat(2,1fr);gap:var(--og)}
/* odd one out */
.pn-pm .pm-oddrow{display:grid;gap:max(8px,calc(var(--u)*2.2));width:100%;margin:0 auto}
.pn-pm .pm-oddrow .pm-opt{aspect-ratio:1;font-size:max(20px,calc(var(--u)*6.4))}
/* fx */
.pn-pm .pm-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.pn-pm .pm-spark{position:absolute;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;animation:pm-burst .8s cubic-bezier(.15,.8,.3,1) forwards}
.pn-pm .pm-plus{position:absolute;transform:translate(-50%,-50%);font:800 max(16px,calc(var(--u)*4)) var(--font-display),sans-serif;color:#5FE3AC;text-shadow:0 0 16px rgba(34,201,138,.9);animation:pm-float 1.1s ease-out forwards;white-space:nowrap}
.pn-pm .pm-toast{position:absolute;left:50%;top:18%;transform:translateX(-50%);padding:8px 16px;border-radius:99px;font:800 max(13px,calc(var(--u)*2.6)) var(--font-display),sans-serif;color:#1a1204;
  background:linear-gradient(135deg,#FFD08A,#FFB547);box-shadow:0 10px 30px -8px rgba(255,181,71,.9);animation:pm-toast 1.5s ease forwards;white-space:nowrap}
@keyframes pm-in{from{opacity:0;transform:translateY(10px) scale(.96)}}
@keyframes pm-rise{from{opacity:0;transform:translateY(6px)}}
@keyframes pm-pop{0%{transform:scale(.9)}55%{transform:scale(1.07)}100%{transform:scale(1)}}
@keyframes pm-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
@keyframes pm-beat{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}
@keyframes pm-glowpulse{0%,100%{box-shadow:0 0 6px rgba(0,212,255,.4)}50%{box-shadow:0 0 14px rgba(128,92,255,.9)}}
@keyframes pm-burst{0%{opacity:1;transform:translate(0,0) scale(1)}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.3)}}
@keyframes pm-float{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-60%) scale(1.08)}100%{opacity:0;transform:translate(-50%,-170%) scale(1)}}
@keyframes pm-toast{0%{opacity:0;transform:translate(-50%,8px) scale(.9)}12%{opacity:1;transform:translate(-50%,0) scale(1.04)}80%{opacity:1;transform:translate(-50%,0)}100%{opacity:0;transform:translate(-50%,-10px)}}
@container (max-width:560px){.pn-pm .pm-hint .pm-long{display:none}.pn-pm .pm-round span{display:none}}
@container (max-height:420px){.pn-pm .pm-key{display:none}}
@media (prefers-reduced-motion:reduce){.pn-pm *{animation-duration:.01ms!important}}
`;

const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const ICON_X = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const ICON_CLOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2.5h6"/></svg>`;
const ICON_FLAME = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c1 3.5 5 5.6 5 11a5 5 0 0 1-10 0c0-2.4 1.2-4 2.4-5.2.2 1.6.9 2.7 2 3.2C11 8.6 11 5.3 12 2z"/></svg>`;

type Phase = "idle" | "intro" | "question" | "feedback" | "done";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

function createGame(ctx: GameContext): GameInstance {
  const cfg = CFG[ctx.difficulty];
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = el("div", "pn-pm");
  root.innerHTML = SVG_DEFS;
  const wrap = el("div", "pm-wrap");
  root.appendChild(wrap);
  ctx.container.appendChild(root);

  // HUD
  const hud = el("div", "pm-hud");
  const roundEl = el("div", "pm-round");
  const prog = el("div", "pm-prog");
  const segs = Array.from({ length: ROUNDS }, () => prog.appendChild(el("i", "pm-seg")));
  const streakEl = el("div", "pm-pill pm-streak");
  const hitsEl = el("div", "pm-pill pm-hits");
  hud.append(roundEl, prog, streakEl, hitsEl);
  const timer = el("div", "pm-timer");
  const timerFill = timer.appendChild(el("i"));
  const head = el("div", "pm-head");
  const chip = el("span", "pm-chip");
  const prompt = el("h2", "pm-prompt");
  const secs = el("div", "pm-secs");
  head.append(chip, prompt, secs);
  const body = el("div", "pm-body");
  const foot = el("div", "pm-foot");
  foot.setAttribute("aria-live", "polite");
  const fx = el("div", "pm-fx");
  wrap.append(hud, timer, head, body, foot);
  root.appendChild(fx);

  // state
  let plan: RoundKind[] = [];
  let q: Question | null = null;
  let idx = 0;
  let phase: Phase = "idle";
  let phaseT = 0;
  let timeLeft = cfg.time;
  let score = 0;
  let streak = 0;
  let correct = 0;
  let results: (boolean | null)[] = [];
  let paused = false;
  let started = false;
  let ended = false;
  let raf = 0;
  let last = 0;
  let lastSecShown = -1;
  let viaKeyboard = false;
  let optButtons: HTMLButtonElement[] = [];
  let qSlot: HTMLElement | null = null;
  let nextBtn: HTMLButtonElement | null = null;
  let layout: (() => void) | null = null;

  const ro = new ResizeObserver(() => layout?.());
  ro.observe(body);

  /* ---------------- HUD ---------------- */
  function renderHud() {
    roundEl.innerHTML = `<span>Round </span><b>${Math.min(idx + 1, ROUNDS)}</b>/${ROUNDS}`;
    segs.forEach((s, i) => { s.className = "pm-seg" + (results[i] === true ? " ok" : results[i] === false ? " bad" : i === idx && phase !== "done" ? " cur" : ""); });
    const m = streakMultiplier(streak);
    streakEl.innerHTML = `${ICON_FLAME}<span>${streak}</span>${m > 1 ? `<span class="pm-mult">×${m}</span>` : ""}`;
    streakEl.classList.toggle("hot", m > 1);
    streakEl.title = "Streak";
    hitsEl.innerHTML = `${ICON_CHECK}<span>${correct}</span>`;
    hitsEl.title = "Correct answers";
  }

  function renderTimer() {
    const f = Math.max(0, timeLeft / cfg.time);
    timerFill.style.transform = `scaleX(${f})`;
    const low = timeLeft <= Math.min(6, cfg.time * 0.25) && phase === "question";
    timer.classList.toggle("low", low);
    const s = Math.max(0, Math.ceil(timeLeft));
    if (s !== lastSecShown) { secs.textContent = `${s}s`; lastSecShown = s; }
    secs.classList.toggle("low", low);
  }

  function setHint() {
    foot.className = "pm-foot";
    const n = q ? q.options.length : 4;
    foot.innerHTML = `<div class="pm-hint">Press <kbd>1</kbd>–<kbd>${n}</kbd> or tap an answer<span class="pm-long"> · faster answers earn a bigger speed bonus</span></div>`;
  }

  /* ---------------- rounds ---------------- */
  function makeOpt(i: number, inner: string, label: string, delay: number): HTMLButtonElement {
    const b = el("button", "pm-opt", `<span class="pm-key">${i + 1}</span>${inner}`);
    b.type = "button";
    b.setAttribute("aria-label", `Option ${i + 1}: ${label}`);
    b.style.animationDelay = `${delay}ms`;
    b.addEventListener("click", () => { viaKeyboard = false; answer(i); });
    return b;
  }

  function buildRound() {
    const kind = plan[idx];
    q = generateQuestion(kind, ctx.difficulty);
    phase = "intro";
    phaseT = 0;
    timeLeft = cfg.time;
    lastSecShown = -1;
    body.innerHTML = "";
    body.className = "pm-body pm-locked";
    chip.className = `pm-chip k-${kind}`;
    chip.textContent = KIND_LABEL[kind];
    prompt.textContent = KIND_PROMPT[kind];
    optButtons = [];
    layout = null;
    qSlot = null;
    nextBtn = null;

    if (q.type === "sequence") {
      const w = el("div", "pm-seqwrap");
      const row = el("div", "pm-seq");
      q.terms.forEach((t, i) => {
        const d = el("div", "pm-term pm-num", formatNumber(t));
        d.style.animationDelay = `${i * 45}ms`;
        row.appendChild(d);
      });
      qSlot = el("div", "pm-term pm-num q", "<span>?</span>");
      qSlot.style.animationDelay = `${q.terms.length * 45}ms`;
      row.appendChild(qSlot);
      const opts = el("div", "pm-seqopts");
      q.options.forEach((v, i) => { const b = makeOpt(i, `<span class="pm-num">${formatNumber(v)}</span>`, formatNumber(v), 250 + i * 60); opts.appendChild(b); optButtons.push(b); });
      w.append(row, opts);
      body.appendChild(w);
      layout = () => { opts.style.gridTemplateColumns = body.clientHeight > body.clientWidth * 1.05 ? "repeat(2,1fr)" : "repeat(4,1fr)"; };
      layout();
    } else if (q.type === "matrix") {
      const mx = el("div", "pm-mx");
      const grid = el("div", "pm-grid");
      q.grid.forEach((f, i) => {
        if (i === 8) { qSlot = el("div", "pm-cell q", "<span>?</span>"); qSlot.style.animationDelay = `${i * 35}ms`; grid.appendChild(qSlot); return; }
        const c = el("div", "pm-cell", figureSVG(f));
        c.style.animationDelay = `${i * 35}ms`;
        grid.appendChild(c);
      });
      const opts = el("div", "pm-mxopts");
      q.options.forEach((f, i) => { const b = makeOpt(i, figureSVG(f), "pattern tile", 300 + i * 55); opts.appendChild(b); optButtons.push(b); });
      mx.append(grid, opts);
      body.appendChild(mx);
      layout = () => {
        const W = body.clientWidth, H = body.clientHeight;
        const n = q ? q.options.length : 4;
        const portrait = H > W * 1.05;
        mx.style.flexDirection = portrait ? "column" : "row";
        if (portrait) {
          // grid on top, options in one or two rows below
          const G = Math.max(12, H * 0.03), g = Math.max(6, W * 0.025);
          const cols = n === 4 ? 4 : 3, prow = Math.ceil(n / cols);
          const o = Math.min((W - (cols - 1) * g) / cols, H * 0.17);
          const S = Math.max(120, Math.floor(Math.min(W, H - G - prow * o - (prow - 1) * g)));
          mx.style.setProperty("--g", `${G}px`);
          opts.style.setProperty("--og", `${g}px`);
          grid.style.width = grid.style.height = `${S}px`;
          grid.style.setProperty("--cell", `${S / 3}px`);
          opts.style.gridTemplateColumns = `repeat(${cols}, ${o}px)`;
          opts.style.gridAutoRows = `${o}px`;
          return;
        }
        const rows = Math.ceil(n / 2);
        const G = Math.max(14, W * 0.035), g = Math.max(6, H * 0.03);
        // grid side S + gap + two option columns of size o, where rows·o + (rows-1)·g = S
        let S = Math.min(H, (W - G - g + (2 * (rows - 1) * g) / rows) / (1 + 2 / rows));
        S = Math.max(120, Math.floor(S));
        const o = (S - (rows - 1) * g) / rows;
        mx.style.setProperty("--g", `${G}px`);
        opts.style.setProperty("--og", `${g}px`);
        grid.style.width = grid.style.height = `${S}px`;
        grid.style.setProperty("--cell", `${S / 3}px`);
        opts.style.gridTemplateColumns = `repeat(2, ${o}px)`;
        opts.style.gridAutoRows = `${o}px`;
      };
      layout();
    } else {
      const row = el("div", "pm-oddrow");
      const n = q.options.length;
      if (q.type === "odd-numbers") {
        q.options.forEach((v, i) => { const b = makeOpt(i, `<span class="pm-num">${formatNumber(v)}</span>`, formatNumber(v), 120 + i * 70); row.appendChild(b); optButtons.push(b); });
      } else {
        q.options.forEach((s, i) => { const b = makeOpt(i, oddShapeSVG(s), "shape", 120 + i * 70); row.appendChild(b); optButtons.push(b); });
      }
      body.appendChild(row);
      layout = () => {
        const W = body.clientWidth, H = body.clientHeight;
        const portrait = H > W * 1.05;
        const cols = portrait ? (n === 4 ? 2 : 3) : n;
        const rowsN = Math.ceil(n / cols);
        const gap = Math.max(8, Math.min(W, H) * 0.03);
        const side = Math.min((W - gap * (cols - 1)) / cols, (H * 0.86 - gap * (rowsN - 1)) / rowsN, 250);
        row.style.gridTemplateColumns = `repeat(${cols}, ${side}px)`;
        row.style.justifyContent = "center";
        row.style.maxWidth = `${side * cols + gap * (cols - 1)}px`;
      };
      layout();
    }
    setHint();
    renderHud();
    renderTimer();
  }

  function burst(target: HTMLElement, color: string, count: number) {
    const r = target.getBoundingClientRect(), rr = root.getBoundingClientRect();
    const cx = r.left + r.width / 2 - rr.left, cy = r.top + r.height / 2 - rr.top;
    for (let i = 0; i < count; i++) {
      const s = el("i", "pm-spark");
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const d = 40 + Math.random() * Math.max(40, r.width * 0.6);
      s.style.left = `${cx}px`;
      s.style.top = `${cy}px`;
      s.style.background = i % 3 === 0 ? "#F7F8FC" : color;
      s.style.boxShadow = `0 0 10px ${color}`;
      s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
      s.addEventListener("animationend", () => s.remove());
      fx.appendChild(s);
    }
    return { cx, cy };
  }

  function floatText(x: number, y: number, text: string) {
    const p = el("div", "pm-plus", text);
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.addEventListener("animationend", () => p.remove());
    fx.appendChild(p);
  }

  function toast(text: string) {
    const t = el("div", "pm-toast", text);
    t.addEventListener("animationend", () => t.remove());
    fx.appendChild(t);
  }

  /** choice = -1 means the timer ran out. */
  function answer(choice: number) {
    if (!q || phase !== "question" || paused || ended) return;
    if (choice >= q.options.length) return;
    const ok = choice === q.answer;
    results[idx] = ok;
    let pts = 0, speed = 0, mult = 1;
    const prevMult = streakMultiplier(streak);
    if (ok) {
      correct++;
      streak++;
      speed = Math.round((100 * Math.max(0, timeLeft)) / cfg.time);
      mult = streakMultiplier(streak);
      pts = Math.round((100 * cfg.tier + speed) * mult);
      score += pts;
      ctx.reportScore(score);
    } else {
      streak = 0;
    }
    phase = "feedback";
    phaseT = 0;
    body.classList.add("pm-done");

    // option states
    optButtons.forEach((b, i) => {
      b.tabIndex = -1;
      if (i === q!.answer) b.classList.add("ok");
      else if (i === choice) b.classList.add("bad");
      else b.classList.add("dim");
    });
    // reveal the missing piece
    if (qSlot) {
      if (q.type === "sequence") { qSlot.className = "pm-term pm-num reveal"; qSlot.textContent = formatNumber(q.options[q.answer]); }
      else if (q.type === "matrix") { qSlot.className = "pm-cell reveal"; qSlot.innerHTML = figureSVG(q.options[q.answer]); }
    }

    // fx + sound
    if (ok) {
      const p = burst(optButtons[choice], "#22C98A", 16);
      floatText(p.cx, p.cy - optButtons[choice].offsetHeight * 0.38, `+${pts}`);
      if (mult > prevMult) { ctx.sound.play("combo"); toast(`Streak ×${mult}!`); streakEl.classList.remove("bump"); void streakEl.offsetWidth; streakEl.classList.add("bump"); }
      else ctx.sound.play("score");
      if (speed >= 85) ctx.sound.tone(1318, 90, { type: "sine", volume: 0.18 });
    } else if (choice === -1) {
      ctx.sound.play("thud");
      burst(optButtons[q.answer], "#22C98A", 8);
    } else {
      ctx.sound.play("error");
    }

    // feedback card
    const lastRound = idx === ROUNDS - 1;
    foot.className = `pm-foot ${ok ? "ok" : "bad"}`;
    const title = ok
      ? `Correct! +${pts}<small>${100 * cfg.tier} + ${speed} speed${mult > 1 ? ` ×${mult} streak` : ""}</small>`
      : choice === -1 ? "Time’s up" : "Not quite";
    foot.innerHTML = `<div class="pm-fb"><div class="pm-fbicon">${ok ? ICON_CHECK : choice === -1 ? ICON_CLOCK : ICON_X}</div>` +
      `<div class="pm-fbtext"><div class="pm-fbtitle">${title}</div><div class="pm-fbexp">${q.explanation}.</div></div></div>`;
    nextBtn = el("button", "pm-next", `${lastRound ? "Finish" : "Next"} <kbd>↵</kbd>`);
    nextBtn.type = "button";
    nextBtn.setAttribute("aria-disabled", "true");
    nextBtn.addEventListener("click", () => next());
    foot.appendChild(nextBtn);
    if (viaKeyboard) nextBtn.focus({ preventScroll: true });
    renderHud();
    renderTimer();
  }

  function next() {
    if (phase !== "feedback" || paused || ended || phaseT < FEEDBACK_LOCK) return;
    ctx.sound.play("click");
    idx++;
    if (idx >= ROUNDS) { finish(); return; }
    ctx.sound.play("whoosh");
    buildRound();
  }

  function finish() {
    if (ended) return;
    ended = true;
    phase = "done";
    const won = correct >= WIN_AT;
    body.classList.add("pm-locked");
    renderHud();
    foot.className = `pm-foot ${won ? "ok" : "bad"}`;
    foot.innerHTML = `<div class="pm-fb"><div class="pm-fbicon">${won ? ICON_CHECK : ICON_X}</div><div class="pm-fbtext"><div class="pm-fbtitle">${correct} of ${ROUNDS} correct</div>` +
      `<div class="pm-fbexp">${won ? "Run cleared — nine or more patterns cracked." : `You need ${WIN_AT} correct answers to clear a run.`}</div></div></div>`;
    ctx.sound.play(won ? "win" : "lose");
    ctx.gameOver({ score, won });
  }

  /* ---------------- loop ---------------- */
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (!started || paused || ended) return;
    phaseT += dt;
    if (phase === "intro" && phaseT >= INTRO_LOCK) {
      phase = "question";
      phaseT = 0;
      body.classList.remove("pm-locked");
    } else if (phase === "question") {
      const before = Math.ceil(timeLeft);
      timeLeft -= dt;
      const after = Math.ceil(timeLeft);
      if (after < before && after <= 5 && after > 0) ctx.sound.play("tick");
      renderTimer();
      if (timeLeft <= 0) { timeLeft = 0; viaKeyboard = false; answer(-1); }
    } else if (phase === "feedback" && nextBtn && phaseT >= FEEDBACK_LOCK && nextBtn.getAttribute("aria-disabled") === "true") {
      nextBtn.setAttribute("aria-disabled", "false");
    }
  }

  /* ---------------- input ---------------- */
  function onKey(e: KeyboardEvent) {
    if (!started || paused || ended || phase === "idle") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const k = e.key.toLowerCase();
    let choice = KEYS.indexOf(k);
    if (choice < 0) choice = LETTERS.indexOf(k);
    if (choice >= 0 && q && choice < q.options.length) {
      e.preventDefault();
      viaKeyboard = true;
      if (phase === "question") answer(choice);
      return;
    }
    if (e.key === "Enter" || (e.key === " " && phase === "feedback")) {
      const active = document.activeElement as HTMLButtonElement | null;
      const focusedOpt = active ? optButtons.indexOf(active) : -1;
      if (phase === "feedback") { e.preventDefault(); next(); }
      else if (phase === "question" && focusedOpt >= 0 && e.key === "Enter") { e.preventDefault(); viaKeyboard = true; answer(focusedOpt); }
      return;
    }
    if ((phase === "question" || phase === "intro") && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && optButtons.length) {
      e.preventDefault();
      viaKeyboard = true;
      const cur = optButtons.indexOf(document.activeElement as HTMLButtonElement);
      const cols = q?.type === "matrix" ? 2 : optButtons.length;
      let n = cur < 0 ? 0 : cur;
      if (cur >= 0) {
        if (e.key === "ArrowLeft") n = cur - 1;
        else if (e.key === "ArrowRight") n = cur + 1;
        else if (e.key === "ArrowUp") n = cur - cols;
        else n = cur + cols;
      }
      n = Math.max(0, Math.min(optButtons.length - 1, n));
      if (n !== cur) { optButtons[n].focus({ preventScroll: true }); ctx.sound.play("move"); }
    }
  }
  window.addEventListener("keydown", onKey);

  /* ---------------- lifecycle ---------------- */
  function reset() {
    plan = planRun();
    idx = 0;
    score = 0;
    streak = 0;
    correct = 0;
    results = Array.from({ length: ROUNDS }, () => null);
    ended = false;
    paused = false;
    root.classList.remove("pm-paused");
    fx.innerHTML = "";
    ctx.reportScore(0);
  }

  // Idle preview until start(): an empty board with the HUD.
  results = Array.from({ length: ROUNDS }, () => null);
  renderHud();
  renderTimer();

  return {
    start() {
      if (started) return;
      reset();
      started = true;
      buildRound();
      last = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    pause() {
      paused = true;
      root.classList.add("pm-paused");
    },
    resume() {
      if (!paused) return;
      paused = false;
      root.classList.remove("pm-paused");
      last = performance.now();
    },
    restart() {
      reset();
      started = true;
      buildRound();
      last = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    destroy() {
      cancelAnimationFrame(raf);
      ended = true;
      window.removeEventListener("keydown", onKey);
      ro.disconnect();
      root.remove();
      style.remove();
    },
  };
}

const game: GameModule = { create: createGame };
export default game;
