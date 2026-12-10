/**
 * Wicket Hunter – HUD over the 3D stage, laid out in stage CSS pixels for desktop, short landscape (phones)
 * and portrait. Same information and controls as the 2D HUD (score, target, last six balls, delivery types,
 * BOWL, release meter, banners); returns the tappable controls for index.ts to hit-test. Pure Canvas 2D.
 */
import type { HudButton } from "../cricket3d/host";
import { HUD, ballChip, control, fontG, fontS, glass, helpChip, hudMode, topBar, type Rect } from "../cricket3d/hud";
import { METER_SWEET, TOTAL_BALLS, TOTAL_WICKETS, TYPE_INFO, TYPES, type DType } from "./rules";
import type { BowlingState } from "./index";

const ACCENT = "#FF6B4A";
const GOLD = "#FFC857";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const overs = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;

export interface BowlingUi { [k: string]: boolean | number }

function typeSub(s: BowlingState, t: DType) {
  const info = TYPE_INFO[t];
  if (t === "swing") return s.dirs.swing === -1 ? "Outswing ←" : "Inswing →";
  if (t === "spin") return s.dirs.spin === 1 ? "Off-spin →" : "Leg-spin ←";
  return `${info.kmh[0]}–${info.kmh[1]} km/h`;
}

/** Strip chips use the 2D game's symbols ("•" dot, "Wd", "W", runs). */
const chipsOf = (s: BowlingState) => Array.from({ length: 6 }, (_, i) => s.strip[i]);

export function drawBowlHud(s: BowlingState, g: CanvasRenderingContext2D, w: number, h: number, ui: BowlingUi, touch: boolean): HudButton[] {
  const mode = hudMode(w, h, touch);
  const btns: HudButton[] = [];
  const need = Math.max(0, s.target - s.runs), left = TOTAL_BALLS - s.legal;
  const needText = s.phase === "end" ? (s.won ? "Total defended" : "Target reached") : `Need ${need} off ${left} ball${left === 1 ? "" : "s"}`;
  const needColor = need > left * 1.5 ? HUD.green : need < left * 0.8 ? HUD.red : HUD.amber;
  const portrait = mode === "portrait";
  const k = mode === "desktop" ? clamp(Math.min(w / 1100, h / 680), 1, 1.35) : 1;
  const plan = s.phase === "plan";
  g.textBaseline = "middle";

  // ---------------------------------------------------------------- score
  let topY: number;
  if (portrait) {
    topY = topBar(g, w, { team: "CPU", color: "#1E3A8A", score: `${s.runs}/${s.wkts}`, overs: `${overs(s.legal)} / 3 ov`, line: needText, lineColor: needColor, right: { label: "TARGET", value: String(s.target), color: GOLD }, chips: chipsOf(s) }) + 8;
    pillLine(g, w / 2, topY + 16, `YOUR SCORE ${s.score}  ·  Wicket +150 · Dot ball +20`, HUD.text, 13);
    topY += 34;
  } else {
    const pw = 286, ph = 120;
    g.save(); g.translate(12, 12); g.scale(k, k);
    leftPanel(g, s, pw, ph, needText, needColor);
    g.restore();
    g.save(); g.translate(w - 12 - pw * k, 12); g.scale(k, k);
    rightPanel(g, s, pw, ph);
    g.restore();
    topY = 12 + ph * k + 10;
  }

  // ---------------------------------------------------------------- phase label / meter (top centre)
  const midTop = portrait ? topY + 8 : 34 * k;
  if (s.phase === "runup" || (s.phase === "live" && s.now - s.accT < 1.2)) {
    const mw = portrait ? w - 40 : mode === "landscape" ? Math.min(300, w - 2 * (286 + 24)) : 300 * k;
    drawMeter(s, g, w / 2, portrait ? h * 0.42 : midTop + 30, Math.max(180, mw));
  } else if (plan) {
    const label = `YOUR DELIVERY · BALL ${Math.min(TOTAL_BALLS, s.legal + 1)} OF ${TOTAL_BALLS}`;
    if (portrait) pillLine(g, w / 2, midTop + 12, label, GOLD, 13);
    else { g.font = fontS(900, 15 * k); g.fillStyle = GOLD; g.textAlign = "center"; g.shadowColor = "rgba(0,0,0,0.7)"; g.shadowBlur = 6; g.fillText(label, w / 2, midTop); g.shadowBlur = 0; }
  }

  // ---------------------------------------------------------------- delivery types + BOWL
  if (portrait || mode === "landscape") {
    // Bottom dock: five types in a row, BOWL beside them (landscape) or full width below (portrait).
    const pad = 10, gap = 6, rowH = 48;
    const bowl: Rect = portrait ? { x: pad, y: h - pad - 56, w: w - pad * 2, h: 56 } : { x: w - pad - 140, y: h - pad - rowH, w: 140, h: rowH };
    const rowY = portrait ? bowl.y - gap - rowH : h - pad - rowH;
    const rowW = portrait ? w - pad * 2 : bowl.x - gap - pad;
    const cw = (rowW - gap * 4) / 5;
    TYPES.forEach((t, i) => {
      const r: Rect = { x: pad + i * (cw + gap), y: rowY, w: cw, h: rowH };
      const sel = s.type === t, info = TYPE_INFO[t];
      control(g, r, info.label, { active: sel, color: info.color, disabled: !plan && !sel, size: cw < 80 ? 12 : 13, badge: cw >= 96 ? String(i + 1) : undefined, badgeColor: info.color, fill: sel ? info.color + "CC" : undefined });
      btns.push({ id: `type:${i}`, ...r });
    });
    bowlButton(g, s, bowl, portrait ? 22 : 18);
    btns.push({ id: "bowl", ...bowl });
    if (plan) {
      const info = TYPE_INFO[s.type];
      pillLine(g, w / 2, rowY - 22, `${info.label} · ${typeSub(s, s.type)} – ${info.blurb}`, info.color, 13, w - 20);
    }
  } else {
    // Desktop: type column on the left, BOWL bottom-right (as in 2D), scaled.
    TYPES.forEach((t, i) => {
      const r: Rect = { x: 14 * k, y: topY + 8 * k + i * 66 * k, w: 158 * k, h: 58 * k };
      typeButton(g, s, t, i, r, k);
      btns.push({ id: `type:${i}`, ...r });
    });
    const bowl: Rect = { x: w - 14 * k - 158 * k, y: h - 14 * k - 74 * k, w: 158 * k, h: 74 * k };
    bowlButton(g, s, bowl, 24 * k, k);
    btns.push({ id: "bowl", ...bowl });
    if (plan) {
      const info = TYPE_INFO[s.type];
      pillLine(g, w / 2, h - 30 * k, `${info.label} – ${info.blurb}`, info.color, 15 * k);
    }
  }

  // ---------------------------------------------------------------- help chip (first two balls, dismissible)
  if (plan && !ui.helpOff && s.legal < 2) {
    const text = touch ? "Drag on the pitch to set your mark · tap a delivery · BOWL, then tap in the green"
      : "Drag on the pitch or use the arrows to set the mark · 1–5 change type (again = flip) · Space to bowl";
    const y = portrait ? h - 10 - 56 - 6 - 48 - 44 - 46 : mode === "landscape" ? h - 10 - 48 - 44 - 46 : h - 30 * k - 60;
    const close = helpChip(g, w / 2, y, text, Math.min(w - 16, 640));
    btns.push({ id: "help", ...close });
  }

  // ---------------------------------------------------------------- notice, appeal, banner, flash
  if (s.notice && plan) {
    const a = clamp(3.5 - (s.now - s.notice.t), 0, 1);
    if (a > 0) { g.globalAlpha = a; pillLine(g, w / 2, portrait ? h * 0.5 : h * 0.62, s.notice.text, HUD.text, portrait ? 13 : 15, w - 20); g.globalAlpha = 1; }
  }
  if (s.appeal >= 0 && s.now - s.appeal < 1.1 && s.phase !== "result") {
    const t = s.now - s.appeal;
    g.save();
    g.globalAlpha = clamp(1.4 - t, 0, 1);
    g.translate(w / 2, h * (portrait ? 0.45 : 0.55));
    g.rotate(-0.08);
    const sc = (0.8 + ease(t / 0.2) * 0.3) * (portrait ? 0.9 : k);
    g.scale(sc, sc);
    g.font = fontG(700, 48, true); g.textAlign = "center";
    g.lineWidth = 6; g.strokeStyle = "#1A0E06"; g.strokeText("HOWZAT?!", 0, 0);
    g.fillStyle = GOLD; g.fillText("HOWZAT?!", 0, 0);
    g.restore();
  }
  drawBanner(g, s, w, h, portrait ? Math.min(1, (w - 20) / 560) : mode === "landscape" ? 0.85 : k);
  if (s.flash > 0) { g.fillStyle = `rgba(255,240,200,${s.flash * 0.25})`; g.fillRect(0, 0, w, h); }
  return btns;
}

/* ------------------------------------------------------------------ pieces */

function pillLine(g: CanvasRenderingContext2D, cx: number, cy: number, text: string, color: string, size: number, maxW = 900) {
  g.save();
  g.font = fontS(700, size);
  let t = text;
  while (g.measureText(t).width > maxW - 28 && t.length > 8) t = t.slice(0, -2);
  if (t !== text) t = t.trimEnd() + "…";
  const tw = g.measureText(t).width + 28, ph = size + 16;
  glass(g, cx - tw / 2, cy - ph / 2, tw, ph, ph / 2);
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(t, cx, cy + 0.5);
  g.restore();
}

function leftPanel(g: CanvasRenderingContext2D, s: BowlingState, pw: number, ph: number, needText: string, needColor: string) {
  glass(g, 0, 0, pw, ph, 14);
  g.textBaseline = "alphabetic"; g.textAlign = "left";
  g.fillStyle = HUD.muted; g.font = fontS(700, 13);
  g.fillText("CPU XI CHASING", 16, 24);
  g.textAlign = "right"; g.fillStyle = GOLD;
  g.fillText(`TARGET ${s.target}`, pw - 16, 24);
  g.textAlign = "left"; g.fillStyle = HUD.text; g.font = fontG(700, 44);
  const sc = `${s.runs}/${s.wkts}`;
  g.fillText(sc, 14, 68);
  const tw = g.measureText(sc).width;
  g.font = fontS(700, 15); g.fillStyle = HUD.muted;
  g.fillText(`(${overs(s.legal)} / 3 ov)`, 22 + tw, 66);
  g.font = fontS(800, 15); g.fillStyle = needColor;
  g.fillText(needText, 16, 100);
  for (let i = 0; i < TOTAL_WICKETS; i++) {
    const x = pw - 16 - i * 20, y = 94;
    g.fillStyle = i < s.wkts ? GOLD : "rgba(255,255,255,0.14)";
    g.beginPath(); g.roundRect(x - 3, y - 13, 6, 18, 2); g.fill();
  }
}

function rightPanel(g: CanvasRenderingContext2D, s: BowlingState, pw: number, ph: number) {
  glass(g, 0, 0, pw, ph, 14);
  g.textBaseline = "alphabetic";
  g.fillStyle = HUD.muted; g.font = fontS(700, 13); g.textAlign = "left";
  g.fillText("LAST 6 BALLS", 16, 24);
  g.textAlign = "right"; g.fillStyle = HUD.text; g.font = fontS(800, 13);
  g.fillText(`SCORE ${s.score}`, pw - 16, 24);
  const chips = chipsOf(s);
  for (let i = 0; i < 6; i++) ballChip(g, 32 + i * 44, 56, 16, chips[i]);
  g.textBaseline = "alphabetic"; g.textAlign = "left"; g.font = fontS(700, 13); g.fillStyle = HUD.muted;
  const lb = s.lastBall;
  const info = s.phase === "live" || s.phase === "result"
    ? `${TYPE_INFO[s.type].label} · ${s.kmh} km/h · ${s.accLabel}`
    : lb ? `Last: ${TYPE_INFO[lb.type].label} · ${lb.kmh} km/h · ${lb.label}` : "Points: Wicket +150 · Dot ball +20";
  g.fillText(info, 16, 102);
}

function typeButton(g: CanvasRenderingContext2D, s: BowlingState, t: DType, i: number, r: Rect, k: number) {
  const sel = s.type === t, info = TYPE_INFO[t], active = s.phase === "plan";
  g.save();
  g.translate(r.x, r.y); g.scale(k, k);
  const bw = r.w / k, bh = r.h / k;
  g.globalAlpha = active || sel ? 1 : 0.45;
  if (sel) { g.shadowColor = info.color; g.shadowBlur = 16; }
  const gr = g.createLinearGradient(0, 0, bw, bh);
  gr.addColorStop(0, sel ? info.color + "40" : "rgba(28,34,56,0.92)"); gr.addColorStop(1, sel ? "rgba(20,24,40,0.95)" : "rgba(14,18,32,0.92)");
  g.fillStyle = gr;
  g.beginPath(); g.roundRect(0, 0, bw, bh, 12); g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = sel ? info.color : "rgba(255,255,255,0.1)"; g.lineWidth = sel ? 2.5 : 1.5; g.stroke();
  g.fillStyle = info.color; g.beginPath(); g.roundRect(10, 12, 26, 34, 7); g.fill();
  g.fillStyle = "#0B0E18"; g.font = fontG(700, 20); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(String(i + 1), 23, 30);
  g.textAlign = "left"; g.fillStyle = HUD.text; g.font = fontS(900, 16);
  g.fillText(info.label, 46, 21);
  g.fillStyle = HUD.muted; g.font = fontS(600, 12);
  g.fillText(typeSub(s, t), 46, 40);
  g.restore();
}

function bowlButton(g: CanvasRenderingContext2D, s: BowlingState, r: Rect, size: number, k = 1) {
  const can = s.phase === "plan";
  g.save();
  g.globalAlpha = can ? 1 : 0.4;
  const pulse = can ? 0.5 + 0.5 * Math.sin(s.now * 4) : 0;
  g.shadowColor = ACCENT; g.shadowBlur = 10 + pulse * 14;
  const gr = g.createLinearGradient(0, r.y, 0, r.y + r.h);
  gr.addColorStop(0, "#FF8A5C"); gr.addColorStop(1, "#D93A2B");
  g.fillStyle = gr; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, Math.min(16, r.h / 2)); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  const label = s.phase === "runup" ? "RELEASE!" : "BOWL";
  if (r.h >= 70) {
    g.font = fontG(700, size); g.fillText(label, r.x + r.w / 2, r.y + r.h * 0.4);
    g.font = fontS(700, 12 * k); g.fillStyle = "rgba(255,255,255,0.88)"; g.fillText(s.phase === "runup" ? "Space / tap" : "Space / tap", r.x + r.w / 2, r.y + r.h * 0.74);
  } else { g.font = fontG(700, size); g.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1); }
  g.restore();
}

function drawMeter(s: BowlingState, g: CanvasRenderingContext2D, cx: number, cy: number, mw: number) {
  const mh = 16, x = cx - mw / 2, y = cy;
  glass(g, x - 16, y - 46, mw + 32, 76, 14);
  const gr = g.createLinearGradient(x, 0, x + mw, 0);
  gr.addColorStop(0, "#5A1E2C"); gr.addColorStop(METER_SWEET - 0.2, "#B85C2A"); gr.addColorStop(METER_SWEET, "#2FD18F"); gr.addColorStop(METER_SWEET + 0.2, "#B85C2A"); gr.addColorStop(1, "#5A1E2C");
  g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, mw, mh, 8); g.fill();
  const pz = s.cfg.perfect;
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillRect(x + (METER_SWEET - pz) * mw, y - 3, 2, mh + 6);
  g.fillRect(x + (METER_SWEET + pz) * mw - 2, y - 3, 2, mh + 6);
  const nx = x + clamp(s.needle, 0, 1) * mw;
  g.save(); g.shadowColor = "#fff"; g.shadowBlur = 12; g.fillStyle = "#fff";
  g.beginPath(); g.moveTo(nx, y - 6); g.lineTo(nx - 7, y - 16); g.lineTo(nx + 7, y - 16); g.closePath(); g.fill();
  g.fillRect(nx - 1.5, y - 6, 3, mh + 10);
  g.restore();
  g.textAlign = "center"; g.textBaseline = "middle";
  if (s.phase === "runup") { g.fillStyle = HUD.text; g.font = fontS(900, 14); g.fillText("RELEASE IN THE GREEN – Space / tap", cx, y - 26); }
  else {
    const c = s.accLabel === "PERFECT" ? HUD.green : s.accLabel === "GOOD" ? HUD.cyan : HUD.amber;
    g.fillStyle = c; g.font = fontS(900, 17); g.fillText(s.accLabel === "PERFECT" ? "PERFECT RELEASE!" : `${s.accLabel} RELEASE`, cx, y - 26);
  }
}

function drawBanner(g: CanvasRenderingContext2D, s: BowlingState, w: number, h: number, k: number) {
  const b = s.banner;
  if (!b) return;
  const t = s.now - b.t;
  const e = ease(Math.min(1, t / 0.25));
  const sc = (0.6 + 0.4 * e + (t < 0.35 ? Math.sin(t * 18) * 0.04 * (1 - t / 0.35) : 0)) * k;
  const cx = w / 2, cy = h * (s.phase === "end" ? 0.5 : 0.56);
  g.save();
  g.globalAlpha = e;
  const bw = 520 * k, bh = 112 * k;
  const gr = g.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
  gr.addColorStop(0, "rgba(8,10,20,0)"); gr.addColorStop(0.2, "rgba(8,10,20,0.86)"); gr.addColorStop(0.8, "rgba(8,10,20,0.86)"); gr.addColorStop(1, "rgba(8,10,20,0)");
  g.fillStyle = gr; g.fillRect(cx - bw / 2 - 60 * k, cy - bh / 2, bw + 120 * k, bh);
  g.fillStyle = b.color; g.fillRect(cx - 140 * k * e, cy - bh / 2, 280 * k * e, 3); g.fillRect(cx - 140 * k * e, cy + bh / 2 - 3, 280 * k * e, 3);
  g.translate(cx, cy - 10 * k);
  g.scale(sc, sc);
  g.shadowColor = b.color; g.shadowBlur = 24;
  g.fillStyle = b.color; g.font = fontG(700, 58, true); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(b.text, 0, 0);
  g.restore();
  g.save();
  g.globalAlpha = clamp((t - 0.15) / 0.3, 0, 1);
  g.fillStyle = HUD.text; g.font = fontS(700, Math.max(13, 18 * k)); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(b.sub, cx, cy + 34 * k);
  g.restore();
}
