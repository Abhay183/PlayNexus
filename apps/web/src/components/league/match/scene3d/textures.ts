/**
 * Procedural CanvasTextures for the 3D stadium (original art drawn in code – no image files).
 * Browser-only (uses document.createElement("canvas")).
 */
import * as THREE from "three";
import type { Pitch } from "../../../../league/engine/types";
import { mix, mulberry, shade } from "./math";
import { BOUNDARY_R, CENTRE_Y, PITCH_LEN, POPPING, STAND_R } from "./world";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("2D canvas unavailable");
  return [c, g];
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * Ground disc texture: broad colour variation, alternating mown stripes with a light cross-cut, the square
 * (neighbouring pitch strips), worn run-ups at both ends, the 30-yard oval and a darker apron beyond the rope.
 * Covers radius STAND_R + 0.5 around the centre.
 */
export function grassTexture(size: number, night: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(size, size);
  const R = STAND_R + 0.5;
  const px = size / (2 * R);
  const X = (x: number) => (x / (2 * R) + 0.5) * size;
  const Y = (y: number) => (0.5 - (y - CENTRE_Y) / (2 * R)) * size;
  const base = night ? "#338a3d" : "#3c8c3a";
  const rnd = mulberry(7);
  g.fillStyle = shade(base, -0.22); g.fillRect(0, 0, size, size);
  g.save();
  g.beginPath(); g.arc(X(0), Y(CENTRE_Y), BOUNDARY_R * px, 0, Math.PI * 2); g.clip();
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  // Broad, soft colour variation (patchy growth, slightly yellower and darker areas).
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size, y = rnd() * size, r = (6 + rnd() * 16) * px;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    const tint = rnd() < 0.5 ? `rgba(120,140,40,${0.05 + rnd() * 0.05})` : `rgba(10,40,10,${0.05 + rnd() * 0.06})`;
    rg.addColorStop(0, tint); rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Alternating mown stripes across the pitch direction (5 m), light / dark like a freshly cut outfield.
  const stripe = 5 * px;
  for (let i = -24; i < 24; i++) {
    g.fillStyle = i % 2 ? "rgba(0,0,0,0.05)" : "rgba(255,255,230,0.06)";
    g.fillRect(0, Y(CENTRE_Y) + i * stripe - stripe / 2, size, stripe);
  }
  // Faint cross-cut (long-direction stripes, much weaker) for the checkerboard sheen.
  for (let i = -24; i < 24; i++) {
    if (i % 2) continue;
    g.fillStyle = "rgba(255,255,255,0.016)";
    g.fillRect(X(0) + i * stripe - stripe / 2, 0, stripe, size);
  }
  g.restore();
  // Grain.
  for (let i = 0; i < size * 26; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.07)" : "rgba(255,255,220,0.045)";
    g.fillRect(rnd() * size, rnd() * size, 1.2, 1.2);
  }
  // The square: neighbouring pitch strips in slightly different tones.
  for (let k = -3; k <= 3; k++) {
    if (k === 0) continue;
    g.fillStyle = k % 2 ? "rgba(170,175,90,0.12)" : "rgba(150,160,80,0.08)";
    g.fillRect(X(k * 3.05 - 1.525), Y(PITCH_LEN + 2.5), 3.05 * px, (PITCH_LEN + 5) * px);
  }
  // Worn run-ups and bowlers' landing areas behind both ends.
  for (const [y0, dir] of [[PITCH_LEN + 1.2, 1], [-1.2, -1]] as const) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 26; i++) {
        const d = rnd() * 17, x = side * (0.6 + rnd() * 1.1) + (rnd() - 0.5) * 0.6;
        const cx = X(x), cy = Y(y0 + dir * d), r = (0.5 + rnd() * 0.9) * px * (1 - d / 30);
        const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        rg.addColorStop(0, `rgba(150,120,70,${0.22 - d * 0.008})`); rg.addColorStop(1, "rgba(150,120,70,0)");
        g.fillStyle = rg; g.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
    }
  }
  // 30-yard (27.43 m) oval: semicircles around each set of stumps joined by straight lines (dotted discs).
  const r30 = 27.43;
  g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = Math.max(1.5, 0.14 * px); g.lineCap = "round";
  g.setLineDash([0.01, 1.8 * px]);
  g.lineWidth = Math.max(2, 0.32 * px);
  g.beginPath();
  g.arc(X(0), Y(PITCH_LEN), r30 * px, Math.PI, 0);
  g.lineTo(X(r30), Y(0));
  g.arc(X(0), Y(0), r30 * px, 0, Math.PI);
  g.closePath(); g.stroke();
  g.setLineDash([]); g.lineCap = "butt";
  // Apron ring beyond the rope (slightly worn where the cushion sits).
  g.strokeStyle = "rgba(0,0,0,0.14)"; g.lineWidth = 4 * px;
  g.beginPath(); g.arc(X(0), Y(CENTRE_Y), (BOUNDARY_R + 2.2) * px, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.05)"; g.lineWidth = 0.8 * px;
  g.beginPath(); g.arc(X(0), Y(CENTRE_Y), (BOUNDARY_R + 0.6) * px, 0, Math.PI * 2); g.stroke();
  if (night) {
    // Floodlit night: the square sits in the brightest light; the outfield falls off towards the rope and the
    // apron beyond it is in shadow (reads as night even when no sky is in shot).
    const rg = g.createRadialGradient(X(0), Y(CENTRE_Y), 18 * px, X(0), Y(CENTRE_Y), (BOUNDARY_R + 8) * px);
    rg.addColorStop(0, "rgba(255,255,235,0.05)"); rg.addColorStop(0.4, "rgba(0,0,0,0)"); rg.addColorStop(0.8, "rgba(2,8,18,0.38)"); rg.addColorStop(1, "rgba(2,6,14,0.7)");
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
  }
  const t = tex(c);
  t.anisotropy = 8;
  return t;
}

/** Sight screen: dark matt slats with a lighter frame line (u across, v up). */
export function sightScreenTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  g.fillStyle = "#141a26"; g.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 8) { g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(x, 0, 1, 128); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x + 1, 0, 1, 128); }
  g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(0, 62, 256, 2);
  return tex(c);
}

const PITCH_BASE: Record<Pitch, string> = { flat: "#d8c49a", green: "#a9b77c", dry: "#d9bf8a", slow: "#c2a982" };

/** Pitch strip texture (3.05 m × 24 m, from y = −1.94 to 22.06). */
export function pitchTexture(pitch: Pitch): THREE.CanvasTexture {
  const W = 256, Hh = 2048;
  const [c, g] = canvas(W, Hh);
  const m = W / 3.05; // px per metre (x)
  const my = Hh / 24;
  const Y = (y: number) => Hh - (y + 1.94) * my;
  const X = (x: number) => (x + 1.525) * m;
  const base = PITCH_BASE[pitch];
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, shade(base, -0.08)); grd.addColorStop(0.5, base); grd.addColorStop(1, shade(base, -0.08));
  g.fillStyle = grd; g.fillRect(0, 0, W, Hh);
  const rnd = mulberry(pitch.length * 31 + 5);
  // Texture: cracks / grass flecks.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = pitch === "green" ? `rgba(70,120,40,${0.1 + rnd() * 0.15})` : `rgba(90,70,40,${0.05 + rnd() * 0.08})`;
    g.fillRect(rnd() * W, rnd() * Hh, 1.5, 1.5);
  }
  if (pitch === "dry" || pitch === "slow") {
    g.strokeStyle = "rgba(80,60,35,0.35)"; g.lineWidth = 1;
    for (let i = 0; i < 70; i++) {
      let x = rnd() * W, y = Y(3 + rnd() * 14);
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 18; y += (rnd() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
  }
  // Wear: bowlers' footmarks and the good-length scuffs.
  const wear = pitch === "dry" ? 0.32 : pitch === "slow" ? 0.24 : 0.14;
  for (const [y0, y1, w] of [[PITCH_LEN - 2.2, PITCH_LEN - 0.6, 1.2], [0.6, 2.2, 1.2], [4.5, 8.5, 0.9], [11.6, 15.6, 0.9]] as const) {
    for (let i = 0; i < 40; i++) {
      const x = X((rnd() - 0.5) * w), y = Y(y0 + rnd() * (y1 - y0));
      const r = 6 + rnd() * 14;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(120,92,55,${wear})`); rg.addColorStop(1, "rgba(120,92,55,0)");
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  // Bowlers' footholes either side of the stumps at both ends and the batters' guard scuffs.
  for (const s0 of [0, PITCH_LEN]) {
    const dir = s0 === 0 ? 1 : -1;
    for (const sx of [-0.75, 0.75]) {
      for (let i = 0; i < 14; i++) {
        const x = X(sx + (rnd() - 0.5) * 0.4), y = Y(s0 + dir * (0.3 + rnd() * 1.1)), r = 3 + rnd() * 7;
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, `rgba(95,70,40,${wear * 1.3})`); rg.addColorStop(1, "rgba(95,70,40,0)");
        g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    g.fillStyle = "rgba(90,66,40,0.35)";
    g.fillRect(X(-0.05), Y(s0 + dir * POPPING) - (dir > 0 ? 0.25 * my : 0), 0.1 * m, 0.25 * my);
  }
  // Creases.
  g.fillStyle = "rgba(255,255,255,0.95)";
  const lw = Math.max(2, 0.05 * my);
  for (const s of [0, PITCH_LEN]) {
    const dir = s === 0 ? 1 : -1;
    g.fillRect(0, Y(s + dir * POPPING) - lw / 2, W, lw); // popping crease (full width of the strip)
    g.fillRect(X(-1.32), Y(s) - lw / 2, 2.64 * m, lw); // bowling crease
    for (const sx of [-1.32, 1.32]) { const ya = Y(s - dir * 1.22), yb = Y(s + dir * POPPING); g.fillRect(X(sx) - lw / 2, Math.min(ya, yb), lw, Math.abs(yb - ya)); }
    for (const sx of [-0.89, 0.89]) { const ya = Y(s + dir * POPPING), yb = Y(s + dir * (POPPING + 0.6)); g.fillRect(X(sx) - lw / 2, Math.min(ya, yb), lw, Math.abs(yb - ya)); }
  }
  return tex(c);
}

/** Advertising boards: only PlayNexus + the league name. Repeated around the ground. */
export function boardTexture(league: string, short: string, a: string, b: string): THREE.CanvasTexture {
  const [c, g] = canvas(2048, 64);
  const panels = [`PLAYNEXUS`, league.toUpperCase(), short.toUpperCase(), `PLAYNEXUS`];
  const w = 2048 / panels.length;
  panels.forEach((txt, i) => {
    const grd = g.createLinearGradient(i * w, 0, (i + 1) * w, 64);
    const col = i % 2 ? b : a;
    grd.addColorStop(0, shade(col, -0.55)); grd.addColorStop(0.5, shade(col, -0.25)); grd.addColorStop(1, shade(col, -0.55));
    g.fillStyle = grd; g.fillRect(i * w, 0, w, 64);
    g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(i * w, 0, w, 6);
    g.fillStyle = "#ffffff";
    g.font = `800 ${txt.length > 18 ? 26 : 34}px system-ui, -apple-system, Segoe UI, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(txt, i * w + w / 2, 34, w - 24);
    g.fillStyle = "rgba(0,0,0,0.4)"; g.fillRect((i + 1) * w - 2, 0, 2, 64);
  });
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Boundary cushion: league-coloured padded segments with white piping (u = around the ground). */
export function ropeTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 32);
  g.fillStyle = a; g.fillRect(0, 0, 128, 32);
  g.fillStyle = b; g.fillRect(128, 0, 128, 32);
  g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(0, 0, 256, 3); g.fillRect(0, 29, 256, 3);
  g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(126, 0, 4, 32); g.fillRect(0, 0, 2, 32);
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Seat bands for the lathe stands (u = around, v = up the profile). */
export function seatTexture(colors: string[]): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#232937"; g.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 64; row++) {
    const col = colors[Math.floor(row / 8) % colors.length];
    g.fillStyle = shade(mix(col, "#3b4252", 0.45), -0.5 + (row % 2) * 0.1);
    g.fillRect(0, row * 4, 256, 3);
  }
  for (let x = 0; x < 256; x += 32) { g.fillStyle = "rgba(20,24,34,0.8)"; g.fillRect(x, 0, 3, 256); }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Low-quality crowd impostor: a dense field of tiny supporters painted on the stands. */
export function crowdImpostorTexture(colors: string[], seed = 3): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  g.fillStyle = "#1f2532"; g.fillRect(0, 0, 512, 256);
  const rnd = mulberry(seed);
  for (let row = 0; row < 32; row++) {
    for (let i = 0; i < 90; i++) {
      if (rnd() < 0.35) continue;
      const x = i * 5.7 + rnd() * 2, y = row * 8 + rnd();
      g.fillStyle = shade(mix(rnd() < 0.45 ? colors[Math.floor(rnd() * colors.length)] : ["#c9ced8", "#4b5563", "#2b3445", "#1f2937"][Math.floor(rnd() * 4)], "#3b4252", 0.38), -0.2);
      g.fillRect(x, y + 3, 4, 4);
      g.fillStyle = ["#e0ac69", "#c68642", "#8d5524", "#f1c27d"][Math.floor(rnd() * 4)];
      g.fillRect(x + 1, y, 2.4, 2.6);
    }
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Big screen: league branding and (only if provided) the real score line. */
export function drawScoreboard(g: CanvasRenderingContext2D, w: number, h: number, league: string, line: string | null, accent: string, lineColor?: string) {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#0b1022"); grd.addColorStop(1, "#151c36");
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "800 74px system-ui, -apple-system, Segoe UI, sans-serif";
  g.fillText(league.toUpperCase(), w / 2, line ? h * 0.3 : h * 0.42, w - 60);
  if (line) {
    g.font = "700 92px system-ui, -apple-system, Segoe UI, sans-serif";
    if (lineColor) { g.fillStyle = lineColor; g.fillRect(30, h * 0.62 - 66, w - 60, 132); g.fillStyle = "#ffffff"; }
    else g.fillStyle = mix(accent, "#ffffff", 0.6);
    g.fillText(line, w / 2, h * 0.62, w - 90);
  }
  g.font = "700 38px system-ui, -apple-system, Segoe UI, sans-serif"; g.fillStyle = "rgba(255,255,255,0.65)";
  g.fillText("PLAYNEXUS", w / 2, h * 0.86);
}

export function scoreboardTexture(league: string, line: string | null, accent: string): { texture: THREE.CanvasTexture; redraw: (line: string | null, color?: string) => void } {
  const [c, g] = canvas(1024, 512);
  drawScoreboard(g, 1024, 512, league, line, accent);
  const t = tex(c);
  return { texture: t, redraw: (l, col) => { drawScoreboard(g, 1024, 512, league, l, accent, col); t.needsUpdate = true; } };
}

/** White ball with a dark stitched seam. */
export function ballTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 64);
  g.fillStyle = "#f8f8f4"; g.fillRect(0, 0, 128, 64);
  g.fillStyle = "#2b2b2b"; g.fillRect(0, 30, 128, 4);
  g.fillStyle = "#666"; for (let x = 0; x < 128; x += 4) { g.fillRect(x, 27, 2, 2); g.fillRect(x + 2, 35, 2, 2); }
  return tex(c);
}

/** Soft radial glow sprite (floodlights). */
export function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, "rgba(255,255,240,1)"); rg.addColorStop(0.2, "rgba(255,250,220,0.55)"); rg.addColorStop(1, "rgba(255,250,220,0)");
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** Soft blob shadow (players / ball contact shadow on every quality tier). */
export function blobTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, "rgba(0,0,0,0.55)"); rg.addColorStop(0.6, "rgba(0,0,0,0.25)"); rg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  return tex(c, false);
}

/** Pavilion / hospitality facade: framed windows with per-window glow (night) or sky reflections (day), pilasters, floor bands. */
export function facadeTexture(night: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  g.fillStyle = "#d9d2c3"; g.fillRect(0, 0, 512, 256);
  const rnd = mulberry(11);
  const lit = ["#ffe3a0", "#ffd27a", "#fff1c9", "#f2c27a", "#ffe9b8"];
  const glassDay = ["#7d9cc0", "#5f7c9e", "#8fb0d4", "#4d6a8c", "#6d8fb3"];
  for (let r = 0; r < 5; r++) {
    g.fillStyle = "#c2b8a4"; g.fillRect(0, 14 + r * 44 + 30, 512, 6); // floor bands
    g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(0, 14 + r * 44 + 36, 512, 2); // band shadow
    for (let i = 0; i < 22; i++) {
      const x = 10 + i * 22.6, y = 14 + r * 44;
      g.fillStyle = "#8f8673"; g.fillRect(x - 1.5, y - 1.5, 18, 29); // frame
      if (night) g.fillStyle = rnd() < 0.18 ? "#262b38" : lit[Math.floor(rnd() * lit.length)];
      else g.fillStyle = glassDay[Math.floor(rnd() * glassDay.length)];
      g.fillRect(x, y, 15, 26);
      // Mullion + a soft reflection / blind.
      g.fillStyle = night ? "rgba(90,60,20,0.35)" : "rgba(255,255,255,0.22)";
      g.fillRect(x + 7, y, 1.2, 26);
      if (night && rnd() < 0.35) { g.fillStyle = "rgba(120,80,30,0.35)"; g.fillRect(x, y, 15, 6 + rnd() * 10); }
      if (!night) { g.fillStyle = "rgba(255,255,255,0.18)"; g.beginPath(); g.moveTo(x, y + 26); g.lineTo(x + 9, y); g.lineTo(x + 13, y); g.lineTo(x + 4, y + 26); g.fill(); }
    }
  }
  for (let x = 0; x < 512; x += 64) { g.fillStyle = "rgba(255,255,255,0.3)"; g.fillRect(x, 0, 4, 236); g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x + 4, 0, 2, 236); }
  g.fillStyle = "#7a2e2e"; g.fillRect(0, 238, 512, 18);
  return tex(c);
}

/* ---------------------------------------------------------------- v2: presentation props, roofs, concourse */

/** Toss coin face (original art): heads = a crowned "N" monogram, tails = crossed bats and a ball. */
export function coinFaceTexture(face: "heads" | "tails"): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const grd = g.createRadialGradient(100, 90, 10, 128, 128, 128);
  grd.addColorStop(0, "#fff1b8"); grd.addColorStop(0.55, "#e2b54a"); grd.addColorStop(1, "#9c7420");
  g.fillStyle = grd; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#8a6416"; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; g.fillStyle = "#a88028"; g.fillRect(128 + Math.cos(a) * 119 - 2, 128 + Math.sin(a) * 119 - 2, 4, 4); }
  g.fillStyle = "#7a5810"; g.strokeStyle = "#7a5810";
  if (face === "heads") {
    g.font = "900 128px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("N", 128, 140);
    g.beginPath(); g.moveTo(84, 78); g.lineTo(96, 52); g.lineTo(112, 70); g.lineTo(128, 44); g.lineTo(144, 70); g.lineTo(160, 52); g.lineTo(172, 78); g.closePath(); g.fill();
  } else {
    g.lineWidth = 16; g.lineCap = "round";
    g.beginPath(); g.moveTo(78, 186); g.lineTo(176, 70); g.stroke();
    g.beginPath(); g.moveTo(178, 186); g.lineTo(80, 70); g.stroke();
    g.beginPath(); g.arc(128, 188, 20, 0, Math.PI * 2); g.fill();
  }
  return tex(c);
}

/** Shirt-number atlas: numbers 0–99 in a 10×10 grid (white on transparent). */
export function numberAtlasTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(640, 640);
  g.clearRect(0, 0, 640, 640);
  g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "800 46px system-ui, -apple-system, Segoe UI, sans-serif";
  for (let n = 0; n < 100; n++) { const x = (n % 10) * 64 + 32, y = Math.floor(n / 10) * 64 + 34; g.fillText(String(n), x, y, 60); }
  return tex(c);
}

/** Champions backdrop for the trophy stage: team-colour gradient, "CHAMPIONS" + team name (u wraps). */
export function bannerTexture(primary: string, accent: string, team: string, league: string): THREE.CanvasTexture {
  const [c, g] = canvas(2048, 256);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, shade(primary, -0.35)); grd.addColorStop(0.6, primary); grd.addColorStop(1, shade(primary, -0.5));
  g.fillStyle = grd; g.fillRect(0, 0, 2048, 256);
  g.fillStyle = accent; g.fillRect(0, 0, 2048, 10); g.fillRect(0, 246, 2048, 10);
  for (let i = 0; i < 4; i++) {
    const x = i * 512 + 256;
    g.fillStyle = "rgba(255,255,255,0.95)"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "900 92px system-ui, -apple-system, Segoe UI, sans-serif";
    g.fillText("CHAMPIONS", x, 104, 480);
    g.font = "700 40px system-ui, -apple-system, Segoe UI, sans-serif"; g.fillStyle = mix(accent, "#ffffff", 0.45);
    g.fillText((i % 2 ? league : team || league).toUpperCase(), x, 186, 480);
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Stand roof: metal decking with ribs and translucent panels (u = around, v = across the roof). */
export function roofTexture(night: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(256, 64);
  g.fillStyle = night ? "#3c4352" : "#8a919e"; g.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 8) { g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x, 0, 2, 64); g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(x + 2, 0, 1, 64); }
  for (let x = 0; x < 256; x += 64) { g.fillStyle = night ? "rgba(255,240,200,0.18)" : "rgba(150,190,225,0.45)"; g.fillRect(x + 20, 8, 24, 48); }
  g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, 0, 256, 3); g.fillRect(0, 61, 256, 3);
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Concourse / surroundings outside the stands (seen from the overview camera): paving, roads, trees, roofs. */
export function concourseTexture(night: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 1024);
  const rnd = mulberry(29);
  g.fillStyle = night ? "#10141c" : "#6f747c"; g.fillRect(0, 0, 1024, 1024);
  // Paving noise.
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${night ? "255,255,255" : "0,0,0"},${0.02 + rnd() * 0.04})`; g.fillRect(rnd() * 1024, rnd() * 1024, 2 + rnd() * 6, 2 + rnd() * 6); }
  // Roads (radial + ring) and tree clumps / low rooftops further out.
  g.strokeStyle = night ? "#1d2330" : "#4b5058"; g.lineWidth = 26;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; g.beginPath(); g.moveTo(512 + Math.cos(a) * 330, 512 + Math.sin(a) * 330); g.lineTo(512 + Math.cos(a) * 760, 512 + Math.sin(a) * 760); g.stroke(); }
  g.beginPath(); g.arc(512, 512, 420, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 420; i++) {
    const a = rnd() * Math.PI * 2, r = 340 + rnd() * 420;
    const x = 512 + Math.cos(a) * r, y = 512 + Math.sin(a) * r;
    if (rnd() < 0.55) { g.fillStyle = night ? "#0f1d16" : ["#3f6b3a", "#4d7a42", "#36602f"][Math.floor(rnd() * 3)]; g.beginPath(); g.arc(x, y, 5 + rnd() * 9, 0, Math.PI * 2); g.fill(); }
    else { g.fillStyle = night ? (rnd() < 0.3 ? "#f2d38a" : "#232a36") : ["#9aa2ad", "#b9a58c", "#8c939c", "#a38f7c"][Math.floor(rnd() * 4)]; g.fillRect(x, y, 10 + rnd() * 22, 8 + rnd() * 16); }
  }
  return tex(c);
}
