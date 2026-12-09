/** Scoped stylesheet for Word Forge. Every selector is prefixed with `.pn-wforge`. */
export const CSS = `
.pn-wforge{--bg:#090B14;--bg2:#101525;--card:#171D2E;--line:#252D44;--violet:#805CFF;--cyan:#00D4FF;--ok:#22C98A;--bad:#FF4D6D;--warn:#FFB547;--fire:#FF8A3D;--text:#F7F8FC;--muted:#969EB3;
  position:relative;width:100%;height:100%;overflow:hidden;container-type:size;color:var(--text);font-family:var(--font-sans),system-ui,sans-serif;
  background:radial-gradient(120% 70% at 50% 108%,rgba(255,138,61,.22),transparent 55%),radial-gradient(80% 60% at 15% -10%,rgba(128,92,255,.20),transparent 60%),radial-gradient(70% 60% at 100% 0%,rgba(0,212,255,.10),transparent 60%),linear-gradient(180deg,var(--bg2),var(--bg));
  user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.pn-wforge *{box-sizing:border-box}
.pn-wforge.is-paused *,.pn-wforge.is-paused *::before,.pn-wforge.is-paused *::after{animation-play-state:paused!important}
.pn-wforge .wf-embers{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.pn-wforge .wf-ember{position:absolute;bottom:-10px;width:4px;height:4px;border-radius:50%;background:#FFC27A;box-shadow:0 0 8px 2px rgba(255,138,61,.8);opacity:0;animation:wf-rise linear infinite}
@keyframes wf-rise{0%{transform:translate(0,0) scale(1);opacity:0}10%{opacity:.9}100%{transform:translate(var(--dx),-105cqh) scale(.3);opacity:0}}
.pn-wforge .wf-wrap{position:relative;height:100%;display:flex;flex-direction:column;gap:clamp(6px,1.6cqh,14px);padding:clamp(8px,2.2cqh,22px) clamp(10px,2.6cqw,34px)}

/* HUD */
.pn-wforge .wf-hud{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:0}
.pn-wforge .wf-prog{display:flex;align-items:center;gap:clamp(6px,1.2cqw,14px);min-width:0}
.pn-wforge .wf-lbl{font-size:clamp(9px,1.15cqw,12px);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:600}
.pn-wforge .wf-big{font-family:var(--font-display),system-ui,sans-serif;font-weight:700;font-size:clamp(13px,1.9cqw,22px);font-variant-numeric:tabular-nums;line-height:1.1}
.pn-wforge .wf-pips{display:flex;gap:clamp(3px,.6cqw,7px)}
.pn-wforge .wf-pip{width:clamp(7px,1.15cqw,13px);height:clamp(7px,1.15cqw,13px);border-radius:4px;background:#232a40;border:1px solid #2c3550;transition:all .3s}
.pn-wforge .wf-pip.cur{background:var(--violet);border-color:#a58cff;box-shadow:0 0 10px rgba(128,92,255,.9);transform:scale(1.15)}
.pn-wforge .wf-pip.ok{background:var(--ok);border-color:#5fe3b0;box-shadow:0 0 8px rgba(34,201,138,.6)}
.pn-wforge .wf-pip.miss{background:rgba(255,77,109,.55);border-color:var(--bad)}
.pn-wforge .wf-stats{display:flex;gap:clamp(8px,2cqw,26px);text-align:right}

/* Card */
.pn-wforge .wf-card{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;gap:clamp(4px,1.2cqh,12px);
  border-radius:clamp(14px,2cqw,24px);border:1px solid var(--line);background:linear-gradient(180deg,rgba(23,29,46,.92),rgba(16,21,37,.92));
  box-shadow:0 20px 60px -30px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.04);padding:clamp(8px,2cqh,22px) clamp(8px,2cqw,26px)}
.pn-wforge .wf-meta{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:clamp(6px,1cqw,12px)}
.pn-wforge .wf-chip{display:inline-flex;align-items:center;gap:8px;border-radius:999px;padding:clamp(3px,.7cqh,7px) clamp(10px,1.4cqw,16px);font-size:clamp(11px,1.45cqw,16px);border:1px solid var(--line);background:rgba(9,11,20,.55);white-space:nowrap}
.pn-wforge .wf-chip b{font-family:var(--font-display),system-ui,sans-serif;font-weight:700;letter-spacing:.02em}
.pn-wforge .wf-chip.cat{border-color:rgba(0,212,255,.45);box-shadow:0 0 18px -6px rgba(0,212,255,.6)}
.pn-wforge .wf-chip.cat b{color:#7FE9FF}
.pn-wforge .wf-chip .wf-lbl{font-size:clamp(8px,1cqw,11px)}
.pn-wforge .wf-timer{width:min(100%,640px);display:flex;align-items:center;gap:10px}
.pn-wforge .wf-bar{flex:1;height:clamp(5px,1cqh,9px);border-radius:99px;background:#1f2638;overflow:hidden;border:1px solid #262f47}
.pn-wforge .wf-fill{height:100%;width:100%;border-radius:99px;background:linear-gradient(90deg,var(--violet),var(--cyan));box-shadow:0 0 12px rgba(0,212,255,.6);transform-origin:left center}
.pn-wforge .wf-timer.warn .wf-fill{background:linear-gradient(90deg,#ff9a3d,var(--warn));box-shadow:0 0 12px rgba(255,181,71,.7)}
.pn-wforge .wf-timer.crit .wf-fill{background:linear-gradient(90deg,#ff3d64,var(--bad));box-shadow:0 0 14px rgba(255,77,109,.9)}
.pn-wforge .wf-secs{min-width:3.2em;text-align:right;font-family:var(--font-display),system-ui,sans-serif;font-weight:700;font-size:clamp(12px,1.7cqw,20px);font-variant-numeric:tabular-nums}
.pn-wforge .wf-timer.crit .wf-secs{color:var(--bad);animation:wf-pulse .5s ease-in-out infinite alternate}
@keyframes wf-pulse{to{transform:scale(1.12)}}

/* Tiles, slots, sockets */
.pn-wforge .wf-row{display:flex;justify-content:center;gap:calc(var(--ts) * .14)}
.pn-wforge .wf-board{--ts:min(calc((100cqw - 80px) / (var(--n) * 1.2)),15cqh,84px);display:flex;flex-direction:column;align-items:center;gap:clamp(6px,2.2cqh,22px)}
.pn-wforge .wf-slot,.pn-wforge .wf-sock{position:relative;width:var(--ts);height:var(--ts);border-radius:calc(var(--ts) * .2);flex:none}
.pn-wforge .wf-slot{background:linear-gradient(180deg,rgba(6,8,15,.85),rgba(14,18,31,.85));border:1px solid #2a3350;box-shadow:inset 0 3px 8px rgba(0,0,0,.6)}
.pn-wforge .wf-slot.next::after{content:"";position:absolute;left:22%;right:22%;bottom:12%;height:3px;border-radius:3px;background:var(--violet);box-shadow:0 0 10px var(--violet);animation:wf-caret 1s ease-in-out infinite}
@keyframes wf-caret{50%{opacity:.25}}
.pn-wforge .wf-sock{border:1px dashed rgba(150,158,179,.2)}
.pn-wforge .wf-tile{position:absolute;inset:0;display:grid;place-items:center;border-radius:inherit;cursor:pointer;padding:0;font:inherit;color:var(--text);
  font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:calc(var(--ts) * .5);line-height:1;text-shadow:0 0 12px rgba(0,212,255,.55);
  background:linear-gradient(180deg,#352c64 0%,#231d45 55%,#1b1638 100%);border:1px solid rgba(150,120,255,.6);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -3px 0 rgba(0,0,0,.35),0 0 16px -2px rgba(128,92,255,.55),0 calc(var(--ts) * .06) 0 #0c0a1a;
  transition:transform .14s ease,box-shadow .2s,border-color .2s,background .25s}
.pn-wforge .wf-tile:hover{transform:translateY(-2px);border-color:var(--cyan)}
.pn-wforge .wf-tile:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
.pn-wforge .wf-slot .wf-tile{background:linear-gradient(180deg,#5a3a17 0%,#3a240d 60%,#2a1a0a 100%);border-color:rgba(255,181,71,.85);text-shadow:0 0 14px rgba(255,170,80,.9);
  box-shadow:inset 0 1px 0 rgba(255,230,180,.35),inset 0 -3px 0 rgba(0,0,0,.35),0 0 20px -3px rgba(255,138,61,.75)}
.pn-wforge .wf-slot .wf-tile.lock{cursor:default;background:linear-gradient(180deg,#0f4a5c,#0a2f3c);border-color:var(--cyan);text-shadow:0 0 14px rgba(0,212,255,.9);box-shadow:inset 0 1px 0 rgba(200,250,255,.3),0 0 20px -3px rgba(0,212,255,.8)}
.pn-wforge .wf-slot .wf-tile.lock::after{content:"";position:absolute;top:8%;right:8%;width:calc(var(--ts) * .1);height:calc(var(--ts) * .1);border-radius:50%;background:var(--cyan);box-shadow:0 0 6px var(--cyan)}
.pn-wforge .wf-tile.pop{animation:wf-pop .22s cubic-bezier(.2,1.6,.4,1)}
@keyframes wf-pop{0%{transform:scale(.6) translateY(6px);opacity:.4}100%{transform:none;opacity:1}}
.pn-wforge .wf-slots.shake{animation:wf-shake .42s cubic-bezier(.36,.07,.19,.97)}
.pn-wforge .wf-slots.shake .wf-tile{border-color:var(--bad);background:linear-gradient(180deg,#5c1626,#3a0d18);text-shadow:0 0 12px rgba(255,77,109,.9);box-shadow:0 0 22px -3px rgba(255,77,109,.9)}
@keyframes wf-shake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(5px)}30%,50%,70%{transform:translateX(-9px)}40%,60%{transform:translateX(9px)}}
.pn-wforge .wf-slots.win .wf-tile{border-color:var(--ok);background:linear-gradient(180deg,#14694a,#0b3d2b);text-shadow:0 0 16px rgba(120,255,200,.95);box-shadow:0 0 26px -2px rgba(34,201,138,.95);animation:wf-forge .5s ease both;animation-delay:calc(var(--i) * 45ms)}
@keyframes wf-forge{0%{transform:none}40%{transform:translateY(-12%) scale(1.1)}100%{transform:none}}

/* Anvil under the tile pool */
.pn-wforge .wf-anvil{position:relative;padding:0 calc(var(--ts) * .5) calc(var(--ts) * .42)}
.pn-wforge .wf-anvil::before{content:"";position:absolute;left:0;right:0;bottom:calc(var(--ts) * .08);height:calc(var(--ts) * .38);border-radius:calc(var(--ts) * .12) calc(var(--ts) * .12) calc(var(--ts) * .3) calc(var(--ts) * .3);
  background:linear-gradient(180deg,#5b6585 0%,#323a55 30%,#1b2034 100%);box-shadow:inset 0 2px 0 rgba(255,255,255,.25),0 10px 30px -6px rgba(255,138,61,.55)}
.pn-wforge .wf-anvil::after{content:"";position:absolute;left:12%;right:12%;bottom:calc(var(--ts) * -.35);height:calc(var(--ts) * .5);background:radial-gradient(50% 60% at 50% 30%,rgba(255,138,61,.45),transparent 75%);filter:blur(6px);pointer-events:none}
.pn-wforge .wf-anvil .wf-row{position:relative;z-index:1}

/* Message + actions */
.pn-wforge .wf-msg{min-height:1.4em;font-size:clamp(11px,1.45cqw,15px);color:var(--muted);text-align:center;transition:color .2s}
.pn-wforge .wf-msg.bad{color:var(--bad)}.pn-wforge .wf-msg.good{color:var(--ok)}.pn-wforge .wf-msg.info{color:#7FE9FF}
.pn-wforge .wf-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:clamp(5px,1cqw,12px)}
.pn-wforge .wf-btn{display:inline-flex;align-items:center;gap:8px;border-radius:12px;border:1px solid var(--line);background:rgba(23,29,46,.9);color:var(--text);cursor:pointer;
  font:600 clamp(11px,1.4cqw,15px)/1 var(--font-sans),system-ui,sans-serif;padding:clamp(7px,1.4cqh,12px) clamp(10px,1.6cqw,18px);min-height:34px;transition:transform .12s,border-color .2s,background .2s,opacity .2s}
.pn-wforge .wf-btn:hover:not(:disabled){border-color:#3a4566;background:#1d2438;transform:translateY(-1px)}
.pn-wforge .wf-btn:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
.pn-wforge .wf-btn:disabled{opacity:.4;cursor:not-allowed}
.pn-wforge .wf-btn kbd{font:600 10px/1 var(--font-sans),system-ui,sans-serif;color:var(--muted);border:1px solid #333d5a;border-bottom-width:2px;border-radius:5px;padding:3px 5px;background:#10152a}
.pn-wforge .wf-btn.hint{border-color:rgba(0,212,255,.35)}
.pn-wforge .wf-btn .cost{color:var(--warn);font-size:.85em}
.pn-wforge .wf-btn.go{border:0;background:linear-gradient(135deg,#8f6bff,#5d3df0);box-shadow:0 8px 22px -8px rgba(128,92,255,.9)}
.pn-wforge .wf-btn.go:hover:not(:disabled){background:linear-gradient(135deg,#a283ff,#6a4bff)}
.pn-wforge .wf-btn.go kbd{color:#e8e2ff;border-color:rgba(255,255,255,.3);background:rgba(0,0,0,.2)}
@container (max-width:640px){.pn-wforge .wf-btn kbd{display:none}.pn-wforge .wf-hide-sm{display:none}}
@container (max-height:420px){.pn-wforge .wf-msg{min-height:1.1em}}

/* Sparks + floating score */
.pn-wforge .wf-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5}
.pn-wforge .wf-spark{position:absolute;width:5px;height:5px;border-radius:50%;background:#FFE3A6;box-shadow:0 0 10px 2px rgba(255,160,60,.9);animation:wf-spark .75s cubic-bezier(.15,.7,.3,1) forwards}
@keyframes wf-spark{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(.2);opacity:0}}
.pn-wforge .wf-float{position:absolute;transform:translate(-50%,-50%);font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(18px,3.2cqw,38px);color:var(--ok);text-shadow:0 0 18px rgba(34,201,138,.8);animation:wf-float 1.1s ease-out forwards}
@keyframes wf-float{0%{opacity:0;transform:translate(-50%,-20%) scale(.7)}20%{opacity:1;transform:translate(-50%,-60%) scale(1.1)}100%{opacity:0;transform:translate(-50%,-190%) scale(1)}}

/* Reveal panel */
.pn-wforge .wf-reveal{position:absolute;inset:0;z-index:4;display:none;flex-direction:column;align-items:center;justify-content:center;gap:clamp(6px,1.8cqh,16px);text-align:center;cursor:pointer;
  border-radius:inherit;background:radial-gradient(70% 80% at 50% 40%,rgba(23,29,46,.96),rgba(9,11,20,.97));backdrop-filter:blur(4px);padding:12px}
.pn-wforge .wf-reveal.show{display:flex;animation:wf-in .35s ease both}
.pn-wforge .wf-reveal.show.late{animation-delay:.5s}
@keyframes wf-in{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}
.pn-wforge .wf-rtitle{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;letter-spacing:.2em;text-transform:uppercase;font-size:clamp(12px,1.7cqw,18px)}
.pn-wforge .wf-rtitle.good{color:var(--ok);text-shadow:0 0 16px rgba(34,201,138,.7)}.pn-wforge .wf-rtitle.bad{color:var(--bad)}.pn-wforge .wf-rtitle.skip{color:var(--muted)}
.pn-wforge .wf-rword{--ts:min(calc((100cqw - 80px) / (var(--n) * 1.2)),13cqh,70px);display:flex;gap:calc(var(--ts) * .12)}
.pn-wforge .wf-rl{width:var(--ts);height:var(--ts);border-radius:calc(var(--ts) * .2);display:grid;place-items:center;font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:calc(var(--ts) * .5);
  background:linear-gradient(180deg,#352c64,#1b1638);border:1px solid rgba(150,120,255,.6);box-shadow:0 0 16px -3px rgba(128,92,255,.6);animation:wf-flip .45s ease both;animation-delay:calc(var(--i) * 60ms + var(--d,0s))}
.pn-wforge .wf-rword.good .wf-rl{background:linear-gradient(180deg,#14694a,#0b3d2b);border-color:var(--ok);box-shadow:0 0 20px -3px rgba(34,201,138,.8)}
@keyframes wf-flip{from{transform:rotateX(90deg);opacity:0}to{transform:none;opacity:1}}
.pn-wforge .wf-rcat{color:var(--muted);font-size:clamp(11px,1.5cqw,16px)}.pn-wforge .wf-rcat b{color:#7FE9FF}
.pn-wforge .wf-alt{color:var(--warn);font-size:clamp(11px,1.3cqw,14px)}
.pn-wforge .wf-break{display:grid;grid-template-columns:auto auto;gap:2px 18px;font-size:clamp(11px,1.35cqw,15px);color:var(--muted);font-variant-numeric:tabular-nums}
.pn-wforge .wf-break span:nth-child(even){text-align:right;color:var(--text)}
.pn-wforge .wf-break .neg{color:var(--warn)!important}
.pn-wforge .wf-rtotal{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(20px,3.6cqw,42px);font-variant-numeric:tabular-nums}
.pn-wforge .wf-rtotal.zero{color:var(--muted)}.pn-wforge .wf-rtotal.pos{color:var(--ok);text-shadow:0 0 20px rgba(34,201,138,.6)}
.pn-wforge .wf-next{position:relative;overflow:hidden}
.pn-wforge .wf-next i{position:absolute;left:0;bottom:0;height:3px;width:100%;background:rgba(255,255,255,.75);transform-origin:left;transform:scaleX(0)}
@container (max-height:420px){.pn-wforge .wf-break{display:none}}
`;
