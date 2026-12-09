/** Scoped CSS for Mind Quest. Every selector starts with `.pn-mindquest`; injected once, removed on destroy. */
export const CSS = `
.pn-mindquest{--bg:#090B14;--bg2:#101525;--card:#171D2E;--line:#252D44;--violet:#805CFF;--cyan:#00D4FF;--ok:#22C98A;--bad:#FF4D6D;--warn:#FFB547;--text:#F7F8FC;--muted:#969EB3;--topic:#805CFF;
  position:absolute;inset:0;overflow:hidden;container-type:size;color:var(--text);
  font-family:var(--font-sans),system-ui,sans-serif;outline:none;
  background:radial-gradient(120% 90% at 50% -10%,#151b33 0%,rgba(9,11,20,.96) 55%),var(--bg);
  -webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.pn-mindquest *,.pn-mindquest *::before,.pn-mindquest *::after{box-sizing:border-box}
.pn-mindquest.is-paused *,.pn-mindquest.is-paused *::before,.pn-mindquest.is-paused *::after{animation-play-state:paused!important}
.pn-mindquest .mq-orb{position:absolute;border-radius:50%;pointer-events:none}
.pn-mindquest .mq-orb-a{width:46cqw;height:46cqw;left:-14cqw;top:-22cqw;background:radial-gradient(closest-side,color-mix(in srgb,var(--topic) 30%,transparent),transparent);animation:mq-float 14s ease-in-out infinite}
.pn-mindquest .mq-orb-b{width:38cqw;height:38cqw;right:-12cqw;bottom:-20cqw;background:radial-gradient(closest-side,rgba(0,212,255,.14),transparent);animation:mq-float 18s ease-in-out infinite reverse}
.pn-mindquest .mq-inner{position:relative;z-index:1;height:100%;width:100%;max-width:1240px;margin:0 auto;display:flex;flex-direction:column;
  gap:clamp(6px,1.8cqh,16px);padding:clamp(8px,2.4cqh,24px) clamp(10px,2.4cqw,32px)}
.pn-mindquest kbd{font-family:var(--font-display),system-ui,sans-serif;font-weight:700;font-size:.78em;line-height:1;display:inline-grid;place-items:center;
  min-width:1.7em;height:1.7em;padding:0 .4em;border-radius:.45em;background:#202842;border:1px solid #2f3957;border-bottom-width:2px;color:#c9cfe0}

/* HUD */
.pn-mindquest .mq-hud{display:flex;align-items:center;gap:clamp(8px,2cqw,24px);flex:0 0 auto}
.pn-mindquest .mq-prog{flex:1;min-width:0;display:flex;flex-direction:column;gap:clamp(4px,.9cqh,8px)}
.pn-mindquest .mq-prog-label{font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(11px,min(1.5cqw,2.6cqh),16px);color:var(--muted);letter-spacing:.02em}
.pn-mindquest .mq-prog-label span{text-transform:uppercase;font-size:.82em;letter-spacing:.12em}
.pn-mindquest .mq-prog-label b{color:var(--text);font-size:1.25em;margin-left:.2em}
.pn-mindquest .mq-prog-label em{font-style:normal;margin-left:.25em}
.pn-mindquest .mq-segs{display:flex;gap:clamp(2px,.4cqw,5px)}
.pn-mindquest .mq-seg{flex:1;height:clamp(5px,1.1cqh,8px);border-radius:99px;background:var(--line);transition:background .35s,box-shadow .35s}
.pn-mindquest .mq-seg.is-ok{background:var(--ok);box-shadow:0 0 10px rgba(34,201,138,.55)}
.pn-mindquest .mq-seg.is-bad{background:var(--bad);box-shadow:0 0 10px rgba(255,77,109,.45)}
.pn-mindquest .mq-seg.is-cur{background:linear-gradient(90deg,var(--violet),var(--cyan));animation:mq-pulse 1.4s ease-in-out infinite}
.pn-mindquest .mq-stats{display:flex;gap:clamp(4px,1cqw,10px);flex:0 0 auto}
.pn-mindquest .mq-stat{display:flex;align-items:center;gap:.35em;height:clamp(28px,6cqh,44px);padding:0 clamp(8px,1.2cqw,14px);border-radius:12px;
  background:rgba(23,29,46,.85);border:1px solid var(--line);font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(12px,min(1.6cqw,2.8cqh),18px);font-variant-numeric:tabular-nums}
.pn-mindquest .mq-stat svg{width:1.1em;height:1.1em;flex:0 0 auto}
.pn-mindquest .mq-streak{color:var(--muted);transition:color .3s,border-color .3s,box-shadow .3s}
.pn-mindquest .mq-streak b{color:var(--text)}
.pn-mindquest .mq-mult{font-size:.78em;padding:.15em .45em;border-radius:6px;background:#232b44;color:var(--muted)}
.pn-mindquest .mq-streak.is-hot{color:var(--warn);border-color:rgba(255,181,71,.45);box-shadow:0 0 18px -4px rgba(255,181,71,.55)}
.pn-mindquest .mq-streak.is-hot svg{animation:mq-flicker .9s ease-in-out infinite}
.pn-mindquest .mq-streak.is-hot .mq-mult{background:rgba(255,181,71,.18);color:var(--warn)}
.pn-mindquest .mq-correct{color:var(--ok)}
.pn-mindquest .mq-correct b{color:var(--text)}
.pn-mindquest .mq-score span{font-family:var(--font-sans),system-ui,sans-serif;font-size:.62em;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.pn-mindquest .mq-score b{min-width:3.2em;text-align:right}

/* Main */
.pn-mindquest .mq-main{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:clamp(6px,1.8cqh,16px)}
.pn-mindquest .mq-qcard{position:relative;flex:0 0 auto;display:flex;align-items:center;gap:clamp(10px,2cqw,24px);overflow:hidden;
  padding:clamp(10px,2.4cqh,24px) clamp(12px,2.4cqw,28px) clamp(12px,2.8cqh,28px);border-radius:clamp(14px,2cqh,22px);
  background:linear-gradient(160deg,rgba(32,40,66,.92),rgba(20,25,42,.94));border:1px solid var(--line);
  box-shadow:0 18px 50px -24px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.05);transition:border-color .3s,box-shadow .3s}
.pn-mindquest .mq-qcard::before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:var(--topic);box-shadow:0 0 18px var(--topic);transition:background .6s}
.pn-mindquest .mq-qcard.mq-enter{animation:mq-cardin .45s cubic-bezier(.2,.8,.2,1) both}
.pn-mindquest .mq-qcard.is-ok{border-color:rgba(34,201,138,.6);box-shadow:0 0 0 1px rgba(34,201,138,.35),0 0 40px -10px rgba(34,201,138,.6)}
.pn-mindquest .mq-qcard.is-bad{border-color:rgba(255,77,109,.55);box-shadow:0 0 0 1px rgba(255,77,109,.3),0 0 40px -12px rgba(255,77,109,.55)}
.pn-mindquest .mq-qbody{flex:1;min-width:0;display:flex;flex-direction:column;gap:clamp(6px,1.4cqh,12px)}
.pn-mindquest .mq-qmeta{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pn-mindquest .mq-chip{font-size:clamp(10px,min(1.25cqw,2.3cqh),13px);font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--topic);
  padding:.35em .8em;border-radius:99px;background:color-mix(in srgb,var(--topic) 14%,transparent);border:1px solid color-mix(in srgb,var(--topic) 45%,transparent)}
.pn-mindquest .mq-tier{display:flex;align-items:center;gap:4px;font-size:clamp(10px,min(1.2cqw,2.2cqh),13px);color:var(--muted)}
.pn-mindquest .mq-tier i{width:7px;height:7px;border-radius:50%;background:#3a4466}
.pn-mindquest .mq-tier i.on{background:var(--warn);box-shadow:0 0 6px rgba(255,181,71,.7)}
.pn-mindquest .mq-tier i:last-of-type{margin-right:4px}
.pn-mindquest .mq-q{margin:0;font-family:var(--font-display),system-ui,sans-serif;font-weight:700;line-height:1.22;letter-spacing:-.01em;
  font-size:clamp(15px,min(2.9cqw,5.2cqh),36px);text-wrap:balance}
.pn-mindquest .mq-timer{position:relative;flex:0 0 auto;width:clamp(40px,11cqh,84px);height:clamp(40px,11cqh,84px);display:grid;place-items:center}
.pn-mindquest .mq-timer svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}
.pn-mindquest .mq-ring-bg{fill:rgba(9,11,20,.55);stroke:var(--line);stroke-width:4}
.pn-mindquest .mq-ring{fill:none;stroke:var(--cyan);stroke-width:4;stroke-linecap:round;filter:drop-shadow(0 0 4px var(--cyan));transition:stroke .3s}
.pn-mindquest .mq-secs{position:relative;font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(14px,4cqh,30px);font-variant-numeric:tabular-nums}
.pn-mindquest .mq-timer.is-warn .mq-ring{stroke:var(--warn);filter:drop-shadow(0 0 4px var(--warn))}
.pn-mindquest .mq-timer.is-urgent .mq-ring{stroke:var(--bad);filter:drop-shadow(0 0 6px var(--bad))}
.pn-mindquest .mq-timer.is-urgent{animation:mq-beat .5s ease-in-out infinite alternate}
.pn-mindquest .mq-timer.is-urgent .mq-secs{color:var(--bad)}
.pn-mindquest .mq-timebar{position:absolute;left:0;right:0;bottom:0;height:3px;background:rgba(255,255,255,.04)}
.pn-mindquest .mq-timebar i{display:block;height:100%;transform-origin:left;background:linear-gradient(90deg,var(--violet),var(--cyan))}
.pn-mindquest .mq-timebar.is-warn i{background:var(--warn)}
.pn-mindquest .mq-timebar.is-urgent i{background:var(--bad)}

/* Options */
.pn-mindquest .mq-optwrap{position:relative;flex:0 1 auto;min-height:0;display:flex;flex-direction:column}
.pn-mindquest .mq-opts{flex:0 1 auto;min-height:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(2,minmax(0,clamp(46px,17cqh,150px)));gap:clamp(6px,1.6cqh,14px);transition:opacity .25s}
.pn-mindquest.is-card .mq-opts{opacity:0}
.pn-mindquest .mq-opt{position:relative;display:flex;align-items:center;gap:clamp(8px,1.4cqw,16px);min-height:0;text-align:left;cursor:pointer;
  padding:clamp(6px,1.6cqh,14px) clamp(10px,1.6cqw,18px);border-radius:clamp(12px,1.8cqh,18px);color:var(--text);
  font:600 clamp(13px,min(1.9cqw,3.5cqh),22px)/1.25 var(--font-sans),system-ui,sans-serif;
  background:linear-gradient(180deg,rgba(29,36,58,.95),rgba(21,27,43,.95));border:1px solid var(--line);
  box-shadow:0 8px 24px -16px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.04);
  transition:transform .16s ease,border-color .2s,box-shadow .2s,background .25s,opacity .3s}
.pn-mindquest .mq-opt kbd{flex:0 0 auto;font-size:.8em;min-width:1.9em;height:1.9em;transition:background .2s,color .2s,border-color .2s}
.pn-mindquest .mq-opt-text{flex:1;min-width:0;overflow-wrap:anywhere}
.pn-mindquest .mq-opt-mark{flex:0 0 auto;width:1.3em;height:1.3em;display:grid;place-items:center}
.pn-mindquest .mq-opt-mark svg{width:100%;height:100%}
.pn-mindquest .mq-opt:not(:disabled):hover{transform:translateY(-2px);border-color:rgba(128,92,255,.75);
  box-shadow:0 0 0 1px rgba(128,92,255,.35),0 14px 30px -14px rgba(128,92,255,.6);background:linear-gradient(180deg,rgba(40,44,80,.95),rgba(26,30,52,.95))}
.pn-mindquest .mq-opt:not(:disabled):hover kbd{background:var(--violet);border-color:#9b80ff;color:#fff}
.pn-mindquest .mq-opt:not(:disabled):active{transform:translateY(0) scale(.985)}
.pn-mindquest .mq-opt:focus-visible,.pn-mindquest .mq-life:focus-visible,.pn-mindquest .mq-continue:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
.pn-mindquest .mq-opt:disabled{cursor:default}
.pn-mindquest .mq-opt.mq-enter{animation:mq-optin .42s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 70ms)}
.pn-mindquest .mq-opt.is-ok{border-color:var(--ok);background:linear-gradient(180deg,rgba(34,201,138,.28),rgba(34,201,138,.12));
  box-shadow:0 0 0 2px rgba(34,201,138,.45),0 0 36px -6px rgba(34,201,138,.7);animation:mq-pop .45s cubic-bezier(.2,1.4,.4,1)}
.pn-mindquest .mq-opt.is-ok kbd,.pn-mindquest .mq-opt.is-answer kbd{background:var(--ok);border-color:#5ee0b0;color:#06281b}
.pn-mindquest .mq-opt.is-ok .mq-opt-mark,.pn-mindquest .mq-opt.is-answer .mq-opt-mark{color:var(--ok)}
.pn-mindquest .mq-opt.is-answer{border-color:rgba(34,201,138,.8);background:linear-gradient(180deg,rgba(34,201,138,.16),rgba(34,201,138,.06));box-shadow:0 0 0 1px rgba(34,201,138,.35)}
.pn-mindquest .mq-opt.is-bad{border-color:var(--bad);background:linear-gradient(180deg,rgba(255,77,109,.26),rgba(255,77,109,.1));
  box-shadow:0 0 0 2px rgba(255,77,109,.4),0 0 30px -8px rgba(255,77,109,.6);animation:mq-shake .45s ease}
.pn-mindquest .mq-opt.is-bad kbd{background:var(--bad);border-color:#ff8aa0;color:#2b0710}
.pn-mindquest .mq-opt.is-bad .mq-opt-mark{color:var(--bad)}
.pn-mindquest .mq-opt.is-dim{opacity:.4}
.pn-mindquest .mq-opt.is-gone{opacity:.16;filter:grayscale(1)}
.pn-mindquest .mq-opt.is-gone .mq-opt-text{text-decoration:line-through}

/* Explanation card */
.pn-mindquest .mq-explain{position:absolute;top:0;left:0;right:0;bottom:0;z-index:3;display:flex;flex-direction:column;gap:clamp(4px,1.2cqh,12px);
  padding:clamp(10px,2.2cqh,22px) clamp(12px,2.2cqw,26px);border-radius:clamp(14px,2cqh,22px);
  background:linear-gradient(165deg,#1e253c,#121726);border:1px solid var(--line);
  box-shadow:0 24px 60px -20px rgba(0,0,0,.9);opacity:0;transform:translateY(14px) scale(.98);pointer-events:none;
  transition:opacity .28s ease,transform .38s cubic-bezier(.2,.8,.2,1)}
.pn-mindquest .mq-explain.is-on{opacity:1;transform:none;pointer-events:auto}
.pn-mindquest .mq-explain.is-ok{border-color:rgba(34,201,138,.55);box-shadow:0 24px 60px -20px rgba(0,0,0,.9),0 0 50px -24px rgba(34,201,138,.8)}
.pn-mindquest .mq-explain.is-bad{border-color:rgba(255,77,109,.5)}
.pn-mindquest .mq-explain.is-timeout{border-color:rgba(255,181,71,.5)}
.pn-mindquest .mq-ex-head{display:flex;align-items:center;gap:clamp(8px,1.4cqw,14px)}
.pn-mindquest .mq-ex-icon{flex:0 0 auto;width:clamp(28px,6.5cqh,46px);height:clamp(28px,6.5cqh,46px);border-radius:50%;display:grid;place-items:center;color:#fff}
.pn-mindquest .mq-ex-icon svg{width:58%;height:58%}
.pn-mindquest .is-ok .mq-ex-icon{background:var(--ok);box-shadow:0 0 22px rgba(34,201,138,.6)}
.pn-mindquest .is-bad .mq-ex-icon{background:var(--bad);box-shadow:0 0 22px rgba(255,77,109,.5)}
.pn-mindquest .is-timeout .mq-ex-icon{background:var(--warn);color:#2b1a00;box-shadow:0 0 22px rgba(255,181,71,.5)}
.pn-mindquest .mq-ex-title{flex:1;min-width:0;display:flex;flex-direction:column}
.pn-mindquest .mq-ex-title b{font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(15px,min(2.4cqw,4.4cqh),28px);line-height:1.1}
.pn-mindquest .mq-ex-title small{color:var(--muted);font-size:clamp(11px,min(1.3cqw,2.4cqh),14px)}
.pn-mindquest .mq-ex-pts{font-family:var(--font-display),system-ui,sans-serif;font-weight:800;font-size:clamp(16px,min(2.6cqw,4.8cqh),30px);font-variant-numeric:tabular-nums}
.pn-mindquest .is-ok .mq-ex-pts{color:var(--ok);text-shadow:0 0 16px rgba(34,201,138,.6)}
.pn-mindquest .is-bad .mq-ex-pts,.pn-mindquest .is-timeout .mq-ex-pts{color:var(--muted)}
.pn-mindquest .mq-ex-answer{margin:0;font-size:clamp(12px,min(1.6cqw,3cqh),18px);color:var(--muted)}
.pn-mindquest .mq-ex-answer b{color:var(--ok)}
.pn-mindquest .mq-ex-body{flex:1;min-height:0;overflow:auto;padding:clamp(6px,1.4cqh,14px) clamp(10px,1.4cqw,16px);border-radius:12px;background:rgba(9,11,20,.45);border:1px solid rgba(37,45,68,.8)}
.pn-mindquest .mq-ex-dyk{display:inline-flex;align-items:center;gap:.35em;font-size:clamp(10px,min(1.15cqw,2.2cqh),12px);font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--warn)}
.pn-mindquest .mq-ex-dyk svg{width:1.3em;height:1.3em}
.pn-mindquest .mq-ex-body p{margin:.3em 0 0;font-size:clamp(13px,min(1.8cqw,3.4cqh),20px);line-height:1.45;color:#dfe3ef;user-select:text;-webkit-user-select:text}
.pn-mindquest .mq-ex-foot{display:flex;align-items:center;justify-content:flex-end;gap:12px}
.pn-mindquest .mq-ex-hint{color:var(--muted);font-size:clamp(10px,min(1.2cqw,2.2cqh),13px);margin-right:auto}
.pn-mindquest .mq-continue{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:.6em;cursor:pointer;color:#fff;
  font:700 clamp(13px,min(1.6cqw,3cqh),17px)/1 var(--font-display),system-ui,sans-serif;padding:.75em 1.1em;border-radius:12px;border:0;
  background:linear-gradient(135deg,var(--violet),#5b3fe0);box-shadow:0 10px 26px -10px rgba(128,92,255,.9);transition:transform .15s,filter .2s,opacity .2s}
.pn-mindquest .mq-continue span,.pn-mindquest .mq-continue kbd{position:relative}
.pn-mindquest .mq-continue kbd{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.28);color:#fff}
.pn-mindquest .mq-continue-fill{position:absolute;inset:0;transform-origin:left;transform:scaleX(0);background:rgba(0,212,255,.35)}
.pn-mindquest .mq-continue:not(:disabled):hover{transform:translateY(-1px);filter:brightness(1.12)}
.pn-mindquest .mq-continue:disabled{opacity:.6;cursor:default}

/* Summary */
.pn-mindquest .mq-summary{align-items:center;justify-content:center;text-align:center}
.pn-mindquest .mq-sum-score{display:flex;align-items:baseline;gap:.4em;font-family:var(--font-display),system-ui,sans-serif}
.pn-mindquest .mq-sum-score b{font-size:clamp(34px,12cqh,96px);line-height:1;background:linear-gradient(135deg,var(--cyan),var(--violet));-webkit-background-clip:text;background-clip:text;color:transparent}
.pn-mindquest .mq-sum-score span{color:var(--muted);font-size:clamp(14px,3.4cqh,24px)}
.pn-mindquest .mq-sum-line{margin:0;font-size:clamp(14px,3.4cqh,22px);font-weight:600}
.pn-mindquest .mq-sum-stats{display:flex;gap:18px;color:var(--muted);font-size:clamp(12px,2.8cqh,18px)}
.pn-mindquest .mq-sum-stats b{color:var(--text)}
.pn-mindquest.is-done .mq-opts{opacity:.15}

/* Toast */
.pn-mindquest .mq-toast{position:absolute;left:50%;top:-6px;z-index:5;transform:translate(-50%,-50%);pointer-events:none;opacity:0;white-space:nowrap;
  font:700 clamp(12px,min(1.5cqw,2.8cqh),16px)/1 var(--font-display),system-ui,sans-serif;padding:.6em 1.1em;border-radius:99px;color:#2b1a00;
  background:linear-gradient(135deg,#ffd27a,var(--warn));box-shadow:0 10px 30px -8px rgba(255,181,71,.8)}
.pn-mindquest .mq-toast.is-on{animation:mq-toast 1.9s cubic-bezier(.2,.8,.2,1) both}

/* Footer */
.pn-mindquest .mq-foot{flex:0 0 auto;display:flex;align-items:center;gap:clamp(6px,1cqw,12px)}
.pn-mindquest .mq-life-label{color:var(--muted);font-size:clamp(10px,min(1.2cqw,2.2cqh),13px);text-transform:uppercase;letter-spacing:.12em;font-weight:700}
.pn-mindquest .mq-life{display:inline-flex;align-items:center;gap:.5em;cursor:pointer;color:var(--text);height:clamp(30px,6.4cqh,46px);padding:0 clamp(10px,1.3cqw,16px);
  font:700 clamp(12px,min(1.5cqw,2.8cqh),16px)/1 var(--font-display),system-ui,sans-serif;border-radius:12px;
  background:linear-gradient(180deg,rgba(0,212,255,.14),rgba(128,92,255,.12));border:1px solid rgba(0,212,255,.4);
  box-shadow:0 0 20px -10px rgba(0,212,255,.8);transition:transform .15s,opacity .25s,border-color .2s,box-shadow .2s}
.pn-mindquest .mq-life svg{width:1.15em;height:1.15em;color:var(--cyan)}
.pn-mindquest .mq-life:not(:disabled):hover{transform:translateY(-1px);border-color:var(--cyan);box-shadow:0 0 24px -6px rgba(0,212,255,.8)}
.pn-mindquest .mq-life:disabled{cursor:default;opacity:.55}
.pn-mindquest .mq-life.is-used{opacity:.3;background:transparent;border-color:var(--line);box-shadow:none}
.pn-mindquest .mq-life.is-used span{text-decoration:line-through}
.pn-mindquest .mq-hint{margin-left:auto;color:var(--muted);font-size:clamp(11px,min(1.2cqw,2.3cqh),14px);display:flex;align-items:center;gap:.3em;white-space:nowrap}

/* FX */
.pn-mindquest .mq-fx{position:absolute;inset:0;z-index:6;pointer-events:none}
.pn-mindquest .mq-particle{position:absolute;width:var(--s);height:var(--s);margin:calc(var(--s) / -2);border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c);animation:mq-burst .8s cubic-bezier(.15,.7,.3,1) forwards}
.pn-mindquest .mq-pop{position:absolute;transform:translate(-50%,-50%);font:800 clamp(18px,5cqh,34px)/1 var(--font-display),system-ui,sans-serif;animation:mq-rise 1s cubic-bezier(.2,.8,.2,1) forwards;white-space:nowrap}
.pn-mindquest .mq-pop.is-ok{color:var(--ok);text-shadow:0 0 18px rgba(34,201,138,.8)}
.pn-mindquest .mq-pop.is-bad{color:var(--bad);text-shadow:0 0 18px rgba(255,77,109,.7)}
.pn-mindquest .mq-pop.is-life{color:var(--cyan);font-size:clamp(14px,3.6cqh,24px);text-shadow:0 0 16px rgba(0,212,255,.8)}

/* Narrow / portrait containers */
@container (orientation:portrait){
  .pn-mindquest .mq-opts{grid-template-columns:1fr;grid-template-rows:repeat(4,minmax(0,clamp(46px,10cqh,96px)))}
  .pn-mindquest .mq-q{font-size:clamp(16px,min(5.4cqw,3.6cqh),30px)}
  .pn-mindquest .mq-opt{font-size:clamp(14px,min(4.2cqw,2.6cqh),20px)}
  .pn-mindquest .mq-timer{width:clamp(44px,13cqw,72px);height:clamp(44px,13cqw,72px)}
  .pn-mindquest .mq-secs{font-size:clamp(14px,4.4cqw,24px)}
  .pn-mindquest .mq-stat{height:clamp(28px,8cqw,40px);font-size:clamp(12px,3.6cqw,16px)}
  .pn-mindquest .mq-prog-label{font-size:clamp(11px,3.4cqw,15px)}
  .pn-mindquest .mq-life{height:clamp(32px,9cqw,44px);font-size:clamp(12px,3.6cqw,16px)}
  .pn-mindquest .mq-ex-title b{font-size:clamp(16px,5cqw,24px)}
  .pn-mindquest .mq-ex-body p{font-size:clamp(14px,4cqw,18px)}
  .pn-mindquest .mq-continue{font-size:clamp(13px,3.8cqw,16px)}
  .pn-mindquest .mq-hint{display:none}
}
@container (max-width:640px){
  .pn-mindquest .mq-hint,.pn-mindquest .mq-life-label,.pn-mindquest .mq-ex-hint{display:none}
  .pn-mindquest .mq-score span{display:none}
  .pn-mindquest .mq-foot{justify-content:center}
}
@container (max-width:460px){
  .pn-mindquest .mq-opt kbd,.pn-mindquest .mq-continue kbd,.pn-mindquest .mq-life kbd{display:none}
  .pn-mindquest .mq-mult{display:none}
}
@container (max-height:420px){
  .pn-mindquest .mq-tier{display:none}
  .pn-mindquest .mq-ex-hint{display:none}
}

@keyframes mq-float{50%{transform:translate(4cqw,3cqh) scale(1.08)}}
@keyframes mq-pulse{50%{opacity:.55}}
@keyframes mq-flicker{50%{transform:scale(1.15) rotate(-4deg)}}
@keyframes mq-beat{to{transform:scale(1.08)}}
@keyframes mq-cardin{from{opacity:0;transform:translateY(-10px)}}
@keyframes mq-optin{from{opacity:0;transform:translateY(12px) scale(.97)}}
@keyframes mq-pop{40%{transform:scale(1.035)}}
@keyframes mq-shake{20%{transform:translateX(-7px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(2px)}}
@keyframes mq-burst{from{transform:translate(0,0) scale(1);opacity:1}to{transform:translate(var(--dx),var(--dy)) scale(.2);opacity:0}}
@keyframes mq-rise{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}20%{opacity:1;transform:translate(-50%,-60%) scale(1.1)}100%{opacity:0;transform:translate(-50%,-160%) scale(1)}}
@keyframes mq-toast{0%{opacity:0;transform:translate(-50%,-20%) scale(.8)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.05)}25%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-90%)}}
@media (prefers-reduced-motion:reduce){
  .pn-mindquest *,.pn-mindquest *::before,.pn-mindquest *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}
}
`;
