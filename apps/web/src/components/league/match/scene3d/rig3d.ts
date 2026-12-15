/**
 * Procedural 3D player rigs: a jointed Object3D skeleton (pelvis → spine → chest/neck/head,
 * shoulders → elbows → hands, hips → knees → ankles) with rigid low-poly body parts, props
 * (bat, helmet, cap, pads, gloves, umpire hat & coat) and kit materials in team colours.
 *
 * World is z-up; a character faces +Y in its own frame. `apply(pose, root)` sets every joint from an
 * anim.ts Pose, solves two-bone arm IK for bat grips / catches, and grounds the lowest foot.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { P, type Pose } from "./anim";
import { hash32 } from "./math";
import type { ActorKind } from "./choreographer";
import type { Kit, SceneQuality } from "./types";
import { DEFAULT_DIMS, HumanBody, loadHumanLibrary, type HumanLibrary, type RigDims } from "./human3d";

const NUMBER_NAME = "pn-number";
const UPPER = 0.29, FORE = 0.27, THIGH = 0.44, SHIN = 0.44;
const SKIN = ["#f1c27d", "#e0ac69", "#c68642", "#a1665e", "#8d5524", "#5c3a21"];
const HAIR = ["#16110d", "#22170f", "#2e1f14", "#111111", "#3d2a1b", "#1c1612"];
/** Small per-player build variety (uniform body scale) – kept tight so bat / hand contact stays exact. */
const BUILD = [0.97, 0.985, 1, 1.01, 1.025];

type Shade = (x: number, y: number, z: number) => number;

/** Adds a grey-scale vertex colour attribute (kit shading, seams, straps) – multiplies the material colour. */
function paint(g: THREE.BufferGeometry, f: Shade = () => 1): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v; }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}

/** Merges painted parts into one geometry (one draw call per body part). */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!m) throw new Error("rig geometry merge failed");
  return m;
}

/** Lathe around the z axis from (radius, height) points listed bottom → top. */
function lathe(pts: [number, number][], seg: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Tapered limb hanging from its joint (top sphere centre at z = 0, bottom sphere centre at z = −len) with an
 * optional muscle bulge peaking at `peak` (0 = top, 1 = bottom).
 */
function limb(rTop: number, rBot: number, len: number, bulge: number, peak: number, seg: number): THREE.BufferGeometry {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 + (i / 4) * (Math.PI / 2); pts.push([rBot * Math.cos(a), -len + rBot * Math.sin(a)]); }
  for (let i = 1; i < 6; i++) {
    const t = i / 6; // bottom → top
    const fromTop = 1 - t;
    const r = rBot + (rTop - rBot) * t + bulge * Math.exp(-((fromTop - peak) ** 2) / 0.05);
    pts.push([r, -len + len * t]);
  }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); pts.push([rTop * Math.cos(a), rTop * Math.sin(a)]); }
  return lathe(pts, seg);
}

/** Shared geometries + materials for every rig of a scene (disposed together). */
export class RigAssets {
  geo: Record<string, THREE.BufferGeometry> = {};
  mats = new Map<string, THREE.Material>();
  constructor(public quality: SceneQuality) {
    const seg = quality === "low" ? 6 : 10;
    const G = this.geo;
    // Torso: waist → chest → sloping shoulders (oval section) with deltoids; collar, hem and side-panel shading.
    G.torso = (() => {
      const body = lathe([[0, -0.03], [0.09, -0.025], [0.125, 0], [0.13, 0.06], [0.124, 0.14], [0.134, 0.24], [0.152, 0.34], [0.162, 0.41], [0.158, 0.46], [0.136, 0.51], [0.09, 0.545], [0.045, 0.56], [0, 0.565]], seg + 2);
      body.scale(1.32, 0.74, 1);
      const delts = [-1, 1].map((sx) => { const g = new THREE.SphereGeometry(0.064, seg, seg - 2); g.scale(1, 0.95, 0.9); g.translate(0.192 * sx, 0, 0.452); return g; });
      const m = merge([body, ...delts].map((g) => (g.index ? g.toNonIndexed() : g)));
      return paint(m, (x, _y, z) => (z > 0.535 ? 0.5 : z < 0.015 ? 0.78 : (Math.abs(x) > 0.185 && z < 0.4 ? 0.84 : 0.9 + 0.1 * Math.min(1, z / 0.5))));
    })();
    G.pelvis = (() => { const g = new THREE.CapsuleGeometry(0.13, 0.12, 3, seg); g.rotateZ(Math.PI / 2); g.scale(1, 0.8, 0.9); return paint(g, (_x, _y, z) => (z > 0.075 ? 0.42 : 1)); })();
    G.upper = paint(limb(0.056, 0.042, UPPER - 0.05, 0.008, 0.3, seg), (_x, _y, z) => (z < -0.2 ? 0.82 : 1)); // sleeve hem
    G.fore = paint(limb(0.046, 0.033, FORE - 0.045, 0.007, 0.2, seg));
    G.thigh = paint(limb(0.088, 0.058, THIGH - 0.08, 0.01, 0.35, seg), (x) => (Math.abs(x) > 0.07 ? 0.86 : 1)); // side seams
    G.shin = paint(limb(0.062, 0.04, SHIN - 0.07, 0.013, 0.3, seg), (_x, _y, z) => (z < -0.33 ? 0.8 : 1));
    // Hand: palm, four fingers as one slightly curled block (knuckle line shaded) and a thumb towards the front.
    G.hand = (() => {
      const palm = new THREE.SphereGeometry(0.04, seg, seg - 2); palm.scale(0.95, 0.55, 1.15); palm.translate(0, 0, -0.03);
      const fingers = new THREE.CapsuleGeometry(0.015, 0.045, 3, 8); fingers.scale(2.4, 1, 1); fingers.rotateX(0.32); fingers.translate(0, 0.01, -0.088);
      const thumb = new THREE.CapsuleGeometry(0.012, 0.035, 3, 6); thumb.rotateX(-0.75); thumb.translate(0, 0.03, -0.04);
      const parts = [palm, fingers, thumb].map((g) => (g.index ? g.toNonIndexed() : g));
      return paint(merge(parts), (_x, _y, z) => (z < -0.066 && z > -0.074 ? 0.85 : 1));
    })();
    // Batting glove: padded mitt with a darker cuff.
    G.glove = (() => { const g = new THREE.CapsuleGeometry(0.05, 0.06, 3, seg); g.rotateX(Math.PI / 2); g.scale(1.2, 0.95, 1); g.translate(0, 0, -0.02); return paint(g, (_x, _y, z) => (z > 0.035 ? 0.55 : 1)); })();
    G.kglove = (() => { const g = new THREE.SphereGeometry(0.095, seg, seg - 2); g.scale(1.1, 1.2, 0.7); return paint(g, (_x, _y, z) => (z > 0.04 ? 0.7 : 1)); })();
    // Shoe: rounded toe box with a darker sole.
    G.foot = (() => {
      const upper = new THREE.CapsuleGeometry(0.046, 0.17, 3, seg); upper.scale(1.05, 1, 0.72); upper.translate(0, 0.07, -0.03);
      const sole = new THREE.CapsuleGeometry(0.048, 0.18, 2, seg); sole.scale(1.08, 1.02, 0.22); sole.translate(0, 0.07, -0.062);
      const tongue = new THREE.BoxGeometry(0.04, 0.09, 0.012); tongue.rotateX(-0.45); tongue.translate(0, 0.085, 0.0);
      const parts = [upper, sole, tongue].map((g) => (g.index ? g.toNonIndexed() : g));
      // Dark sole, a mid-grey stripe along the side of the upper, laces area slightly shaded.
      return paint(merge(parts), (x, y, z) => (z < -0.055 ? 0.32 : Math.abs(x) > 0.035 && z < -0.02 && z > -0.04 ? 0.7 : y > 0.04 && z > -0.01 ? 0.88 : 1));
    })();
    // Head with nose and ears (skin material).
    G.head = (() => {
      const h = new THREE.SphereGeometry(0.105, seg + 2, seg); h.scale(0.9, 0.98, 1.08);
      // Jaw and chin: a flattened ellipsoid under the cranium gives the face a lower third.
      const jaw = new THREE.SphereGeometry(0.074, seg + 2, seg); jaw.scale(0.98, 0.95, 0.82); jaw.translate(0, 0.03, -0.052);
      const chin = new THREE.SphereGeometry(0.03, 8, 6); chin.scale(1.2, 0.8, 0.9); chin.translate(0, 0.088, -0.085);
      const nose = new THREE.SphereGeometry(0.02, 8, 6); nose.scale(0.75, 1.05, 1.5); nose.translate(0, 0.102, -0.014);
      const ears = [-1, 1].map((sx) => { const e = new THREE.SphereGeometry(0.024, 8, 6); e.scale(0.45, 0.8, 1.25); e.translate(sx * 0.093, -0.005, -0.005); return e; });
      const parts = [h, jaw, chin, nose, ...ears].map((g) => (g.index ? g.toNonIndexed() : g));
      // Shading: eye sockets and under-jaw slightly darker, cheeks and nose bridge lighter.
      return paint(merge(parts), (x, y, z) => (z < -0.1 ? 0.82 : y > 0.07 && z > 0.005 && z < 0.035 && Math.abs(x) > 0.015 ? 0.86 : y > 0.06 && z < -0.03 ? 0.93 : 1));
    })();
    G.neck = paint(limb(0.048, 0.056, 0.07, 0, 0.5, seg));
    // Hair: a close crop covering the crown, back and sides, with a hairline at the forehead and above the ears.
    G.hair = (() => {
      const g = new THREE.SphereGeometry(0.112, seg + 4, seg, 0, Math.PI * 2, 0, Math.PI * 0.6);
      g.rotateX(Math.PI / 2); g.scale(0.94, 1.02, 1.08); g.translate(0, -0.01, 0.006);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), z = p.getZ(i);
        // Raise the front edge into a hairline; let the back drop to the nape.
        // Front half: hairline at the forehead, curving down to the top of the ear at the sides (no hair on
        // the temples or cheeks). Back: drop to the nape.
        if (y > -0.01) { const line = 0.012 + Math.max(0, y) * 0.42; if (z < line) p.setZ(i, line); }
        if (y < -0.05 && z < 0.0) p.setZ(i, z - 0.02);
      }
      g.computeVertexNormals();
      return paint(g, (_x, _y, z) => (z > 0.09 ? 1 : 0.85));
    })();
    // Facial features (one dark material): eyes, brows and the line of the mouth.
    G.face = (() => {
      const eyes = [-1, 1].map((sx) => { const e = new THREE.SphereGeometry(0.012, 8, 6); e.scale(1.2, 0.55, 0.7); e.translate(sx * 0.034, 0.092, 0.01); return e; });
      const brows = [-1, 1].map((sx) => { const b = new THREE.BoxGeometry(0.034, 0.008, 0.006); b.rotateY(sx * 0.12); b.translate(sx * 0.035, 0.094, 0.038); return b; });
      const mouth = new THREE.BoxGeometry(0.03, 0.008, 0.005); mouth.translate(0, 0.098, -0.05);
      const parts = [...eyes, ...brows, mouth].map((g) => (g.index ? g.toNonIndexed() : g));
      return paint(merge(parts), (_x, _y, z) => (z < -0.04 ? 0.55 : 1));
    })();
    // Polo collar and button placket (team accent colour).
    G.collar = (() => {
      const ring = new THREE.TorusGeometry(0.068, 0.016, 6, seg + 8); ring.scale(1.2, 1, 0.75); ring.translate(0, 0.008, 0.535);
      const placket = new THREE.BoxGeometry(0.032, 0.012, 0.1); placket.rotateX(-0.28); placket.translate(0, 0.112, 0.475);
      return paint(merge([ring, placket].map((g) => (g.index ? g.toNonIndexed() : g))), (_x, y, z) => (y > 0.1 && z < 0.5 ? 0.9 : 1));
    })();
    // Sleeve trim ring just above the hem (accent colour).
    G.cuff = (() => { const t = new THREE.TorusGeometry(0.049, 0.008, 4, seg + 4); t.translate(0, 0, -0.205); return paint(t); })();
    // Helmet shell with a neck guard; lower rim darker.
    G.helmet = (() => {
      const g = new THREE.SphereGeometry(0.128, seg + 2, seg, 0, Math.PI * 2, 0, Math.PI * 0.56); g.rotateX(Math.PI / 2); g.translate(0, -0.005, 0.02);
      const guard = new THREE.CylinderGeometry(0.118, 0.122, 0.06, seg + 2, 1, true, -Math.PI * 0.35, Math.PI * 0.7); guard.rotateX(Math.PI / 2); guard.translate(0, -0.005, -0.03);
      return paint(merge([g, guard].map((x) => (x.index ? x.toNonIndexed() : x))), (_x, _y, z) => (z < 0.0 ? 0.72 : 1));
    })();
    // Steel grille: three horizontal bars + a centre and two side uprights in front of the face.
    G.grill = (() => {
      const parts: THREE.BufferGeometry[] = [];
      const arc = Math.PI * 0.62;
      for (const [z, r] of [[0.0, 0.132], [-0.045, 0.128], [-0.09, 0.118]] as const) {
        const t = new THREE.TorusGeometry(r, 0.0065, 4, 14, arc); t.rotateZ(Math.PI / 2 - arc / 2); t.translate(0, -0.005, z); parts.push(t);
      }
      for (const a of [-0.55, 0, 0.55]) {
        const c = new THREE.CylinderGeometry(0.006, 0.006, 0.11, 4); c.rotateX(Math.PI / 2); c.translate(Math.sin(a) * 0.128, -0.005 + Math.cos(a) * 0.128, -0.045); parts.push(c);
      }
      return paint(merge(parts.map((x) => (x.index ? x.toNonIndexed() : x))));
    })();
    G.peak = (() => { const g = new THREE.CylinderGeometry(0.115, 0.115, 0.012, seg + 4, 1, false, -Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2); g.translate(0, 0.075, 0.02); g.scale(1, 1.15, 1); return paint(g); })();
    G.cap = (() => { const g = new THREE.SphereGeometry(0.112, seg + 2, seg, 0, Math.PI * 2, 0, Math.PI * 0.5); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.03); return paint(g, (_x, _y, z) => (z > 0.13 ? 0.8 : 1)); })();
    G.hatBrim = (() => { const g = new THREE.CylinderGeometry(0.2, 0.2, 0.012, seg + 6); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.06); return paint(g); })();
    G.hatCrown = (() => { const g = new THREE.CylinderGeometry(0.1, 0.115, 0.1, seg + 4); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.11); return paint(g); })();
    // Batting / keeping pad: curved shell, three vertical bolsters, knee roll and two dark straps round the back.
    G.pad = (() => {
      // Shell wraps ~240° round the shin (front and sides), so from behind the edges hug the calf.
      const wrap = Math.PI * 1.35;
      const shell = new THREE.CylinderGeometry(0.088, 0.074, 0.5, seg + 4, 3, true, Math.PI - wrap / 2, wrap); shell.rotateX(Math.PI / 2); shell.translate(0, 0.008, -0.22);
      const knee = new THREE.SphereGeometry(0.074, seg, seg - 2); knee.scale(1.15, 0.8, 0.75); knee.translate(0, 0.055, 0.03);
      const bols = [-0.046, 0, 0.046].map((x) => { const c = new THREE.CylinderGeometry(0.019, 0.017, 0.44, 6); c.rotateX(Math.PI / 2); c.translate(x, 0.008 + Math.sqrt(Math.max(0, 0.082 ** 2 - x * x)) + 0.004, -0.23); return c; });
      // Straps: thin bands round the back of the calf, between the shell's edges.
      const straps = [-0.1, -0.32].map((z) => { const t = new THREE.TorusGeometry(0.068, 0.009, 4, 12, Math.PI * 0.75); t.rotateZ(-Math.PI * 0.875); t.scale(1, 0.85, 2.2); t.translate(0, 0.0, z); return t; });
      const white = [shell, knee, ...bols].map((x) => paint(x.index ? x.toNonIndexed() : x, (px, py) => (py < -0.02 ? 0.8 : Math.abs(px) > 0.07 ? 0.88 : 1)));
      const dark = straps.map((x) => paint(x.toNonIndexed(), () => 0.25));
      return merge([...white, ...dark]);
    })();
    // Umpire's jacket: tailored over the torso down to the hips, with an open front and lapel shading.
    G.coat = (() => {
      const g = lathe([[0.15, -0.17], [0.152, -0.06], [0.142, 0.06], [0.144, 0.2], [0.16, 0.34], [0.17, 0.41], [0.162, 0.47], [0.124, 0.52], [0.075, 0.548]], seg + 6);
      g.scale(1.36, 0.8, 1);
      return paint(g, (x, y, z) => {
        if (y > 0 && Math.abs(x) < 0.012 + Math.max(0, z - 0.3) * 0.35) return 0.62; // opening + lapel V
        if (z < -0.15) return 0.85; // hem
        return Math.abs(x) > 0.19 ? 0.9 : 1;
      });
    })();
    // Bat: blade with a raised spine on the back, slightly lighter face; handle with a rubber grip and knob.
    G.blade = (() => {
      const b = new THREE.BoxGeometry(0.108, 0.04, 0.56); b.translate(0, 0.004, 0.56);
      const spine = new THREE.CylinderGeometry(0.042, 0.03, 0.5, 4); spine.rotateX(Math.PI / 2); spine.rotateZ(Math.PI / 4); spine.scale(1, 0.55, 1); spine.translate(0, -0.016, 0.57);
      return merge([paint(b.toNonIndexed(), (_x, y, z) => (z > 0.82 ? 0.7 : y > 0.02 ? 1 : 0.9)), paint(spine.toNonIndexed(), () => 0.88)]);
    })();
    G.handle = (() => {
      const h = new THREE.CylinderGeometry(0.019, 0.017, 0.3, 8); h.rotateX(Math.PI / 2); h.translate(0, 0, 0.12);
      const knob = new THREE.SphereGeometry(0.023, 8, 6); knob.translate(0, 0, -0.03);
      return merge([paint(h.toNonIndexed(), (_x, _y, z) => (Math.floor((z + 0.03) * 60) % 2 ? 0.85 : 1)), paint(knob.toNonIndexed(), () => 0.7)]);
    })();
    G.blob = new THREE.PlaneGeometry(1, 1);
  }

  mat(key: string, color: string, o: { rough?: number; metal?: number; emissive?: string; double?: boolean } = {}): THREE.Material {
    const k = `${key}|${color}`;
    let m = this.mats.get(k);
    if (!m) {
      m = this.quality === "low"
        ? new THREE.MeshLambertMaterial({ color, vertexColors: true, side: o.double ? THREE.DoubleSide : THREE.FrontSide })
        : new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: o.rough ?? 0.72, metalness: o.metal ?? 0, side: o.double ? THREE.DoubleSide : THREE.FrontSide });
      this.mats.set(k, m);
    }
    return m;
  }

  /** Team kit materials (re-coloured in place when kits change). */
  kit(side: "batting" | "bowling", part: "shirt" | "trousers" | "accent" | "head"): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
    return this.mat(`kit-${side}-${part}`, "#888888", { rough: 0.86 }) as THREE.MeshStandardMaterial;
  }

  /** Bumped whenever kit colours change (low-quality merged rigs re-bake their vertex colours). */
  kitVersion = 0;

  /* ---- realistic bodies (human3d.ts): loaded in the background, used on high / medium quality ---- */
  human: HumanLibrary | null = null;
  /** Bumped when the human models arrive: scenes rebuild their rigs (re-proportioned to the models). */
  humanV = 0;
  /** Called once the models are ready. */
  onHumans: (() => void) | null = null;
  private humanLoading = false;
  private kitCol: Record<string, { shirt: THREE.Color; trousers: THREE.Color }> = {
    umpire: { shirt: new THREE.Color("#f1ede2"), trousers: new THREE.Color("#1d2433") },
  };
  private humanMats = new Map<string, THREE.MeshStandardMaterial>();

  /** Starts loading the player models (once). Low-quality scenes never call this, so phones skip the download. */
  ensureHumans() {
    if (this.humanLoading) return;
    this.humanLoading = true;
    void loadHumanLibrary().then((lib) => {
      if (!lib || this.disposed) return;
      this.human = lib;
      this.humanV++;
      this.onHumans?.();
    });
  }

  /** Kit materials for the models' shirt / trousers (greyscale fabric texture × team colour); others shared. */
  humanMat(side: "batting" | "bowling" | "umpire", name: string, base: THREE.Material): THREE.Material {
    const part = name === "kit_shirt" ? "shirt" : name === "kit_trousers" ? "trousers" : null;
    if (!part) return base;
    const k = `${side}|${part}|${base.uuid}`;
    let m = this.humanMats.get(k);
    if (!m) {
      m = (base as THREE.MeshStandardMaterial).clone();
      m.roughness = 0.88; m.metalness = 0;
      if (m.map) m.map = greyTexture(m.map);
      const c = this.kitCol[side];
      if (c) m.color.copy(c[part]);
      m.userData.kit = { side, part };
      this.humanMats.set(k, m);
    }
    return m;
  }

  private disposed = false;

  /** Single vertex-coloured material shared by every merged low-quality rig. */
  lowMat(quality: SceneQuality = "low"): THREE.Material {
    const key = quality === "low" ? "low|rig" : "merged|rig";
    let m = this.mats.get(key);
    if (!m) {
      // Medium: the same one-draw merged figure, but lit like the full rigs (standard material, shadows).
      m = quality === "low" ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
      this.mats.set(key, m);
    }
    return m;
  }

  setKit(side: "batting" | "bowling", k: Kit) {
    this.kitVersion++;
    const shirt = new THREE.Color(k.primary);
    const sec = new THREE.Color(k.secondary);
    // Trousers: the secondary colour if it reads as a kit colour, otherwise a darker primary.
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const trousers = Math.abs(lum(sec) - lum(shirt)) > 0.12 ? sec : shirt.clone().multiplyScalar(0.55);
    (this.kit(side, "shirt") as THREE.MeshStandardMaterial).color.copy(shirt);
    (this.kit(side, "trousers") as THREE.MeshStandardMaterial).color.copy(trousers);
    (this.kit(side, "accent") as THREE.MeshStandardMaterial).color.set(k.accent);
    (this.kit(side, "head") as THREE.MeshStandardMaterial).color.copy(shirt.clone().multiplyScalar(0.8));
    this.kitCol[side] = { shirt: shirt.clone(), trousers: trousers.clone() };
    for (const m of this.humanMats.values()) {
      const u = m.userData.kit as { side: string; part: "shirt" | "trousers" };
      if (u.side === side) m.color.copy(this.kitCol[side][u.part]);
    }
  }

  skin(id: string) { return this.mat("skin", SKIN[hash32(id) % SKIN.length], { rough: 0.55 }); }
  hair(id: string) { return this.mat("hair", HAIR[hash32(`${id}#hair`) % HAIR.length], { rough: 0.92 }); }

  dispose() {
    this.disposed = true;
    this.onHumans = null;
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    for (const m of this.humanMats.values()) m.dispose();
    this.mats.clear();
    this.humanMats.clear();
  }
}

/**
 * Greyscale copy of a fabric texture, normalised to a light mean, so the team colour (material.color) sets the
 * kit colour while the fabric's folds and seams stay. Cached per source texture (shared by every kit).
 */
const greyCache = new WeakMap<THREE.Texture, THREE.Texture>();
function greyTexture(src: THREE.Texture): THREE.Texture {
  const hit = greyCache.get(src);
  if (hit) return hit;
  const img = src.image as CanvasImageSource & { width: number; height: number };
  if (typeof document === "undefined" || !img?.width) return src;
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; n++; }
  const gain = n ? (0.86 * 255) / Math.max(1, sum / n) : 1;
  for (let i = 0; i < px.length; i += 4) {
    const l = Math.min(255, (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * gain);
    px[i] = px[i + 1] = px[i + 2] = l;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = src.flipY; t.colorSpace = src.colorSpace; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.anisotropy = src.anisotropy;
  greyCache.set(src, t);
  return t;
}

interface Arm { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group; sign: number }

const _m = new THREE.Matrix4();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _white = new THREE.Color(1, 1, 1);

export class Rig {
  root = new THREE.Group();
  body = new THREE.Group();
  spine = new THREE.Group();
  head = new THREE.Group();
  bat: THREE.Group | null = null;
  arms: [Arm, Arm];
  legs: { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group; sign: number }[] = [];
  blob: THREE.Mesh;
  skinMeshes: THREE.Mesh[] = [];
  hairMeshes: THREE.Mesh[] = [];
  private build = 1;
  detail: THREE.Object3D[] = [];
  private playerId = "";
  /** Skeleton proportions (the default figure, or the current human model's). */
  private d: RigDims = DEFAULT_DIMS;
  private neck = new THREE.Group();
  /** Head-centre anchor for the head mesh and headwear (offset from the head joint for the human models). */
  private headTop = new THREE.Group();
  /** Procedural body parts (hidden when a human model is shown) – props (bat, headwear, pads, gloves) stay. */
  private bodyParts: THREE.Mesh[] = [];
  private pads: THREE.Mesh[] = [];
  private gloves: THREE.Mesh[] = [];
  /** Which humans version this rig was built for (scenes rebuild rigs when it changes). */
  readonly humanV: number;
  private humans = new Map<number, HumanBody>();
  private humanOn: HumanBody | null = null;
  private humanMode = false;
  private side: "batting" | "bowling" | "umpire";

  constructor(private assets: RigAssets, public kind: ActorKind, side: "batting" | "bowling" | "umpire", blobMat: THREE.Material) {
    const a = assets, G = a.geo;
    this.side = side;
    this.humanV = assets.humanV;
    const umpire = side === "umpire";
    const shirt = umpire ? a.mat("ump-coat", "#f1ede2") : a.kit(side as "batting", "shirt");
    const trousers = umpire ? a.mat("ump-trousers", "#1d2433") : a.kit(side as "batting", "trousers");
    const accent = umpire ? a.mat("ump-band", "#1d2433") : a.kit(side as "batting", "accent");
    const headKit = umpire ? a.mat("ump-hat", "#ece6d6") : a.kit(side as "batting", "head");
    const skin = a.skin("x");
    const white = a.mat("pads", "#f3f1ea", { rough: 0.8, double: true });
    const shoe = a.mat("shoe", "#f5f5f5");
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, skinPart = false, prop = false) => {
      const me = new THREE.Mesh(g, m);
      me.castShadow = true;
      parent.add(me);
      if (skinPart) this.skinMeshes.push(me);
      if (!prop) this.bodyParts.push(me);
      return me;
    };
    this.root.add(this.body);
    mesh(G.pelvis, trousers, this.body);
    this.body.add(this.spine);
    mesh(G.torso, shirt, this.spine);
    if (umpire) mesh(G.coat, shirt, this.spine);
    const neck = this.neck; this.spine.add(neck);
    mesh(G.neck, skin, neck, true);
    neck.add(this.head);
    this.head.add(this.headTop);
    const top = this.headTop;
    mesh(G.head, skin, top, true);
    this.detail.push(mesh(G.face, a.mat("face", "#2a1c14", { rough: 0.5 }), top));
    const hair = mesh(G.hair, a.hair("x"), top);
    this.hairMeshes.push(hair);
    if (!umpire) this.detail.push(mesh(G.collar, accent, this.spine));
    const batter = kind === "batter", keeper = kind === "keeper";
    if (batter || keeper) {
      mesh(G.helmet, headKit, top, false, true);
      mesh(G.grill, a.mat("grill", "#b9c0c8", { metal: 0.6, rough: 0.4 }), top, false, true);
      mesh(G.peak, headKit, top, false, true);
    } else if (umpire) {
      mesh(G.hatBrim, headKit, top, false, true);
      mesh(G.hatCrown, headKit, top, false, true);
      const band = mesh(G.hatCrown, accent, top, false, true); band.scale.set(1.02, 1.02, 0.25); band.position.z = 0.06;
    } else {
      mesh(G.cap, headKit, top, false, true);
      mesh(G.peak, headKit, top, false, true);
    }
    const mkArm = (sign: number): Arm => {
      const shoulder = new THREE.Group(); this.spine.add(shoulder);
      mesh(G.upper, shirt, shoulder);
      if (!umpire) this.detail.push(mesh(G.cuff, accent, shoulder));
      const elbow = new THREE.Group(); shoulder.add(elbow);
      const sleeved = batter || keeper || umpire;
      mesh(G.fore, sleeved ? shirt : skin, elbow, !sleeved);
      const hand = new THREE.Group(); elbow.add(hand);
      if (batter) this.gloves.push(mesh(G.glove, white, hand, false, true));
      else if (keeper) this.gloves.push(mesh(G.kglove, a.mat("kglove", "#e9e4d6"), hand, false, true));
      else mesh(G.hand, skin, hand, true); // hands and shoes stay on every quality tier (the merged low mesh is one draw anyway)
      return { shoulder, elbow, hand, sign };
    };
    this.arms = [mkArm(-1), mkArm(1)];
    for (const sign of [-1, 1]) {
      const hip = new THREE.Group(); this.body.add(hip);
      mesh(G.thigh, trousers, hip);
      const knee = new THREE.Group(); hip.add(knee);
      mesh(G.shin, trousers, knee);
      if (batter || keeper) this.pads.push(mesh(G.pad, white, knee, false, true));
      const ankle = new THREE.Group(); knee.add(ankle);
      mesh(G.foot, umpire ? a.mat("ump-shoe", "#151515") : shoe, ankle);
      this.legs.push({ hip, knee, ankle, sign });
    }
    if (batter) {
      this.bat = new THREE.Group();
      mesh(G.handle, a.mat("grip", "#1e2a44"), this.bat, false, true);
      mesh(G.blade, a.mat("willow", "#e3c48f", { rough: 0.55 }), this.bat, false, true);
      this.body.add(this.bat);
    }
    this.blob = new THREE.Mesh(G.blob, blobMat);
    this.blob.scale.set(0.95, 0.95, 1);
    this.blob.position.z = 0.012;
    this.blob.renderOrder = 1;
    this.applyDims(assets.human ? assets.human.templates[0].dims : DEFAULT_DIMS);
  }

  /** Positions every joint for a skeleton's proportions (props scale with the shin / hand / head). */
  private applyDims(d: RigDims) {
    this.d = d;
    this.spine.position.set(...d.spine);
    this.neck.position.set(...d.neck);
    this.head.position.set(...d.head);
    this.headTop.position.set(...d.headCenter);
    this.headTop.scale.setScalar(d.headScale);
    for (const arm of this.arms) {
      arm.shoulder.position.set(d.shoulder[0] * arm.sign, d.shoulder[1], d.shoulder[2]);
      arm.elbow.position.set(0, 0, -d.upper);
      arm.hand.position.set(0, 0, -d.fore);
    }
    for (const l of this.legs) {
      l.hip.position.set(d.hip[0] * l.sign, d.hip[1], d.hip[2]);
      l.knee.position.set(0, 0, -d.thigh);
      l.ankle.position.set(0, 0, -d.shin);
    }
    for (const p of this.pads) p.scale.set(1, 1, d.shin / SHIN);
    // Gloves cover the model's (shrunk) hand: lengthen slightly for longer hands, never inflate.
    const gs = THREE.MathUtils.clamp(d.handLen / 0.15, 1, 1.2);
    for (const g of this.gloves) g.scale.set(1, 1, gs);
    if (this.numberMesh) this.numberMesh.position.set(...d.back);
  }

  /** The human model for the current player (created on first use, one per variant). */
  private showHuman(id: string) {
    const lib = this.assets.human;
    if (!lib) return;
    const vi = hash32(`${id}#body`) % lib.templates.length;
    let h = this.humans.get(vi);
    if (!h) {
      const side = this.side;
      h = new HumanBody(lib.templates[vi], (name, base) => this.assets.humanMat(side, name, base));
      h.setGloved(this.kind === "batter" || this.kind === "keeper");
      this.humans.set(vi, h);
      this.root.add(h.group);
    }
    if (this.humanOn && this.humanOn !== h) this.humanOn.visible = false;
    this.humanOn = h;
    h.visible = this.humanMode;
    h.setShadows(this.mergedTier === "high"); // medium: blob contact shadow only (keeps mid-range devices fast)
    if (h.template.dims !== this.d) this.applyDims(h.template.dims);
  }

  setPlayer(id: string) {
    if (id === this.playerId) return;
    this.playerId = id;
    const m = this.assets.skin(id || "ump");
    for (const me of this.skinMeshes) me.material = m;
    const h = this.assets.hair(id || "ump");
    for (const me of this.hairMeshes) me.material = h;
    this.build = this.humanMode ? 1 : BUILD[hash32(`${id}#build`) % BUILD.length];
    if (this.humanMode) this.showHuman(id);
    if (this.low) this.bakeLow();
  }

  /* ---- low quality: the whole figure as ONE rigidly skinned mesh (one draw call per player) ---- */
  private low: THREE.SkinnedMesh | null = null;
  private lowParts: { mesh: THREE.Mesh; start: number; count: number; shade: Float32Array }[] = [];
  private lowKitV = -1;

  /**
   * Merges every visible body part into one geometry, each vertex bound (weight 1) to the joint group the
   * part hangs from. The joint hierarchy, poses and IK are untouched – the skeleton simply reads the
   * groups' world matrices – so the animation API stays identical.
   */
  private buildLow() {
    this.dropLow();
    const meshes: THREE.Mesh[] = [];
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && m.visible && m.parent && m.name !== NUMBER_NAME) meshes.push(m); });
    const bones: THREE.Object3D[] = [];
    const geos: THREE.BufferGeometry[] = [];
    let start = 0;
    this.lowParts = [];
    for (const m of meshes) {
      let bi = bones.indexOf(m.parent!);
      if (bi < 0) { bi = bones.length; bones.push(m.parent!); }
      m.updateMatrix();
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
      const n = g.getAttribute("position").count;
      const col = g.getAttribute("color");
      const shade = new Float32Array(n);
      for (let i = 0; i < n; i++) shade[i] = col ? col.getX(i) : 1;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
      if (!col) g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      geos.push(g);
      this.lowParts.push({ mesh: m, start, count: n, shade });
      start += n;
      m.visible = false;
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) { for (const p of this.lowParts) p.mesh.visible = true; this.lowParts = []; return; }
    const sk = new THREE.SkinnedMesh(merged, this.assets.lowMat(this.mergedTier));
    // Bones are the rig's own joint groups (any Object3D works for the skeleton: it only reads matrixWorld).
    const skeleton = new THREE.Skeleton(bones as THREE.Bone[], bones.map(() => new THREE.Matrix4()));
    sk.bind(skeleton, new THREE.Matrix4());
    sk.frustumCulled = false;
    sk.castShadow = this.mergedTier !== "low";
    this.root.add(sk);
    this.low = sk;
    this.bakeLow();
  }

  /** Re-bakes per-vertex colours = part material colour × painted shade (kits, skin tone). */
  private bakeLow() {
    const sk = this.low;
    if (!sk) return;
    const col = sk.geometry.getAttribute("color") as THREE.BufferAttribute;
    const arr = col.array as Float32Array;
    for (const p of this.lowParts) {
      const c = (p.mesh.material as THREE.MeshLambertMaterial).color ?? _white;
      for (let i = 0; i < p.count; i++) { const k = (p.start + i) * 3, v = p.shade[i]; arr[k] = c.r * v; arr[k + 1] = c.g * v; arr[k + 2] = c.b * v; }
    }
    col.needsUpdate = true;
    this.lowKitV = this.assets.kitVersion;
  }

  private dropLow() {
    if (!this.low) return;
    this.root.remove(this.low);
    this.low.geometry.dispose();
    this.low.skeleton.dispose();
    this.low = null;
    for (const p of this.lowParts) p.mesh.visible = true;
    this.lowParts = [];
  }

  /** Frees per-rig GPU resources (the shared geometries / materials belong to RigAssets). */
  dispose() {
    this.dropLow();
    this.setNumber(null);
    for (const h of this.humans.values()) h.dispose();
    this.humans.clear();
    this.humanOn = null;
  }

  private mergedTier: SceneQuality = "low";

  /**
   * high: one mesh per body part (full detail); medium: the whole figure merged into one skinned mesh (lit,
   * shadow-casting – ~1 draw per player instead of ~20); low: merged, Lambert, no face / collar / cuff detail, no shadows.
   */
  setDetail(quality: SceneQuality) {
    this.dropLow();
    this.mergedTier = quality;
    // Realistic bodies on high / medium once the models are loaded; the procedural figure otherwise.
    this.humanMode = quality !== "low" && !!this.assets.human;
    for (const m of this.bodyParts) m.visible = !this.humanMode;
    if (this.humanMode) {
      this.build = 1;
      this.showHuman(this.playerId);
      for (const m of [...this.pads, ...this.gloves]) m.castShadow = quality === "high";
      return;
    }
    if (this.humanOn) this.humanOn.visible = false;
    for (const d of this.detail) d.visible = quality !== "low";
    // Shadow maps on high / medium; tiny parts (hands, feet, neck, grille, peaks) skip the shadow pass.
    const small = new Set<THREE.BufferGeometry>([this.assets.geo.face, this.assets.geo.cuff, this.assets.geo.collar, this.assets.geo.hand, this.assets.geo.foot, this.assets.geo.neck, this.assets.geo.grill, this.assets.geo.peak, this.assets.geo.handle, this.assets.geo.glove, this.assets.geo.kglove]);
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name !== NUMBER_NAME) m.castShadow = quality !== "low" && !small.has(m.geometry); });
    if (quality !== "high") this.buildLow();
  }

  /* ---- shirt number on the back (presentations) ---- */
  private numberMesh: THREE.Mesh | null = null;
  /** Shows `n` (0–99) on the shirt back using a 10×10 number atlas material; null removes it. */
  setNumber(n: number | null, atlasMat?: THREE.Material) {
    if (this.numberMesh) { this.spine.remove(this.numberMesh); this.numberMesh.geometry.dispose(); this.numberMesh = null; }
    if (n === null || !atlasMat) return;
    const g = new THREE.PlaneGeometry(0.2, 0.2);
    const u0 = (n % 10) / 10, v1 = 1 - Math.floor(n / 10) / 10, v0 = v1 - 0.1;
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.1, v0 + uv.getY(i) * 0.1);
    g.rotateX(Math.PI / 2); // faces −Y (the shirt back), u to the viewer's right
    const m = new THREE.Mesh(g, atlasMat);
    m.name = NUMBER_NAME;
    m.position.set(...this.d.back);
    this.spine.add(m);
    this.numberMesh = m;
  }

  /** Hand world position (right hand by default; both = midpoint). */
  handWorld(out: THREE.Vector3, both = false): THREE.Vector3 {
    this.arms[1].hand.getWorldPosition(out);
    if (both) { this.arms[0].hand.getWorldPosition(_v5); out.add(_v5).multiplyScalar(0.5); }
    return out;
  }

  apply(p: Pose, x: number, y: number, yaw: number, mirror: boolean) {
    if (this.low && this.lowKitV !== this.assets.kitVersion) this.bakeLow();
    const r = this.root;
    r.position.set(x, y, 0);
    r.rotation.set(0, 0, -yaw);
    r.scale.set(mirror ? -1 : 1, 1, 1);
    const b = this.body;
    b.position.set(p[P.rt], p[P.fwd], 1);
    b.rotation.set(-p[P.bodyP], p[P.bodyR], 0);
    b.scale.setScalar(this.build);
    this.spine.rotation.set(-p[P.lean], p[P.side], p[P.twist]);
    this.head.rotation.set(-p[P.headP], 0, p[P.headY]);
    const [L, R] = this.arms;
    L.shoulder.rotation.set(p[P.shFL], p[P.shAL], 0); L.elbow.rotation.set(p[P.elbL], 0, 0);
    R.shoulder.rotation.set(p[P.shFR], -p[P.shAR], 0); R.elbow.rotation.set(p[P.elbR], 0, 0);
    const [hl, hr] = this.legs;
    hl.hip.rotation.set(p[P.hipFL], p[P.hipAL], 0); hl.knee.rotation.set(-p[P.kneeL], 0, 0); hl.ankle.rotation.set(p[P.kneeL] - p[P.hipFL] * 0.6, 0, 0);
    hr.hip.rotation.set(p[P.hipFR], -p[P.hipAR], 0); hr.knee.rotation.set(-p[P.kneeR], 0, 0); hr.ankle.rotation.set(p[P.kneeR] - p[P.hipFR] * 0.6, 0, 0);
    const ik = p[P.ik];
    if (this.bat) {
      this.bat.visible = true;
      const yawB = p[P.batYaw], pitch = p[P.batPitch];
      // Bat long axis (handle → toe) in the body frame, face normal towards −X rotated by the bat yaw.
      const dir = _v1.set(Math.cos(pitch) * Math.sin(yawB), Math.cos(pitch) * Math.cos(yawB), Math.sin(pitch));
      const face = _v2.set(-Math.cos(yawB + p[P.batFace]), Math.sin(yawB + p[P.batFace]), 0);
      face.addScaledVector(dir, -face.dot(dir));
      if (face.lengthSq() < 1e-6) face.set(0, 0, 1).addScaledVector(dir, -dir.z);
      face.normalize();
      const xAxis = _v3.crossVectors(face, dir).normalize();
      _m.makeBasis(xAxis, face, dir);
      this.bat.quaternion.setFromRotationMatrix(_m);
      this.bat.position.set(p[P.hx], p[P.hy], p[P.hz]);
      if (ik < 0.5) {
        // Bat in the right hand when the arms are free (e.g. no IK clip): hang it from the hand.
        this.bat.visible = true;
      }
    }
    // Ground the figure: lowest foot on the turf.
    r.updateMatrixWorld(true);
    let minZ = Infinity;
    for (const l of this.legs) { l.ankle.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - this.d.ankleH); l.knee.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - 0.08); }
    if (Math.abs(p[P.bodyP]) > 0.5 || Math.abs(p[P.bodyR]) > 0.5) { this.spine.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - 0.14); this.head.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - 0.12); }
    b.position.z += -minZ + Math.max(0, p[P.hop]);
    r.updateMatrixWorld(true);
    if (ik > 0.5) {
      if (this.bat && ik < 1.5) {
        this.solveArm(this.arms[0], this.bat.localToWorld(_v1.set(0, 0, -0.02)), mirror);
        this.solveArm(this.arms[1], this.bat.localToWorld(_v1.set(0, 0, 0.1)), mirror);
      } else {
        for (const arm of this.arms) {
          b.localToWorld(_v1.set(p[P.hx] + 0.08 * arm.sign, p[P.hy], p[P.hz]));
          this.solveArm(arm, _v1, mirror);
        }
      }
    } else if (this.bat && this.kind === "batter") {
      // Free arms (e.g. glove punch): carry the bat in the right hand.
      this.arms[1].hand.getWorldPosition(_v4);
      b.worldToLocal(_v4);
      this.bat.position.copy(_v4);
      this.bat.quaternion.setFromAxisAngle(_v1.set(1, 0, 0), Math.PI * 0.95);
    }
    // Realistic body: copy the solved joints onto the model's bones.
    if (this.humanMode && this.humanOn) {
      r.updateMatrixWorld(true);
      this.humanOn.retarget(this, r);
    }
    // Blob shadow under the pelvis.
    this.body.getWorldPosition(_v4);
    this.blob.position.set(_v4.x, _v4.y, 0.015);
    const lift = Math.max(0, _v4.z - 1);
    const s = 0.95 + lift * 0.5;
    this.blob.scale.set(s, s, 1);
  }

  /** Two-bone IK: shoulder → elbow → hand reaching the world target. */
  private solveArm(arm: Arm, targetWorld: THREE.Vector3, mirror: boolean) {
    const parent = this.spine;
    const T = parent.worldToLocal(_v4.copy(targetWorld));
    const S = arm.shoulder.position;
    const d = _v2.subVectors(T, S);
    const a = this.d.upper, bb = this.d.fore + this.d.hand;
    let L = d.length();
    L = Math.min(Math.max(L, 0.08), a + bb - 0.002);
    d.normalize();
    const cosA = (a * a + L * L - bb * bb) / (2 * a * L);
    const alpha = Math.acos(Math.min(1, Math.max(-1, cosA)));
    const cosB = (a * a + bb * bb - L * L) / (2 * a * bb);
    const beta = Math.acos(Math.min(1, Math.max(-1, cosB)));
    // Pole: elbows point down and out (mirror flips the local x already through the parent scale).
    const pole = _v3.set(0.55 * arm.sign * (mirror ? 1 : 1), -0.35, -1).normalize();
    pole.addScaledVector(d, -pole.dot(d));
    if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0);
    pole.normalize();
    // Upper arm direction u = rotate d towards the pole by alpha.
    const u = _v5.copy(d).multiplyScalar(Math.cos(alpha)).addScaledVector(pole, Math.sin(alpha)).normalize();
    // Local frame: Z = −u, Y = component of d perpendicular to u (elbow bends towards +Y), X = Y × Z.
    const yv = _v1.copy(d).addScaledVector(u, -d.dot(u));
    if (yv.lengthSq() < 1e-8) yv.copy(pole).multiplyScalar(-1);
    yv.normalize();
    const z = _v4.copy(u).multiplyScalar(-1);
    const x = _v2.crossVectors(yv, z).normalize();
    _m.makeBasis(x, yv, z);
    _q.setFromRotationMatrix(_m);
    arm.shoulder.quaternion.copy(_q);
    arm.elbow.rotation.set(Math.PI - beta, 0, 0);
    arm.shoulder.updateMatrixWorld(true);
  }
}
