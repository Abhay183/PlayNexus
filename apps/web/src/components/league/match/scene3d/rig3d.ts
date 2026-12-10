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

const NUMBER_NAME = "pn-number";
const UPPER = 0.29, FORE = 0.27, HAND = 0.05, THIGH = 0.44, SHIN = 0.44;
const SKIN = ["#f1c27d", "#e0ac69", "#c68642", "#a1665e", "#8d5524", "#5c3a21"];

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
    G.hand = (() => { const g = new THREE.SphereGeometry(0.045, seg, seg - 2); g.scale(0.85, 0.6, 1.3); g.translate(0, 0, -0.025); return paint(g); })();
    // Batting glove: padded mitt with a darker cuff.
    G.glove = (() => { const g = new THREE.CapsuleGeometry(0.05, 0.06, 3, seg); g.rotateX(Math.PI / 2); g.scale(1.2, 0.95, 1); g.translate(0, 0, -0.02); return paint(g, (_x, _y, z) => (z > 0.035 ? 0.55 : 1)); })();
    G.kglove = (() => { const g = new THREE.SphereGeometry(0.095, seg, seg - 2); g.scale(1.1, 1.2, 0.7); return paint(g, (_x, _y, z) => (z > 0.04 ? 0.7 : 1)); })();
    // Shoe: rounded toe box with a darker sole.
    G.foot = (() => { const g = new THREE.CapsuleGeometry(0.046, 0.17, 3, seg); g.scale(1.05, 1, 0.72); g.translate(0, 0.07, -0.03); return paint(g, (_x, _y, z) => (z < -0.05 ? 0.5 : 1)); })();
    // Head with nose and ears (skin material).
    G.head = (() => {
      const h = new THREE.SphereGeometry(0.105, seg + 2, seg); h.scale(0.92, 1, 1.08);
      const nose = new THREE.SphereGeometry(0.022, 6, 4); nose.scale(0.8, 1, 1.3); nose.translate(0, 0.1, -0.012);
      const ears = [-1, 1].map((sx) => { const e = new THREE.SphereGeometry(0.024, 6, 4); e.scale(0.5, 0.8, 1.2); e.translate(sx * 0.095, -0.005, 0); return e; });
      return paint(merge([h, nose, ...ears]), (_x, y, z) => (y > 0.07 && z < -0.03 ? 0.9 : 1));
    })();
    G.neck = paint(limb(0.046, 0.05, 0.06, 0, 0.5, seg));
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
      const shell = new THREE.CylinderGeometry(0.086, 0.074, 0.5, seg, 3, true, Math.PI / 2, Math.PI); shell.rotateX(Math.PI / 2); shell.translate(0, 0.012, -0.22);
      const knee = new THREE.SphereGeometry(0.072, seg, seg - 2); knee.scale(1.15, 0.8, 0.75); knee.translate(0, 0.06, 0.03);
      const bols = [-0.046, 0, 0.046].map((x) => { const c = new THREE.CylinderGeometry(0.019, 0.017, 0.44, 6); c.rotateX(Math.PI / 2); c.translate(x, 0.012 + Math.sqrt(Math.max(0, 0.08 ** 2 - x * x)) + 0.004, -0.23); return c; });
      const straps = [-0.12, -0.33].map((z) => { const b = new THREE.BoxGeometry(0.17, 0.11, 0.028); b.translate(0, -0.035, z); return b; });
      const white = [shell, knee, ...bols].map((x) => paint(x.index ? x.toNonIndexed() : x, (px) => (Math.abs(px) > 0.07 ? 0.86 : 1)));
      const dark = straps.map((x) => paint(x.toNonIndexed(), () => 0.22));
      return merge([...white, ...dark]);
    })();
    G.coat = (() => { const g = new THREE.CylinderGeometry(0.2, 0.25, 0.62, seg + 4, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.2); g.scale(1.15, 0.85, 1); return paint(g, (_x, _y, z) => (z < -0.06 ? 0.9 : 1)); })();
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
    return this.mat(`kit-${side}-${part}`, "#888888") as THREE.MeshStandardMaterial;
  }

  /** Bumped whenever kit colours change (low-quality merged rigs re-bake their vertex colours). */
  kitVersion = 0;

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
  }

  skin(id: string) { return this.mat("skin", SKIN[hash32(id) % SKIN.length], { rough: 0.6 }); }

  dispose() {
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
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
  detail: THREE.Object3D[] = [];
  private playerId = "";

  constructor(private assets: RigAssets, public kind: ActorKind, side: "batting" | "bowling" | "umpire", blobMat: THREE.Material) {
    const a = assets, G = a.geo;
    const umpire = side === "umpire";
    const shirt = umpire ? a.mat("ump-coat", "#f1ede2") : a.kit(side as "batting", "shirt");
    const trousers = umpire ? a.mat("ump-trousers", "#1d2433") : a.kit(side as "batting", "trousers");
    const accent = umpire ? a.mat("ump-band", "#1d2433") : a.kit(side as "batting", "accent");
    const headKit = umpire ? a.mat("ump-hat", "#ece6d6") : a.kit(side as "batting", "head");
    const skin = a.skin("x");
    const white = a.mat("pads", "#f3f1ea", { rough: 0.8, double: true });
    const shoe = a.mat("shoe", "#f5f5f5");
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, skinPart = false) => {
      const me = new THREE.Mesh(g, m);
      me.castShadow = true;
      parent.add(me);
      if (skinPart) this.skinMeshes.push(me);
      return me;
    };
    this.root.add(this.body);
    mesh(G.pelvis, trousers, this.body);
    this.spine.position.set(0, 0, 0.06);
    this.body.add(this.spine);
    mesh(G.torso, shirt, this.spine);
    if (umpire) mesh(G.coat, shirt, this.spine);
    const neck = new THREE.Group(); neck.position.set(0, 0.01, 0.5); this.spine.add(neck);
    this.detail.push(mesh(G.neck, skin, neck, true));
    this.head.position.set(0, 0, 0.13); neck.add(this.head);
    mesh(G.head, skin, this.head, true);
    const batter = kind === "batter", keeper = kind === "keeper";
    if (batter || keeper) {
      mesh(G.helmet, headKit, this.head);
      mesh(G.grill, a.mat("grill", "#b9c0c8", { metal: 0.6, rough: 0.4 }), this.head);
      mesh(G.peak, headKit, this.head);
    } else if (umpire) {
      mesh(G.hatBrim, headKit, this.head);
      mesh(G.hatCrown, headKit, this.head);
      const band = mesh(G.hatCrown, accent, this.head); band.scale.set(1.02, 1.02, 0.25); band.position.z = 0.06;
    } else {
      mesh(G.cap, headKit, this.head);
      mesh(G.peak, headKit, this.head);
    }
    const mkArm = (sign: number): Arm => {
      const shoulder = new THREE.Group(); shoulder.position.set(0.2 * sign, 0, 0.45); this.spine.add(shoulder);
      mesh(G.upper, shirt, shoulder);
      const elbow = new THREE.Group(); elbow.position.set(0, 0, -UPPER); shoulder.add(elbow);
      mesh(G.fore, batter || keeper ? shirt : skin, elbow, !(batter || keeper));
      const hand = new THREE.Group(); hand.position.set(0, 0, -FORE); elbow.add(hand);
      if (batter) mesh(G.glove, white, hand);
      else if (keeper) mesh(G.kglove, a.mat("kglove", "#e9e4d6"), hand);
      else this.detail.push(mesh(G.hand, skin, hand, true));
      return { shoulder, elbow, hand, sign };
    };
    this.arms = [mkArm(-1), mkArm(1)];
    for (const sign of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(0.1 * sign, 0, -0.03); this.body.add(hip);
      mesh(G.thigh, trousers, hip);
      const knee = new THREE.Group(); knee.position.set(0, 0, -THIGH); hip.add(knee);
      mesh(G.shin, trousers, knee);
      if (batter || keeper) mesh(G.pad, white, knee);
      const ankle = new THREE.Group(); ankle.position.set(0, 0, -SHIN); knee.add(ankle);
      this.detail.push(mesh(G.foot, umpire ? a.mat("ump-shoe", "#151515") : shoe, ankle));
      this.legs.push({ hip, knee, ankle, sign });
    }
    if (batter) {
      this.bat = new THREE.Group();
      mesh(G.handle, a.mat("grip", "#1e2a44"), this.bat);
      mesh(G.blade, a.mat("willow", "#e3c48f", { rough: 0.55 }), this.bat);
      this.body.add(this.bat);
    }
    this.blob = new THREE.Mesh(G.blob, blobMat);
    this.blob.scale.set(0.95, 0.95, 1);
    this.blob.position.z = 0.012;
    this.blob.renderOrder = 1;
  }

  setPlayer(id: string) {
    if (id === this.playerId) return;
    this.playerId = id;
    const m = this.assets.skin(id || "ump");
    for (const me of this.skinMeshes) me.material = m;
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
  dispose() { this.dropLow(); this.setNumber(null); }

  private mergedTier: SceneQuality = "low";

  /**
   * high: one mesh per body part (full detail); medium: the whole figure merged into one skinned mesh (lit,
   * shadow-casting – ~1 draw per player instead of ~20); low: merged, Lambert, no small parts, no shadows.
   */
  setDetail(quality: SceneQuality) {
    this.dropLow();
    for (const d of this.detail) d.visible = quality !== "low";
    // Shadow maps on high / medium; tiny parts (hands, feet, neck, grille, peaks) skip the shadow pass.
    const small = new Set<THREE.BufferGeometry>([this.assets.geo.hand, this.assets.geo.foot, this.assets.geo.neck, this.assets.geo.grill, this.assets.geo.peak, this.assets.geo.handle, this.assets.geo.glove, this.assets.geo.kglove]);
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name !== NUMBER_NAME) m.castShadow = quality !== "low" && !small.has(m.geometry); });
    this.mergedTier = quality;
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
    m.position.set(0, -0.178, 0.27);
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
    for (const l of this.legs) { l.ankle.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - 0.06); l.knee.getWorldPosition(_v4); minZ = Math.min(minZ, _v4.z - 0.08); }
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
    const a = UPPER, bb = FORE + HAND;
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
