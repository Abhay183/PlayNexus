/**
 * Boundary Blitz – broadcast HUD drawn over the 3D stage (Canvas 2D, transparent background).
 * Same information as the 2D HUD (score, chase equation, this over, delivery, timing, aim, field map),
 * styled like the league match centre's broadcast graphics.
 */
import { pathAt, BALLS, WICKETS } from "./rules";
import { H, W } from "./draw";
import { BATTER } from "./timing";
import { HUD, control, fontS, glass, helpChip, hudMode, pill, scoreBug, speedGun, sting, topBar, type Rect, type StingTone } from "../cricket3d/hud";
import type { HudButton } from "../cricket3d/host";
import type { BattingState } from "./index";

const ACCENT = "#1FD1A5";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function drawLoading(g: CanvasRenderingContext2D) {
  g.fillStyle = "#050816";
  g.fillRect(0, 0, W, H);
  pill(g, W / 2, H / 2, "Loading the 3D stadium…", HUD.text, { label: "BOUNDARY BLITZ", size: 14 });
}

function toneOf(s: BattingState): StingTone {
  const o = s.shot?.event.outcome;
  return o === "six" ? "six" : o === "four" ? "four" : o === "bowled" || o === "caught" ? "wicket" : o === "wide" ? "extra" : o === "runs" ? "info" : "dot";
}

/** UI-only HUD state (lives on the 3D host; never read by the rules). */
export interface BattingUi { [k: string]: boolean | number }

/**
 * The 3D-mode HUD in stage CSS pixels (w × h), laid out for desktop, short landscape (phones) or portrait.
 * Returns the tappable controls; index.ts hit-tests them before its normal tap-to-swing handling.
 */
export function drawHud3d(s: BattingState, g: CanvasRenderingContext2D, w: number, h: number, ui: BattingUi): HudButton[] {
  const mode = hudMode(w, h, s.touch);
  const btns: HudButton[] = [];
  g.textBaseline = "middle";
  const legal = Math.min(s.balls, BALLS);
  const need = Math.max(0, s.cfg.target - s.runs), left = BALLS - legal;
  const situation = s.phase === "finish" ? { text: s.finishText, color: s.won ? HUD.green : HUD.red }
    : need > 0 ? { text: `Need ${need} off ${left} ball${left === 1 ? "" : "s"} · ${WICKETS - s.wkts} wkt${WICKETS - s.wkts === 1 ? "" : "s"} left`, color: HUD.cyan }
    : { text: "Target reached", color: HUD.green };
  const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
  const rrr = need > 0 && left > 0 ? (need / (left / 6)).toFixed(2) : "–";
  const chips = s.last6.slice(-6);
  const portrait = mode === "portrait";
  const k = mode === "desktop" ? clamp(Math.min(w / 1100, h / 680), 1, 1.4) : 1;

  // ----- score (portrait: top bar; otherwise TV score bug bottom-left)
  let topY = 8;
  if (portrait) {
    topY = topBar(g, w, { team: "BLZ", color: "#0E7C66", score: `${s.runs}-${s.wkts}`, overs: `${overs} / 3 ov`, line: situation.text, lineColor: situation.color, right: { label: `TARGET ${s.cfg.target} · RRR`, value: rrr, color: HUD.cyan }, chips }) + 8;
  } else {
    scoreBug(g, 12, h - 12, { team: "BLZ", color: "#0E7C66", runs: s.runs, wkts: s.wkts, overs, ofOvers: "3", situation, rates: [{ label: "Target", value: String(s.cfg.target) }, { label: "RRR", value: rrr, color: HUD.cyan }], chips }, k);
  }

  // ----- prompt
  let prompt = "", pc: string = HUD.muted;
  if (s.phase === "ready") { prompt = s.overMsg || (s.balls === 0 && s.runs === 0 ? "THE CHASE BEGINS" : "BOWLER AT THE TOP OF HIS MARK"); pc = s.overMsg ? HUD.amber : "rgba(255,255,255,0.85)"; }
  else if (s.phase === "runup") { prompt = "BOWLER RUNNING IN · GET READY"; pc = HUD.text; }
  if (prompt) pill(g, w / 2, portrait ? topY + 18 : 24 * k, prompt, pc, { k: portrait ? 1 : k, size: portrait ? 13 : 12 });

  // ----- speed gun once the ball is bowled
  if (s.phase === "ball" || s.phase === "shot" || s.phase === "result") {
    const age = s.phase === "ball" ? s.pt : 1;
    if (portrait) pill(g, w / 2, topY + 18, `${s.del.kmh} km/h · ${s.del.label}`, HUD.text, { size: 13 });
    else speedGun(g, 12, 12, s.del.kmh, s.del.label, age, k);
  }

  // ----- field map (portrait: collapsible behind a MAP button)
  if (portrait) {
    const open = !!ui.map;
    const mb: Rect = { x: w - 8 - 52, y: topY + 44, w: 52, h: 44 };
    control(g, mb, open ? "×" : "MAP", { size: 13, active: open });
    btns.push({ id: "map", ...mb });
    if (open) drawFieldMap(s, g, w - 8, mb.y + 50, 1);
  } else drawFieldMap(s, g, w - 12, 12, k);

  // ----- sting (FOUR / SIX / WICKET / runs)
  const stingY = portrait ? h * 0.3 : 64 * k;
  if (s.banner && (s.phase === "shot" || s.phase === "result")) {
    const b = s.banner;
    const o = s.shot?.event.outcome;
    sting(g, w / 2, stingY, b.text.replace(/!$/, ""), b.sub, toneOf(s), b.t, { big: b.big, scale: portrait ? Math.min(1, (w - 24) / 340) : k, color: o === "four" ? ACCENT : undefined });
  } else if (s.phase === "shot" && s.shot && s.shot.event.outcome === "runs" && s.runsShown > 0) {
    pill(g, w / 2, stingY + 20, `RUNNING · ${s.runsShown}`, HUD.text, { label: "RUNS", k: portrait ? 1 : k, size: 15 });
  }

  // ----- timing meter
  if (s.timing && (s.phase === "shot" || s.phase === "result") && s.timing.t < 3) {
    drawTiming(s, g, w / 2, portrait ? h * 0.3 + 120 : 190 * k, portrait ? 1.3 : k);
  }

  // ----- aim + swing controls
  if (s.phase !== "finish") {
    if (portrait) {
      // Bottom dock: LEG / STRAIGHT / OFF / LOFT row (48 px) and a full-width SWING button (56 px).
      const pad = 10, gap = 8, rowH = 48, swH = 56;
      const swing: Rect = { x: pad, y: h - pad - swH, w: w - pad * 2, h: swH };
      const cw = (w - pad * 2 - gap * 3) / 4, ry = swing.y - gap - rowH;
      aimRow(s, g, btns, pad, ry, cw, rowH, gap);
      control(g, swing, "SWING", { fill: s.phase === "ball" ? "#0E9F7E" : "rgba(14,159,126,0.55)", size: 18, sub: "or tap the pitch · upper half = loft" });
      btns.push({ id: "swing", ...swing });
    } else {
      const touch = mode === "landscape";
      const rowH = touch ? 44 : 30, cw = touch ? 74 : 64, gap = 6;
      const total = cw * 4 + gap * 3;
      const x0 = w - 12 - total * (touch ? 1 : k), y0 = h - 12 - rowH * (touch ? 1 : k);
      g.save();
      g.translate(x0, y0);
      if (!touch) g.scale(k, k);
      const local: HudButton[] = [];
      aimRow(s, g, local, 0, 0, cw, rowH, gap);
      g.restore();
      const sc = touch ? 1 : k;
      for (const b of local) btns.push({ id: b.id, x: x0 + b.x * sc, y: y0 + b.y * sc, w: b.w * sc, h: b.h * sc });
    }
  }

  // ----- help chip: first two balls only, dismissible
  if (!ui.helpOff && s.balls < 2 && s.phase !== "finish") {
    const text = s.touch ? "Tap to swing · tap left/right to aim · top half lofts" : "Space or click to swing · ← → aim · ↑ loft · ↓ ground";
    const y = portrait ? h - 10 - 56 - 8 - 48 - 46 : h - 12 - (mode === "landscape" ? 44 : 30 * k) - 48;
    const close = helpChip(g, w / 2, y, text, Math.min(w - 16, 520));
    btns.push({ id: "help", ...close });
  }

  // ----- finish
  if (s.phase === "finish") {
    sting(g, w / 2, portrait ? h * 0.32 : h * 0.3, s.won ? "TARGET CHASED" : "CHASE OVER", s.finishText, s.won ? "result" : "wicket", s.pt, { big: true, scale: portrait ? Math.min(1, (w - 24) / 360) : k, color: s.won ? ACCENT : HUD.red });
  }
  return btns;
}

/** LEG / STRAIGHT / OFF + LOFT toggle at (x, y) in the current transform; pushes hit rects (same transform). */
function aimRow(s: BattingState, g: CanvasRenderingContext2D, out: HudButton[], x: number, y: number, cw: number, rh: number, gap: number) {
  const segs = [["LEG", -0.8], ["STRAIGHT", 0], ["OFF", 0.8]] as const;
  segs.forEach(([label, v], i) => {
    const r: Rect = { x: x + i * (cw + gap), y, w: cw, h: rh };
    const active = Math.abs(s.dir - v) < 0.4 || (i === 0 && s.dir < -0.4) || (i === 2 && s.dir > 0.4);
    control(g, r, label, { active, color: ACCENT, fill: active ? "rgba(31,209,165,0.9)" : undefined, size: rh >= 44 ? 13 : 11 });
    out.push({ id: `aim:${v}`, ...r });
  });
  const lr: Rect = { x: x + 3 * (cw + gap), y, w: cw, h: rh };
  control(g, lr, s.loft ? "▲ LOFT" : "▼ GROUND", { active: s.loft, color: HUD.amber, fill: s.loft ? "rgba(255,181,71,0.92)" : undefined, size: rh >= 44 ? 13 : 11 });
  out.push({ id: "loft", ...lr });
}

function drawTiming(s: BattingState, g: CanvasRenderingContext2D, cx: number, cy: number, k: number) {
  const tm = s.timing!;
  const a = clamp(tm.t * 5, 0, 1) * clamp((3 - tm.t) * 2, 0, 1);
  g.save();
  g.globalAlpha = a;
  g.translate(cx, cy);
  g.scale(k, k);
  const w = 220, x0 = -w / 2;
  const span = s.cfg.E * 1.25;
  glass(g, x0 - 12, -18, w + 24, 46, 10);
  const zone = (a0: number, b0: number, c: string) => { g.fillStyle = c; g.fillRect(x0 + ((a0 + span) / (2 * span)) * w, -3, ((b0 - a0) / (2 * span)) * w, 6); };
  zone(-span, span, "rgba(255,77,109,0.45)");
  zone(-s.cfg.E, s.cfg.E, "rgba(255,181,71,0.65)");
  zone(-s.cfg.G, s.cfg.G, "rgba(0,212,255,0.65)");
  zone(-s.cfg.P, s.cfg.P, ACCENT);
  const mx = x0 + clamp((tm.err + span) / (2 * span), 0, 1) * w;
  g.fillStyle = "#fff";
  g.beginPath(); g.moveTo(mx, -5); g.lineTo(mx - 5, -12); g.lineTo(mx + 5, -12); g.closePath(); g.fill();
  g.font = fontS(700, 10);
  g.fillStyle = HUD.muted;
  g.textAlign = "left"; g.fillText("EARLY", x0, 15);
  g.textAlign = "right"; g.fillText("LATE", x0 + w, 15);
  g.textAlign = "center"; g.fillStyle = "#fff"; g.font = fontS(700, 11); g.fillText(tm.text, 0, 15);
  g.restore();
}

/** Compact field map (top-right): field, shot path, aim wedge. */
function drawFieldMap(s: BattingState, g: CanvasRenderingContext2D, right: number, top: number, k: number) {
  g.save();
  const size = 112;
  g.translate(right, top);
  g.scale(k, k);
  glass(g, -size - 8, 0, size + 8, size + 22, 10);
  const cx = -size / 2 - 4, cy = size / 2 + 4, sc = (size / 2 - 4) / 62;
  const toR = (x: number, y: number) => ({ x: cx + x * sc, y: cy - (y - 9) * sc });
  g.fillStyle = "rgba(34,201,138,0.22)";
  g.strokeStyle = "rgba(255,255,255,0.6)";
  g.lineWidth = 1;
  g.beginPath(); g.ellipse(cx, cy, 60 * sc, 62 * sc, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.2)";
  g.setLineDash([2, 3]);
  g.beginPath(); g.ellipse(cx, cy, 27 * sc, 29 * sc, 0, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  const a = toR(-1.5, 20), b = toR(1.5, -1);
  g.fillStyle = "#D8BE8A";
  g.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  const sh = s.shot;
  if (sh && sh.path && (s.phase === "shot" || s.phase === "result")) {
    const o = sh.event.outcome;
    g.strokeStyle = o === "six" ? HUD.amber : o === "four" ? ACCENT : o === "caught" ? HUD.red : "#fff";
    g.lineWidth = 1.6;
    g.beginPath();
    const end = Math.min(s.st, sh.path.tEnd);
    for (let tt = 0; tt <= end; tt += 0.05) { const p = pathAt(sh.path, tt); const r = toR(p.x, p.y); if (tt === 0) g.moveTo(r.x, r.y); else g.lineTo(r.x, r.y); }
    g.stroke();
  }
  s.fpos.forEach((f, i) => {
    const r = toR(f.x, f.y);
    g.fillStyle = i === s.fpos.length - 1 ? "#FF6B4A" : "#E5484D";
    g.beginPath(); g.arc(r.x, r.y, 2.4, 0, Math.PI * 2); g.fill();
  });
  const bt = toR(BATTER.x, BATTER.y);
  const th = (s.dir * 68 * Math.PI) / 180;
  g.strokeStyle = s.loft ? HUD.amber : "rgba(31,209,165,0.9)";
  g.lineWidth = 1.4;
  g.setLineDash([3, 3]);
  g.beginPath(); g.moveTo(bt.x, bt.y); g.lineTo(bt.x + Math.sin(th) * 30, bt.y - Math.cos(th) * 30); g.stroke();
  g.setLineDash([]);
  g.fillStyle = ACCENT;
  g.beginPath(); g.arc(bt.x, bt.y, 2.8, 0, Math.PI * 2); g.fill();
  if (s.ball3d) { const r = toR(s.ball3d.x, s.ball3d.y); g.fillStyle = "#fff"; g.beginPath(); g.arc(r.x, r.y, 2.2, 0, Math.PI * 2); g.fill(); }
  g.font = fontS(700, 8);
  g.fillStyle = HUD.muted;
  g.textAlign = "center";
  g.fillText("FIELD MAP", cx, size + 13);
  g.restore();
}
