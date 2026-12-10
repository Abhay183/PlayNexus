/**
 * Review graphics for the v5 third-umpire / DRS moments (three.js; plan in presentations.ts ReviewGraphics):
 *  - world: ball-tracking tube (release → pitch → pad), its projection to the stumps, the pitch / impact markers, the
 *    wicket-to-wicket zone and the stumps zone, the highlighted popping crease;
 *  - screen (attached to the camera, laid out in the HUD-safe band at any aspect): the title chip, PITCHING /
 *    IMPACT / WICKETS panels, the UltraEdge waveform, the decision banner.
 * Everything is drawn procedurally and disposed with the moment.
 */
import * as THREE from "three";
import type { ReviewGraphics, Verdict } from "./presentations";
import { PITCH_LEN, POPPING } from "./world";

const COL: Record<Verdict, string> = { green: "#16a34a", red: "#dc2626", amber: "#d97706" };
const FONT = "system-ui, -apple-system, Segoe UI, sans-serif";

interface Panel { mesh: THREE.Mesh; canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; px: [number, number]; drawn: string }

function canvasPanel(w: number, h: number): Omit<Panel, "mesh" | "px" | "drawn"> {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("2D canvas unavailable");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas: c, g, tex };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Points along the tracked path: a falling arc release → pitch, a rising one pitch → pad (or one arc for a full toss). */
function pathPoints(tr: NonNullable<ReviewGraphics["tracking"]>): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const arc = (a: number[], b: number[], lift: number, n: number, skipFirst: boolean) => {
    for (let i = skipFirst ? 1 : 0; i <= n; i++) {
      const u = i / n;
      pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + lift * 4 * u * (1 - u)));
    }
  };
  if (tr.bounce) { arc(tr.release, tr.bounce, 0.18, 40, false); arc(tr.bounce, tr.impact, 0.08, 20, true); }
  else arc(tr.release, tr.impact, 0.25, 50, false);
  return pts;
}

export class ReviewProps {
  group = new THREE.Group();
  hud = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private tube: THREE.Mesh | null = null;
  private tubeCount = 0;
  private proj: THREE.Mesh | null = null;
  private projCount = 0;
  private head: THREE.Mesh | null = null;
  private pathCurve: THREE.CatmullRomCurve3 | null = null;
  private projCurve: THREE.LineCurve3 | null = null;
  private pitchMark: THREE.Mesh | null = null;
  private impactMark: THREE.Mesh | null = null;
  private zone: THREE.Mesh | null = null;
  private title: Panel;
  private panels: Panel[] = [];
  private edge: Panel | null = null;
  private banner: Panel;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();

  constructor(private g: ReviewGraphics) {
    const keep = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; };
    const basic = (color: string, opacity = 1) => keep(new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide, toneMapped: false }));
    const tr = g.tracking;
    if (tr) {
      // Wicket-to-wicket zone (the "in line" corridor) painted on the pitch.
      const lane = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.26, PITCH_LEN)), basic("#60a5fa", 0.22));
      lane.position.set(0, PITCH_LEN / 2, 0.012);
      this.group.add(lane);
      const pts = pathPoints(tr);
      this.pathCurve = new THREE.CatmullRomCurve3(pts);
      const tg = keep(new THREE.TubeGeometry(this.pathCurve, 160, 0.036, 10, false));
      this.tubeCount = tg.index!.count;
      this.tube = new THREE.Mesh(tg, basic("#f8fafc", 0.92));
      this.tube.geometry.setDrawRange(0, 0);
      this.group.add(this.tube);
      const wv = tr.panels[2]?.verdict ?? "green";
      this.projCurve = new THREE.LineCurve3(new THREE.Vector3(...tr.impact), new THREE.Vector3(...tr.stumps));
      const pg = keep(new THREE.TubeGeometry(this.projCurve, 40, 0.036, 10, false));
      this.projCount = pg.index!.count;
      this.proj = new THREE.Mesh(pg, basic(COL[wv], 0.55));
      this.proj.geometry.setDrawRange(0, 0);
      this.group.add(this.proj);
      this.head = new THREE.Mesh(keep(new THREE.SphereGeometry(0.05, 16, 12)), basic("#ffffff"));
      this.group.add(this.head);
      if (tr.bounce) {
        this.pitchMark = new THREE.Mesh(keep(new THREE.CircleGeometry(0.11, 28)), basic(COL[tr.panels[0]?.verdict ?? "green"], 0.9));
        this.pitchMark.position.set(tr.bounce[0], tr.bounce[1], 0.016);
        this.group.add(this.pitchMark);
      }
      this.impactMark = new THREE.Mesh(keep(new THREE.CircleGeometry(0.085, 28)), basic(COL[tr.panels[1]?.verdict ?? "green"], 0.9));
      this.impactMark.rotation.x = Math.PI / 2; // face the bowler (+y)
      this.impactMark.position.set(tr.impact[0], tr.impact[1] + 0.05, tr.impact[2]);
      this.group.add(this.impactMark);
      // Stumps zone: the width of the three stumps up to the bails.
      this.zone = new THREE.Mesh(keep(new THREE.BoxGeometry(0.264, 0.06, 0.73)), basic(COL[wv], 0.35));
      this.zone.position.set(0, 0, 0.365);
      this.group.add(this.zone);
    }
    if (g.crease) {
      const y = g.crease.end === 1 ? PITCH_LEN - POPPING : POPPING;
      const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.2, 0.05)), basic("#fde047", 0.95));
      line.position.set(0, y, 0.014);
      this.group.add(line);
      const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.2, 0.22)), basic("#fde047", 0.22));
      glow.position.set(0, y, 0.013);
      this.group.add(glow);
    }
    this.title = this.makePanel(512, 96);
    if (tr) for (let i = 0; i < 3; i++) this.panels.push(this.makePanel(512, 200));
    if (g.edge) this.edge = this.makePanel(1024, 256);
    this.banner = this.makePanel(1024, 300);
    this.hide();
  }

  private makePanel(w: number, h: number): Panel {
    const c = canvasPanel(w, h);
    this.disposables.push(c.tex);
    const geo = new THREE.PlaneGeometry(1, 1);
    this.disposables.push(geo);
    const mat = new THREE.MeshBasicMaterial({ map: c.tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.disposables.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1000;
    mesh.frustumCulled = false;
    this.hud.add(mesh);
    return { mesh, ...c, px: [w, h], drawn: "" };
  }

  private hide() { for (const m of this.hud.children) m.visible = false; }

  /**
   * Places a panel (size in CSS px, centre at px coordinates measured from the canvas' top-left) in front of the
   * camera, through the projection (works with the off-axis safe-band lens).
   */
  private place(p: Panel, cam: THREE.PerspectiveCamera, W: number, H: number, cx: number, cy: number, w: number, h: number) {
    const ndc = (x: number, y: number, out: THREE.Vector3) => out.set((x / W) * 2 - 1, 1 - (y / H) * 2, 0.5).applyMatrix4(cam.projectionMatrixInverse);
    const c = ndc(cx, cy, this.v);
    const depth = 1 / Math.max(1e-6, -c.z);
    c.multiplyScalar(depth);
    const r = ndc(cx + w / 2, cy, this.v2).multiplyScalar(1 / Math.max(1e-6, -this.v2.z));
    const halfW = Math.abs(r.x - c.x);
    const t = ndc(cx, cy - h / 2, this.v2).multiplyScalar(1 / Math.max(1e-6, -this.v2.z));
    const halfH = Math.abs(t.y - c.y);
    p.mesh.position.copy(c);
    p.mesh.scale.set(halfW * 2, halfH * 2, 1);
    p.mesh.visible = true;
  }

  private draw(p: Panel, key: string, fn: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
    if (p.drawn === key) return;
    p.drawn = key;
    const [w, h] = p.px;
    p.g.clearRect(0, 0, w, h);
    fn(p.g, w, h);
    p.tex.needsUpdate = true;
  }

  /** Per frame: reveal by script time `t`, lay the screen panels out for a W×H canvas and its safe insets. */
  update(t: number, cam: THREE.PerspectiveCamera, W: number, H: number, safe: { top: number; bottom: number }) {
    const g = this.g;
    const tr = g.tracking;
    cam.updateProjectionMatrix();
    this.hide();
    if (g.until !== undefined && t >= g.until) { this.group.visible = false; return; }
    const top = H * safe.top + 10, bottom = H * (1 - safe.bottom) - 10;
    const portrait = W < H;
    // Title chip (top-left of the safe band).
    const tw = Math.min(W * (portrait ? 0.62 : 0.3), 330), th = tw * (96 / 512);
    this.draw(this.title, g.title, (c, w, h) => {
      c.fillStyle = "rgba(9,12,28,0.88)"; roundRect(c, 0, 0, w, h, 18); c.fill();
      c.fillStyle = "#7c5cff"; roundRect(c, 0, 0, 14, h, 7); c.fill();
      c.fillStyle = "#ffffff"; c.font = `800 44px ${FONT}`; c.textBaseline = "middle"; c.fillText(g.title, 34, h / 2 + 2, w - 48);
    });
    // The decision banner takes over from the title chip (they would overlap on short landscape screens).
    if (t < g.decision.at) this.place(this.title, cam, W, H, 12 + tw / 2, top + th / 2, tw, th);
    // Tracking: tube reveal, projection, markers, panels.
    if (tr && this.tube && this.proj && this.pathCurve && this.projCurve && this.head) {
      const u = Math.max(0, Math.min(1, (t - tr.t0) / Math.max(1, tr.t1 - tr.t0)));
      const q = Math.max(0, Math.min(1, (t - tr.p0) / Math.max(1, tr.p1 - tr.p0)));
      this.group.visible = t >= tr.t0 - 50;
      // Tube index buffers run along the path: 10 radial segments × 6 indices per tubular segment.
      this.tube.geometry.setDrawRange(0, Math.min(this.tubeCount, Math.floor(u * 160) * 60));
      this.proj.geometry.setDrawRange(0, Math.min(this.projCount, Math.floor(q * 40) * 60));
      const hp = q > 0 ? this.projCurve.getPoint(q) : this.pathCurve.getPoint(u);
      this.head.position.copy(hp);
      this.head.visible = u > 0;
      if (this.pitchMark && tr.bounce) this.pitchMark.visible = u > 0.62 || !tr.bounce;
      if (this.impactMark) this.impactMark.visible = u >= 1;
      if (this.zone) this.zone.visible = q >= 1;
      const pw = Math.min((W - 40) / 3 - 10, portrait ? 150 : 230), ph = pw * (200 / 512);
      tr.panels.forEach((pn, i) => {
        if (t < pn.at) return;
        const p = this.panels[i];
        this.draw(p, `${pn.label}|${pn.value}|${pn.verdict}`, (c, w, h) => {
          c.fillStyle = "rgba(9,12,28,0.9)"; roundRect(c, 0, 0, w, h, 20); c.fill();
          c.fillStyle = "rgba(255,255,255,0.7)"; c.font = `700 44px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(pn.label, w / 2, h * 0.27, w - 30);
          c.fillStyle = COL[pn.verdict]; roundRect(c, 16, h * 0.47, w - 32, h * 0.44, 14); c.fill();
          c.fillStyle = "#ffffff"; c.font = `800 60px ${FONT}`; c.fillText(pn.value, w / 2, h * 0.7, w - 52);
        });
        const x = W / 2 + (i - 1) * (pw + 10);
        this.place(p, cam, W, H, x, bottom - ph / 2, pw, ph);
      });
    } else this.group.visible = true;
    // UltraEdge: the waveform sweeps across the panel; a spike as the ball passes the bat (when it touched it).
    if (g.edge && this.edge && t >= g.edge.panelAt) {
      const e = g.edge;
      const k = Math.max(0, Math.min(1, (t - e.sweep[0]) / Math.max(1, e.sweep[1] - e.sweep[0])));
      const spikeK = e.spikeAt === null ? null : Math.max(0, Math.min(1, (e.spikeAt - e.sweep[0]) / Math.max(1, e.sweep[1] - e.sweep[0])));
      const step = Math.floor(k * 120);
      this.draw(this.edge, `edge|${step}`, (c, w, h) => {
        c.fillStyle = "rgba(9,12,28,0.9)"; roundRect(c, 0, 0, w, h, 22); c.fill();
        c.fillStyle = "rgba(255,255,255,0.7)"; c.font = `700 34px ${FONT}`; c.textBaseline = "middle"; c.fillText("ULTRAEDGE", 26, 34);
        c.strokeStyle = "rgba(255,255,255,0.15)"; c.lineWidth = 2; c.beginPath(); c.moveTo(20, h * 0.6); c.lineTo(w - 20, h * 0.6); c.stroke();
        c.strokeStyle = "#38bdf8"; c.lineWidth = 4; c.beginPath();
        const x0 = 20, x1 = w - 20, mid = h * 0.6;
        const n = Math.max(1, Math.floor((step / 120) * 240));
        for (let i = 0; i <= n; i++) {
          const f = i / 240;
          let a = Math.sin(i * 1.7) * 3 + Math.sin(i * 0.53) * 2.5;
          if (spikeK !== null) { const d = Math.abs(f - spikeK); if (d < 0.04) a += (1 - d / 0.04) * 70 * Math.sin(i * 2.9); }
          const x = x0 + (x1 - x0) * f;
          if (i === 0) c.moveTo(x, mid + a); else c.lineTo(x, mid + a);
        }
        c.stroke();
        if (k >= 1) {
          c.fillStyle = spikeK !== null ? COL.red : COL.green; c.font = `800 38px ${FONT}`; c.textAlign = "right";
          c.fillText(spikeK !== null ? "EDGE DETECTED" : "NO EDGE", w - 26, 34);
        }
      });
      const ew = Math.min(W - 24, portrait ? 360 : 520), eh = ew * 0.25;
      this.place(this.edge, cam, W, H, W / 2, bottom - eh / 2, ew, eh);
    }
    // Decision banner.
    const d = g.decision;
    if (t >= d.at) {
      this.draw(this.banner, `${d.text}|${d.sub ?? ""}`, (c, w, h) => {
        c.fillStyle = "rgba(9,12,28,0.92)"; roundRect(c, 0, 0, w, h, 28); c.fill();
        c.fillStyle = COL[d.verdict]; roundRect(c, 18, 18, w - 36, h * 0.6, 20); c.fill();
        c.fillStyle = "#ffffff"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `900 120px ${FONT}`; c.fillText(d.text, w / 2, 18 + h * 0.3, w - 80);
        if (d.sub) { c.fillStyle = "rgba(255,255,255,0.85)"; c.font = `700 44px ${FONT}`; c.fillText(d.sub, w / 2, h * 0.84, w - 60); }
      });
      const bw = Math.min(W - 32, portrait ? 340 : 460), bh = bw * (300 / 1024);
      this.place(this.banner, cam, W, H, W / 2, top + (bottom - top) * 0.28, bw, bh);
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.group.clear();
    this.hud.removeFromParent();
    this.hud.clear();
  }
}
