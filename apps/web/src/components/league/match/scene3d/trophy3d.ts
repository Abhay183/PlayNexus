/**
 * Props for the presentation moments (original procedural art, disposed with the moment):
 *  - TrophyProps: a two-tier stage with a team-colour fascia and curved "CHAMPIONS" backdrop, a pedestal with
 *    the gold cup (handed to the captain, who lifts it), and small multi-colour confetti (static scatter with
 *    reduced motion / fewer pieces on lower tiers).
 *  - CoinProp: the toss coin (heads / tails faces) following a presentations.ts CoinPlan.
 * The players themselves are ordinary rigs driven by the presentation script (see presentations.ts).
 */
import * as THREE from "three";
import { coinState, type CoinPlan, type CoinState, type TrophyPlan } from "./presentations";
import { bannerTexture, coinFaceTexture } from "./textures";
import type { Kit, SceneQuality } from "./types";

const GOLD = "#f2c14e";

/** Builds the gold cup (≈0.62 m tall) as a group whose origin is the base. */
function buildCup(keep: <T extends { dispose(): void }>(x: T) => T, accent: string): THREE.Group {
  const prof: [number, number][] = [
    [0, 0], [0.42, 0], [0.42, 0.08], [0.3, 0.14], [0.18, 0.22], [0.1, 0.42], [0.16, 0.5], [0.1, 0.58], [0.12, 0.66],
    [0.3, 0.78], [0.42, 0.98], [0.46, 1.2], [0.48, 1.32], [0.52, 1.36], [0.5, 1.4], [0.44, 1.36], [0, 1.36],
  ];
  const s = 0.44;
  const cupG = keep(new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r * s, z * s)), 40));
  cupG.rotateX(Math.PI / 2);
  const gold = keep(new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.22, metalness: 1, emissive: new THREE.Color("#6a4a00"), emissiveIntensity: 0.45 }));
  const g = new THREE.Group();
  const cup = new THREE.Mesh(cupG, gold); cup.castShadow = true; g.add(cup);
  const hg = keep(new THREE.TorusGeometry(0.22 * s, 0.035 * s, 8, 20, Math.PI * 1.25));
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(hg, gold);
    h.rotation.set(Math.PI / 2, sx > 0 ? -Math.PI * 0.6 : Math.PI * 1.4, 0);
    h.position.set(sx * 0.5 * s, 0, 1.0 * s);
    g.add(h);
  }
  const fin = new THREE.Mesh(keep(new THREE.SphereGeometry(0.09 * s, 12, 8)), gold); fin.position.set(0, 0, 1.5 * s); g.add(fin);
  const band = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.43 * s, 0.43 * s, 0.06 * s, 32, 1, true)), keep(new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.3 })));
  band.rotation.x = Math.PI / 2; band.position.set(0, 0, 0.96 * s); g.add(band);
  return g;
}

export class TrophyProps {
  group = new THREE.Group();
  readonly cup: THREE.Group;
  private confetti: THREE.InstancedMesh | null = null;
  private confettiState: Float32Array | null = null;
  private disposables: { dispose(): void }[] = [];
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);

  constructor(private plan: TrophyPlan, kit: Kit, league: string, quality: SceneQuality, private reducedMotion: boolean) {
    const keep = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; };
    const [sx, sy] = plan.stage;
    // Two-tier stage (back half-disc) with a team-colour fascia and a dark carpeted top.
    const fascia = keep(new THREE.MeshStandardMaterial({ color: kit.primary, roughness: 0.5, metalness: 0.2, emissive: new THREE.Color(kit.primary), emissiveIntensity: 0.12 }));
    const carpet = keep(new THREE.MeshStandardMaterial({ color: "#1a1f2b", roughness: 0.9 }));
    const trim = keep(new THREE.MeshStandardMaterial({ color: kit.accent, roughness: 0.4, emissive: new THREE.Color(kit.accent), emissiveIntensity: 0.35 }));
    const t1 = keep(new THREE.CylinderGeometry(5, 5, 0.3, 48, 1, false, Math.PI / 2 - 0.12, Math.PI + 0.24)); t1.rotateX(Math.PI / 2);
    const tier1 = new THREE.Mesh(t1, [fascia, carpet, carpet]); tier1.position.set(sx, sy, 0.15); tier1.receiveShadow = true; this.group.add(tier1);
    const ring = (r0: number, r1: number, z0: number, z1: number, m: THREE.Material) => {
      const g = keep(new THREE.LatheGeometry([new THREE.Vector2(r0, z0), new THREE.Vector2(r0, z1), new THREE.Vector2(r1, z1), new THREE.Vector2(r1, z0)], 48, Math.PI / 2 - 0.12, Math.PI + 0.24));
      g.rotateX(Math.PI / 2);
      const me = new THREE.Mesh(g, m); me.position.set(sx, sy, 0); me.receiveShadow = true; this.group.add(me);
      return me;
    };
    ring(3.4, 5, 0.3, 0.62, fascia);
    ring(4.98, 5.04, 0, 0.64, trim);
    // Curved backdrop on posts.
    const bt = keep(bannerTexture(kit.primary, kit.accent, plan.teamName, league));
    bt.repeat.set(-1.6, 1);
    const bg = keep(new THREE.CylinderGeometry(5.7, 5.7, 2.4, 48, 1, true, Math.PI / 2 - 0.12, Math.PI + 0.24)); bg.rotateX(Math.PI / 2);
    const back = new THREE.Mesh(bg, keep(new THREE.MeshStandardMaterial({ map: bt, side: THREE.DoubleSide, roughness: 0.6, emissive: new THREE.Color("#ffffff"), emissiveMap: bt, emissiveIntensity: 0.35 })));
    back.position.set(sx, sy, 0.62 + 1.6);
    this.group.add(back);
    const postG = keep(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 8)); postG.rotateX(Math.PI / 2);
    const postM = keep(new THREE.MeshStandardMaterial({ color: "#2a3142", metalness: 0.6, roughness: 0.4 }));
    for (const a of [-1.45, -0.72, 0, 0.72, 1.45]) { const p = new THREE.Mesh(postG, postM); p.position.set(sx + Math.sin(a) * 5.78, sy + Math.cos(a) * 5.78, 1.7); this.group.add(p); }
    // Pedestal + cup.
    const [px, py, pz] = plan.pedestal;
    const pedG = keep(new THREE.CylinderGeometry(0.26, 0.34, pz, 24)); pedG.rotateX(Math.PI / 2);
    const ped = new THREE.Mesh(pedG, fascia); ped.position.set(px, py, pz / 2); ped.castShadow = true; this.group.add(ped);
    const capG = keep(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 24)); capG.rotateX(Math.PI / 2);
    const cap = new THREE.Mesh(capG, keep(new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.9, roughness: 0.3 }))); cap.position.set(px, py, pz); this.group.add(cap);
    this.cup = buildCup(keep, kit.accent);
    this.cup.position.set(px, py, pz + 0.02);
    this.group.add(this.cup);
    // Confetti: small multi-colour pieces (tier-scaled count).
    const count = quality === "high" ? 900 : quality === "medium" ? 420 : 160;
    const cg = keep(new THREE.PlaneGeometry(0.055, 0.032));
    const cm = keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const im = new THREE.InstancedMesh(cg, cm, count);
    const palette = [kit.primary, kit.accent, kit.secondary, GOLD, "#ffffff", "#ff4d6d", "#3ddc97", "#4cc9f0", "#ffd166"].map((x) => new THREE.Color(x));
    const st = new Float32Array(count * 6);
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < count; i++) {
      st[i * 6] = sx + (rnd() - 0.5) * 16; st[i * 6 + 1] = sy - 3 + (rnd() - 0.5) * 12; st[i * 6 + 2] = 5 + rnd() * 9;
      st[i * 6 + 3] = 0.5 + rnd() * 0.7; st[i * 6 + 4] = rnd() * 6.28; st[i * 6 + 5] = 2 + rnd() * 4;
      im.setColorAt(i, palette[i % palette.length]);
    }
    im.frustumCulled = false;
    this.confetti = im;
    this.confettiState = st;
    this.group.add(im);
  }

  /**
   * Per frame. `hands` = the captain's hand midpoint (world) once the cup is in his hands, else null.
   */
  update(tMs: number, hands: THREE.Vector3 | null) {
    const { pedestal, pickAt, confettiAt } = this.plan;
    if (hands && tMs >= pickAt) this.cup.position.set(hands.x, hands.y, hands.z - 0.12);
    else this.cup.position.set(pedestal[0], pedestal[1], pedestal[2] + 0.02);
    const im = this.confetti, st = this.confettiState;
    if (!im || !st) return;
    const rm = this.reducedMotion;
    const tc = (tMs - confettiAt) / 1000;
    im.visible = rm || tc >= 0;
    if (!im.visible) return;
    const n = im.count;
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      let z = 0.66;
      if (!rm) z = Math.max(0.02, st[o + 2] - tc * st[o + 3] * (1 + 0.15 * Math.sin(tc * 2 + st[o + 4])));
      const spin = rm ? st[o + 4] : st[o + 4] + tc * st[o + 5];
      const sway = rm ? 0 : Math.sin(tc * 1.5 + st[o + 4]) * 0.5;
      // Burst: pieces fly out from the stage for the first half second.
      const burst = rm ? 1 : Math.min(1, tc * 2.2);
      const bx = this.plan.stage[0] + (st[o] - this.plan.stage[0]) * burst, by = this.plan.stage[1] + (st[o + 1] - this.plan.stage[1]) * burst;
      this.p.set(bx + sway, by, rm ? 0.02 + (i % 3) * 0.3 : Math.max(0.02, z * burst + 1.5 * (1 - burst)));
      this.e.set(this.p.z <= 0.03 ? Math.PI / 2 : spin, spin * 0.7, spin * 0.3);
      this.q.setFromEuler(this.e);
      this.m4.compose(this.p, this.q, this.s);
      im.setMatrixAt(i, this.m4);
    }
    im.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.confetti?.dispose();
    this.group.clear();
  }
}

/** Toss coin (≈10 cm across – a little oversized so it reads in the close-up). */
export class CoinProp {
  group = new THREE.Group();
  private mesh: THREE.Mesh;
  private disposables: { dispose(): void }[] = [];
  private st: CoinState = { x: 0, y: 0, z: 0, rot: 0 };
  constructor(private plan: CoinPlan) {
    const keep = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; };
    const g = keep(new THREE.CylinderGeometry(0.05, 0.05, 0.007, 32)); g.rotateX(Math.PI / 2);
    const edge = keep(new THREE.MeshStandardMaterial({ color: "#c99a33", metalness: 0.9, roughness: 0.35 }));
    const heads = keep(new THREE.MeshStandardMaterial({ map: keep(coinFaceTexture("heads")), metalness: 0.75, roughness: 0.35, emissive: new THREE.Color("#3a2800"), emissiveIntensity: 0.3 }));
    const tails = keep(new THREE.MeshStandardMaterial({ map: keep(coinFaceTexture("tails")), metalness: 0.75, roughness: 0.35, emissive: new THREE.Color("#3a2800"), emissiveIntensity: 0.3 }));
    this.mesh = new THREE.Mesh(g, [edge, heads, tails]);
    this.mesh.castShadow = true;
    this.group.add(this.mesh);
  }
  update(tMs: number) {
    const s = coinState(this.plan, tMs, this.st);
    this.mesh.position.set(s.x, s.y, s.z + 0.004);
    this.mesh.rotation.set(s.rot, 0, 0.4);
  }
  dispose() { for (const d of this.disposables) d.dispose(); this.group.clear(); }
}
