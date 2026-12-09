/** Scoped CSS for Chroma Clash. Every selector starts with `.pn-chroma`; injected once per instance, removed on destroy. */
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E")`;

export const CSS = `
.pn-chroma{--bg:#090B14;--card:#171D2E;--line:#252D44;--violet:#805CFF;--cyan:#00D4FF;--ok:#22C98A;--bad:#FF4D6D;--warn:#FFB547;--text:#F7F8FC;--muted:#969EB3;
  --cur:#8B6BFF;--ch:150px;--pc:120px;--mc:34px;--handH:200px;
  position:absolute;inset:0;overflow:hidden;container-type:size;isolation:isolate;color:var(--text);outline:none;
  font-family:var(--font-sans),system-ui,sans-serif;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;
  background:radial-gradient(120% 95% at 50% 42%,#18244d 0%,#111a3a 38%,#0b1024 70%,var(--bg) 100%)}
.pn-chroma *,.pn-chroma *::before,.pn-chroma *::after{box-sizing:border-box}
.pn-chroma.is-paused *,.pn-chroma.is-paused *::before,.pn-chroma.is-paused *::after{animation-play-state:paused!important}
.pn-chroma .cc-sprite{position:absolute;width:0;height:0;overflow:hidden}
.pn-chroma .cc-felt{position:absolute;inset:0;pointer-events:none}
.pn-chroma .cc-felt::before{content:"";position:absolute;left:3%;right:3%;top:9%;bottom:6%;border-radius:50%/42%;
  background:radial-gradient(closest-side,rgba(128,92,255,.10),rgba(0,212,255,.04) 60%,transparent);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.05),inset 0 0 0 10px rgba(255,255,255,.015),inset 0 0 80px rgba(0,0,0,.45)}
.pn-chroma .cc-felt::after{content:"";position:absolute;inset:0;background-image:${NOISE};background-size:160px;opacity:.09;mix-blend-mode:overlay}
.pn-chroma.q-performance .cc-felt::after{display:none}
.pn-chroma .cc-glow{position:absolute;left:50%;top:44%;width:70cqmin;height:70cqmin;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;
  background:radial-gradient(closest-side,color-mix(in srgb,var(--cur) 26%,transparent),transparent);transition:background .6s ease}

/* ---------- table grid ---------- */
.pn-chroma .cc-table{position:absolute;inset:0;display:grid;gap:clamp(4px,1.2cqh,12px) clamp(4px,1.2cqw,14px);
  padding:clamp(6px,1.4cqh,14px) clamp(6px,1.6cqw,18px) 0;
  grid-template-columns:minmax(0,1fr) minmax(0,2.4fr) minmax(0,1fr);
  grid-template-rows:auto auto minmax(0,1fr) auto var(--handH)}
.pn-chroma .cc-table.n1{grid-template-areas:"bar bar bar" ". s1 ." "center center center" "ctrl ctrl ctrl" "hand hand hand"}
.pn-chroma .cc-table.n2{grid-template-areas:"bar bar bar" "s1 . s2" "center center center" "ctrl ctrl ctrl" "hand hand hand"}
.pn-chroma .cc-table.n3{grid-template-areas:"bar bar bar" "s1 s2 s3" "s1 center s3" "ctrl ctrl ctrl" "hand hand hand"}
@container (orientation:portrait){
  .pn-chroma .cc-table{grid-template-columns:repeat(3,minmax(0,1fr))}
  .pn-chroma .cc-table.n3{grid-template-areas:"bar bar bar" "s1 s2 s3" "center center center" "ctrl ctrl ctrl" "hand hand hand"}
  .pn-chroma .cc-table.n3 .cc-seat{flex-direction:column}
}
.pn-chroma .cc-bar{grid-area:bar;display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;flex-wrap:wrap;position:relative;z-index:3}
.pn-chroma .s1{grid-area:s1}.pn-chroma .s2{grid-area:s2}.pn-chroma .s3{grid-area:s3}
.pn-chroma .cc-center{grid-area:center;position:relative;display:flex;align-items:center;justify-content:center;gap:clamp(14px,5cqw,64px);min-height:0}
.pn-chroma .cc-ctrl{grid-area:ctrl;display:flex;align-items:center;justify-content:center;gap:clamp(6px,1.2cqw,12px);min-height:clamp(34px,6cqh,46px);flex-wrap:wrap;position:relative;z-index:4}
.pn-chroma .cc-hand{grid-area:hand;position:relative;min-width:0;z-index:5}

/* ---------- status bar ---------- */
.pn-chroma .cc-status{display:flex;align-items:center;gap:8px;min-width:0;max-width:100%;height:clamp(28px,5.4cqh,38px);padding:0 14px 0 10px;border-radius:99px;
  background:rgba(13,17,34,.78);border:1px solid var(--line);font-size:clamp(12px,min(1.5cqw,2.8cqh),15px);font-weight:600;backdrop-filter:blur(6px);transition:border-color .3s,box-shadow .3s}
.pn-chroma .cc-status span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pn-chroma .cc-status i{width:9px;height:9px;flex:0 0 auto;border-radius:50%;background:var(--muted)}
.pn-chroma .cc-status.is-you{border-color:color-mix(in srgb,var(--ok) 60%,transparent);box-shadow:0 0 0 1px rgba(34,201,138,.25),0 0 24px -6px rgba(34,201,138,.6)}
.pn-chroma .cc-status.is-you i{background:var(--ok);box-shadow:0 0 10px var(--ok);animation:cc-blink 1.2s ease-in-out infinite}
.pn-chroma .cc-status.is-cpu i{background:var(--cyan);animation:cc-blink .8s ease-in-out infinite}
.pn-chroma .cc-setup{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pn-chroma .cc-seg{display:flex;align-items:center;gap:2px;padding:3px;border-radius:12px;background:rgba(13,17,34,.78);border:1px solid var(--line);font-size:12px}
.pn-chroma .cc-seg>span{padding:0 6px 0 6px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.08em;font-size:10px}
.pn-chroma .cc-seg button,.pn-chroma .cc-chip{appearance:none;border:0;cursor:pointer;color:var(--text);font:600 12px/1 var(--font-sans),system-ui,sans-serif}
.pn-chroma .cc-seg button{min-width:30px;height:26px;border-radius:9px;background:transparent;transition:background .2s,color .2s}
.pn-chroma .cc-seg button[aria-pressed=true]{background:var(--violet);box-shadow:0 4px 14px -4px rgba(128,92,255,.8)}
.pn-chroma .cc-seg button:not([aria-pressed=true]):hover{background:rgba(255,255,255,.07)}
.pn-chroma .cc-chip{height:32px;padding:0 12px;border-radius:12px;background:rgba(13,17,34,.78);border:1px solid var(--line);display:flex;align-items:center;gap:6px}
.pn-chroma .cc-chip b{color:var(--muted);font-weight:600}
.pn-chroma .cc-chip[aria-pressed=true] b{color:var(--warn)}
.pn-chroma .cc-setup button:disabled{cursor:default;opacity:.55}
.pn-chroma .cc-setup.is-locked .cc-seg button:not([aria-pressed=true]){display:none}
.pn-chroma .cc-setup.is-locked .cc-seg button{background:rgba(128,92,255,.25);box-shadow:none}
.pn-chroma button:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}

/* ---------- seats ---------- */
.pn-chroma .cc-seat{position:relative;display:flex;align-items:center;justify-content:center;gap:clamp(6px,1cqw,12px);min-width:0;padding:clamp(4px,.8cqh,8px);border-radius:18px;
  transition:background .3s,box-shadow .3s}
.pn-chroma .cc-table.n3 .s1,.pn-chroma .cc-table.n3 .s3{flex-direction:column}
.pn-chroma .cc-seat[hidden]{display:none}
.pn-chroma .cc-seat.is-turn{background:radial-gradient(closest-side,rgba(0,212,255,.12),transparent)}
.pn-chroma .cc-avatar{position:relative;flex:0 0 auto;width:clamp(36px,min(6.5cqw,9cqh),62px);aspect-ratio:1;border-radius:50%;
  background:conic-gradient(from 210deg,var(--a1),var(--a2),var(--a1));padding:2px;box-shadow:0 6px 18px -6px rgba(0,0,0,.8);transition:box-shadow .3s}
.pn-chroma .cc-avatar svg{width:100%;height:100%;display:block;border-radius:50%}
.pn-chroma .cc-seat.is-turn .cc-avatar{box-shadow:0 0 0 3px rgba(0,212,255,.85),0 0 26px 2px rgba(0,212,255,.5)}
.pn-chroma .cc-seat.is-turn .cc-avatar::after{content:"";position:absolute;inset:-7px;border-radius:50%;border:2px solid rgba(0,212,255,.5);animation:cc-ring 1.3s ease-out infinite}
.pn-chroma .cc-count{position:absolute;right:-6px;bottom:-4px;min-width:22px;height:22px;padding:0 5px;border-radius:99px;display:grid;place-items:center;
  font:700 12px/1 var(--font-display),system-ui,sans-serif;background:#0d1122;border:1.5px solid var(--line);color:var(--text);font-variant-numeric:tabular-nums}
.pn-chroma .cc-count.is-low{background:var(--warn);border-color:#ffd38f;color:#2a1700}
.pn-chroma .cc-count.is-one{background:var(--bad);border-color:#ff9aac;color:#fff;animation:cc-pulse 1s ease-in-out infinite}
.pn-chroma .cc-info{display:flex;flex-direction:column;min-width:0;line-height:1.15}
.pn-chroma .cc-info b{font-family:var(--font-display),system-ui,sans-serif;font-size:clamp(12px,min(1.5cqw,2.5cqh),15px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pn-chroma .cc-info small{font-size:clamp(10px,min(1.1cqw,2cqh),12px);color:var(--muted);white-space:nowrap}
.pn-chroma .cc-mini{position:relative;height:var(--mc);width:calc(var(--mc) / 1.5 + var(--mstep) * (var(--mn) - 1));flex:0 0 auto}
.pn-chroma .cc-mini .cc-mcard{position:absolute;top:0;width:calc(var(--mc) / 1.5);height:var(--mc);border-radius:calc(var(--mc) * .08);
  filter:drop-shadow(0 2px 3px rgba(0,0,0,.5));transform-origin:50% 120%}
.pn-chroma .cc-mini .cc-mcard svg{width:100%;height:100%;display:block}
.pn-chroma .cc-mini.is-reveal{--mc:calc(var(--ch) * .42)}
.pn-chroma .cc-pts{font:700 12px/1 var(--font-display),system-ui,sans-serif;color:var(--warn);padding:4px 8px;border-radius:8px;background:rgba(255,181,71,.12);border:1px solid rgba(255,181,71,.35);white-space:nowrap}
.pn-chroma .cc-bubble{position:absolute;left:50%;top:-6px;transform:translate(-50%,-100%) scale(.6);opacity:0;pointer-events:none;white-space:nowrap;z-index:8;
  padding:6px 11px;border-radius:12px;font:700 clamp(11px,1.3cqw,14px)/1 var(--font-display),system-ui,sans-serif;background:var(--card);border:1px solid var(--line);
  box-shadow:0 10px 24px -8px rgba(0,0,0,.8);transition:opacity .2s,transform .25s cubic-bezier(.2,1.4,.4,1)}
.pn-chroma .cc-seat .cc-bubble{top:auto;bottom:calc(100% - 4px)}
.pn-chroma .cc-table:not(.n3) .cc-seat .cc-bubble,.pn-chroma .cc-seat.s2 .cc-bubble{bottom:auto;top:calc(100% + 2px);transform:translate(-50%,0) scale(.6)}
.pn-chroma .cc-bubble.is-on{opacity:1;transform:translate(-50%,-100%) scale(1)}
.pn-chroma .cc-table:not(.n3) .cc-seat .cc-bubble.is-on,.pn-chroma .cc-seat.s2 .cc-bubble.is-on{transform:translate(-50%,0) scale(1)}
.pn-chroma .cc-bubble.t-call{background:linear-gradient(135deg,#ff5c9a,#ffb547);color:#1d0710;border-color:transparent}
.pn-chroma .cc-bubble.t-bad{background:var(--bad);color:#fff;border-color:transparent}
.pn-chroma .cc-bubble.t-info{color:var(--cyan)}
.pn-chroma .cc-think{display:none;gap:3px;align-items:center}
.pn-chroma .cc-seat.is-turn .cc-think{display:flex}
.pn-chroma .cc-think i{width:5px;height:5px;border-radius:50%;background:var(--cyan);animation:cc-dot 1s ease-in-out infinite}
.pn-chroma .cc-think i:nth-child(2){animation-delay:.15s}.pn-chroma .cc-think i:nth-child(3){animation-delay:.3s}

/* ---------- centre: piles ---------- */
.pn-chroma .cc-dir{position:absolute;left:50%;top:50%;width:min(96%,calc(var(--pc) * 4.4));height:min(100%,calc(var(--pc) * 1.75));transform:translate(-50%,-50%);pointer-events:none;opacity:.8}
.pn-chroma .cc-dir svg{width:100%;height:100%;overflow:visible}
.pn-chroma .cc-dir-flow{animation:cc-flow 2.4s linear infinite}
.pn-chroma .cc-dir.is-ccw .cc-dir-flow{animation-direction:reverse}
.pn-chroma .cc-chev{position:absolute;left:50%;width:16px;height:16px;margin-left:-8px;display:block;color:var(--cyan);filter:drop-shadow(0 0 4px var(--cyan));transition:transform .5s cubic-bezier(.2,1.3,.4,1)}
.pn-chroma .cc-chev svg{width:100%;height:100%;display:block}
.pn-chroma .cc-chev-t{top:-8px}
.pn-chroma .cc-chev-b{bottom:-8px;transform:scaleX(-1);color:var(--violet);filter:drop-shadow(0 0 4px var(--violet))}
.pn-chroma .cc-dir.is-ccw .cc-chev-t{transform:scaleX(-1)}
.pn-chroma .cc-dir.is-ccw .cc-chev-b{transform:none}
.pn-chroma .cc-dir.is-flip{animation:cc-flipdir .6s ease}
.pn-chroma .cc-pile{position:relative;width:calc(var(--pc) / 1.5);height:var(--pc);flex:0 0 auto}
.pn-chroma .cc-drawpile{appearance:none;border:0;padding:0;background:none;cursor:default;border-radius:calc(var(--pc) * .08)}
.pn-chroma .cc-drawpile .cc-pcard{position:absolute;inset:0}
.pn-chroma .cc-drawpile .cc-pcard:nth-child(1){transform:translate(4px,4px)}
.pn-chroma .cc-drawpile .cc-pcard:nth-child(2){transform:translate(2px,2px)}
.pn-chroma .cc-drawpile.is-live{cursor:pointer}
.pn-chroma .cc-drawpile.is-live .cc-pcard:nth-child(3){box-shadow:0 0 0 2px rgba(0,212,255,.7),0 0 26px rgba(0,212,255,.45);border-radius:calc(var(--pc) * .08);animation:cc-breathe 1.6s ease-in-out infinite}
.pn-chroma .cc-drawpile.is-live:hover .cc-pcard:nth-child(3){transform:translateY(-4px)}
.pn-chroma .cc-drawpile.is-empty .cc-pcard{opacity:.25}
.pn-chroma .cc-pcount{position:absolute;left:50%;bottom:calc(-1 * clamp(18px,3.4cqh,24px));transform:translateX(-50%);font-size:11px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.pn-chroma .cc-pcard svg,.pn-chroma .cc-dcard svg{width:100%;height:100%;display:block}
.pn-chroma .cc-pcard,.pn-chroma .cc-dcard{filter:drop-shadow(0 6px 10px rgba(0,0,0,.55))}
.pn-chroma .cc-discard{position:relative}
.pn-chroma .cc-dcard{position:absolute;inset:0;transition:transform .3s}
.pn-chroma .cc-halo{position:absolute;left:50%;top:50%;width:calc(var(--pc) * 1.55);height:calc(var(--pc) * 1.55);transform:translate(-50%,-50%);border-radius:50%;
  background:radial-gradient(closest-side,color-mix(in srgb,var(--cur) 55%,transparent),transparent 75%);transition:background .5s;pointer-events:none}
.pn-chroma .cc-halo::after{content:"";position:absolute;inset:16%;border-radius:50%;border:2px solid color-mix(in srgb,var(--cur) 70%,transparent);opacity:.6}
.pn-chroma .cc-halo.is-pulse::after{animation:cc-ripple .7s ease-out}
.pn-chroma .cc-colorpill{position:absolute;left:50%;bottom:calc(-1 * clamp(22px,4.2cqh,30px));transform:translateX(-50%);display:flex;align-items:center;gap:5px;white-space:nowrap;
  padding:3px 10px 3px 7px;border-radius:99px;font-size:clamp(11px,1.2cqw,13px);font-weight:700;color:var(--cur);background:rgba(9,11,20,.75);border:1px solid color-mix(in srgb,var(--cur) 55%,transparent)}
.pn-chroma .cc-colorpill svg{width:13px;height:13px}
.pn-chroma .cc-pending{position:absolute;right:calc(-1 * var(--pc) * .28);top:calc(-1 * var(--pc) * .12);padding:5px 9px;border-radius:10px;font:800 15px/1 var(--font-display),system-ui,sans-serif;
  background:var(--bad);color:#fff;box-shadow:0 6px 18px -4px rgba(255,77,109,.8);opacity:0;transform:scale(.5);transition:opacity .2s,transform .3s cubic-bezier(.2,1.4,.4,1)}
.pn-chroma .cc-pending.is-on{opacity:1;transform:scale(1)}

/* ---------- controls ---------- */
.pn-chroma .cc-btn{appearance:none;border:1px solid var(--line);cursor:pointer;height:clamp(34px,6cqh,44px);padding:0 clamp(10px,1.4cqw,16px);border-radius:12px;display:inline-flex;align-items:center;gap:8px;
  font:700 clamp(12px,min(1.4cqw,2.6cqh),14px)/1 var(--font-sans),system-ui,sans-serif;color:var(--text);background:rgba(23,29,46,.9);
  box-shadow:0 8px 22px -12px rgba(0,0,0,.9);transition:transform .15s,background .2s,border-color .2s,box-shadow .2s,opacity .2s}
.pn-chroma .cc-btn:hover:not(:disabled){transform:translateY(-1px);border-color:rgba(128,92,255,.7)}
.pn-chroma .cc-btn:active:not(:disabled){transform:scale(.97)}
.pn-chroma .cc-btn:disabled{opacity:.4;cursor:default}
.pn-chroma .cc-btn[hidden]{display:none}
.pn-chroma .cc-btn kbd{font:700 10px/1 var(--font-display),system-ui,sans-serif;min-width:18px;height:18px;display:inline-grid;place-items:center;padding:0 4px;border-radius:5px;background:#202842;border:1px solid #2f3957;color:#c9cfe0}
.pn-chroma .cc-btn.b-primary{background:linear-gradient(180deg,#8f6dff,#6b47f0);border-color:transparent;box-shadow:0 10px 26px -10px rgba(128,92,255,.9)}
.pn-chroma .cc-btn.b-primary kbd{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.3);color:#fff}
.pn-chroma .cc-btn.b-call{background:linear-gradient(135deg,#ff5c9a,#ffb547);color:#1d0710;border-color:transparent;box-shadow:0 10px 26px -10px rgba(255,92,154,.9)}
.pn-chroma .cc-btn.b-call.is-armed{box-shadow:0 0 0 3px rgba(255,255,255,.85),0 10px 26px -10px rgba(255,92,154,.9)}
.pn-chroma .cc-btn.b-call:not(:disabled){animation:cc-wiggle 1.6s ease-in-out infinite}
.pn-chroma .cc-btn.b-call kbd,.pn-chroma .cc-btn.b-catch kbd{background:rgba(0,0,0,.18);border-color:rgba(0,0,0,.2);color:inherit}
.pn-chroma .cc-btn.b-catch{background:var(--bad);border-color:transparent;color:#fff;animation:cc-pulse 1s ease-in-out infinite}
.pn-chroma .cc-hint{font-size:clamp(11px,min(1.3cqw,2.4cqh),13px);color:var(--muted);max-width:min(560px,92cqw);text-align:center;line-height:1.3}
.pn-chroma .cc-hint b{color:var(--text)}
.pn-chroma .cc-hint svg{display:inline-block}

/* ---------- hand ---------- */
.pn-chroma .cc-card{position:absolute;left:0;bottom:0;width:calc(var(--ch) / 1.5);height:var(--ch);padding:0;border:0;background:none;cursor:pointer;border-radius:calc(var(--ch) * .085);
  --x:0px;--y:0px;--r:0deg;--lift:0px;transform-origin:50% 100%;
  transform:translate(var(--x),calc(var(--y) - var(--lift))) rotate(var(--r));
  transition:transform .32s cubic-bezier(.2,.8,.2,1),filter .2s,opacity .25s;filter:drop-shadow(0 8px 12px rgba(0,0,0,.55))}
.pn-chroma .cc-card svg{width:100%;height:100%;display:block;pointer-events:none}
.pn-chroma .cc-card::after{content:"";position:absolute;inset:-3px;border-radius:calc(var(--ch) * .1);pointer-events:none;opacity:0;transition:opacity .2s;
  box-shadow:0 0 0 2px var(--sc,#fff),0 0 22px 2px color-mix(in srgb,var(--sc,#fff) 70%,transparent)}
.pn-chroma.is-yourturn .cc-card.is-legal::after{opacity:.9}
.pn-chroma.is-yourturn .cc-card.is-legal{--lift:calc(var(--ch) * .06)}
.pn-chroma.is-yourturn .cc-card.is-dim{filter:brightness(.45) saturate(.5) drop-shadow(0 6px 8px rgba(0,0,0,.5))}
.pn-chroma .cc-card:hover,.pn-chroma .cc-card.is-sel{--lift:calc(var(--ch) * .2)!important;z-index:50}
.pn-chroma.is-yourturn .cc-card.is-dim:hover,.pn-chroma.is-yourturn .cc-card.is-dim.is-sel{--lift:calc(var(--ch) * .08)!important}
.pn-chroma .cc-card.is-sel::before{content:"";position:absolute;left:50%;top:calc(-1 * var(--ch) * .09);width:0;height:0;transform:translateX(-50%);
  border:7px solid transparent;border-top-color:var(--cyan);filter:drop-shadow(0 0 4px var(--cyan))}
.pn-chroma .cc-card.is-new{animation:cc-newcard 1.2s ease-out}
.pn-chroma .cc-card.is-incoming{opacity:0;transition:none}
.pn-chroma .cc-card:focus-visible{outline:none}
.pn-chroma .cc-card:focus-visible::after{opacity:1;box-shadow:0 0 0 3px var(--cyan)}

/* ---------- overlays ---------- */
.pn-chroma .cc-fly{position:absolute;left:0;top:0;pointer-events:none;z-index:60;will-change:transform;filter:drop-shadow(0 14px 18px rgba(0,0,0,.6))}
.pn-chroma .cc-fly svg{width:100%;height:100%;display:block}
.pn-chroma .cc-tip{position:absolute;z-index:70;pointer-events:none;max-width:240px;padding:7px 10px;border-radius:10px;font-size:12px;font-weight:600;line-height:1.3;
  background:#0d1122;border:1px solid var(--line);color:var(--text);box-shadow:0 10px 30px -10px rgba(0,0,0,.9);opacity:0;transform:translate(-50%,calc(-100% - 6px));transition:opacity .15s}
.pn-chroma .cc-tip.is-on{opacity:1}
.pn-chroma .cc-tip.is-bad{border-color:rgba(255,77,109,.6)}
.pn-chroma .cc-tip.is-ok{border-color:rgba(34,201,138,.6)}
.pn-chroma .cc-toast{position:absolute;left:50%;bottom:calc(var(--handH) + clamp(44px,8cqh,64px));z-index:75;transform:translate(-50%,10px);opacity:0;pointer-events:none;
  padding:9px 14px;border-radius:12px;font-size:13px;font-weight:600;background:#2a0f19;border:1px solid rgba(255,77,109,.6);color:#ffd5dd;max-width:90cqw;text-align:center;transition:opacity .2s,transform .25s}
.pn-chroma .cc-toast.is-on{opacity:1;transform:translate(-50%,0)}
.pn-chroma .cc-toast.is-good{background:#0d2a20;border-color:rgba(34,201,138,.6);color:#c9f5e3}
.pn-chroma .cc-picker{position:absolute;inset:0;z-index:80;display:grid;place-items:center;background:rgba(5,7,14,.55);backdrop-filter:blur(3px);animation:cc-fade .2s ease}
.pn-chroma .cc-picker[hidden]{display:none}
.pn-chroma .cc-pick-card{width:min(420px,92cqw);padding:clamp(12px,2.6cqh,22px);border-radius:22px;background:linear-gradient(165deg,#1e253c,#121726);border:1px solid var(--line);box-shadow:0 30px 80px -20px rgba(0,0,0,.9);animation:cc-zoom .25s cubic-bezier(.2,1.2,.4,1)}
.pn-chroma .cc-pick-card h3{margin:0 0 4px;font:700 clamp(16px,2.4cqh,20px)/1.2 var(--font-display),system-ui,sans-serif;text-align:center}
.pn-chroma .cc-pick-card p{margin:0 0 12px;text-align:center;font-size:12px;color:var(--muted)}
.pn-chroma .cc-pick-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pn-chroma .cc-pick{appearance:none;cursor:pointer;display:flex;align-items:center;gap:10px;height:clamp(46px,9cqh,64px);padding:0 14px;border-radius:14px;color:#fff;
  font:700 15px/1 var(--font-display),system-ui,sans-serif;border:2px solid color-mix(in srgb,var(--pcol) 70%,transparent);
  background:linear-gradient(135deg,color-mix(in srgb,var(--pcol) 40%,#10142a),#10142a);transition:transform .15s,box-shadow .2s}
.pn-chroma .cc-pick svg{width:24px;height:24px;color:var(--pcol);filter:drop-shadow(0 0 6px var(--pcol))}
.pn-chroma .cc-pick kbd{margin-left:auto;font:700 11px/1 var(--font-display),system-ui,sans-serif;padding:4px 6px;border-radius:6px;background:rgba(0,0,0,.3);color:#cfd5e6}
.pn-chroma .cc-pick:hover,.pn-chroma .cc-pick.is-sel{transform:translateY(-2px);box-shadow:0 0 0 2px var(--pcol),0 12px 30px -8px var(--pcol)}
.pn-chroma .cc-pick-cancel{margin:12px auto 0;display:flex}
.pn-chroma .cc-summary{position:absolute;left:50%;top:50%;z-index:65;transform:translate(-50%,-50%) scale(.85);opacity:0;pointer-events:none;text-align:center;
  padding:clamp(12px,2.6cqh,22px) clamp(18px,3cqw,34px);border-radius:22px;background:rgba(13,17,34,.92);border:1px solid var(--line);box-shadow:0 30px 80px -20px rgba(0,0,0,.95);
  transition:opacity .3s,transform .45s cubic-bezier(.2,1.3,.4,1);min-width:min(320px,88cqw)}
.pn-chroma .cc-summary.is-on{opacity:1;transform:translate(-50%,-50%) scale(1);pointer-events:auto}
.pn-chroma .cc-summary h3{margin:0;font:800 clamp(20px,4cqh,34px)/1.1 var(--font-display),system-ui,sans-serif}
.pn-chroma .cc-summary.is-win h3{background:linear-gradient(90deg,#ffb547,#ff5c9a,#8b6bff);-webkit-background-clip:text;background-clip:text;color:transparent}
.pn-chroma .cc-summary.is-loss h3{color:var(--bad)}
.pn-chroma .cc-summary p{margin:6px 0 12px;color:var(--muted);font-size:13px}
.pn-chroma .cc-summary .cc-big{font:800 clamp(28px,6cqh,52px)/1 var(--font-display),system-ui,sans-serif;color:var(--warn);margin:4px 0 10px}
.pn-chroma .cc-wait{position:absolute;inset:0;display:grid;place-items:center;z-index:66;pointer-events:none;font-weight:600;color:var(--muted);font-size:14px}
.pn-chroma .cc-wait[hidden]{display:none}
.pn-chroma .cc-wait span{padding:8px 14px;border-radius:12px;background:rgba(13,17,34,.85);border:1px solid var(--line)}

/* ---------- compact (short landscape phones) ---------- */
@container (max-height:470px){
  .pn-chroma .cc-table{grid-template-columns:repeat(3,minmax(0,1fr));padding-top:4px}
  .pn-chroma .cc-table.n3{grid-template-areas:"bar bar bar" "s1 s2 s3" "center center center" "ctrl ctrl ctrl" "hand hand hand"}
  .pn-chroma .cc-table.n3 .s1,.pn-chroma .cc-table.n3 .s3{flex-direction:row}
  .pn-chroma .cc-seat{padding:2px}
  .pn-chroma .cc-mini:not(.is-reveal){display:none}
  .pn-chroma .cc-seg>span{display:none}
  .pn-chroma .cc-chip{height:28px}
  .pn-chroma .cc-seg button{height:22px}
  .pn-chroma .cc-hint{display:none}
  .pn-chroma .cc-info small{display:none}
}
@container (max-width:520px){
  .pn-chroma .cc-mini:not(.is-reveal){display:none}
  .pn-chroma .cc-info small{display:none}
  .pn-chroma .cc-seg>span{display:none}
  .pn-chroma .cc-btn{padding:0 10px}
  .pn-chroma .cc-btn kbd{display:none}
}

@keyframes cc-blink{50%{opacity:.35}}
@keyframes cc-ring{0%{transform:scale(.9);opacity:.9}100%{transform:scale(1.25);opacity:0}}
@keyframes cc-pulse{50%{transform:scale(1.08)}}
@keyframes cc-dot{0%,100%{transform:translateY(0);opacity:.4}50%{transform:translateY(-3px);opacity:1}}
@keyframes cc-flow{to{stroke-dashoffset:-48}}
@keyframes cc-flipdir{50%{transform:translate(-50%,-50%) scaleX(-1)}}
@keyframes cc-breathe{50%{box-shadow:0 0 0 2px rgba(0,212,255,.35),0 0 12px rgba(0,212,255,.2)}}
@keyframes cc-ripple{0%{transform:scale(.7);opacity:1}100%{transform:scale(1.5);opacity:0}}
@keyframes cc-wiggle{0%,80%,100%{transform:rotate(0)}85%{transform:rotate(-3deg)}90%{transform:rotate(3deg)}95%{transform:rotate(-2deg)}}
@keyframes cc-newcard{0%{filter:brightness(1.8) drop-shadow(0 0 16px var(--cyan))}100%{filter:drop-shadow(0 8px 12px rgba(0,0,0,.55))}}
@keyframes cc-fade{from{opacity:0}}
@keyframes cc-zoom{from{transform:scale(.9);opacity:0}}
@media (prefers-reduced-motion:reduce){.pn-chroma *{animation-duration:.01ms!important;animation-iteration-count:1!important}}
.pn-chroma.is-rm *{animation:none!important}
.pn-chroma.is-rm .cc-card,.pn-chroma.is-rm .cc-dcard{transition-duration:.01ms}
`;
