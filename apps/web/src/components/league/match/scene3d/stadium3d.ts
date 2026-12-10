/**
 * Procedural 3D stadium: sky dome (day / dusk / night, overcast), sun + hemisphere lights, floodlight
 * towers with glows (and spot lights on high at night), mown outfield, pitch, rope, league-only boards,
 * sight screens, two-tier lathe stands with an instanced animated crowd (impostor texture on low),
 * team flags, pavilion + dugouts, big screen. Everything is generated in code.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry, shade } from "./math";
import { boardTexture, concourseTexture, crowdImpostorTexture, facadeTexture, glowTexture, grassTexture, pitchTexture, roofTexture, ropeTexture, scoreboardTexture, seatTexture, sightScreenTexture } from "./textures";
import type { Kit, SceneConditions, SceneQuality, TimeOfDay } from "./types";
import { BOARD_R, BOUNDARY_R, CENTRE_Y, PAVILION_ANGLE, PITCH_LEN, STAND_R, STRIP_W } from "./world";

interface SkyLook { top: string; horizon: string; ground: string; sun: string; sunDir: [number, number, number]; sunI: number; hemiI: number; stars: number; fog: string; clouds: number }

function look(tod: TimeOfDay, overcast: boolean): SkyLook {
  let l: SkyLook;
  if (tod === "night") l = { top: "#000106", horizon: "#0a1022", ground: "#04060b", sun: "#eef2ff", sunDir: [0.25, -0.35, 0.9], sunI: 1.75, hemiI: 0.26, stars: 1, fog: "#070b16", clouds: 0.12 };
  else if (tod === "dusk") l = { top: "#1d2b5a", horizon: "#f0905a", ground: "#2a2230", sun: "#ffc58a", sunDir: [-0.85, 0.35, 0.18], sunI: 2.0, hemiI: 0.7, stars: 0.15, fog: "#b8806a", clouds: 0.45 };
  else l = { top: "#2f6fd6", horizon: "#bfdcf5", ground: "#5b6068", sun: "#fff4e0", sunDir: [-0.55, 0.45, 0.7], sunI: 2.8, hemiI: 0.9, stars: 0, fog: "#c9dcef", clouds: 0.4 };
  if (overcast) {
    // Grey, flat, diffuse: weak key light, strong sky fill, low-contrast clouds over the whole dome.
    l = { ...l, top: shade(l.top, 0.25), horizon: tod === "night" ? l.horizon : "#aab1ba", ground: tod === "night" ? l.ground : "#4f545b", sun: tod === "night" ? l.sun : "#e8ecf2", sunI: l.sunI * (tod === "night" ? 0.8 : 0.42), hemiI: l.hemiI * (tod === "night" ? 1.1 : 1.45), fog: tod === "night" ? l.fog : "#9aa3ad", clouds: 0.95 };
    l.top = tod === "night" ? l.top : "#737d8a";
  }
  return l;
}

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FRAG = `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSun; uniform vec3 uSunDir;
uniform float uStars; uniform float uClouds; uniform float uTime; uniform float uDetail;
varying vec3 vDir;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float e = d.z;
  vec3 col = e > 0.0 ? mix(uHorizon, uTop, pow(clamp(e,0.0,1.0), 0.55)) : mix(uHorizon, uGround, clamp(-e*6.0,0.0,1.0));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSun * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.25);
  if (uDetail > 0.5 && e > 0.0) {
    vec2 p = d.xy / (e + 0.25) * 3.0 + vec2(uTime * 0.004, 0.0);
    float c = n(p) * 0.6 + n(p * 2.1) * 0.3 + n(p * 4.3) * 0.1;
    c = smoothstep(1.0 - uClouds * 0.75, 1.05, c + 0.15);
    col = mix(col, mix(uHorizon, vec3(1.0), 0.55) * (uStars > 0.5 ? 0.22 : 1.0), c * 0.75 * smoothstep(0.0, 0.25, e));
  }
  if (uStars > 0.0 && e > 0.05) { vec2 q = floor(d.xy / (e + 0.3) * 260.0); float st = step(0.9965, h(q)); col += vec3(st * uStars * 0.85 * smoothstep(0.05, 0.4, e)); }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export interface CrowdState { level: number; wave: boolean; waveAngle: number }

export class Stadium {
  group = new THREE.Group();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private crowdMats: THREE.Material[] = [];
  private crowdUniforms = { uTime: { value: 0 }, uCheer: { value: 0 }, uWave: { value: 0 }, uWaveAngle: { value: 0 } };
  private crowdMeshes: THREE.InstancedMesh[] = [];
  private crowdMax = 0;
  private impostor: THREE.Mesh[] = [];
  private flags: THREE.InstancedMesh | null = null;
  private instanced: THREE.InstancedMesh[] = [];
  private spots: THREE.SpotLight[] = [];
  private glows: THREE.Sprite[] = [];
  private lamps: THREE.MeshStandardMaterial | null = null;
  private boardTex: THREE.Texture | null = null;
  private screen: { redraw: (l: string | null, color?: string) => void } | null = null;
  private disposables: { dispose(): void }[] = [];
  private tod: TimeOfDay;
  quality: SceneQuality;

  constructor(private cond: SceneConditions, quality: SceneQuality, private league: { name: string; short: string }, teams: { batting: Kit; bowling: Kit }) {
    this.quality = quality;
    this.tod = cond.timeOfDay ?? (cond.night ? "night" : "day");
    const L = look(this.tod, cond.weather === "overcast");
    const keep = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; };
    // Sky.
    this.skyMat = keep(new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(L.top) }, uHorizon: { value: new THREE.Color(L.horizon) }, uGround: { value: new THREE.Color(L.ground) },
        uSun: { value: new THREE.Color(L.sun).multiplyScalar(this.tod === "night" ? 0.0 : 1) }, uSunDir: { value: new THREE.Vector3(...L.sunDir) },
        uStars: { value: L.stars }, uClouds: { value: L.clouds }, uTime: { value: 0 }, uDetail: { value: quality === "low" ? 0 : 1 },
      },
    }));
    this.sky = new THREE.Mesh(keep(new THREE.SphereGeometry(900, 32, 16)), this.skyMat);
    this.sky.position.set(0, CENTRE_Y, 0);
    this.sky.renderOrder = -10;
    this.group.add(this.sky);
    // Lights.
    this.hemi = new THREE.HemisphereLight(new THREE.Color(L.top).lerp(new THREE.Color("#ffffff"), 0.6), new THREE.Color("#3d5a32"), L.hemiI);
    this.hemi.up.set(0, 0, 1);
    this.hemi.position.set(0, 0, 1);
    this.group.add(this.hemi);
    this.sun = new THREE.DirectionalLight(L.sun, L.sunI);
    const sd = new THREE.Vector3(...L.sunDir).normalize();
    this.sun.position.set(sd.x * 120, CENTRE_Y + sd.y * 120, Math.max(30, sd.z * 120));
    this.sun.target.position.set(0, CENTRE_Y, 0);
    this.group.add(this.sun, this.sun.target);
    const sc = this.sun.shadow.camera;
    // Tight frustum over the square and the inner ring (outfielders keep their blob shadows).
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 10; sc.far = 320;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = cond.weather === "overcast" ? 9 : 3;
    // Overcast: sun disc hidden behind the cloud deck.
    if (cond.weather === "overcast") this.skyMat.uniforms.uSun.value.multiplyScalar(0.08);
    this.buildGround();
    this.buildConcourse();
    this.buildBoards();
    this.buildStands(teams);
    this.buildPavilion();
    this.buildFloodlights();
    if (this.tod === "night") this.buildLightPools();
    this.setQuality(quality);
  }

  private add<T extends THREE.Object3D>(o: T): T { this.group.add(o); return o; }
  private keep<T extends { dispose(): void }>(x: T): T { this.disposables.push(x); return x; }

  private buildGround() {
    const night = this.tod === "night";
    const gtex = this.keep(grassTexture(this.quality === "low" ? 1024 : 2048, night));
    const overcast = this.cond.weather === "overcast";
    const ground = this.add(new THREE.Mesh(this.keep(new THREE.CircleGeometry(STAND_R + 0.5, 96)), this.keep(new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.95, color: overcast ? "#d3d9d2" : "#ffffff" }))));
    ground.position.set(0, CENTRE_Y, 0);
    ground.receiveShadow = true;
    const ptex = this.keep(pitchTexture(this.cond.pitch));
    const pitch = this.add(new THREE.Mesh(this.keep(new THREE.PlaneGeometry(STRIP_W, 24)), this.keep(new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.9 }))));
    pitch.position.set(0, PITCH_LEN / 2, 0.006);
    pitch.receiveShadow = true;
    // Padded boundary cushion (league colours) instead of a bare rope.
    const rt = this.keep(ropeTexture("#5b3fd6", "#00a9cc"));
    rt.repeat.set(70, 1);
    const rope = this.add(new THREE.Mesh(this.keep(new THREE.TorusGeometry(BOUNDARY_R, 0.17, 8, 360)), this.keep(new THREE.MeshStandardMaterial({ map: rt, roughness: 0.55, emissive: new THREE.Color("#ffffff"), emissiveMap: rt, emissiveIntensity: night ? 0.22 : 0.04 }))));
    rope.position.set(0, CENTRE_Y, 0.1);
    rope.scale.set(1, 1, 0.62);
    rope.receiveShadow = true;
  }

  private buildBoards() {
    const t = this.keep(boardTexture(this.league.name, this.league.short, "#805CFF", "#00D4FF"));
    t.repeat.set(-22, 1);
    this.boardTex = t;
    const g = this.keep(new THREE.CylinderGeometry(BOARD_R, BOARD_R, 0.95, 160, 1, true));
    g.rotateX(Math.PI / 2);
    const m = this.keep(new THREE.MeshStandardMaterial({ map: t, side: THREE.BackSide, roughness: 0.5, emissive: new THREE.Color("#ffffff"), emissiveMap: t, emissiveIntensity: this.tod === "night" ? 0.9 : 0.35 }));
    const boards = this.add(new THREE.Mesh(g, m));
    boards.position.set(0, CENTRE_Y, 0.5);
    // Sight screens behind both ends (dark slatted screens for the white ball) in a slim metal frame, standing in
    // front of the lower tier – the stand and its supporters continue around and above them (no gaps).
    const sst = this.keep(sightScreenTexture());
    const ssg = this.keep(new THREE.BoxGeometry(13, 0.4, 6));
    const ssm = this.keep(new THREE.MeshStandardMaterial({ map: sst, color: "#ffffff", roughness: 0.9, emissive: new THREE.Color("#1a2438"), emissiveIntensity: this.tod === "night" ? 0.35 : 0.05 }));
    const frm = this.keep(new THREE.MeshStandardMaterial({ color: "#a3abbd", roughness: 0.45, metalness: 0.5 }));
    const fg = this.keep(new THREE.BoxGeometry(13.4, 0.5, 0.22));
    const lg = this.keep(new THREE.BoxGeometry(0.22, 0.5, 6.2));
    for (const s of [1, -1]) {
      const y = CENTRE_Y + s * (BOARD_R + 2.4);
      const ss = this.add(new THREE.Mesh(ssg, ssm)); ss.position.set(0, y, 3.1);
      for (const z of [0.15, 6.1]) { const f = this.add(new THREE.Mesh(fg, frm)); f.position.set(0, y, z); }
      for (const x of [-6.6, 6.6]) { const f = this.add(new THREE.Mesh(lg, frm)); f.position.set(x, y, 3.1); }
    }
  }

  private buildStands(teams: { batting: Kit; bowling: Kit }) {
    const cols = [teams.batting.primary, teams.bowling.primary, "#5b6b8c", teams.batting.accent, teams.bowling.accent];
    const seatT = this.keep(seatTexture(cols));
    seatT.repeat.set(40, 1);
    const profile = [
      [STAND_R, 0], [STAND_R, 1.2], [90, 10], [90.5, 10.2], [90.5, 12.5], [93, 13], [110, 26], [111, 26.5], [111, 30], [113, 30],
    ].map(([r, z]) => new THREE.Vector2(r, z));
    // Lower tier: one arc all the way round, broken only for the pavilion (the sight screens stand in front of it).
    const pav = ((Math.PI - PAVILION_ANGLE) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); // lathe φ (see world.ts mapping)
    const gap = 0.2;
    const arcs: [number, number][] = [[pav + gap, Math.PI * 2 - 2 * gap]];
    const night = this.tod === "night";
    // Floodlit night: the bowl itself sits darker than the brightly lit field.
    // Night: floodlight spill keeps the tiers readable (seats lit, sky dark) and the LED strip lights the roof underside.
    // Night: the bowl sits clearly darker than the floodlit field (a little spill keeps the tiers readable).
    const standMat = this.keep(new THREE.MeshStandardMaterial({ map: seatT, color: night ? "#8a909e" : "#ffffff", roughness: 0.85, side: THREE.DoubleSide, emissive: new THREE.Color(night ? "#ffffff" : "#000000"), emissiveMap: night ? seatT : null, emissiveIntensity: night ? 0.12 : 0 }));
    // Roof fascia with a continuous LED light strip (glows at night) – reads as the stadium rim from every camera.
    const fasciaMat = this.keep(new THREE.MeshStandardMaterial({ color: night ? "#cfd8ff" : "#eef1f6", roughness: 0.4, emissive: new THREE.Color("#fff3d6"), emissiveIntensity: night ? 1.8 : 0.05, side: THREE.DoubleSide }));
    const impT = this.keep(crowdImpostorTexture(cols));
    impT.repeat.set(60, 3);
    const impMat = this.keep(new THREE.MeshLambertMaterial({ map: impT, color: night ? "#9aa0ad" : "#ffffff", side: THREE.DoubleSide, emissive: new THREE.Color(night ? "#ffffff" : "#000000"), emissiveMap: night ? impT : null, emissiveIntensity: night ? 0.14 : 0 }));
    // Lower tier stops at the sight-screen ends and the pavilion; the upper tier, roof and LED fascia run all
    // the way round (no gaps in the silhouette; straight sixes land among supporters, not on a wall).
    const lowerProf = profile.slice(0, 5);
    const upperProf = profile.slice(4);
    const full: [number, number][] = [[0, Math.PI * 2]];
    const lathe = (prof: THREE.Vector2[], start: number, len: number, mat: THREE.Material, receive = false) => {
      const g = this.keep(new THREE.LatheGeometry(prof, Math.max(8, Math.round(len * 24)), start, len));
      g.rotateX(Math.PI / 2);
      const m = this.add(new THREE.Mesh(g, mat));
      m.position.set(0, CENTRE_Y, 0);
      m.receiveShadow = receive;
      return m;
    };
    for (const [start, len] of arcs) {
      lathe(lowerProf, start, len, standMat, true);
      this.impostor.push(lathe([[STAND_R + 0.6, 1.6], [89.6, 10.4]].map(([r, z]) => new THREE.Vector2(r, z + 0.35)), start, len, impMat));
    }
    for (const [start, len] of full) {
      lathe(upperProf, start, len, standMat, true);
      lathe([new THREE.Vector2(93.8, 35.3), new THREE.Vector2(93.8, 36.7)], start, len, fasciaMat);
      this.impostor.push(lathe([[93.5, 13.6], [109.5, 26.2]].map(([r, z]) => new THREE.Vector2(r, z + 0.35)), start, len, impMat));
    }
    this.buildRoof(night);
    this.buildCrowd(arcs, full, cols);
  }

  /**
   * Cantilever roof over the upper tier: a sloped deck (ribbed metal with translucent panels) rising towards the
   * field, carried by radial lattice trusses (one instanced mesh) on rear columns, with a lit underside at night.
   */
  private buildRoof(night: boolean) {
    const rt = this.keep(roofTexture(night));
    rt.repeat.set(90, 1);
    const deckTop = this.keep(new THREE.MeshStandardMaterial({ map: rt, roughness: 0.55, metalness: 0.35, side: THREE.FrontSide }));
    const deckUnder = this.keep(new THREE.MeshStandardMaterial({ color: night ? "#5d6577" : "#a9afbb", roughness: 0.7, metalness: 0.2, side: THREE.FrontSide, emissive: new THREE.Color(night ? "#ffe9c4" : "#000000"), emissiveIntensity: night ? 0.22 : 0 }));
    const deck = (pts: [number, number][], m: THREE.Material) => {
      const g = this.keep(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 160));
      g.rotateX(Math.PI / 2);
      const me = this.add(new THREE.Mesh(g, m));
      me.position.set(0, CENTRE_Y, 0);
      return me;
    };
    // Top surface (seen from above / the overview) and the underside (seen from the field) as two thin skins.
    deck([[93.9, 36.6], [113.6, 33.2]], deckTop);
    deck([[113.6, 32.8], [93.9, 36.2]], deckUnder);
    // Lattice truss (radial plane, local −y = outwards from the centre), instanced every 5°.
    const parts: THREE.BufferGeometry[] = [];
    const beam = (r0: number, z0: number, r1: number, z1: number, t: number) => {
      const len = Math.hypot(r1 - r0, z1 - z0);
      const g = new THREE.BoxGeometry(t, len, t);
      g.rotateX(Math.atan2(z1 - z0, -(r1 - r0)));
      g.translate(0, -(r0 + r1) / 2, (z0 + z1) / 2);
      parts.push(g.toNonIndexed());
      g.dispose();
    };
    const top = (r: number) => 33.0 + ((113.6 - r) / (113.6 - 93.9)) * 3.4;
    const bot = (r: number) => 28.4 + ((113.6 - r) / (113.6 - 99)) * 6.2;
    beam(113.4, 0, 113.4, 33.1, 0.7);            // rear column
    beam(113.4, top(113.4) - 0.25, 94.2, top(94.2) - 0.25, 0.45); // top chord
    beam(113.4, bot(113.4), 99.2, bot(99.2), 0.4); // bottom chord
    const nodes = [113.4, 110.5, 107.5, 104.5, 101.6, 99.2];
    for (let i = 0; i < nodes.length - 1; i++) {
      beam(nodes[i], bot(nodes[i]), nodes[i + 1], top(nodes[i + 1]) - 0.3, 0.22);
      beam(nodes[i + 1], bot(nodes[i + 1]), nodes[i + 1], top(nodes[i + 1]) - 0.3, 0.22);
    }
    beam(99.2, bot(99.2), 94.2, top(94.2) - 0.35, 0.3);
    const trussG = this.keep(mergeGeometries(parts, false) ?? parts[0]);
    for (const g of parts) if (g !== trussG) g.dispose();
    const trussM = this.keep(new THREE.MeshStandardMaterial({ color: night ? "#7b8498" : "#dfe3ea", roughness: 0.45, metalness: 0.55 }));
    const n = 72;
    const im = new THREE.InstancedMesh(trussG, trussM, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), zA = new THREE.Vector3(0, 0, 1), p = new THREE.Vector3(0, CENTRE_Y, 0), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) { q.setFromAxisAngle(zA, (i / n) * Math.PI * 2); m4.compose(p, q, one); im.setMatrixAt(i, m4); }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    this.add(im);
    this.instanced.push(im);
  }

  /** Paved concourse, roads and trees outside the bowl (the overview / aerial shots never look into the void). */
  private buildConcourse() {
    const night = this.tod === "night";
    const t = this.keep(concourseTexture(night));
    const g = this.keep(new THREE.RingGeometry(STAND_R - 1, 330, 96, 1));
    const m = this.add(new THREE.Mesh(g, this.keep(new THREE.MeshStandardMaterial({ map: t, roughness: 1 }))));
    m.position.set(0, CENTRE_Y, -0.04);
    m.receiveShadow = false;
  }

  /** Floodlit night: soft additive pools of light on the outfield under each tower and over the square. */
  private buildLightPools() {
    const t = this.keep(glowTexture());
    const mat = this.keep(new THREE.MeshBasicMaterial({ map: t, color: "#fff1cf", transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const g = this.keep(new THREE.PlaneGeometry(1, 1));
    const pool = (x: number, y: number, size: number, o = 1) => {
      const m = this.add(new THREE.Mesh(g, o === 1 ? mat : this.keep(new THREE.MeshBasicMaterial({ map: t, color: "#fff6e0", transparent: true, opacity: 0.16 * o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))));
      m.position.set(x, y, 0.035);
      m.scale.set(size, size, 1);
      m.renderOrder = 1;
    };
    pool(0, CENTRE_Y, 120, 0.9);
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180;
      pool(Math.sin(a) * 38, CENTRE_Y + Math.cos(a) * 38, 70);
    }
  }

  private buildCrowd(arcs: [number, number][], upperArcs: [number, number][], cols: string[]) {
    const rnd = mulberry(1234);
    type Seat = [number, number, number, number]; // x, y, z, phi
    const seats: Seat[] = [];
    const rows: [number, number][] = [];
    const lowerRows = 17;
    for (let i = 0; i < lowerRows; i++) { const r = STAND_R + 1.2 + i * 0.95; rows.push([r, 1.2 + (r - STAND_R) * (8.8 / 17) + 0.05]); }
    for (let i = 0; i < 16; i++) { const r = 94 + i * 0.98; rows.push([r, 13 + (r - 93) * (13 / 17) + 0.05]); }
    rows.forEach(([r, z], ri) => {
      for (const [a0, len] of ri < lowerRows ? arcs : upperArcs) {
        const n = Math.floor((len * r) / 0.62);
        for (let k = 0; k < n; k++) {
          if (rnd() < 0.4) continue;
          const phi = a0 + (k + 0.5) / n * len;
          // Nobody sits directly behind the sight screens (lower tier).
          if (ri < lowerRows) { const e = Math.min(Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi))), Math.abs(Math.atan2(Math.sin(phi - Math.PI), Math.cos(phi - Math.PI)))); if (e < 0.095) continue; }
          // lathe φ → world (x = r sinφ, y = −r cosφ) relative to the centre.
          seats.push([Math.sin(phi) * r, CENTRE_Y - Math.cos(phi) * r, z, phi]);
        }
      }
    });
    // Shuffle so any prefix is a uniform sample (quality tiers just change the instance count).
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
    // High tier budget: ≤ 8000 supporters (~84 triangles each) keeps the whole frame under ~0.85 M triangles.
    const max = Math.min(seats.length, 8000);
    this.crowdMax = max;
    // Supporter figure: tapered torso with shoulders and two arms (raised in the shader when cheering) + head.
    const body = new THREE.CylinderGeometry(0.15, 0.19, 0.5, 6, 1); body.rotateX(Math.PI / 2); body.scale(1, 0.72, 1); body.translate(0, 0, 0.27);
    const arms = [-1, 1].map((sx) => { const a = new THREE.BoxGeometry(0.07, 0.08, 0.4); a.translate(sx * 0.215, 0, 0.3); return a.toNonIndexed(); });
    const torsoG = this.keep(mergeGeometries([body.toNonIndexed(), ...arms], false) ?? body);
    body.dispose(); for (const a of arms) a.dispose();
    const headG = this.keep(new THREE.SphereGeometry(0.115, 6, 4)); headG.scale(0.92, 1, 1.1); headG.translate(0, 0, 0.66);
    const phase = new Float32Array(max * 2);
    // Muted, mostly dark clothing with team colours in the mix (a real crowd reads low-contrast from the field):
    // colours are pulled towards a slate grey and darkened; only a small share of whites.
    const grey = new THREE.Color("#3b4252");
    const palette = [...cols, ...cols, "#d9dce3", "#1f2937", "#2b3445", "#4b5563", "#6b7280", "#334155", "#1e293b"].map((c) => new THREE.Color(c).lerp(grey, 0.38).multiplyScalar(0.78));
    const skins = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#a1665e"].map((c) => new THREE.Color(c));
    const mk = (g: THREE.BufferGeometry, color: (i: number) => THREE.Color) => {
      // Night: a faint emissive lift (spill from the floodlights) so the bowl never goes black.
      const mat = this.keep(new THREE.MeshLambertMaterial({ color: this.tod === "night" ? "#a4aab6" : "#c9ccd3", emissive: new THREE.Color(this.tod === "night" ? "#161b27" : "#000000") }));
      const night = this.tod === "night";
      mat.customProgramCacheKey = () => (night ? "pn-crowd-night" : "pn-crowd-day");
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.crowdUniforms);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec2 aCrowd; uniform float uTime; uniform float uCheer; uniform float uWave; uniform float uWaveAngle;")
          .replace("#include <begin_vertex>", `#include <begin_vertex>
            float dA = abs(mod(aCrowd.y - uWaveAngle + 3.14159, 6.28318) - 3.14159);
            float wv = uWave * smoothstep(0.5, 0.0, dA);
            float jump = uCheer * max(0.0, sin(uTime * 8.0 + aCrowd.x * 6.28)) * 0.28 + wv * 0.75 + 0.015 * sin(uTime * 1.7 + aCrowd.x * 30.0);
            // Arms (|x| > 0.19 on the torso mesh) swing up over the head when the crowd erupts / the wave passes.
            float up = clamp(uCheer * 1.7 - 0.45 + wv, 0.0, 1.0) * step(0.3, aCrowd.x);
            if (abs(position.x) > 0.19 && position.z < 0.55) { transformed.z = mix(transformed.z, 1.02 - transformed.z + 0.08, up); transformed.x *= 1.0 + 0.35 * up; }
            transformed.z += jump;`);
        if (night) {
          // Camera-phone flashes twinkling around the floodlit bowl.
          sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vFlash;")
            .replace("#include <begin_vertex>", "#include <begin_vertex>\n vFlash = step(0.9975, fract(sin(floor(uTime * 6.0) * 12.9898 + aCrowd.x * 78.233) * 43758.5453)) * step(aCrowd.x, 0.9);");
          sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vFlash;")
            .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(3.0) * vFlash;");
        }
      };
      this.crowdMats.push(mat);
      const im = new THREE.InstancedMesh(g, mat, max);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), zA = new THREE.Vector3(0, 0, 1);
      for (let i = 0; i < max; i++) {
        const [x, y, z, phi] = seats[i];
        q.setFromAxisAngle(zA, Math.atan2(CENTRE_Y - y, -x) + Math.PI / 2 - Math.PI / 2 + Math.PI / 2);
        const sc = 0.76 + ((i * 7919) % 100) / 600;
        s.set(sc, sc, sc);
        m4.compose(p.set(x, y, z), q, s);
        im.setMatrixAt(i, m4);
        im.setColorAt(i, color(i));
        phase[i * 2] = ((i * 2654435761) % 1000) / 1000;
        phase[i * 2 + 1] = phi;
      }
      g.setAttribute("aCrowd", new THREE.InstancedBufferAttribute(phase, 2));
      im.frustumCulled = false;
      im.instanceMatrix.needsUpdate = true;
      this.add(im);
      this.crowdMeshes.push(im);
    };
    mk(torsoG, (i) => palette[(i * 31) % palette.length]);
    mk(headG, (i) => skins[(i * 17) % skins.length]);
    // Team flags waving in the crowd.
    const fg = this.keep(new THREE.PlaneGeometry(1.4, 0.9, 6, 2)); fg.rotateX(Math.PI / 2); fg.translate(0.7, 0, 1.9);
    const fm = this.keep(new THREE.MeshLambertMaterial({ color: "#ffffff", side: THREE.DoubleSide }));
    fm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.crowdUniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uCheer;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n transformed.y += sin(uTime * (4.0 + uCheer * 6.0) + position.x * 4.0) * 0.12 * position.x;");
    };
    this.crowdMats.push(fm);
    const nf = 36;
    this.flags = new THREE.InstancedMesh(fg, fm, nf);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), zA = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < nf; i++) {
      const [x, y, z] = seats[(i * 389) % seats.length];
      q.setFromAxisAngle(zA, rnd() * Math.PI * 2);
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
      this.flags.setMatrixAt(i, m4);
      this.flags.setColorAt(i, new THREE.Color(cols[i % 2]));
    }
    this.flags.frustumCulled = false;
    this.add(this.flags);
  }

  private buildPavilion() {
    const night = this.tod === "night";
    const ang = PAVILION_ANGLE;
    const r = BOARD_R + 9;
    const x = Math.sin(ang) * r, y = CENTRE_Y + Math.cos(ang) * r;
    const grp = this.add(new THREE.Group());
    grp.position.set(x, y, 0);
    grp.rotation.z = -ang + Math.PI; // facade towards the middle
    const fac = this.keep(facadeTexture(night));
    const wallM = this.keep(new THREE.MeshStandardMaterial({ map: fac, roughness: 0.8, emissive: new THREE.Color(night ? "#ffdf9a" : "#000000"), emissiveMap: night ? fac : null, emissiveIntensity: night ? 0.45 : 0 }));
    const plain = this.keep(new THREE.MeshStandardMaterial({ color: "#d9d2c3", roughness: 0.85 }));
    const body = new THREE.Mesh(this.keep(new THREE.BoxGeometry(30, 12, 14)), [plain, plain, wallM, plain, plain, plain]);
    body.position.set(0, 0, 7);
    body.castShadow = true; body.receiveShadow = true;
    grp.add(body);
    const roofG = this.keep(new THREE.CylinderGeometry(0.01, 10, 5, 4, 1));
    roofG.rotateY(Math.PI / 4);
    const roofM = this.keep(new THREE.MeshStandardMaterial({ color: "#3f4a5c", roughness: 0.65, metalness: 0.2 }));
    const roofMesh = new THREE.Mesh(roofG, roofM);
    roofMesh.rotation.x = Math.PI / 2; roofMesh.scale.set(2.1, 1, 0.95); roofMesh.position.set(0, 0, 16.4);
    grp.add(roofMesh);
    // Two balconies with railings, a cornice and a set-back attic storey (depth for close-ups) + dugouts.
    const railM = this.keep(new THREE.MeshStandardMaterial({ color: "#f2efe6", roughness: 0.5 }));
    const balG = this.keep(new THREE.BoxGeometry(28, 2.5, 0.3));
    const railG = this.keep(new THREE.BoxGeometry(28, 0.08, 1.0));
    for (const z of [5.2, 9.8]) {
      const bal = new THREE.Mesh(balG, roofM); bal.position.set(0, 7.2, z); bal.castShadow = true; grp.add(bal);
      const rail = new THREE.Mesh(railG, railM); rail.position.set(0, 8.4, z + 0.6); grp.add(rail);
    }
    const cornice = new THREE.Mesh(this.keep(new THREE.BoxGeometry(31.4, 13.4, 0.7)), railM); cornice.position.set(0, 0, 14.15); cornice.castShadow = true; grp.add(cornice);
    const attic = new THREE.Mesh(this.keep(new THREE.BoxGeometry(22, 8, 2.2)), [plain, plain, wallM, plain, plain, plain]); attic.position.set(0, 1.5, 15.6); grp.add(attic);
    const dugG = this.keep(new THREE.BoxGeometry(7, 2.6, 2.4));
    const dugM = this.keep(new THREE.MeshStandardMaterial({ color: "#2b3247", roughness: 0.6 }));
    for (const s of [-1, 1]) { const d = new THREE.Mesh(dugG, dugM); d.position.set(s * 11, 8.6, 1.2); grp.add(d); }
    // Lower side wings with their own roofs, a colonnade along the front, a clock turret and a flag.
    const wingG = this.keep(new THREE.BoxGeometry(9, 10, 8));
    const wingRoofG = this.keep(new THREE.BoxGeometry(9.6, 10.6, 0.6));
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wingG, [plain, plain, wallM, plain, plain, plain]); w.position.set(s * 19.5, 0.5, 4); w.castShadow = true; w.receiveShadow = true; grp.add(w);
      const wr = new THREE.Mesh(wingRoofG, roofM); wr.position.set(s * 19.5, 0.5, 8.3); grp.add(wr);
    }
    const colG = this.keep(new THREE.CylinderGeometry(0.28, 0.32, 5, 10)); colG.rotateX(Math.PI / 2);
    for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(colG, plain); c.position.set(-13 + i * 3.25, 7.6, 2.5); c.castShadow = true; grp.add(c); }
    const turret = new THREE.Mesh(this.keep(new THREE.BoxGeometry(3.4, 3.4, 4.5)), plain); turret.position.set(0, 0, 20.2); grp.add(turret);
    const clock = new THREE.Mesh(this.keep(new THREE.CircleGeometry(1.1, 24)), this.keep(new THREE.MeshStandardMaterial({ color: "#f8f5ec", emissive: new THREE.Color(night ? "#fff4d0" : "#000000"), emissiveIntensity: night ? 0.8 : 0 })));
    clock.rotation.x = -Math.PI / 2; clock.position.set(0, 1.75, 20.4); grp.add(clock);
    const cap = new THREE.Mesh(this.keep(new THREE.ConeGeometry(2.7, 2.6, 4)), roofM); cap.rotation.x = Math.PI / 2; cap.rotation.y = Math.PI / 4; cap.position.set(0, 0, 23.7); grp.add(cap);
    const pole = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.06, 0.06, 4, 6)), plain); pole.rotation.x = Math.PI / 2; pole.position.set(0, 0, 26.6); grp.add(pole);
    const flag = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(2, 1.2)), this.keep(new THREE.MeshStandardMaterial({ color: "#805CFF", side: THREE.DoubleSide, emissive: new THREE.Color("#805CFF"), emissiveIntensity: 0.25 })));
    flag.rotation.x = Math.PI / 2; flag.position.set(1, 0, 27.9); grp.add(flag);
    // Big screen on a frame above the stand behind the striker's end (league branding / real score only).
    const sb = scoreboardTexture(this.league.name, null, "#805CFF");
    this.keep(sb.texture);
    this.screen = sb;
    const scr = this.add(new THREE.Mesh(this.keep(new THREE.PlaneGeometry(22, 11)), this.keep(new THREE.MeshBasicMaterial({ map: sb.texture, toneMapped: false }))));
    const sa = Math.PI * 0.86;
    scr.position.set(Math.sin(sa) * 106, CENTRE_Y + Math.cos(sa) * 106, 38);
    scr.lookAt(0, CENTRE_Y, 30);
    scr.rotateX(0); scr.up.set(0, 0, 1);
    scr.lookAt(new THREE.Vector3(0, CENTRE_Y, 38));
    const frame = this.add(new THREE.Mesh(this.keep(new THREE.BoxGeometry(23, 1, 12)), dugM));
    frame.position.copy(scr.position).add(new THREE.Vector3(Math.sin(sa) * 0.7, Math.cos(sa) * 0.7, 0));
    frame.lookAt(new THREE.Vector3(0, CENTRE_Y, 38));
    frame.rotateX(Math.PI / 2);
  }

  private buildFloodlights() {
    const night = this.tod === "night";
    const glowT = this.keep(glowTexture());
    const poleG = this.keep(new THREE.CylinderGeometry(0.6, 1.1, 52, 8)); poleG.rotateX(Math.PI / 2); poleG.translate(0, 0, 26);
    const poleM = this.keep(new THREE.MeshStandardMaterial({ color: "#9aa3b5", roughness: 0.5, metalness: 0.5 }));
    const headG = this.keep(new THREE.BoxGeometry(10, 1.2, 6));
    this.lamps = this.keep(new THREE.MeshStandardMaterial({ color: "#f0f0ea", emissive: new THREE.Color("#fffbe8"), emissiveIntensity: night ? 2.2 : 0.1, roughness: 0.4 }));
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180;
      const x = Math.sin(a) * 118, y = CENTRE_Y + Math.cos(a) * 118;
      const pole = this.add(new THREE.Mesh(poleG, poleM)); pole.position.set(x, y, 0);
      const head = this.add(new THREE.Mesh(headG, this.lamps));
      head.position.set(x, y, 54);
      head.lookAt(0, CENTRE_Y, 0);
      if (night) {
        const sp = new THREE.Sprite(this.keep(new THREE.SpriteMaterial({ map: glowT, color: "#fff6dc", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })));
        sp.position.set(x * 0.985, CENTRE_Y + (y - CENTRE_Y) * 0.985, 54);
        sp.scale.set(38, 38, 1);
        this.add(sp);
        this.glows.push(sp);
        const sl = new THREE.SpotLight("#fff4dd", 900, 260, 0.55, 0.6, 1.6);
        sl.position.set(x, y, 54);
        sl.target.position.set(x * 0.15, CENTRE_Y + (y - CENTRE_Y) * 0.15, 0);
        this.add(sl); this.add(sl.target);
        this.spots.push(sl);
      }
    }
  }

  setQuality(q: SceneQuality) {
    this.quality = q;
    // high: every supporter as a 3D figure; medium: ~30 % of them in front of the painted crowd; low: painted only.
    const n = q === "high" ? this.crowdMax : q === "medium" ? Math.floor(this.crowdMax * 0.3) : 0;
    for (const m of this.crowdMeshes) { m.count = n; m.visible = n > 0; }
    for (const m of this.impostor) m.visible = q !== "high";
    if (this.flags) this.flags.visible = q !== "low";
    this.sun.castShadow = q !== "low";
    const ms = q === "high" ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.mapSize.set(ms, ms); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    for (const s of this.spots) s.visible = q === "high";
    this.skyMat.uniforms.uDetail.value = q === "low" ? 0 : 1;
  }

  /** Big-screen line (optionally on a coloured band, e.g. a review decision). */
  setScoreText(line: string | null, color?: string) { this.screen?.redraw(line, color); }

  /**
   * Change of ends: the scene looks from behind the bowler, so for end 1 the whole dressing (stands, pavilion, big
   * screen, sight screens, floodlights, sky and sun – shadows included) turns 180° about the centre of the ground.
   * The ground and the pitch are symmetric and stay put.
   */
  setEnd(end: 0 | 1) {
    this.group.rotation.z = end === 1 ? Math.PI : 0;
    this.group.position.set(0, end === 1 ? 2 * CENTRE_Y : 0, 0);
    this.group.updateMatrixWorld(true);
  }

  /** Per-frame: crowd excitement + the wave, clouds drift, glow flicker. */
  update(timeS: number, crowd: CrowdState, animate: boolean) {
    this.crowdUniforms.uTime.value = animate ? timeS : 0;
    this.crowdUniforms.uCheer.value = animate ? crowd.level : 0;
    this.crowdUniforms.uWave.value = animate && crowd.wave ? 1 : 0;
    this.crowdUniforms.uWaveAngle.value = crowd.waveAngle;
    this.skyMat.uniforms.uTime.value = timeS;
    // LED perimeter boards: slow scroll (stepped like a real LED rotation when motion is reduced).
    if (this.boardTex) this.boardTex.offset.x = animate ? (timeS * 0.004) % 1 : 0;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    for (const m of this.crowdMats) m.dispose();
    for (const m of this.crowdMeshes) m.dispose();
    for (const m of this.instanced) m.dispose();
    this.flags?.dispose();
    for (const s of this.spots) s.dispose();
    this.sun.dispose();
    this.hemi.dispose();
    this.group.clear();
  }
}
