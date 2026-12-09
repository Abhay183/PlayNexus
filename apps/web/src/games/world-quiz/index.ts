import type { GameContext, GameInstance, GameModule } from "../types";
import { LEVEL, ROUNDS, makeRun, type Level, type QType, type Question } from "./quiz";

/**
 * Globe Trotter – a 12-round world-geography quiz rendered with plain DOM.
 *
 * Scoring (per correct answer):
 *   points = round((100 base + speedBonus) × streakMultiplier)
 *   speedBonus = round(100 × timeRemaining / timeLimit)   → 0..100
 *   multiplier by current streak (including this answer): 1–2 → ×1, 3–4 → ×1.25, 5–7 → ×1.5, 8+ → ×2
 *   Wrong answers and timeouts score 0 and reset the streak. won = at least 8 of 12 correct.
 *
 * Anti-cheat derivation (meta.json):
 *   maxScore: a perfect run with the theoretical 100 speed bonus every round scores
 *     200 × (1 + 1 + 1.25 + 1.25 + 1.5 + 1.5 + 1.5 + 2 + 2 + 2 + 2 + 2) = 200 × 19 = 3800.
 *   minimum run length: every round enforces a 0.6 s intro (answers locked while the options
 *     animate in) and at least 0.8 s on the explanation card before Continue is accepted, so a run
 *     can never finish faster than 12 × 1.4 s = 16.8 s after start() (when the server session opens).
 *   maxScorePerSecond: 3800 / 16.8 s ≈ 226 → 230 (only an impossible perfect, instant run gets near it).
 *   minSessionSec: 15 (below the 16.8 s enforced minimum, leaving margin for clock/latency jitter).
 */

const INTRO = 0.6;
const MIN_REVEAL = 0.8;
const AUTO_CONTINUE = 6;
const WIN_AT = 8;
const ROOT = "pn-gtrot";

const TYPE_COLOR: Record<QType, string> = {
  capital: "#805CFF", reverse: "#00D4FF", continent: "#22C98A", landmark: "#FFB547",
  ocean: "#3D8BFF", river: "#4FC3F7", mountain: "#B9A6FF", desert: "#FF9F5A", lake: "#2EE6C8",
};

export function multiplierFor(streak: number): number {
  return streak >= 8 ? 2 : streak >= 5 ? 1.5 : streak >= 3 ? 1.25 : 1;
}

type Phase = "idle" | "intro" | "question" | "reveal" | "done";

/* ------------------------------------------------------------------ art */

/** Original stylised globe: drifting abstract landmasses clipped to a sphere, with an orbiting plane. */
function globeSvg(id: string, withOrbit: boolean): string {
  const land =
    "M14 30c6-8 16-10 22-6s4 12-2 16-8 10-14 8-12-10-6-18z M52 18c8-4 18 0 20 8s-6 12-12 12-12-2-12-8 0-10 4-12z " +
    "M44 52c6-2 12 2 12 8s-4 12-10 12-8-6-8-10 2-8 6-10z M82 40c6-4 14-2 16 4s-2 12-8 12-10-2-10-8 0-6 2-8z";
  return `<svg viewBox="0 0 100 100" aria-hidden="true" class="gt-globe-svg">
  <defs>
    <radialGradient id="${id}-sea" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#2B5BFF"/><stop offset=".55" stop-color="#3A2A9E"/><stop offset="1" stop-color="#120E3A"/></radialGradient>
    <radialGradient id="${id}-hi" cx="32%" cy="28%" r="40%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}-land" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2EE6C8"/><stop offset="1" stop-color="#22C98A"/></linearGradient>
    <clipPath id="${id}-clip"><circle cx="50" cy="50" r="30"/></clipPath>
  </defs>
  <circle cx="50" cy="50" r="34" fill="#805CFF" opacity=".18" class="gt-globe-halo"/>
  <circle cx="50" cy="50" r="30" fill="url(#${id}-sea)"/>
  <g clip-path="url(#${id}-clip)">
    <g class="gt-globe-land"><g transform="translate(20 0)"><path d="${land}" fill="url(#${id}-land)" opacity=".9"/><path d="${land}" transform="translate(100 0)" fill="url(#${id}-land)" opacity=".9"/></g></g>
    <g fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".7">
      <ellipse cx="50" cy="50" rx="30" ry="10"/><ellipse cx="50" cy="50" rx="30" ry="21"/><path d="M20 50h60"/>
      <ellipse cx="50" cy="50" rx="11" ry="30"/><ellipse cx="50" cy="50" rx="22" ry="30"/><path d="M50 20v60"/>
    </g>
  </g>
  <circle cx="50" cy="50" r="30" fill="url(#${id}-hi)"/>
  <circle cx="50" cy="50" r="30" fill="none" stroke="#9FB4FF" stroke-opacity=".35" stroke-width=".8"/>
  ${withOrbit ? `<g class="gt-globe-orbit"><ellipse cx="50" cy="50" rx="45" ry="16" fill="none" stroke="#00D4FF" stroke-opacity=".45" stroke-width=".9" stroke-dasharray="2 3" transform="rotate(-20 50 50)"/>
    <g transform="rotate(-20 50 50)"><g class="gt-plane"><circle cx="95" cy="50" r="2.6" fill="#00D4FF"/><circle cx="95" cy="50" r="5" fill="#00D4FF" opacity=".25"/></g></g></g>` : ""}
</svg>`;
}

const CSS = `
.${ROOT}{position:relative;width:100%;height:100%;overflow:hidden;container-type:size;container-name:gtrot;
  color:#F7F8FC;font-family:var(--font-sans),system-ui,sans-serif;-webkit-tap-highlight-color:transparent;user-select:none;
  background:radial-gradient(120% 90% at 85% -10%,#2a1d6b55 0%,transparent 55%),radial-gradient(90% 80% at -10% 110%,#00d4ff22 0%,transparent 60%),linear-gradient(180deg,#101525 0%,#090B14 100%)}
.${ROOT} *{box-sizing:border-box}
.${ROOT}.is-paused *,.${ROOT}.is-paused *::before,.${ROOT}.is-paused *::after{animation-play-state:paused!important}
.${ROOT}.is-paused .gt-app{pointer-events:none}
.${ROOT} .gt-grid{position:absolute;inset:0;pointer-events:none;opacity:.5;
  background-image:linear-gradient(#ffffff08 1px,transparent 1px),linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:44px 44px;
  mask-image:radial-gradient(80% 70% at 50% 40%,#000 30%,transparent 100%)}
.${ROOT} .gt-app{--u:min(1cqw,1.6cqh);position:relative;height:100%;display:flex;flex-direction:column;gap:clamp(6px,calc(var(--u)*1.2),14px);
  padding:clamp(8px,calc(var(--u)*2),24px) clamp(10px,calc(var(--u)*2.6),32px)}
/* ---- top bar ---- */
.${ROOT} .gt-top{display:flex;align-items:center;gap:clamp(8px,calc(var(--u)*1.6),20px);flex:0 0 auto}
.${ROOT} .gt-brand{display:flex;align-items:center;gap:clamp(6px,calc(var(--u)*1),12px);min-width:0}
.${ROOT} .gt-brand .gt-globe{width:clamp(34px,calc(var(--u)*6),64px);height:clamp(34px,calc(var(--u)*6),64px);flex:0 0 auto;filter:drop-shadow(0 0 10px #805cff66)}
.${ROOT} .gt-title{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;letter-spacing:.02em;font-size:clamp(13px,calc(var(--u)*1.9),22px);line-height:1.1;white-space:nowrap;
  background:linear-gradient(90deg,#F7F8FC,#B9A6FF 60%,#00D4FF);-webkit-background-clip:text;background-clip:text;color:transparent}
.${ROOT} .gt-round{font-size:clamp(11px,calc(var(--u)*1.35),15px);color:#969EB3;font-weight:600;white-space:nowrap}
.${ROOT} .gt-round b{color:#F7F8FC}
.${ROOT} .gt-pips{flex:1 1 auto;display:flex;justify-content:center;gap:clamp(3px,calc(var(--u)*.6),8px);min-width:0}
.${ROOT} .gt-pip{width:clamp(7px,calc(var(--u)*1.2),13px);height:clamp(7px,calc(var(--u)*1.2),13px);border-radius:50%;background:#252D44;border:1px solid #2f3854;transition:background .3s,box-shadow .3s,transform .3s}
.${ROOT} .gt-pip.is-now{background:#805CFF;border-color:#a68bff;box-shadow:0 0 0 3px #805cff33,0 0 12px #805cffaa;animation:gt-pulse 1.4s ease-in-out infinite}
.${ROOT} .gt-pip.is-ok{background:#22C98A;border-color:#5ff0b8;box-shadow:0 0 8px #22c98a88}
.${ROOT} .gt-pip.is-bad{background:#FF4D6D;border-color:#ff8aa0;box-shadow:0 0 8px #ff4d6d77}
.${ROOT} .gt-stats{display:flex;gap:clamp(6px,calc(var(--u)*1),12px);flex:0 0 auto}
.${ROOT} .gt-stat{display:flex;flex-direction:column;align-items:flex-end;justify-content:center;padding:clamp(3px,calc(var(--u)*.6),8px) clamp(8px,calc(var(--u)*1.2),14px);
  background:#171D2Ecc;border:1px solid #252D44;border-radius:12px;min-width:clamp(54px,calc(var(--u)*9),110px)}
.${ROOT} .gt-stat small{font-size:clamp(9px,calc(var(--u)*1),12px);color:#969EB3;text-transform:uppercase;letter-spacing:.08em;font-weight:700}
.${ROOT} .gt-stat strong{font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(14px,calc(var(--u)*2.1),24px);line-height:1.1;font-variant-numeric:tabular-nums}
.${ROOT} .gt-streak strong{display:flex;align-items:center;gap:4px;color:#FFB547}
.${ROOT} .gt-streak strong svg{width:.85em;height:.85em}
.${ROOT} .gt-streak .gt-mult{font-size:.7em;padding:1px 5px;border-radius:6px;background:#ffb54722;color:#FFB547;margin-left:2px}
.${ROOT} .gt-streak.is-cold strong{color:#969EB3}
.${ROOT} .gt-streak.is-cold .gt-mult{display:none}
.${ROOT} .gt-bump{animation:gt-bump .45s cubic-bezier(.2,1.6,.4,1)}
/* ---- timer ---- */
.${ROOT} .gt-timer{position:relative;flex:0 0 auto;height:clamp(6px,calc(var(--u)*.9),10px);border-radius:99px;background:#171D2E;border:1px solid #252D44;overflow:hidden}
.${ROOT} .gt-timer i{position:absolute;inset:0;transform-origin:left center;border-radius:99px;background:linear-gradient(90deg,#805CFF,#00D4FF);box-shadow:0 0 14px #00d4ff88}
.${ROOT} .gt-timer.is-low i{background:linear-gradient(90deg,#FF4D6D,#FFB547);box-shadow:0 0 14px #ff4d6d99}
.${ROOT} .gt-time{font-variant-numeric:tabular-nums}
/* ---- stage ---- */
.${ROOT} .gt-stage{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:clamp(6px,calc(var(--u)*1.2),14px)}
.${ROOT} .gt-card{position:relative;flex:1 1 auto;min-height:0;overflow:hidden;border-radius:clamp(12px,calc(var(--u)*1.8),22px);
  background:linear-gradient(160deg,#1b2238 0%,#141a2b 60%,#111626 100%);border:1px solid #252D44;
  box-shadow:0 20px 50px -30px #000,inset 0 1px 0 #ffffff0d;padding:clamp(10px,calc(var(--u)*2.4),30px);display:flex;flex-direction:column;justify-content:center;gap:clamp(6px,calc(var(--u)*1.2),14px)}
.${ROOT} .gt-card::before{content:"";position:absolute;inset:0;background:radial-gradient(60% 80% at 100% 0%,var(--tc,#805CFF) 0%,transparent 70%);opacity:.12;pointer-events:none;transition:background .4s}
.${ROOT} .gt-watermark{position:absolute;right:-6%;bottom:-18%;width:46%;aspect-ratio:1;opacity:.13;pointer-events:none}
.${ROOT} .gt-qwrap{position:relative;display:flex;flex-direction:column;gap:clamp(6px,calc(var(--u)*1.2),14px)}
.${ROOT} .gt-headrow{display:flex;align-items:center;justify-content:space-between;gap:8px}
.${ROOT} .gt-chip{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;padding:4px 10px;border-radius:99px;font-size:clamp(10px,calc(var(--u)*1.2),13px);font-weight:800;letter-spacing:.08em;text-transform:uppercase;
  color:var(--tc,#805CFF);background:color-mix(in srgb,var(--tc,#805CFF) 16%,transparent);border:1px solid color-mix(in srgb,var(--tc,#805CFF) 45%,transparent)}
.${ROOT} .gt-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor}
.${ROOT} .gt-clock{font-size:clamp(11px,calc(var(--u)*1.4),16px);font-weight:700;color:#969EB3;font-variant-numeric:tabular-nums}
.${ROOT} .gt-clock.is-low{color:#FF4D6D}
.${ROOT} .gt-q{margin:0;font-family:var(--font-display),system-ui,sans-serif;font-weight:700;line-height:1.22;font-size:clamp(16px,calc(var(--u)*3.3),40px);text-wrap:balance}
.${ROOT} .gt-q em{font-style:normal;background:linear-gradient(90deg,#fff,var(--tc,#B9A6FF));-webkit-background-clip:text;background-clip:text;color:transparent}
.${ROOT} .gt-q.gt-enter{animation:gt-rise .45s cubic-bezier(.2,.8,.2,1) both}
/* ---- reveal ---- */
.${ROOT} .gt-reveal{position:relative;display:none;flex-direction:column;gap:clamp(5px,calc(var(--u)*1),12px)}
.${ROOT} .is-revealed .gt-reveal{display:flex;animation:gt-rise .35s cubic-bezier(.2,.8,.2,1) both}
.${ROOT} .gt-verdict{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(15px,calc(var(--u)*2.4),28px)}
.${ROOT} .gt-verdict.ok{color:#22C98A}.${ROOT} .gt-verdict.bad{color:#FF4D6D}.${ROOT} .gt-verdict.late{color:#FFB547}
.${ROOT} .gt-pts{font-size:.62em;padding:3px 9px;border-radius:99px;background:#22c98a22;border:1px solid #22c98a66;color:#5ff0b8}
.${ROOT} .gt-ans{font-family:var(--font-sans),system-ui,sans-serif;font-size:.6em;font-weight:700;color:#F7F8FC;padding:3px 10px;border-radius:99px;background:#22c98a1f;border:1px solid #22c98a55}
.${ROOT} .gt-break{font-family:var(--font-sans),system-ui,sans-serif;font-size:clamp(10px,calc(var(--u)*1.2),13px);color:#969EB3;font-weight:600}
.${ROOT} .gt-dyk{margin:0;font-size:clamp(12px,calc(var(--u)*1.55),18px);line-height:1.45;color:#D9DDEA;padding:clamp(7px,calc(var(--u)*1.2),14px) clamp(9px,calc(var(--u)*1.4),16px);
  border-radius:12px;background:#0f1422;border:1px solid #252D44;border-left:3px solid #00D4FF;overflow:auto;min-height:0}
.${ROOT} .gt-dyk b{color:#00D4FF;font-weight:800;margin-right:4px}
.${ROOT} .gt-next{position:relative;overflow:hidden;align-self:flex-start;display:inline-flex;align-items:center;gap:10px;cursor:pointer;border:0;border-radius:12px;
  padding:clamp(7px,calc(var(--u)*1.1),12px) clamp(14px,calc(var(--u)*2),22px);font:inherit;font-weight:800;font-size:clamp(12px,calc(var(--u)*1.5),16px);color:#fff;
  background:linear-gradient(135deg,#805CFF,#5b3df0);box-shadow:0 8px 24px -10px #805cffcc,inset 0 1px 0 #ffffff33;transition:transform .15s,box-shadow .15s}
.${ROOT} .gt-next:hover{transform:translateY(-1px);box-shadow:0 10px 28px -10px #805cff}
.${ROOT} .gt-next:focus-visible{outline:2px solid #00D4FF;outline-offset:3px}
.${ROOT} .gt-next .gt-fill{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#00D4FF;transform-origin:left;transform:scaleX(0)}
.${ROOT} .gt-next span{position:relative}
.${ROOT} kbd{font-family:var(--font-sans),system-ui,sans-serif;font-size:.78em;font-weight:800;padding:1px 6px;border-radius:6px;background:#ffffff22;border:1px solid #ffffff33}
/* ---- options ---- */
.${ROOT} .gt-opts{flex:0 0 auto;display:grid;grid-template-columns:1fr 1fr;gap:clamp(6px,calc(var(--u)*1),12px)}
.${ROOT} .gt-opt{position:relative;display:flex;align-items:center;gap:clamp(7px,calc(var(--u)*1.1),12px);min-height:clamp(40px,calc(var(--u)*6.2),72px);text-align:left;cursor:pointer;
  padding:clamp(6px,calc(var(--u)*.9),12px) clamp(8px,calc(var(--u)*1.3),16px);border-radius:clamp(10px,calc(var(--u)*1.4),16px);font:inherit;color:#F7F8FC;
  font-weight:650;font-size:clamp(12.5px,calc(var(--u)*1.75),21px);line-height:1.2;background:linear-gradient(180deg,#1a2135,#161c2d);border:1px solid #252D44;
  box-shadow:inset 0 1px 0 #ffffff0a;transition:transform .16s,border-color .16s,background .2s,opacity .25s,box-shadow .2s;animation:gt-pop .42s cubic-bezier(.2,1.2,.4,1) both}
.${ROOT} .gt-opt:hover:not(:disabled){border-color:#805CFF;transform:translateY(-2px);box-shadow:0 10px 24px -14px #805cff,inset 0 1px 0 #ffffff14}
.${ROOT} .gt-opt:active:not(:disabled){transform:translateY(0) scale(.98)}
.${ROOT} .gt-opt:focus-visible{outline:2px solid #00D4FF;outline-offset:2px}
.${ROOT} .gt-opt:disabled{cursor:default}
.${ROOT} .gt-key{flex:0 0 auto;display:grid;place-items:center;width:clamp(22px,calc(var(--u)*3.2),36px);height:clamp(22px,calc(var(--u)*3.2),36px);border-radius:9px;
  font-size:.78em;font-weight:800;color:#B9A6FF;background:#805cff1f;border:1px solid #805cff55}
.${ROOT} .gt-label{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.${ROOT} .gt-mark{flex:0 0 auto;width:1.2em;height:1.2em;display:none}
.${ROOT} .gt-opt.is-correct{border-color:#22C98A;background:linear-gradient(180deg,#123a2f,#0f2c25);box-shadow:0 0 0 1px #22c98a,0 0 26px -6px #22c98a}
.${ROOT} .gt-opt.is-correct .gt-key{background:#22C98A;color:#06231a;border-color:#22C98A}
.${ROOT} .gt-opt.is-correct .gt-mark.ok{display:block;color:#5ff0b8}
.${ROOT} .gt-opt.is-wrong{border-color:#FF4D6D;background:linear-gradient(180deg,#3a1520,#2c1018);animation:gt-shake .4s both}
.${ROOT} .gt-opt.is-wrong .gt-key{background:#FF4D6D;color:#2a0710;border-color:#FF4D6D}
.${ROOT} .gt-opt.is-wrong .gt-mark.bad{display:block;color:#ff8aa0}
.${ROOT} .gt-opt.is-dim{opacity:.42}
.${ROOT} .gt-float{position:absolute;right:12px;top:-6px;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;color:#5ff0b8;font-size:clamp(13px,calc(var(--u)*2),22px);
  pointer-events:none;text-shadow:0 0 12px #22c98a;animation:gt-float 1.1s ease-out forwards}
.${ROOT} .gt-spark{position:absolute;left:50%;top:50%;width:6px;height:6px;border-radius:2px;pointer-events:none;animation:gt-spark .8s cubic-bezier(.2,.7,.3,1) forwards}
/* ---- summary ---- */
.${ROOT} .gt-summary{display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px}
.${ROOT} .is-done .gt-summary{display:flex}
.${ROOT} .is-done .gt-qwrap,.${ROOT} .is-done .gt-reveal,.${ROOT} .is-done .gt-opts{display:none}
.${ROOT} .gt-summary h3{margin:0;font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(18px,calc(var(--u)*3.4),40px)}
.${ROOT} .gt-summary p{margin:0;color:#969EB3;font-size:clamp(12px,calc(var(--u)*1.6),18px)}
/* ---- layouts ---- */
@container gtrot (min-width:700px) and (min-aspect-ratio:13/10){
  .${ROOT} .gt-stage{flex-direction:row}
  .${ROOT} .gt-card{flex:1.15 1 0}
  .${ROOT} .gt-opts{flex:1 1 0;grid-template-columns:1fr;align-content:center}
  .${ROOT} .is-done .gt-card{flex:1 1 auto}
}
@container gtrot (max-width:699px) or (max-aspect-ratio:13/10){
  .${ROOT} .gt-stage.is-revealed .gt-qwrap{display:none}
  .${ROOT} .gt-stage.is-revealed .gt-opt{min-height:34px}
  .${ROOT} .gt-watermark{width:38%;right:-8%;bottom:-24%}
}
@container gtrot (max-aspect-ratio:3/4){
  .${ROOT} .gt-app{--u:1.2cqw}
  .${ROOT} .gt-stage{justify-content:center}
  .${ROOT} .gt-card{flex:0 1 auto;min-height:34%}
  .${ROOT} .gt-opts{grid-template-columns:1fr}
  .${ROOT} .gt-opt{min-height:52px}
  .${ROOT} .gt-stage.is-revealed .gt-opt{min-height:44px}
  .${ROOT} .gt-stage.is-revealed .gt-qwrap{display:flex}
  .${ROOT} .gt-watermark{width:46%;bottom:-14%}
}
@container gtrot (max-width:520px){
  .${ROOT} .gt-pips{display:none}
  .${ROOT} .gt-brand .gt-title{display:none}
  .${ROOT} .gt-top{justify-content:space-between}
}
@container gtrot (max-height:420px){
  .${ROOT} .gt-watermark{display:none}
}
/* ---- globe art ---- */
.${ROOT} .gt-globe-land{animation:gt-spin 14s linear infinite}
.${ROOT} .gt-watermark .gt-globe-land{animation-duration:40s}
.${ROOT} .gt-plane{transform-origin:50px 50px;animation:gt-orbit 5s linear infinite}
.${ROOT} .gt-globe-halo{animation:gt-halo 3s ease-in-out infinite}
@keyframes gt-spin{from{transform:translateX(0)}to{transform:translateX(-100px)}}
@keyframes gt-orbit{from{transform:rotate(0)}to{transform:rotate(360deg)}}
@keyframes gt-halo{0%,100%{opacity:.12}50%{opacity:.3}}
@keyframes gt-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.25)}}
@keyframes gt-bump{0%{transform:scale(1)}40%{transform:scale(1.18)}100%{transform:scale(1)}}
@keyframes gt-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes gt-pop{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}
@keyframes gt-shake{0%,100%{transform:none}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
@keyframes gt-float{0%{opacity:0;transform:translateY(6px)}15%{opacity:1}100%{opacity:0;transform:translateY(-34px)}}
@keyframes gt-spark{from{opacity:1;transform:translate(-50%,-50%) rotate(0)}to{opacity:0;transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) rotate(220deg)}}
@media (prefers-reduced-motion:reduce){.${ROOT} *{animation-duration:.01ms!important;animation-iteration-count:1!important}}
`;

const FLAME = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.2 1.6 1 2.6 2 3 0-3.5-1-6 1-9.5z"/></svg>`;
const CHECK = `<svg class="gt-mark ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`;
const CROSS = `<svg class="gt-mark bad" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const KEYS = "ABCDEF";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Render a prompt where **text** marks the highlighted subject, without using innerHTML for data. */
function renderPrompt(target: HTMLElement, prompt: string) {
  target.textContent = "";
  prompt.split("**").forEach((part, i) => {
    if (!part) return;
    target.appendChild(i % 2 ? el("em", undefined, part) : document.createTextNode(part));
  });
}

function create(ctx: GameContext): GameInstance {
  const level = (ctx.difficulty in LEVEL ? ctx.difficulty : "NORMAL") as Level;
  const cfg = LEVEL[level];
  const uid = `gt${Math.random().toString(36).slice(2, 8)}`;

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  /* ---------- DOM ---------- */
  const root = el("div", ROOT);
  root.setAttribute("role", "application");
  root.setAttribute("aria-label", "Globe Trotter geography quiz");
  root.appendChild(el("div", "gt-grid"));
  const app = el("div", "gt-app");
  root.appendChild(app);

  const top = el("div", "gt-top");
  const brand = el("div", "gt-brand");
  const globe = el("div", "gt-globe");
  globe.innerHTML = globeSvg(`${uid}a`, true);
  const brandText = el("div");
  brandText.append(el("div", "gt-title", "Globe Trotter"));
  const roundEl = el("div", "gt-round");
  brandText.append(roundEl);
  brand.append(globe, brandText);
  const pips = el("div", "gt-pips");
  const pipEls: HTMLElement[] = [];
  for (let i = 0; i < ROUNDS; i++) { const p = el("span", "gt-pip"); pipEls.push(p); pips.append(p); }
  const stats = el("div", "gt-stats");
  const streakBox = el("div", "gt-stat gt-streak is-cold");
  streakBox.append(el("small", undefined, "Streak"));
  const streakVal = el("strong");
  streakBox.append(streakVal);
  const scoreBox = el("div", "gt-stat");
  scoreBox.append(el("small", undefined, "Score"));
  const scoreVal = el("strong", undefined, "0");
  scoreBox.append(scoreVal);
  stats.append(streakBox, scoreBox);
  top.append(brand, pips, stats);

  const timer = el("div", "gt-timer");
  timer.setAttribute("role", "progressbar");
  timer.setAttribute("aria-label", "Time left");
  const timerFill = el("i");
  timer.append(timerFill);

  const stage = el("div", "gt-stage");
  const card = el("section", "gt-card");
  const watermark = el("div", "gt-watermark");
  watermark.innerHTML = globeSvg(`${uid}b`, false);
  const qwrap = el("div", "gt-qwrap");
  const headRow = el("div", "gt-headrow");
  const chip = el("span", "gt-chip");
  const clock = el("span", "gt-clock gt-time");
  headRow.append(chip, clock);
  const qText = el("h2", "gt-q");
  qText.setAttribute("aria-live", "polite");
  qwrap.append(headRow, qText);

  const reveal = el("div", "gt-reveal");
  reveal.setAttribute("aria-live", "polite");
  const verdict = el("div", "gt-verdict");
  const dyk = el("p", "gt-dyk");
  const nextBtn = el("button", "gt-next");
  nextBtn.type = "button";
  const nextLabel = el("span", undefined, "Continue");
  const nextKbd = el("kbd", undefined, "Enter");
  const nextFill = el("i", "gt-fill");
  nextBtn.append(nextLabel, nextKbd, nextFill);
  reveal.append(verdict, dyk, nextBtn);

  const summary = el("div", "gt-summary");
  const sumTitle = el("h3");
  const sumText = el("p");
  summary.append(sumTitle, sumText);

  card.append(watermark, qwrap, reveal, summary);
  const opts = el("div", "gt-opts");
  stage.append(card, opts);
  app.append(top, timer, stage);
  ctx.container.appendChild(root);

  /* ---------- state ---------- */
  let run: Question[] = [];
  let round = 0;
  let phase: Phase = "idle";
  let phaseT = 0;
  let remaining = cfg.seconds;
  let lastTick = 0;
  let score = 0;
  let shownScore = 0;
  let streak = 0;
  let correct = 0;
  let results: (boolean | null)[] = [];
  let optButtons: HTMLButtonElement[] = [];
  let paused = false;
  let finished = false;
  let raf = 0;
  let last = 0;
  const timeouts = new Set<number>();

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timeouts.delete(id); fn(); }, ms);
    timeouts.add(id);
  };

  function bump(node: HTMLElement) {
    node.classList.remove("gt-bump");
    void node.offsetWidth;
    node.classList.add("gt-bump");
  }

  function renderStreak() {
    const m = multiplierFor(streak);
    streakBox.classList.toggle("is-cold", streak < 3);
    streakVal.innerHTML = FLAME;
    streakVal.append(document.createTextNode(String(streak)));
    if (m > 1) streakVal.append(el("span", "gt-mult", `×${m}`));
  }

  function renderPips() {
    pipEls.forEach((p, i) => {
      p.className = "gt-pip" + (results[i] === true ? " is-ok" : results[i] === false ? " is-bad" : i === round && phase !== "done" ? " is-now" : "");
    });
  }

  function renderRound() {
    roundEl.innerHTML = "";
    roundEl.append(document.createTextNode("Round "), el("b", undefined, String(Math.min(round + 1, ROUNDS))), document.createTextNode(` / ${ROUNDS}`));
  }

  function setTimerVisual() {
    const f = Math.max(0, Math.min(1, remaining / cfg.seconds));
    timerFill.style.transform = `scaleX(${f})`;
    const low = phase === "question" && remaining <= 3.5;
    timer.classList.toggle("is-low", low);
    clock.classList.toggle("is-low", low);
    clock.textContent = `${Math.max(0, remaining).toFixed(1)}s`;
    timer.setAttribute("aria-valuenow", String(Math.ceil(remaining)));
  }

  function showQuestion() {
    const q = run[round];
    phase = "intro";
    phaseT = 0;
    remaining = cfg.seconds;
    lastTick = Math.ceil(cfg.seconds);
    stage.classList.remove("is-revealed");
    card.style.setProperty("--tc", TYPE_COLOR[q.type]);
    chip.textContent = q.chip;
    renderPrompt(qText, q.prompt);
    qText.classList.remove("gt-enter");
    void qText.offsetWidth;
    qText.classList.add("gt-enter");
    opts.innerHTML = "";
    optButtons = q.options.map((text, i) => {
      const b = el("button", "gt-opt");
      b.type = "button";
      b.style.animationDelay = `${0.05 + i * 0.06}s`;
      b.setAttribute("aria-label", `${KEYS[i]}: ${text}`);
      b.append(el("span", "gt-key", KEYS[i]), el("span", "gt-label", text));
      b.insertAdjacentHTML("beforeend", CHECK + CROSS);
      b.addEventListener("click", () => choose(i));
      opts.append(b);
      return b;
    });
    renderRound();
    renderPips();
    setTimerVisual();
    ctx.sound.play("whoosh");
  }

  function sparks(target: HTMLElement) {
    const colors = ["#22C98A", "#00D4FF", "#805CFF", "#FFB547", "#5ff0b8"];
    for (let i = 0; i < 14; i++) {
      const s = el("i", "gt-spark");
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
      const d = 40 + Math.random() * 50;
      s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      s.style.setProperty("--dy", `${Math.sin(a) * d * 0.6}px`);
      s.style.background = colors[i % colors.length];
      target.append(s);
      later(() => s.remove(), 900);
    }
  }

  function choose(i: number | null) {
    if (paused || finished || phase !== "question") return;
    const q = run[round];
    if (i !== null && (i < 0 || i >= q.options.length)) return;
    const ok = i === q.answer;
    phase = "reveal";
    phaseT = 0;
    results[round] = ok;
    let points = 0;
    let bonus = 0;
    if (ok) {
      streak += 1;
      correct += 1;
      bonus = Math.round((100 * Math.max(0, remaining)) / cfg.seconds);
      points = Math.round((100 + bonus) * multiplierFor(streak));
      score += points;
      ctx.reportScore(score);
    } else {
      streak = 0;
    }

    optButtons.forEach((b, j) => {
      b.disabled = true;
      b.style.animation = "none";
      if (j === q.answer) b.classList.add("is-correct");
      else if (j === i) { b.classList.add("is-wrong"); b.style.animation = ""; b.style.animationDelay = "0s"; }
      else b.classList.add("is-dim");
    });

    verdict.className = "gt-verdict " + (ok ? "ok" : i === null ? "late" : "bad");
    verdict.textContent = "";
    const answer = q.options[q.answer];
    if (ok) {
      verdict.append(document.createTextNode("Correct!"), el("span", "gt-pts", `+${points}`));
      const m = multiplierFor(streak);
      verdict.append(el("span", "gt-break", `100 + ${bonus} speed${m > 1 ? ` · streak ×${m}` : ""}`));
      const target = optButtons[q.answer];
      target.append(el("span", "gt-float", `+${points}`));
      sparks(target);
      ctx.sound.play("coin");
      if (streak === 3 || streak === 5 || streak === 8) later(() => ctx.sound.play("combo"), 160);
      bump(scoreBox);
      if (streak >= 3) bump(streakBox);
    } else {
      verdict.append(document.createTextNode(i === null ? "Time's up!" : "Not quite"), el("span", "gt-ans", `Answer: ${answer}`));
      ctx.sound.play(i === null ? "thud" : "error");
    }
    dyk.textContent = "";
    dyk.append(el("b", undefined, "Did you know?"), document.createTextNode(q.fact));
    nextLabel.textContent = round === ROUNDS - 1 ? "See results" : "Continue";
    nextFill.style.transform = "scaleX(0)";
    stage.classList.add("is-revealed");
    renderStreak();
    renderPips();
    setTimerVisual();
    nextBtn.focus({ preventScroll: true });
  }

  function advance() {
    if (paused || finished || phase !== "reveal" || phaseT < MIN_REVEAL) return;
    ctx.sound.play("click");
    round += 1;
    if (round >= ROUNDS) return finish();
    showQuestion();
  }

  function finish() {
    if (finished) return;
    finished = true;
    phase = "done";
    cancelAnimationFrame(raf);
    raf = 0;
    const won = correct >= WIN_AT;
    stage.classList.remove("is-revealed");
    stage.classList.add("is-done");
    card.style.setProperty("--tc", won ? "#22C98A" : "#FF4D6D");
    sumTitle.textContent = won ? "Journey complete!" : "Journey's end";
    sumText.textContent = `${correct} of ${ROUNDS} correct · ${score.toLocaleString()} points`;
    opts.innerHTML = "";
    renderRound();
    renderPips();
    scoreVal.textContent = score.toLocaleString();
    ctx.sound.play(won ? "win" : "lose");
    ctx.reportScore(score);
    ctx.gameOver({ score, won });
  }

  /* ---------- loop ---------- */
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (paused) return;
    phaseT += dt;
    if (phase === "intro" && phaseT >= INTRO) { phase = "question"; phaseT = 0; }
    else if (phase === "question") {
      remaining -= dt;
      const whole = Math.ceil(remaining);
      if (whole < lastTick) {
        lastTick = whole;
        if (whole <= 3 && whole >= 1) ctx.sound.play("tick");
      }
      if (remaining <= 0) { remaining = 0; choose(null); }
      setTimerVisual();
    } else if (phase === "reveal") {
      nextFill.style.transform = `scaleX(${Math.min(1, phaseT / AUTO_CONTINUE)})`;
      if (phaseT >= AUTO_CONTINUE) advance();
    }
    if (shownScore !== score) {
      shownScore += Math.ceil((score - shownScore) * 0.18);
      if (Math.abs(score - shownScore) < 2) shownScore = score;
      scoreVal.textContent = shownScore.toLocaleString();
    }
  }

  function startLoop() {
    cancelAnimationFrame(raf);
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------- input ---------- */
  function onKey(e: KeyboardEvent) {
    if (paused || finished || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const k = e.key;
    if (phase === "reveal" && (k === "Enter" || k === " ")) {
      e.preventDefault();
      advance();
      return;
    }
    if (phase !== "question" && phase !== "intro") return;
    let idx = -1;
    if (/^[1-6]$/.test(k)) idx = Number(k) - 1;
    else if (/^[a-fA-F]$/.test(k)) idx = KEYS.indexOf(k.toUpperCase());
    if (idx >= 0 && idx < run[round].options.length) {
      e.preventDefault();
      choose(idx);
    }
  }
  window.addEventListener("keydown", onKey);
  nextBtn.addEventListener("click", () => advance());

  /* ---------- lifecycle ---------- */
  function reset() {
    run = makeRun(level);
    round = 0;
    score = 0;
    shownScore = 0;
    streak = 0;
    correct = 0;
    results = Array(ROUNDS).fill(null);
    finished = false;
    paused = false;
    root.classList.remove("is-paused");
    stage.classList.remove("is-done", "is-revealed");
    scoreVal.textContent = "0";
    for (const id of timeouts) window.clearTimeout(id);
    timeouts.clear();
    renderStreak();
    ctx.reportScore(0);
  }

  // Pre-start view (behind the launcher's countdown): show the board without a live question.
  results = Array(ROUNDS).fill(null);
  renderRound();
  renderPips();
  renderStreak();
  chip.textContent = "Ready";
  card.style.setProperty("--tc", "#805CFF");
  renderPrompt(qText, `**12 rounds** around the world. Pick fast for a speed bonus and build a streak!`);
  remaining = cfg.seconds;
  setTimerVisual();

  return {
    start() {
      reset();
      showQuestion();
      startLoop();
    },
    pause() {
      paused = true;
      root.classList.add("is-paused");
    },
    resume() {
      if (!paused) return;
      paused = false;
      root.classList.remove("is-paused");
      last = performance.now();
    },
    restart() {
      reset();
      showQuestion();
      startLoop();
    },
    destroy() {
      finished = true;
      cancelAnimationFrame(raf);
      for (const id of timeouts) window.clearTimeout(id);
      timeouts.clear();
      window.removeEventListener("keydown", onKey);
      root.remove();
      style.remove();
    },
  };
}

const mod: GameModule = { create };
export default mod;
