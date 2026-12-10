/**
 * Broadcast-style HUD pieces drawn on a game's 2D canvas over the 3D stage (pure Canvas 2D, no three.js).
 * Same visual system as the league match centre's broadcast HUD: dark glass panels (#070a14), a team-colour
 * score block, cyan / amber / red accents, a wipe-in centre sting, a speed gun and ball chips.
 */

let gaming = "";
let sans = "";
/** Site fonts (self-hosted by next/font) resolved once from the CSS variables; system fallbacks otherwise. */
function fonts() {
  if (gaming) return;
  let g = "", s = "";
  if (typeof document !== "undefined") {
    const cs = getComputedStyle(document.body);
    g = cs.getPropertyValue("--font-rajdhani").trim();
    s = cs.getPropertyValue("--font-inter").trim();
  }
  gaming = `${g ? g + ", " : ""}"Rajdhani", system-ui, sans-serif`;
  sans = `${s ? s + ", " : ""}system-ui, sans-serif`;
}
export const fontG = (weight: number, px: number, italic = false) => { fonts(); return `${italic ? "italic " : ""}${weight} ${px}px ${gaming}`; };
export const fontS = (weight: number, px: number) => { fonts(); return `${weight} ${px}px ${sans}`; };

export const HUD = {
  glass: "rgba(7,10,20,0.9)",
  line: "rgba(255,255,255,0.1)",
  cyan: "#00D4FF",
  amber: "#FFB547",
  red: "#FF4D6D",
  green: "#22C98A",
  violet: "#805CFF",
  text: "#FFFFFF",
  muted: "rgba(255,255,255,0.55)",
} as const;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/** Scale factor so HUD text stays legible when the 2D canvas is drawn small (phones). */
export function hudScale(g: CanvasRenderingContext2D, virtualW: number): number {
  const css = g.canvas.clientWidth || virtualW;
  return clamp(0.62 / (css / virtualW), 1, 1.45);
}

export function glass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 8, fill: string = HUD.glass) {
  g.save();
  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = 16;
  g.shadowOffsetY = 6;
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.shadowColor = "transparent";
  g.strokeStyle = HUD.line;
  g.lineWidth = 1;
  g.stroke();
  g.restore();
}

export type ChipTone = "dot" | "run" | "four" | "six" | "wicket" | "extra" | "empty";
export function chipTone(v: string | undefined): ChipTone {
  if (!v) return "empty";
  if (v === "W") return "wicket";
  if (v === "6") return "six";
  if (v === "4") return "four";
  if (v === "Wd" || v === "wd") return "extra";
  if (v === "•" || v === "0") return "dot";
  return "run";
}

export function ballChip(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, v: string | undefined) {
  const tone = chipTone(v);
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  if (tone === "empty") { g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 1; g.stroke(); return; }
  g.fillStyle = tone === "dot" ? "rgba(255,255,255,0.1)" : tone === "run" ? "rgba(255,255,255,0.2)" : tone === "four" ? HUD.cyan : tone === "six" ? HUD.amber : tone === "wicket" ? HUD.red : "rgba(128,92,255,0.75)";
  g.fill();
  g.fillStyle = tone === "four" ? "#00141a" : tone === "six" ? "#241400" : tone === "dot" ? "rgba(255,255,255,0.65)" : "#fff";
  g.font = fontG(700, Math.round(r * (v && v.length > 1 ? 0.95 : 1.15)));
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(v === "•" ? "•" : v!, cx, cy + 0.5);
}

export interface ScoreBugOpts {
  team: string;
  color: string;
  runs: number;
  wkts: number;
  overs: string;
  ofOvers: string;
  /** Second line: e.g. "Need 12 off 9" (coloured). */
  situation?: { text: string; color: string } | null;
  rates?: { label: string; value: string; color?: string }[];
  /** This over (≤ 6 entries; "•", "1", "4", "W", "Wd"…). */
  chips?: string[];
  chipsLabel?: string;
}

/** TV score bug (bottom-left). Returns its width. */
export function scoreBug(g: CanvasRenderingContext2D, x: number, y: number, o: ScoreBugOpts, k = 1): number {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  const h = 44;
  // measure
  g.font = fontG(700, 26);
  const score = `${o.runs}-${o.wkts}`;
  const sw = g.measureText(score).width;
  g.font = fontG(700, 15);
  const tw = g.measureText(o.team).width;
  const blockW = 14 + tw + 10 + sw + 10 + 44;
  const rates = o.rates ?? [];
  const ratesW = rates.length * 50;
  const chips = o.chips ?? null;
  const chipsW = chips ? 6 * 19 + 12 : 0;
  const w = blockW + ratesW + chipsW + (o.situation ? 0 : 0) + 8;
  const totalH = o.situation ? h + 20 : h;
  glass(g, 0, -totalH, w, totalH, 8);
  // team block
  g.save();
  g.beginPath();
  g.roundRect(0, -totalH, blockW, h, [8, 0, 0, o.situation ? 0 : 8]);
  g.clip();
  const gr = g.createLinearGradient(0, 0, blockW, 0);
  gr.addColorStop(0, o.color);
  gr.addColorStop(0.75, o.color + "c0");
  gr.addColorStop(1, o.color + "80");
  g.fillStyle = gr;
  g.fillRect(0, -totalH, blockW, h);
  g.restore();
  const cy = -totalH + h / 2;
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillStyle = "#fff";
  g.shadowColor = "rgba(0,0,0,0.45)";
  g.shadowBlur = 4;
  g.font = fontG(700, 15);
  g.fillText(o.team, 12, cy + 1);
  g.font = fontG(700, 26);
  g.fillText(score, 12 + tw + 10, cy + 1);
  g.shadowBlur = 0;
  g.font = fontG(700, 14);
  g.fillText(o.overs, 12 + tw + 10 + sw + 10, cy - 5);
  g.font = fontS(700, 8);
  g.fillStyle = "rgba(255,255,255,0.75)";
  g.fillText(`OF ${o.ofOvers} OV`, 12 + tw + 10 + sw + 10, cy + 9);
  // rates
  let rx = blockW + 10;
  for (const r of rates) {
    g.textAlign = "left";
    g.font = fontS(700, 8);
    g.fillStyle = HUD.muted;
    g.fillText(r.label.toUpperCase(), rx, cy - 8);
    g.font = fontG(700, 15);
    g.fillStyle = r.color ?? "#fff";
    g.fillText(r.value, rx, cy + 7);
    rx += 50;
  }
  if (chips) {
    for (let i = 0; i < 6; i++) ballChip(g, rx + 9 + i * 19, cy, 8, chips[i]);
  }
  if (o.situation) {
    g.font = fontS(700, 11);
    g.fillStyle = o.situation.color;
    g.textAlign = "left";
    g.fillText(o.situation.text, 12, -10);
  }
  g.restore();
  return w * k;
}

export type StingTone = "four" | "six" | "wicket" | "extra" | "info" | "result" | "dot";
const TONE: Record<StingTone, { bar: string; title: string; label?: string }> = {
  four: { bar: HUD.cyan, title: "#fff", label: "BOUNDARY" },
  six: { bar: HUD.amber, title: "#fff", label: "MAXIMUM" },
  wicket: { bar: HUD.red, title: "#fff", label: "WICKET" },
  extra: { bar: HUD.violet, title: "#fff", label: "EXTRA" },
  info: { bar: HUD.cyan, title: "#fff" },
  dot: { bar: "rgba(255,255,255,0.5)", title: "#fff" },
  result: { bar: HUD.violet, title: "#fff", label: "RESULT" },
};

/** Centre-top sting: coloured flash bar + dark glass panel that wipes in left → right. `age` in seconds. */
export function sting(g: CanvasRenderingContext2D, cx: number, y: number, title: string, detail: string, tone: StingTone, age: number, opts: { big?: boolean; reduced?: boolean; scale?: number; color?: string } = {}) {
  const t = TONE[tone];
  const big = opts.big ?? (tone === "four" || tone === "six" || tone === "wicket" || tone === "result");
  const k = opts.scale ?? 1;
  g.save();
  g.translate(cx, y);
  g.scale(k, k);
  g.font = fontG(700, big ? 46 : 28, true);
  const tw = g.measureText(title).width;
  g.font = fontS(600, 13);
  const dw = detail ? g.measureText(detail).width : 0;
  const w = Math.max(tw, dw) + 48;
  const h = big ? (detail ? 84 : 66) : detail ? 60 : 44;
  const wipe = opts.reduced ? 1 : easeOut(age / 0.28);
  const fade = clamp(age * 6, 0, 1);
  g.globalAlpha = fade;
  g.save();
  g.beginPath();
  g.rect(-w / 2, 0, w * wipe, h);
  g.clip();
  glass(g, -w / 2, 0, w, h, 8);
  g.fillStyle = opts.color ?? t.bar;
  g.fillRect(-w / 2, 0, 6, h);
  if (big) g.fillRect(w / 2 - 6, 0, 6, h);
  let ty = big ? h / 2 - (detail ? 9 : 0) : h / 2 - (detail ? 8 : 0);
  if (t.label && !big) {
    g.font = fontS(700, 8);
    g.fillStyle = HUD.muted;
    g.textAlign = "center";
    g.fillText(t.label, 0, 9);
    ty += 3;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = fontG(700, big ? 46 : 28, true);
  g.fillStyle = t.title;
  g.fillText(title, 0, ty + 2);
  if (detail) {
    g.font = fontS(600, 13);
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.fillText(detail, 0, h - 14);
  }
  g.restore();
  g.restore();
}

/** Speed gun: km/h block + delivery description (anchored at its top-left). */
export function speedGun(g: CanvasRenderingContext2D, x: number, y: number, kmh: number, what: string, age: number, k = 1) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.globalAlpha = clamp(age * 5, 0, 1);
  g.font = fontS(600, 11);
  const ww = Math.max(70, g.measureText(what).width + 20);
  const w = 54 + ww;
  glass(g, 0, 0, w, 40, 8);
  g.fillStyle = "rgba(255,255,255,0.06)";
  g.beginPath();
  g.roundRect(0, 0, 54, 40, [8, 0, 0, 8]);
  g.fill();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#fff";
  g.font = fontG(700, 22);
  g.fillText(String(Math.round(kmh)), 27, 17);
  g.font = fontS(700, 8);
  g.fillStyle = HUD.muted;
  g.fillText("KM/H", 27, 32);
  g.textAlign = "left";
  g.font = fontS(700, 8);
  g.fillStyle = HUD.cyan;
  g.fillText("DELIVERY", 64, 13);
  g.font = fontS(600, 11);
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.fillText(what, 64, 27);
  g.restore();
}

/** Small rounded caption chip centred at (cx, cy). */
export function pill(g: CanvasRenderingContext2D, cx: number, cy: number, text: string, color: string = HUD.text, opts: { label?: string; border?: string; k?: number; size?: number } = {}) {
  const k = opts.k ?? 1;
  g.save();
  g.translate(cx, cy);
  g.scale(k, k);
  const size = opts.size ?? 12;
  g.font = fontS(700, size);
  const tw = g.measureText(text).width;
  g.font = fontS(700, 8);
  const lw = opts.label ? g.measureText(opts.label).width + 8 : 0;
  const w = tw + lw + 26, h = size + 14;
  glass(g, -w / 2, -h / 2, w, h, h / 2, "rgba(7,10,20,0.82)");
  if (opts.border) { g.strokeStyle = opts.border; g.lineWidth = 1.2; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, h / 2); g.stroke(); }
  g.textBaseline = "middle";
  g.textAlign = "left";
  let x = -w / 2 + 13;
  if (opts.label) { g.font = fontS(700, 8); g.fillStyle = HUD.muted; g.fillText(opts.label, x, 0.5); x += lw; }
  g.font = fontS(700, size);
  g.fillStyle = color;
  g.fillText(text, x, 0.5);
  g.restore();
}

/* ------------------------------------------------------------------ layout-aware pieces (stage CSS px) */

export interface Rect { x: number; y: number; w: number; h: number }

/** Stage layout class: phones in portrait get a top score bar + bottom dock; short landscape gets touch-size controls. */
export type HudMode = "desktop" | "landscape" | "portrait";
export function hudMode(w: number, h: number, touch: boolean): HudMode {
  if (h > w * 1.05) return "portrait";
  if (touch || h < 520) return "landscape";
  return "desktop";
}

/** Rounded control (≥ 44 px tall where used for touch). */
export function control(
  g: CanvasRenderingContext2D, r: Rect, label: string,
  o: { sub?: string; active?: boolean; color?: string; disabled?: boolean; fill?: string; size?: number; badge?: string; badgeColor?: string } = {},
) {
  g.save();
  g.globalAlpha = o.disabled ? 0.42 : 1;
  const c = o.color ?? HUD.cyan;
  if (o.fill) { g.fillStyle = o.fill; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, Math.min(14, r.h / 2)); g.fill(); }
  else glass(g, r.x, r.y, r.w, r.h, Math.min(14, r.h / 2), o.active ? "rgba(12,18,34,0.94)" : HUD.glass);
  if (o.active) { g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, Math.min(13, r.h / 2 - 1)); g.stroke(); }
  let x = r.x + r.w / 2;
  g.textBaseline = "middle";
  if (o.badge) {
    const bw = Math.min(26, r.h - 14);
    g.fillStyle = o.badgeColor ?? c;
    g.beginPath(); g.roundRect(r.x + 8, r.y + (r.h - bw) / 2, bw, bw, 6); g.fill();
    g.fillStyle = "#0B0E18"; g.font = fontG(700, Math.round(bw * 0.7)); g.textAlign = "center";
    g.fillText(o.badge, r.x + 8 + bw / 2, r.y + r.h / 2 + 1);
    x = r.x + 8 + bw + (r.w - 8 - bw) / 2;
  }
  g.textAlign = "center";
  g.fillStyle = o.fill ? "#fff" : o.active ? "#fff" : "rgba(255,255,255,0.88)";
  const size = o.size ?? 14;
  if (o.sub) {
    g.font = fontS(800, size); g.fillText(label, x, r.y + r.h / 2 - 8);
    g.font = fontS(600, 12); g.fillStyle = HUD.muted; g.fillText(o.sub, x, r.y + r.h / 2 + 10);
  } else { g.font = fontS(800, size); g.fillText(label, x, r.y + r.h / 2 + 0.5); }
  g.restore();
}

/** Compact dismissible help chip (centred at cx). Returns the close-button rect. */
export function helpChip(g: CanvasRenderingContext2D, cx: number, y: number, text: string, maxW: number, alpha = 1): Rect {
  g.save();
  g.globalAlpha = alpha;
  g.font = fontS(600, 13);
  let t = text;
  while (g.measureText(t).width > maxW - 64 && t.length > 8) t = t.slice(0, -2);
  if (t !== text) t = t.trimEnd() + "…";
  const w = g.measureText(t).width + 64, h = 36;
  const x = cx - w / 2;
  glass(g, x, y, w, h, 18);
  g.fillStyle = HUD.cyan; g.font = fontS(800, 13); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("?", x + 18, y + h / 2);
  g.fillStyle = "rgba(255,255,255,0.9)"; g.font = fontS(600, 13); g.textAlign = "left";
  g.fillText(t, x + 30, y + h / 2 + 0.5);
  g.fillStyle = HUD.muted; g.font = fontS(700, 15); g.textAlign = "center";
  g.fillText("×", x + w - 18, y + h / 2);
  g.restore();
  // Generous close target (44 px) around the ×.
  return { x: x + w - 40, y: y - 4, w: 44, h: 44 };
}

/** Phone top bar: team chip, big score, overs, and a coloured situation line + up to 6 ball chips. */
export function topBar(
  g: CanvasRenderingContext2D, w: number,
  o: { team: string; color: string; score: string; overs: string; line: string; lineColor: string; right?: { label: string; value: string; color?: string }; chips?: string[] },
): number {
  const x = 8, y = 8, bw = w - 16, h = o.chips ? 84 : 62;
  glass(g, x, y, bw, h, 12);
  g.fillStyle = o.color; g.beginPath(); g.roundRect(x, y, 52, 40, [12, 0, 8, 0]); g.fill();
  g.fillStyle = "#fff"; g.font = fontG(700, 18); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(o.team, x + 26, y + 21);
  g.textAlign = "left";
  g.font = fontG(700, 30); g.fillText(o.score, x + 62, y + 22);
  const sw = g.measureText(o.score).width;
  g.font = fontS(600, 13); g.fillStyle = HUD.muted; g.fillText(o.overs, x + 70 + sw, y + 24);
  if (o.right) {
    g.textAlign = "right";
    g.font = fontS(700, 12); g.fillStyle = HUD.muted; g.fillText(o.right.label, x + bw - 12, y + 13);
    g.font = fontG(700, 22); g.fillStyle = o.right.color ?? "#fff"; g.fillText(o.right.value, x + bw - 12, y + 32);
  }
  g.textAlign = "left";
  g.font = fontS(700, 13); g.fillStyle = o.lineColor;
  g.fillText(o.line, x + 12, y + 52);
  if (o.chips) {
    for (let i = 0; i < 6; i++) ballChip(g, x + bw - 12 - 10 - (5 - i) * 25, y + 68, 10, o.chips[i]);
  }
  return y + h;
}
