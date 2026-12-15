/**
 * Realistic player bodies: rigged human models (MakeHuman / MPFB, CC0 – see public/models/players/README.md)
 * driven by the procedural Rig.
 *
 * The procedural Rig stays the single source of motion: clips, gaits, arm IK on the bat, grounding and
 * props (bat, helmet, pads, gloves) are all solved on its jointed skeleton exactly as before. A HumanBody is
 * a skinned mesh whose bones copy the Rig's joint orientations every frame (bone-frame retargeting:
 * each bone's direction and forward axis are matched to the driving joint's), and the Rig is re-proportioned
 * to the model's skeleton (RigDims) so hands land on the bat handle and feet on the turf.
 *
 * World is z-up with characters facing +Y; glTF models are y-up facing +Z.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

/** One model per variant; players are assigned a variant by a hash of their id. */
export const HUMAN_MODEL_URLS = [
  "/models/players/player-1.glb",
  "/models/players/player-2.glb",
  "/models/players/player-3.glb",
  "/models/players/player-4.glb",
];

type V3 = [number, number, number];

/** Skeleton proportions the procedural Rig is built with (metres, character frame: +X right, +Y forward, +Z up). */
export interface RigDims {
  upper: number; fore: number; hand: number; handLen: number; thigh: number; shin: number;
  /** Right shoulder joint relative to the spine pivot (mirrored for the left). */
  shoulder: V3;
  /** Right hip joint relative to the pelvis (body origin). */
  hip: V3;
  spine: V3; neck: V3; head: V3;
  /** Ankle joint height above the sole. */
  ankleH: number;
  /** Centre of the head (helmet / cap / hat anchor) relative to the head joint, and its size vs the default head. */
  headCenter: V3; headScale: number;
  /** Shirt-number anchor on the back, relative to the spine pivot. */
  back: V3;
}

export const DEFAULT_DIMS: RigDims = {
  upper: 0.29, fore: 0.27, hand: 0.05, handLen: 0.1, thigh: 0.44, shin: 0.44,
  shoulder: [0.2, 0, 0.45], hip: [0.1, 0, -0.03], spine: [0, 0, 0.06], neck: [0, 0.01, 0.5], head: [0, 0, 0.13],
  ankleH: 0.06, headCenter: [0, 0, 0], headScale: 1, back: [0, -0.178, 0.27],
};

/** The driving joints of a Rig (see rig3d.ts). */
export interface DriverJoints {
  body: THREE.Object3D; spine: THREE.Object3D; head: THREE.Object3D;
  arms: { shoulder: THREE.Object3D; elbow: THREE.Object3D; hand: THREE.Object3D }[];
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
}

type DriverKey = "body" | "spine" | "head" | "shL" | "elL" | "haL" | "shR" | "elR" | "haR" | "hipL" | "knL" | "anL" | "hipR" | "knR" | "anR";

const UP = new THREE.Vector3(0, 0, 1), FWD = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, 0, -1);

/** Mapped bones (parents before children): driving joint, child bone that gives the bone direction, reference axis. */
const MAP: { bone: string; drv: DriverKey; child: string | null; ref: "fwd" | "up" }[] = [
  { bone: "pelvis", drv: "body", child: "spine_01", ref: "fwd" },
  { bone: "spine_03", drv: "spine", child: "neck_01", ref: "fwd" },
  { bone: "head", drv: "head", child: null, ref: "fwd" },
  { bone: "upperarm_l", drv: "shL", child: "lowerarm_l", ref: "fwd" },
  { bone: "lowerarm_l", drv: "elL", child: "hand_l", ref: "fwd" },
  { bone: "hand_l", drv: "haL", child: "middle_01_l", ref: "fwd" },
  { bone: "upperarm_r", drv: "shR", child: "lowerarm_r", ref: "fwd" },
  { bone: "lowerarm_r", drv: "elR", child: "hand_r", ref: "fwd" },
  { bone: "hand_r", drv: "haR", child: "middle_01_r", ref: "fwd" },
  { bone: "thigh_l", drv: "hipL", child: "calf_l", ref: "fwd" },
  { bone: "calf_l", drv: "knL", child: "foot_l", ref: "fwd" },
  { bone: "foot_l", drv: "anL", child: "ball_l", ref: "up" },
  { bone: "thigh_r", drv: "hipR", child: "calf_r", ref: "fwd" },
  { bone: "calf_r", drv: "knR", child: "foot_r", ref: "fwd" },
  { bone: "foot_r", drv: "anR", child: "ball_r", ref: "up" },
];

/** Every bone whose world matrix the solve needs, in hierarchy order. */
const ORDER = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head", "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r", "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"];

/** Driving joint local axes: limbs hang along −Z with +Y forward; torso / head point up; the foot points forward. */
function driverAxes(k: DriverKey): [THREE.Vector3, THREE.Vector3] {
  if (k === "body" || k === "spine" || k === "head") return [UP, FWD];
  if (k === "anL" || k === "anR") return [FWD, UP];
  return [DOWN, FWD];
}

/** glTF (y-up, facing +Z, left = +X) → character frame (z-up, facing +Y, right = +X). */
const GLTF_TO_CHAR = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)));

interface BoneBind { prim: THREE.Vector3; sec: THREE.Vector3 }

export interface HumanTemplate {
  scene: THREE.Object3D;
  dims: RigDims;
  bind: Map<string, BoneBind>;
  /** spine_03 / spine_01 rest rotations in the character frame (the spine bends as one piece, like the Rig's). */
  r3: THREE.Quaternion; r1: THREE.Quaternion;
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _mb = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qd = new THREE.Quaternion();

function bonesOf(root: THREE.Object3D): Map<string, THREE.Bone> {
  const out = new Map<string, THREE.Bone>();
  root.traverse((o) => { if ((o as THREE.Bone).isBone) out.set(o.name, o as THREE.Bone); });
  return out;
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Measures a loaded model: Rig proportions and per-bone rest frames. Null if the skeleton isn't the expected one. */
function makeTemplate(scene: THREE.Object3D): HumanTemplate | null {
  const holder = new THREE.Group();
  holder.quaternion.copy(GLTF_TO_CHAR);
  holder.add(scene);
  holder.updateMatrixWorld(true);
  const B = bonesOf(scene);
  for (const n of ORDER) if (!B.has(n)) return null;
  const pos = (n: string) => B.get(n)!.getWorldPosition(new THREE.Vector3());
  const P = pos("pelvis"), S1 = pos("spine_01"), N = pos("neck_01"), H = pos("head");
  const UA = pos("upperarm_r"), LA = pos("lowerarm_r"), HA = pos("hand_r");
  const MID = B.has("middle_01_r") ? pos("middle_01_r") : HA.clone().add(new THREE.Vector3(0, 0, -0.09));
  const TH = pos("thigh_r"), CA = pos("calf_r"), FO = pos("foot_r");

  // Head size / centre and the back of the chest from the skinned vertices (bind pose).
  const headIdx: number[] = [], chestIdx: number[] = [];
  const hb = new THREE.Box3(), cb = new THREE.Box3();
  scene.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !/body/i.test(sm.name + (sm.parent?.name ?? ""))) return;
    const bones = sm.skeleton.bones;
    headIdx.length = 0; chestIdx.length = 0;
    bones.forEach((b, i) => { if (b.name === "head") headIdx.push(i); if (b.name === "spine_03" || b.name === "spine_02") chestIdx.push(i); });
    const g = sm.geometry, pa = g.getAttribute("position"), si = g.getAttribute("skinIndex"), sw = g.getAttribute("skinWeight");
    if (!si || !sw) return;
    for (let i = 0; i < pa.count; i++) {
      let best = -1, bw = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
      if (bw < 0.6) continue;
      _p.fromBufferAttribute(pa, i).applyMatrix4(sm.matrixWorld);
      if (headIdx.includes(best)) hb.expandByPoint(_p);
      else if (chestIdx.includes(best)) cb.expandByPoint(_p);
    }
  });
  const headH = hb.isEmpty() ? 0.23 : hb.max.z - hb.min.z;
  const hc = hb.isEmpty() ? H.clone().add(new THREE.Vector3(0, 0.02, 0.1)) : hb.getCenter(new THREE.Vector3());
  const back = cb.isEmpty() ? new THREE.Vector3(0, S1.y - 0.13, S1.z + 0.27) : new THREE.Vector3(0, cb.min.y - 0.006, (cb.min.z + cb.max.z) / 2);

  const dims: RigDims = {
    upper: UA.distanceTo(LA), fore: LA.distanceTo(HA), handLen: HA.distanceTo(MID) + 0.08, hand: HA.distanceTo(MID) * 0.8,
    thigh: TH.distanceTo(CA), shin: CA.distanceTo(FO),
    shoulder: v3(UA.clone().sub(S1)), hip: v3(TH.clone().sub(P)), spine: v3(S1.clone().sub(P)),
    neck: v3(N.clone().sub(S1)), head: v3(H.clone().sub(N)),
    ankleH: Math.max(0.04, FO.z), headCenter: v3(hc.clone().sub(H)), headScale: THREE.MathUtils.clamp(headH / 0.227, 0.85, 1.2),
    back: v3(back.sub(S1)),
  };

  const bind = new Map<string, BoneBind>();
  for (const e of MAP) {
    const b = B.get(e.bone)!;
    const inv = b.getWorldQuaternion(new THREE.Quaternion()).invert(); // holder world == character frame
    const child = e.child ? B.get(e.child) : null;
    const prim = child ? child.position.clone().normalize() : UP.clone().applyQuaternion(inv);
    const sec = (e.ref === "up" ? UP : FWD).clone().applyQuaternion(inv);
    sec.addScaledVector(prim, -sec.dot(prim)).normalize();
    bind.set(e.bone, { prim, sec });
  }
  const r3 = B.get("spine_03")!.getWorldQuaternion(new THREE.Quaternion());
  const r1 = B.get("spine_01")!.getWorldQuaternion(new THREE.Quaternion());
  holder.remove(scene);
  return { scene, dims, bind, r3, r1 };
}

/** Rotation taking the bone-local frame (prim, sec) onto the driver frame (prim, sec), as a quaternion. */
function frameRotation(dp: THREE.Vector3, ds: THREE.Vector3, hp: THREE.Vector3, hs: THREE.Vector3, out: THREE.Quaternion) {
  const x1 = _a.copy(dp).normalize(), y1 = _b.copy(ds).addScaledVector(x1, -ds.dot(x1)).normalize(), z1 = _c.crossVectors(x1, y1);
  _m.makeBasis(x1, y1, z1);
  const x2 = _a.copy(hp), y2 = _b.copy(hs), z2 = _c.crossVectors(x2, y2);
  _m2.makeBasis(x2, y2, z2).transpose();
  _m.multiply(_m2);
  return out.setFromRotationMatrix(_m);
}

export type HumanMaterial = (name: string, base: THREE.Material) => THREE.Material;

/** One rigged human instance (clone of a template). */
export class HumanBody {
  group = new THREE.Group();
  meshes: THREE.SkinnedMesh[] = [];
  private bones: Map<string, THREE.Bone>;
  private ordered: THREE.Bone[];
  private rootInv = new THREE.Matrix4();
  private targets = new Map<string, THREE.Quaternion>(MAP.map((e) => [e.bone, new THREE.Quaternion()]));
  private hasTarget = new Set<string>();
  private bodyPos = new THREE.Vector3();
  private dp = new THREE.Vector3(); private ds = new THREE.Vector3(); private qj = new THREE.Quaternion();

  constructor(public template: HumanTemplate, material: HumanMaterial) {
    const scene = SkeletonUtils.clone(template.scene);
    this.group.quaternion.copy(GLTF_TO_CHAR);
    this.group.add(scene);
    this.bones = bonesOf(scene);
    this.ordered = ORDER.map((n) => this.bones.get(n)!);
    this.targets.set("spine_01", new THREE.Quaternion());
    scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!(m as THREE.Mesh).isMesh) return;
      m.frustumCulled = false;
      m.castShadow = true;
      if (Array.isArray(m.material)) m.material = m.material.map((x) => material(x.name, x));
      else m.material = material(m.material.name, m.material);
      if (m.isSkinnedMesh) this.meshes.push(m);
    });
  }

  set visible(v: boolean) { this.group.visible = v; }
  setShadows(on: boolean) { for (const m of this.meshes) m.castShadow = on; }

  /** Gloved hands: shrink the model's hands inside the glove props. */
  setGloved(on: boolean) {
    const s = on ? 0.72 : 1;
    for (const n of ["hand_l", "hand_r"]) this.bones.get(n)?.scale.setScalar(s);
  }

  /** Character-frame (rig root local) rotation of an object. */
  private rl(o: THREE.Object3D, out: THREE.Quaternion, pos?: THREE.Vector3) {
    _mb.multiplyMatrices(this.rootInv, o.matrixWorld).decompose(pos ?? _p, out, _s);
    return out;
  }

  /** Poses the bones from the driving joints. `root` is the Rig root (its world matrix must be current). */
  retarget(d: DriverJoints, root: THREE.Object3D) {
    this.rootInv.copy(root.matrixWorld).invert();
    this.group.updateMatrixWorld(true);
    const T = this.template;
    const drv = (k: DriverKey): THREE.Object3D => {
      switch (k) {
        case "body": return d.body; case "spine": return d.spine; case "head": return d.head;
        case "shL": return d.arms[0].shoulder; case "elL": return d.arms[0].elbow; case "haL": return d.arms[0].hand;
        case "shR": return d.arms[1].shoulder; case "elR": return d.arms[1].elbow; case "haR": return d.arms[1].hand;
        case "hipL": return d.legs[0].hip; case "knL": return d.legs[0].knee; case "anL": return d.legs[0].ankle;
        case "hipR": return d.legs[1].hip; case "knR": return d.legs[1].knee; default: return d.legs[1].ankle;
      }
    };
    const target = this.targets, has = this.hasTarget;
    has.clear();
    for (const e of MAP) {
      const q = this.rl(drv(e.drv), this.qj);
      const [lp, ls] = driverAxes(e.drv);
      const bb = T.bind.get(e.bone)!;
      this.dp.copy(lp).applyQuaternion(q); this.ds.copy(ls).applyQuaternion(q);
      frameRotation(this.dp, this.ds, bb.prim, bb.sec, target.get(e.bone)!);
      has.add(e.bone);
    }
    // The spine bends as one piece from spine_01 (like the Rig's single spine joint).
    _qd.copy(target.get("spine_03")!).multiply(_q.copy(T.r3).invert());
    target.get("spine_01")!.copy(_qd).multiply(T.r1);
    has.add("spine_01"); has.delete("spine_03");

    this.rl(d.body, _q, this.bodyPos);
    for (let i = 0; i < ORDER.length; i++) {
      const n = ORDER[i], b = this.ordered[i], parent = b.parent!;
      if (has.has(n)) {
        _mb.multiplyMatrices(this.rootInv, parent.matrixWorld).decompose(_p, _q2, _s);
        b.quaternion.copy(_q2.invert()).multiply(target.get(n)!);
        if (n === "pelvis") {
          _m2.multiplyMatrices(this.rootInv, parent.matrixWorld).invert();
          b.position.copy(this.bodyPos).applyMatrix4(_m2);
        }
      }
      b.updateMatrix();
      b.matrixWorld.multiplyMatrices(parent.matrixWorld, b.matrix);
    }
  }

  dispose() { this.group.removeFromParent(); }
}

/* ------------------------------------------------------------------ loading */

export interface HumanLibrary { templates: HumanTemplate[] }

let libraryPromise: Promise<HumanLibrary | null> | null = null;

/** Loads every player model once per page (shared by all scenes). Resolves null if none could be used. */
export function loadHumanLibrary(): Promise<HumanLibrary | null> {
  if (!libraryPromise) {
    const loader = new GLTFLoader();
    libraryPromise = Promise.all(HUMAN_MODEL_URLS.map((u) => loader.loadAsync(u).then((g) => {
      g.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m) return;
        // Hair / brows / lashes are alpha-cut cards: test instead of blending (no sorting artefacts).
        if (m.transparent) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; }
      });
      return makeTemplate(g.scene);
    }).catch((e: unknown) => { console.warn("[scene3d] player model failed to load", u, e); return null; })))
      .then((ts) => {
        const templates = ts.filter((t): t is HumanTemplate => !!t);
        return templates.length ? { templates } : null;
      });
  }
  return libraryPromise;
}
