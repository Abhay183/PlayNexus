/**
 * Boundary Blitz – camera projection and procedural art (stadium, figures).
 * Everything is drawn in code; no external assets.
 */
import { BOUND_A, BOUND_B, GROUND_CX, GROUND_CY } from "./rules";

export const W = 800;
export const H = 500;
export const CAM = { x: 0.45, y: -7.6, z: 4.3, f: 470, hor: 148 };
const NEAR = 0.9;

export interface Proj { x: number; y: number; d: number; s: number }
export function project(x: number, y: number, z: number, shakeX = 0, shakeY = 0): Proj {
  const d = Math.max(0.05, y - CAM.y);
  const s = CAM.f / d;
  return { x: W / 2 + (x - CAM.x) * s + shakeX, y: CAM.hor + (CAM.z - z) * s + shakeY, d, s };
}

type V3 = [number, number, number];
/** Clip a world polygon against the camera near plane and trace it. Returns false if nothing visible. */
export function tracePoly(g: CanvasRenderingContext2D, pts: V3[], sx = 0, sy = 0): boolean {
  const ny = CAM.y + NEAR;
  const out: V3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ain = a[1] >= ny, bin = b[1] >= ny;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (ny - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, ny, a[2] + (b[2] - a[2]) * t]);
    }
  }
  if (out.length < 3) return false;
  g.beginPath();
  out.forEach((p, i) => { const q = project(p[0], p[1], p[2], sx, sy); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
  g.closePath();
  return true;
}

export function ellipsePts(scale: number, z = 0, n = 120, ax = BOUND_A, by = BOUND_B, cy = GROUND_CY): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([GROUND_CX + Math.cos(a) * ax * scale, cy + Math.sin(a) * by * scale, z]);
  }
  return pts;
}

/** Stroke a world-space polyline, skipping segments behind the camera. */
export function strokeWorld(g: CanvasRenderingContext2D, pts: V3[], closed: boolean, sx = 0, sy = 0, minD = 2.5) {
  g.beginPath();
  let pen = false;
  const n = closed ? pts.length + 1 : pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i % pts.length];
    if (p[1] - CAM.y < minD) { pen = false; continue; }
    const q = project(p[0], p[1], p[2], sx, sy);
    if (pen) g.lineTo(q.x, q.y); else { g.moveTo(q.x, q.y); pen = true; }
  }
  g.stroke();
}

/* ------------------------------------------------------------- crowd seats */
export interface Seat { a: number; v: number; c: string; ph: number }
const CROWD_COLS = ["#1FD1A5", "#00D4FF", "#805CFF", "#FFB547", "#FF4D6D", "#F7F8FC", "#5B6B8C", "#5B6B8C", "#46557A", "#46557A", "#3A4766", "#3A4766", "#2B3550", "#8FA3C7", "#6E7FA6", "#9AA8C8"];
export function makeSeats(n: number): Seat[] {
  const seats: Seat[] = [];
  let r = 12345;
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  for (let i = 0; i < n; i++) seats.push({ a: rnd() * Math.PI * 2, v: rnd(), c: CROWD_COLS[Math.floor(rnd() * CROWD_COLS.length)], ph: rnd() * 6.28 });
  return seats;
}
const STAND_IN = 1.1, STAND_OUT = 1.62, STAND_Z0 = 1.6, STAND_Z1 = 23;
export const seatWorld = (st: Seat): V3 => {
  const k = STAND_IN + (STAND_OUT - STAND_IN) * st.v;
  return [GROUND_CX + Math.cos(st.a) * BOUND_A * k, GROUND_CY + Math.sin(st.a) * BOUND_B * k, STAND_Z0 + (STAND_Z1 - STAND_Z0) * st.v];
};

/* ------------------------------------------------------------- the stadium */
export function drawStadium(g: CanvasRenderingContext2D, t: number, seats: Seat[], cheer: number, sx: number, sy: number) {
  // sky
  const sky = g.createLinearGradient(0, 0, 0, CAM.hor + 30);
  sky.addColorStop(0, "#050816");
  sky.addColorStop(0.55, "#0B1630");
  sky.addColorStop(1, "#123245");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(247,248,252,0.55)";
  for (let i = 0; i < 40; i++) {
    const x = (i * 211) % W, y = (i * 67) % 70;
    g.globalAlpha = 0.25 + 0.25 * Math.sin(t * 1.5 + i);
    g.fillRect(x, y, 1.4, 1.4);
  }
  g.globalAlpha = 1;

  // stand bowl (far side tiers)
  const n = 72;
  for (let tier = 0; tier < 3; tier++) {
    const k0 = STAND_IN + (STAND_OUT - STAND_IN) * (tier / 3), k1 = STAND_IN + (STAND_OUT - STAND_IN) * ((tier + 1) / 3);
    const z0 = STAND_Z0 + (STAND_Z1 - STAND_Z0) * (tier / 3), z1 = STAND_Z0 + (STAND_Z1 - STAND_Z0) * ((tier + 1) / 3);
    g.fillStyle = ["#141C33", "#18213B", "#1C2744"][tier];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const P = (a: number, k: number, z: number): V3 => [GROUND_CX + Math.cos(a) * BOUND_A * k, GROUND_CY + Math.sin(a) * BOUND_B * k, z];
      const quad = [P(a0, k0, z0), P(a1, k0, z0), P(a1, k1, z1), P(a0, k1, z1)];
      if (quad.some((p) => p[1] - CAM.y < 4)) continue;
      if (tracePoly(g, quad, sx, sy)) g.fill();
    }
  }
  // crowd
  for (const st of seats) {
    const w = seatWorld(st);
    if (w[1] - CAM.y < 4) continue;
    const bounce = cheer > 0 ? Math.max(0, Math.sin(t * 14 + st.ph)) * 0.9 * cheer : Math.sin(t * 2 + st.ph) * 0.05;
    const p = project(w[0], w[1], w[2] + bounce, sx, sy);
    if (p.x < -10 || p.x > W + 10 || p.y < -10) continue;
    const r = Math.max(0.8, 0.26 * p.s);
    g.fillStyle = st.c;
    g.globalAlpha = 0.5 + 0.35 * st.v;
    g.beginPath();
    g.arc(p.x, p.y - r, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  // roof edge glow
  g.strokeStyle = "rgba(31,209,165,0.55)";
  g.lineWidth = 2;
  g.shadowColor = "#1FD1A5";
  g.shadowBlur = 10;
  strokeWorld(g, ellipsePts(STAND_OUT, STAND_Z1 + 0.6), true, sx, sy, 4);
  g.shadowBlur = 0;
  // floodlight towers
  for (const ang of [0.95, 2.19]) {
    const bx = GROUND_CX + Math.cos(ang) * BOUND_A * 1.75, by = GROUND_CY + Math.sin(ang) * BOUND_B * 1.75;
    const base = project(bx, by, 0, sx, sy), top = project(bx, by, 34, sx, sy);
    g.strokeStyle = "#2A3655";
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(base.x, base.y); g.lineTo(top.x, top.y); g.stroke();
    const lg = g.createRadialGradient(top.x, top.y, 2, top.x, top.y, 90);
    lg.addColorStop(0, "rgba(255,255,240,0.85)");
    lg.addColorStop(0.15, "rgba(200,255,240,0.35)");
    lg.addColorStop(1, "rgba(200,255,240,0)");
    g.fillStyle = lg;
    g.fillRect(top.x - 90, top.y - 90, 180, 180);
    g.fillStyle = "#FFFDF0";
    g.fillRect(top.x - 9, top.y - 4, 18, 7);
  }
}

export function drawGround(g: CanvasRenderingContext2D, sx: number, sy: number) {
  // apron beyond the rope
  g.fillStyle = "#0B2A22";
  const apron = ellipsePts(STAND_IN, 0, 96);
  if (tracePoly(g, apron, sx, sy)) g.fill();
  // LED boards just outside the rope
  const n = 96;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const k = 1.045;
    const P = (a: number, z: number): V3 => [GROUND_CX + Math.cos(a) * BOUND_A * k, GROUND_CY + Math.sin(a) * BOUND_B * k, z];
    const quad = [P(a0, 0), P(a1, 0), P(a1, 1.0), P(a0, 1.0)];
    if (quad.some((p) => p[1] - CAM.y < 3)) continue;
    g.fillStyle = i % 8 < 4 ? "#0E6B5C" : "#3B2E8F";
    if (tracePoly(g, quad, sx, sy)) g.fill();
  }
  // outfield
  const field = ellipsePts(1, 0, 120);
  g.save();
  if (tracePoly(g, field, sx, sy)) {
    const grad = g.createLinearGradient(0, CAM.hor, 0, H);
    grad.addColorStop(0, "#1C6B43");
    grad.addColorStop(1, "#2E9157");
    g.fillStyle = grad;
    g.fill();
    g.clip();
    // mowing stripes (parallel to the pitch) with a cross-cut checker
    g.fillStyle = "rgba(0,0,0,0.1)";
    for (let i = -12; i < 12; i += 2) {
      if (tracePoly(g, [[i * 5.5, CAM.y + 1, 0], [i * 5.5 + 5.5, CAM.y + 1, 0], [i * 5.5 + 5.5, 90, 0], [i * 5.5, 90, 0]], sx, sy)) g.fill();
    }
    g.fillStyle = "rgba(255,255,255,0.035)";
    for (let j = -1; j < 14; j += 2) {
      if (tracePoly(g, [[-80, j * 6, 0], [80, j * 6, 0], [80, j * 6 + 6, 0], [-80, j * 6 + 6, 0]], sx, sy)) g.fill();
    }
    // floodlit sheen
    const sheen = g.createRadialGradient(W / 2, CAM.hor + 60, 10, W / 2, CAM.hor + 60, 420);
    sheen.addColorStop(0, "rgba(220,255,235,0.12)");
    sheen.addColorStop(1, "rgba(220,255,235,0)");
    g.fillStyle = sheen;
    g.fillRect(0, CAM.hor, W, H);
  }
  g.restore();
  // inner circle (dashed)
  g.setLineDash([6, 8]);
  g.strokeStyle = "rgba(247,248,252,0.28)";
  g.lineWidth = 1.2;
  strokeWorld(g, ellipsePts(1, 0, 96, 27, 29), true, sx, sy);
  g.setLineDash([]);
  // rope
  g.strokeStyle = "rgba(247,248,252,0.9)";
  g.lineWidth = 2;
  g.shadowColor = "#1FD1A5";
  g.shadowBlur = 8;
  strokeWorld(g, ellipsePts(1, 0.05, 140), true, sx, sy);
  g.shadowBlur = 0;
  // vignette
  const vg = g.createRadialGradient(W / 2, H * 0.62, H * 0.35, W / 2, H * 0.62, W * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.38)");
  g.fillStyle = vg;
  g.fillRect(0, CAM.hor - 20, W, H);
}

export function drawPitch(g: CanvasRenderingContext2D, sx: number, sy: number, mark: { x: number; y: number; a: number } | null) {
  const pg = g.createLinearGradient(0, CAM.hor + 40, 0, H);
  pg.addColorStop(0, "#B59A68");
  pg.addColorStop(1, "#D8BE8A");
  g.fillStyle = pg;
  if (tracePoly(g, [[-1.55, -2.2, 0], [1.55, -2.2, 0], [1.55, 22.3, 0], [-1.55, 22.3, 0]], sx, sy)) g.fill();
  // worn strips
  g.fillStyle = "rgba(120,90,50,0.18)";
  if (tracePoly(g, [[-0.5, 0.5, 0], [0.5, 0.5, 0], [0.5, 19.6, 0], [-0.5, 19.6, 0]], sx, sy)) g.fill();
  g.strokeStyle = "rgba(255,255,255,0.92)";
  g.lineWidth = 1.6;
  const line = (a: V3, b: V3) => strokeWorld(g, [a, b], false, sx, sy, 1);
  // striker's end
  line([-1.83, 1.22, 0], [1.83, 1.22, 0]);
  line([-1.32, 0, 0], [1.32, 0, 0]);
  line([-1.32, -0.6, 0], [-1.32, 1.22, 0]);
  line([1.32, -0.6, 0], [1.32, 1.22, 0]);
  // bowler's end
  line([-1.83, 18.9, 0], [1.83, 18.9, 0]);
  line([-1.32, 20.12, 0], [1.32, 20.12, 0]);
  line([-1.32, 18.9, 0], [-1.32, 20.9, 0]);
  line([1.32, 18.9, 0], [1.32, 20.9, 0]);
  if (mark && mark.a > 0) {
    const c = project(mark.x, mark.y, 0, sx, sy);
    g.save();
    g.globalAlpha = mark.a;
    g.strokeStyle = "#FFB547";
    g.fillStyle = "rgba(255,181,71,0.25)";
    g.shadowColor = "#FFB547";
    g.shadowBlur = 10;
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(c.x, c.y, 0.32 * c.s, 0.32 * c.s * 0.18 * (c.s / 30 + 0.6), 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.restore();
  }
}

/** Three stumps + bails. `knock` > 0 animates them flying after being bowled. */
export function drawStumps(g: CanvasRenderingContext2D, y: number, sx: number, sy: number, knock: number, side: number) {
  const xs = [-0.11, 0, 0.11];
  for (let i = 0; i < 3; i++) {
    const b = project(xs[i], y, 0, sx, sy), t = project(xs[i], y, 0.71, sx, sy);
    const h = b.y - t.y;
    const wdt = Math.max(1.6, 0.04 * b.s);
    g.save();
    g.translate(b.x, b.y);
    const lean = knock > 0 ? (i - 1 + side * 0.6) * 0.5 * Math.min(1, knock * 3) + side * 0.2 * Math.min(1, knock * 3) : 0;
    g.rotate(lean);
    const sg = g.createLinearGradient(-wdt, 0, wdt, 0);
    sg.addColorStop(0, "#E9D7B0");
    sg.addColorStop(1, "#A88B5A");
    g.fillStyle = sg;
    g.fillRect(-wdt / 2, -h, wdt, h);
    g.fillStyle = "#1FD1A5";
    g.fillRect(-wdt / 2, -h * 0.82, wdt, h * 0.06);
    g.restore();
  }
  if (knock <= 0) {
    const l = project(-0.12, y, 0.73, sx, sy), r = project(0.12, y, 0.73, sx, sy);
    g.strokeStyle = "#F2E2BC";
    g.lineWidth = Math.max(1.5, 0.025 * l.s);
    g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke();
  }
}

/** Generic small player figure (fielders, bowler, umpire). */
export function drawFigure(
  g: CanvasRenderingContext2D, x: number, y: number, s: number,
  o: { shirt: string; pants: string; run?: number; arm?: number; jump?: number; hat?: string; facing?: number },
) {
  const h = 1.8 * s;
  if (h < 3) return;
  const jump = (o.jump ?? 0) * s;
  g.save();
  g.translate(x, y - jump);
  // shadow
  g.fillStyle = "rgba(0,0,0,0.28)";
  g.beginPath();
  g.ellipse(0, jump, h * 0.2, h * 0.05, 0, 0, Math.PI * 2);
  g.fill();
  const run = o.run ?? 0;
  const legA = Math.sin(run) * 0.45;
  g.lineCap = "round";
  g.strokeStyle = o.pants;
  g.lineWidth = Math.max(1.2, h * 0.1);
  g.beginPath();
  g.moveTo(-h * 0.05, -h * 0.47); g.lineTo(-h * 0.05 + Math.sin(legA) * h * 0.45, -Math.cos(legA) * h * 0.02);
  g.moveTo(h * 0.05, -h * 0.47); g.lineTo(h * 0.05 - Math.sin(legA) * h * 0.45, -Math.cos(legA) * h * 0.02);
  g.stroke();
  // torso
  g.fillStyle = o.shirt;
  g.beginPath();
  g.roundRect(-h * 0.13, -h * 0.82, h * 0.26, h * 0.38, h * 0.07);
  g.fill();
  // arms
  g.strokeStyle = o.shirt;
  g.lineWidth = Math.max(1, h * 0.07);
  g.beginPath();
  if (o.arm !== undefined) {
    // bowling arm windmill (o.arm = angle, 0 = straight down)
    g.moveTo(h * 0.1, -h * 0.76);
    g.lineTo(h * 0.1 + Math.sin(o.arm) * h * 0.36, -h * 0.76 + Math.cos(o.arm) * h * 0.36);
    g.moveTo(-h * 0.1, -h * 0.76);
    g.lineTo(-h * 0.22, -h * 0.5);
  } else {
    const sw = Math.sin(run) * 0.5;
    g.moveTo(-h * 0.12, -h * 0.76); g.lineTo(-h * 0.17 - sw * h * 0.1, -h * 0.5);
    g.moveTo(h * 0.12, -h * 0.76); g.lineTo(h * 0.17 + sw * h * 0.1, -h * 0.5);
  }
  g.stroke();
  // head
  g.fillStyle = "#C99A74";
  g.beginPath();
  g.arc(0, -h * 0.9, h * 0.08, 0, Math.PI * 2);
  g.fill();
  if (o.hat) {
    g.fillStyle = o.hat;
    g.beginPath();
    g.arc(0, -h * 0.92, h * 0.085, Math.PI, 0);
    g.fill();
  }
  g.restore();
}

/**
 * The striker, seen from behind. `bat` is the bat angle (0 = hanging down,
 * positive = raised over the right shoulder, negative = follow-through left).
 */
export function drawBatter(g: CanvasRenderingContext2D, x: number, y: number, s: number, bat: number, lean: number, t: number) {
  const h = 1.82 * s;
  g.save();
  g.translate(x, y);
  // shadow
  g.fillStyle = "rgba(0,0,0,0.32)";
  g.beginPath();
  g.ellipse(h * 0.05, 2, h * 0.32, h * 0.06, 0, 0, Math.PI * 2);
  g.fill();
  g.rotate(lean * 0.12);
  // legs with pads
  const pad = (px: number) => {
    const pgd = g.createLinearGradient(px - h * 0.06, 0, px + h * 0.06, 0);
    pgd.addColorStop(0, "#DDE3EE");
    pgd.addColorStop(1, "#FFFFFF");
    g.fillStyle = pgd;
    g.beginPath();
    g.roundRect(px - h * 0.065, -h * 0.3, h * 0.13, h * 0.3, h * 0.03);
    g.fill();
    g.strokeStyle = "rgba(90,105,135,0.6)";
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(px - h * 0.04 + i * h * 0.02, -h * 0.28); g.lineTo(px - h * 0.04 + i * h * 0.02, -h * 0.03); g.stroke(); }
    g.fillStyle = "#E9EDF5";
    g.fillRect(px - h * 0.07, -h * 0.03, h * 0.14, h * 0.035);
  };
  g.fillStyle = "#14324A";
  g.fillRect(-h * 0.15, -h * 0.5, h * 0.12, h * 0.22);
  g.fillRect(h * 0.03, -h * 0.5, h * 0.12, h * 0.22);
  pad(-h * 0.09);
  pad(h * 0.09);
  // torso (shirt with number)
  const shirt = g.createLinearGradient(0, -h * 0.85, 0, -h * 0.45);
  shirt.addColorStop(0, "#1FD1A5");
  shirt.addColorStop(1, "#0E8C74");
  g.fillStyle = shirt;
  g.beginPath();
  g.roundRect(-h * 0.17, -h * 0.84, h * 0.34, h * 0.4, h * 0.08);
  g.fill();
  g.fillStyle = "rgba(7,20,30,0.85)";
  g.font = `800 ${Math.round(h * 0.13)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("7", 0, -h * 0.66);
  // helmet (from behind)
  g.fillStyle = "#0B2236";
  g.beginPath();
  g.arc(0, -h * 0.92, h * 0.1, Math.PI * 0.9, Math.PI * 2.1);
  g.fill();
  g.fillStyle = "#1FD1A5";
  g.fillRect(-h * 0.1, -h * 0.9, h * 0.2, h * 0.025);
  g.fillStyle = "#0B2236";
  g.beginPath();
  g.roundRect(-h * 0.09, -h * 0.89, h * 0.18, h * 0.08, h * 0.03);
  g.fill();
  // arms + bat: hands pivot in front of the right hip
  const hx = h * 0.16, hy = -h * 0.55;
  g.strokeStyle = "#0E8C74";
  g.lineWidth = h * 0.065;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-h * 0.12, -h * 0.78); g.lineTo(hx, hy);
  g.moveTo(h * 0.13, -h * 0.78); g.lineTo(hx, hy);
  g.stroke();
  g.save();
  g.translate(hx, hy);
  g.rotate(-bat);
  // handle
  g.fillStyle = "#1B1B24";
  g.fillRect(-h * 0.018, -h * 0.03, h * 0.036, h * 0.17);
  // blade
  const bl = g.createLinearGradient(-h * 0.05, 0, h * 0.05, 0);
  bl.addColorStop(0, "#F3DDAA");
  bl.addColorStop(1, "#C9A46A");
  g.fillStyle = bl;
  g.beginPath();
  g.roundRect(-h * 0.05, h * 0.13, h * 0.1, h * 0.38, h * 0.02);
  g.fill();
  g.fillStyle = "rgba(31,209,165,0.9)";
  g.fillRect(-h * 0.05, h * 0.2, h * 0.1, h * 0.03);
  g.restore();
  // gloves
  g.fillStyle = "#F7F8FC";
  g.beginPath();
  g.arc(hx, hy, h * 0.04, 0, Math.PI * 2);
  g.fill();
  void t;
  g.restore();
}
