/**
 * Trophy presentation for a final: a procedural gold cup on a team-coloured podium in the middle of the
 * ground, the winning XI celebrating around it, falling confetti and a slow orbiting camera.
 * Reduced motion: static camera, no confetti fall, players hold one celebration pose.
 * Everything is built in code (original art) and disposed with the presentation.
 */
import * as THREE from "three";
import { newPose, sampleClip } from "./anim";
import { Rig, type RigAssets } from "./rig3d";
import type { SceneQuality } from "./types";
import { CENTRE_Y } from "./world";

const GOLD = "#f2c14e";

export class TrophyPresentation {
  group = new THREE.Group();
  private rigs: { rig: Rig; x: number; y: number; yaw: number; phase: number }[] = [];
  private confetti: THREE.InstancedMesh | null = null;
  private confettiState: Float32Array | null = null;
  private disposables: { dispose(): void }[] = [];
  private pose = newPose();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private cup: THREE.Group;
  private lights: THREE.PointLight[] = [];
  readonly centre = new THREE.Vector3(0, CENTRE_Y + 4, 0);

  constructor(assets: RigAssets, blobMat: THREE.Material, colours: { primary: string; accent: string; secondary: string }, playerIds: string[], quality: SceneQuality, private reducedMotion: boolean) {
    const keep = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; };
    const c = this.centre;
    // Podium: two stacked drums in team colours with a gold rim.
    const podMat = keep(new THREE.MeshStandardMaterial({ color: colours.primary, roughness: 0.55, metalness: 0.15 }));
    const rimMat = keep(new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.3, metalness: 0.9 }));
    const accMat = keep(new THREE.MeshStandardMaterial({ color: colours.accent, roughness: 0.5 }));
    const drum = (r: number, h: number, z: number, m: THREE.Material) => {
      const g = keep(new THREE.CylinderGeometry(r, r, h, 40)); g.rotateX(Math.PI / 2);
      const me = new THREE.Mesh(g, m); me.position.set(c.x, c.y, z + h / 2); me.castShadow = true; me.receiveShadow = true;
      this.group.add(me);
    };
    drum(1.7, 0.28, 0.04, podMat);
    drum(1.74, 0.05, 0.32, rimMat);
    drum(0.85, 0.74, 0.37, accMat);
    drum(0.89, 0.05, 1.11, rimMat);
    // The cup: lathe profile (base, stem, knop, bowl, lip) + two handles + a lid finial.
    const prof: [number, number][] = [
      [0, 0], [0.42, 0], [0.42, 0.08], [0.3, 0.14], [0.18, 0.22], [0.1, 0.42], [0.16, 0.5], [0.1, 0.58], [0.12, 0.66],
      [0.3, 0.78], [0.42, 0.98], [0.46, 1.2], [0.48, 1.32], [0.52, 1.36], [0.5, 1.4], [0.44, 1.36], [0, 1.36],
    ];
    const cupG = keep(new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 48));
    cupG.rotateX(Math.PI / 2);
    const gold = keep(new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.22, metalness: 1, emissive: new THREE.Color("#5a3d00"), emissiveIntensity: 0.25 }));
    this.cup = new THREE.Group();
    this.cup.position.set(c.x, c.y, 1.16);
    const cup = new THREE.Mesh(cupG, gold); cup.castShadow = true; this.cup.add(cup);
    const hg = keep(new THREE.TorusGeometry(0.22, 0.035, 10, 24, Math.PI * 1.25));
    for (const sx of [-1, 1]) {
      const h = new THREE.Mesh(hg, gold);
      h.rotation.set(Math.PI / 2, sx > 0 ? -Math.PI * 0.6 : Math.PI * 0.4 + Math.PI, 0);
      h.position.set(sx * 0.5, 0, 1.0);
      this.cup.add(h);
    }
    const fin = new THREE.Mesh(keep(new THREE.SphereGeometry(0.09, 16, 12)), gold); fin.position.set(0, 0, 1.5); this.cup.add(fin);
    const band = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.43, 0.43, 0.06, 40, 1, true)), accMat); band.rotation.x = Math.PI / 2; band.position.set(0, 0, 0.96); this.cup.add(band);
    this.group.add(this.cup);
    // Presentation lighting: warm key on the cup from the camera side, cool rim from behind, soft fill.
    const pl = new THREE.PointLight("#ffe2a0", 55, 14, 1.8); pl.position.set(c.x + 2.5, c.y - 4.5, 4.5); this.group.add(pl);
    const rim = new THREE.PointLight("#b9d4ff", 40, 14, 1.8); rim.position.set(c.x - 2, c.y + 3.5, 4); this.group.add(rim);
    this.lights.push(pl, rim);
    // The winning XI in an arc behind the podium, facing the camera side (−y).
    const ids = playerIds.length ? playerIds.slice(0, 11) : Array.from({ length: 11 }, (_, i) => `w${i}`);
    ids.forEach((id, i) => {
      const n = ids.length;
      const a = (-0.85 + (1.7 * i) / Math.max(1, n - 1)) + Math.PI; // around the back of the podium
      const r = 3.5 + (i % 2) * 1.15;
      const x = c.x + Math.sin(a) * r, y = c.y - Math.cos(a) * r;
      const rig = new Rig(assets, "fielder", "batting", blobMat);
      rig.setDetail(quality);
      rig.setPlayer(id);
      this.group.add(rig.root, rig.blob);
      const yaw = Math.atan2(c.x - x, c.y - 14 - y); // face the camera side of the podium
      this.rigs.push({ rig, x, y, yaw, phase: (i * 0.37) % 1.8 });
    });
    // Confetti (instanced quads). Low quality / reduced motion: a static scatter on the grass.
    const count = quality === "high" ? 700 : quality === "medium" ? 320 : 140;
    const cg = keep(new THREE.PlaneGeometry(0.12, 0.07));
    const cm = keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: false }));
    const im = new THREE.InstancedMesh(cg, cm, count);
    const palette = [colours.primary, colours.accent, colours.secondary, GOLD, "#ffffff"].map((x) => new THREE.Color(x));
    const st = new Float32Array(count * 6);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < count; i++) {
      st[i * 6] = c.x + (rnd() - 0.5) * 22; st[i * 6 + 1] = c.y + (rnd() - 0.5) * 18; st[i * 6 + 2] = 4 + rnd() * 16;
      st[i * 6 + 3] = 0.6 + rnd() * 0.9; st[i * 6 + 4] = rnd() * 6.28; st[i * 6 + 5] = 1 + rnd() * 3;
      im.setColorAt(i, palette[i % palette.length]);
    }
    im.frustumCulled = false;
    this.confetti = im;
    this.confettiState = st;
    this.group.add(im);
    this.update(0, 0);
  }

  /** Per frame (t in seconds since the presentation started). */
  update(t: number, dt: number) {
    const rm = this.reducedMotion;
    for (const r of this.rigs) {
      sampleClip("celebrate", rm ? 0.3 : (t + r.phase) % 1.8, this.pose);
      r.rig.apply(this.pose, r.x, r.y, r.yaw, false);
    }
    this.cup.rotation.z = rm ? 0.3 : t * 0.5;
    const im = this.confetti, st = this.confettiState;
    if (!im || !st) return;
    const n = im.count;
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      let z = 0.02;
      if (!rm) z = Math.max(0.02, st[o + 2] - ((t * st[o + 3]) % (st[o + 2] + 2)));
      const spin = rm ? st[o + 4] : st[o + 4] + t * st[o + 5];
      const sway = rm ? 0 : Math.sin(t * 1.3 + st[o + 4]) * 0.6;
      this.p.set(st[o] + sway, st[o + 1], z);
      this.e.set(z <= 0.03 ? Math.PI / 2 : spin, spin * 0.7, spin * 0.3);
      this.q.setFromEuler(this.e);
      this.m4.compose(this.p, this.q, this.s);
      im.setMatrixAt(i, this.m4);
    }
    im.instanceMatrix.needsUpdate = true;
    void dt;
  }

  /** Camera eye / target for time t (slow orbit; fixed with reduced motion). */
  cameraAt(t: number, eye: THREE.Vector3, look: THREE.Vector3) {
    // Slow push-in during the first seconds, then a gentle orbit; the cup sits on the lower third line.
    const a = this.reducedMotion ? 0.3 : 0.3 + Math.sin(t * 0.16) * 0.45;
    const c = this.centre;
    const d = this.reducedMotion ? 10 : 10 + 3.5 * Math.exp(-t * 0.6);
    eye.set(c.x + Math.sin(a) * d, c.y - Math.cos(a) * d, 2.9);
    look.set(c.x, c.y + 0.8, 1.75);
  }

  dispose() {
    for (const l of this.lights) l.dispose();
    for (const r of this.rigs) r.rig.dispose();
    for (const d of this.disposables) d.dispose();
    this.confetti?.dispose();
    this.group.clear();
  }
}
