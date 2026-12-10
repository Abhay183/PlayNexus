/**
 * Wicket Hunter – 3D broadcast presentation (three.js, lazily loaded).
 *
 * The player bowls, so the main camera sits at the bowler's end: the length bands, the aiming mark, its
 * scatter and the predicted path are projected onto the 3D pitch, and dragging on the pitch picks the
 * point under the finger through the same camera (groundAt). The bowler runs in while the release needle
 * sweeps and lets go on the player's release; the CPU batter plays the shot the rules decided, at the moment
 * the ball reaches him; stumps and bails fly on bowled, the bowler appeals and the umpire raises the finger
 * on LBW, and catches end in the catcher's hands. All positions and outcomes come from rules.ts / index.ts.
 *
 * Game → world: game x (+ = leg side) → world −x, game z (0 = bowler's crease … 20.12 = striker's stumps)
 * → world y = 20.12 − z (plus up to 1 m near the bowler's end so the release sits at the bowler's crease),
 * game height y → world z.
 */
import { GameScene3D, type Kit, type PitchZone } from "../cricket3d/game-scene";
import type { View3D, ViewOptions } from "../cricket3d/host";
import { clamp, clipDuration, clipMark, faceTo, Mover, newPose } from "../cricket3d/motion";
import { BAT_Z, FIELDERS, KEEPER_Z, PAD_Z, RELEASE, STUMPS_Z, TYPE_INFO, ballAt, makePath, type DType } from "./rules";
import type { BowlingState } from "./index";

export const KIT_BOWL: Kit = { primary: "#C2410C", secondary: "#FFF4EC", accent: "#FF6B4A", short: "HNT", name: "Hunters" };
export const KIT_BAT: Kit = { primary: "#1E3A8A", secondary: "#E8EEFF", accent: "#00D4FF", short: "CPU", name: "Raiders" };

/** Game depth z → world y (see the file comment). */
export const zToY = (z: number) => STUMPS_Z - z + Math.max(0, 1 - z / 12);
/** Inverse of zToY. */
export function yToZ(y: number) {
  const z = (STUMPS_Z + 1 - y) / (13 / 12);
  return z < 12 ? z : STUMPS_Z - y;
}

const STRIKER = { x: -0.34, y: STUMPS_Z - PAD_Z + 0.05 };
const NS_HOME = { x: 1.2, y: 19.4 };
const UMP = { x: -0.75, y: 22.3 };
const UMP_LEG = { x: -21, y: 1.1 };
const BOWLER_MARK_Z = -8;

const SHOT_CLIP: Record<string, string> = {
  leave: "leave", duck: "leave", defend: "defend", block: "defend", beaten: "drive", drive: "drive", cut: "cut", pull: "pull", glance: "pull", loft: "loft", edge: "drive",
};

const ZONES: [number, number, string][] = [
  [0, 1.8, "#00D4FF"], [1.8, 3.8, "#ffffff"], [3.8, 7, "#22C98A"], [7, 9, "#ffffff"], [9, 12, "#C77DFF"],
];

export class BowlingView implements View3D<BowlingState> {
  private sc: GameScene3D;
  private pose = newPose();
  private movers = new Map<string, Mover>();
  private last = -1;
  private lastW = 0;
  private lastH = 0;
  private hand = { x: 0, y: 0, z: 0 };
  private releaseAt = -1;
  private stumpsAt = -1;
  private bouncedFx = false;
  private lastPhase = "";
  private zones: PitchZone[] = ZONES.map(([a, b, c]) => ({ from: zToY(STUMPS_Z - a), to: zToY(STUMPS_Z - b), color: c, opacity: c === "#ffffff" ? 0.06 : 0.16 }));
  private pathPts: { x: number; y: number; z: number }[] = [];
  private pathKey = "";
  private banner: unknown = null;
  private screenKey = "";

  constructor(host: HTMLElement, o: ViewOptions) {
    this.sc = new GameScene3D(host, { quality: o.quality, reducedMotion: o.reducedMotion, night: true, batting: KIT_BAT, bowling: KIT_BOWL, onContextLost: o.onContextLost, league: { name: "Wicket Hunter Night Cup", short: "WHC" } });
    for (const z of this.zones) { const a = Math.min(z.from, z.to), b = Math.max(z.from, z.to); z.from = a; z.to = b; }
  }

  private mover(id: string) { let m = this.movers.get(id); if (!m) { m = new Mover(id); this.movers.set(id, m); } return m; }

  stats() { return this.sc.stats(); }

  groundAt(clientX: number, clientY: number) {
    const [nx, ny] = this.sc.ndcFromClient(clientX, clientY);
    const p = this.sc.groundAt(nx, ny);
    return p ? { x: -p.x, y: yToZ(p.y) } : null;
  }

  frame(s: BowlingState, time: number) {
    const dt = this.last < 0 ? 0 : Math.max(0, time - this.last);
    const cw = this.sc.canvas.clientWidth, ch = this.sc.canvas.clientHeight;
    const resized = cw !== this.lastW || ch !== this.lastH;
    this.lastW = cw; this.lastH = ch;
    if (dt === 0 && this.last >= 0 && !resized) return;
    this.last = time;
    const now = s.now;
    if (s.phase !== this.lastPhase) {
      if (s.phase === "plan") { this.releaseAt = -1; this.stumpsAt = -1; this.bouncedFx = false; this.sc.resetTrail(); }
      if (s.phase === "live" && this.lastPhase === "runup") this.releaseAt = now - s.pt;
      this.lastPhase = s.phase;
    }
    if (s.stumpsHit && this.stumpsAt < 0) { this.stumpsAt = now; const b = s.path ? ballAt(s.path, STUMPS_Z) : { x: 0 }; this.sc.burst(-b.x, 0, 0.6, "#ffe6b0", 26, 3, 2.2); }
    if (s.bounced && !this.bouncedFx && s.path) { this.bouncedFx = true; this.sc.burst(-s.path.px, zToY(s.path.pz), 0.02, "#d9c08a", 10, 1.4, 0.9); }

    this.drawBowler(s, now, dt);
    this.drawBatters(s, now, dt);
    this.drawField(s, now, dt);
    this.drawUmpires(s, now, dt);
    this.drawBall(s);
    this.drawPitchAids(s, now);
    this.drawStumps(s, now);
    this.direct(s, now);
    if (s.banner !== this.banner) {
      this.banner = s.banner;
      const o = s.outcome;
      if (o && s.banner) { if (o.kind === "out") this.sc.cheer(0.8, o.dismissal === "bowled"); else if (o.runs === 6) this.sc.cheer(0.9, true); else if (o.runs === 4) this.sc.cheer(0.6); }
    }
    const key = `${s.runs}/${s.wkts}/${s.legal}`;
    if (key !== this.screenKey) {
      this.screenKey = key;
      this.sc.setBigScreen(`CPU ${s.runs}/${s.wkts}  ·  ${Math.floor(s.legal / 6)}.${s.legal % 6} OV  ·  TARGET ${s.target}`);
    }
    this.sc.render(dt * 1000, resized);
  }

  /* ---------------------------------------------------------------- actors */

  private drawBowler(s: BowlingState, now: number, dt: number) {
    const mv = this.mover("bowler");
    const spin = s.type === "spin";
    let z = BOWLER_MARK_Z, x = -0.25, clip = "idle", ct = now, force = true;
    if (s.phase === "runup") {
      const u = clamp(s.pt / s.cfg.sweep, 0, 1);
      z = -3.5 + (RELEASE.z - 0.6 + 3.5) * (u * 1.05 > 1 ? 1 : u * 1.05);
      x = -0.7 + 0.35 * u;
      force = false;
    } else if (this.releaseAt >= 0 && (s.phase === "live" || s.phase === "result" || s.phase === "end")) {
      const t = now - this.releaseAt;
      const k = clamp(t / 0.9, 0, 1);
      z = RELEASE.z - 0.6 + (4.6 - (RELEASE.z - 0.6)) * (1 - (1 - k) * (1 - k));
      x = -0.35 + (-1.6 + 0.35) * k;
      clip = spin ? "bowlSpin" : "bowlPace";
      const mark = clipMark(clip);
      ct = t < 0.06 ? mark - 0.12 + t * 2 : mark + (t - 0.06);
      const o = s.outcome;
      if (ct > clipDuration(clip)) {
        if (o?.dismissal === "lbw" && s.appeal >= 0) { clip = "appeal"; ct = now - s.appeal; }
        else if (o?.kind === "out" && s.phase !== "live") { clip = "celebrate"; ct = now; }
        else { clip = "ready"; ct = now; }
      }
      if (o?.dismissal === "lbw" && s.appeal >= 0) { clip = "appeal"; ct = now - s.appeal; }
    }
    const wy = zToY(z);
    mv.update(-x, wy, dt, Math.PI, Math.PI);
    mv.pose(this.pose, clip, ct, { now, forceClip: force });
    this.sc.place("bowler", "bowler", "bowling", this.pose, mv.x, mv.y, Math.PI, false, "bowl-1");
    if (s.ballMode === "hand" && this.sc.handOf("bowler", this.hand, false)) this.sc.setBall(true, this.hand.x, this.hand.y, this.hand.z);
  }

  private drawBatters(s: BowlingState, now: number, dt: number) {
    const mv = this.mover("striker");
    const o = s.outcome;
    let clip = "stance", ct = now, aim = 0;
    let x = STRIKER.x, y = STRIKER.y, force = true, upper: string | undefined;
    if (s.phase === "runup") { clip = "trigger"; ct = Math.max(0, s.pt - s.cfg.sweep * 0.5); }
    if (s.batShot !== "stance" && o) {
      clip = SHOT_CLIP[s.batShot] ?? "drive";
      const mark = clipMark(clip);
      ct = mark + (now - s.batT0);
      if (ct < 0.2) { clip = "trigger"; ct = 0.5; }
      aim = o.dir ? clamp(-o.dir.x * 1.2, -1, 1) : s.batShot === "edge" ? 0.6 : 0;
      const done = ct > clipDuration(SHOT_CLIP[s.batShot] ?? "drive") + 0.1;
      if (done && o.kind === "out") { clip = "dismissed"; ct = now - s.batT0 - 1; }
      else if (done && o.runs >= 4) { clip = "batCelebrate"; ct = Math.min(1.2, now - s.batT0 - 1); }
      else if (done && o.runs > 0) {
        // Visual run towards the other end (the rules only count it).
        const t = now - s.batT0 - 0.9;
        const k = clamp(t / 1.6, 0, 1);
        x = -0.95; y = STRIKER.y + (18.6 - STRIKER.y) * k;
        force = k >= 1; upper = "runCarry"; clip = k >= 1 ? "nsIdle" : "groundBat";
      }
    }
    if (s.phase === "end" && !s.won) { clip = "batCelebrate"; ct = Math.min(1.2, now - s.endT); force = true; }
    mv.update(x, y, dt, Math.PI / 2);
    mv.pose(this.pose, clip, ct, { aim, now, forceClip: force, upper });
    this.sc.place("striker", "batter", "batting", this.pose, mv.x, mv.y, force ? Math.PI / 2 : mv.yaw, false, `bat-${s.wkts}`);

    const ns = this.mover("nonStriker");
    let nx = NS_HOME.x, ny = NS_HOME.y, nclip = "nsIdle", nforce = true, nupper: string | undefined;
    if (s.phase === "runup") { ny = NS_HOME.y - 1.4 * clamp(s.pt / s.cfg.sweep, 0, 1); nclip = "backUp"; nforce = false; nupper = "backUp"; }
    else if (s.phase === "live" || s.phase === "result") {
      ny = NS_HOME.y - 1.4; nclip = "backUp";
      if (o && o.kind === "runs" && o.runs < 4 && s.batT0 > 0 && now - s.batT0 > 0.9) {
        const k = clamp((now - s.batT0 - 0.9) / 1.6, 0, 1);
        nx = 0.95; ny = 18 + (1.5 - 18) * k; nforce = k >= 1; nupper = "runCarry"; nclip = k >= 1 ? "nsIdle" : "groundBat";
      }
    }
    ns.update(nx, ny, dt, Math.PI);
    ns.pose(this.pose, nclip, now, { now, forceClip: nforce, upper: nupper });
    this.sc.place("nonStriker", "batter", "batting", this.pose, ns.x, ns.y, nforce ? (ny < 10 ? 0 : Math.PI) : ns.yaw, false, "bat-ns");
  }

  private drawField(s: BowlingState, now: number, dt: number) {
    const ball = this.ballWorld(s);
    s.fielders.forEach((f, i) => {
      const keeper = !!FIELDERS[i]?.keeper;
      const id = keeper ? "keeper" : `f${i}`;
      const mv = this.mover(id);
      const wx = -f.x, wy = zToY(f.z);
      let clip = keeper ? "keep" : "ready", ct = now, force = false;
      const since = now - f.poseT;
      if (f.pose === "catch") { clip = keeper ? "keepTake" : f.z > 30 ? "catchHigh" : "catch"; ct = clipMark(clip) + since; force = true; }
      else if (f.pose === "dive") { clip = keeper ? "keepTake" : "diveRight"; ct = Math.min(clipMark(clip), since * 1.4); force = true; }
      const o = s.outcome;
      if ((s.phase === "result" || s.phase === "end") && o?.kind === "out" && o.fielder === i && since > 0.9) { clip = "celebrate"; ct = since; force = true; }
      const face = ball ? faceTo(wx, wy, ball.x, ball.y) : keeper ? 0 : faceTo(wx, wy, 0, 10);
      mv.update(wx, wy, dt, face);
      mv.pose(this.pose, clip, ct, { now, forceClip: force });
      this.sc.place(id, keeper ? "keeper" : "fielder", "bowling", this.pose, mv.x, mv.y, mv.yaw, f.pose === "dive" && wx < 0, `fld-${i}`);
    });
  }

  private drawUmpires(s: BowlingState, now: number, dt: number) {
    const o = s.outcome;
    let clip = s.phase === "runup" || s.phase === "live" ? "umpWatch" : "umpIdle", ct = now;
    if (o && s.banner && (s.phase === "result" || s.phase === "end")) {
      const t = now - s.banner.t;
      if (o.kind === "wide") { clip = "sigWide"; ct = t; }
      else if (o.runs === 6) { clip = "sigSix"; ct = t; }
      else if (o.runs === 4) { clip = "sigFour"; ct = t; }
      else if (o.kind === "out" && o.dismissal !== "bowled") { clip = "sigOut"; ct = t; }
    }
    if (o?.dismissal === "lbw" && s.appeal >= 0 && now - s.appeal > 0.75) { clip = "sigOut"; ct = now - s.appeal - 0.75; }
    const u = this.mover("umpBowl");
    u.update(UMP.x, UMP.y, dt, Math.PI);
    u.pose(this.pose, clip, ct, { now, forceClip: true });
    this.sc.place("umpBowl", "umpire", "umpire", this.pose, UMP.x, UMP.y, Math.PI, false, "ump1");
    const l = this.mover("umpLeg");
    l.update(UMP_LEG.x, UMP_LEG.y, dt, Math.PI / 2);
    l.pose(this.pose, "umpIdle", now, { now, forceClip: true });
    this.sc.place("umpLeg", "umpire", "umpire", this.pose, UMP_LEG.x, UMP_LEG.y, Math.PI / 2, false, "ump2");
  }

  /* ---------------------------------------------------------------- ball + pitch aids */

  private ballWorld(s: BowlingState): { x: number; y: number; z: number } | null {
    if (s.ballMode === "delivery" && s.path) { const b = ballAt(s.path, s.bz); return { x: -b.x, y: zToY(s.bz), z: Math.max(0.036, b.y) }; }
    if (s.ballMode === "free") return { x: -s.free.x, y: zToY(s.free.z), z: Math.max(0.036, s.free.y) };
    return null;
  }

  private drawBall(s: BowlingState) {
    if (s.ballMode === "hand") return; // drawn in the bowler's hand
    if (s.ballMode === "held") {
      // Same catcher as index.ts: the dismissing fielder, otherwise the keeper (index 0).
      const o = s.outcome;
      const i = o?.kind === "out" && (o.fielder ?? -1) >= 0 ? o.fielder! : 0;
      const id = FIELDERS[i]?.keeper ? "keeper" : `f${i}`;
      if (this.sc.handOf(id, this.hand, true)) { this.sc.setBall(true, this.hand.x, this.hand.y, this.hand.z); return; }
      this.sc.setBall(false);
      return;
    }
    const b = this.ballWorld(s);
    if (!b) { this.sc.setBall(false); return; }
    this.sc.setBall(true, b.x, b.y, b.z, { trail: true, spin: 0.4, trailColor: s.ballMode === "free" ? "#ffd0b8" : "#ffffff" });
  }

  private drawPitchAids(s: BowlingState, now: number) {
    const aiming = s.phase === "plan" || s.phase === "runup";
    this.sc.setZones(aiming ? this.zones : null, s.phase === "plan" ? 1 : 0.5);
    if (!aiming) { this.sc.setMarker(false); this.sc.setPath(null); return; }
    const info = TYPE_INFO[s.type];
    const z = STUMPS_Z - s.marker.L;
    const pulse = s.phase === "plan" ? 0.5 + 0.5 * Math.sin(now * 5) : 0;
    // The scatter ellipse spans (z) more than its game radius because the mark is seen along the pitch.
    this.sc.setMarker(true, -s.marker.x, zToY(z), info.color, [0.22 * info.scatter, 1.0 * info.scatter], pulse);
    if (s.cfg.showPath) {
      const key = `${s.type}|${s.dirs[s.type]}|${s.marker.x.toFixed(3)}|${s.marker.L.toFixed(3)}`;
      if (key !== this.pathKey) {
        this.pathKey = key;
        const p = makePath(s.type as DType, s.dirs[s.type], s.marker.x, s.marker.L, 0);
        this.pathPts = [];
        for (let zz = 6; zz <= STUMPS_Z + 0.001; zz += 0.45) { const b = ballAt(p, zz); this.pathPts.push({ x: -b.x, y: zToY(zz), z: 0.03 }); }
      }
      this.sc.setPath(this.pathPts);
    } else this.sc.setPath(null);
  }

  private drawStumps(s: BowlingState, now: number) {
    if (this.stumpsAt >= 0) {
      const b = s.path ? ballAt(s.path, STUMPS_Z) : { x: 0 };
      const wx = -b.x;
      this.sc.setStumps(0, now - this.stumpsAt, -1, wx > 0.05 ? 1 : wx < -0.05 ? -1 : 0, 0x77aa ^ (s.legal * 131));
    } else this.sc.setStumps(0, null);
    this.sc.setStumps(1, null);
  }

  /* ---------------------------------------------------------------- cameras */

  private direct(s: BowlingState, now: number) {
    const sc = this.sc;
    const o = s.outcome;
    // Aiming camera: high over the bowler's end so the 0–12 m in front of the stumps fills the middle of the
    // screen (the mark is dragged there); the run-up pulls back to the TV angle behind the bowler's arm.
    const aimCam = (cut: boolean) => sc.cameraCustom([0.3, 23.5, 7.6], [0, 5.4, 0], 30, cut);
    const bowlerEnd = (cut: boolean) => sc.cameraCustom([0.4, STUMPS_Z + 15.5, 6.4], [0, 7.2, 0], 25, cut);
    if (s.phase === "plan") { aimCam(s.legal === 0 && s.pt < 0.05); return; }
    if (s.phase === "runup" || (s.phase === "live" && s.ballMode === "delivery")) {
      // Gently push in towards the striker while the ball is in the air.
      const t = this.releaseAt >= 0 ? clamp((now - this.releaseAt) / 0.8, 0, 1) : 0;
      sc.cameraCustom([0.4, STUMPS_Z + 15.5 - 3 * t, 6.4 - 1.2 * t], [0, 7.2 - 3.2 * t, 0.2 * t], 25, false);
      return;
    }
    if (!o) { bowlerEnd(false); return; }
    if (o.kind === "out") {
      if (o.dismissal === "bowled") { sc.camera(this.stumpsAt >= 0 && now - this.stumpsAt < 1.3 ? "wicket" : "celebration", this.stumpsAt >= 0 && now - this.stumpsAt < 1.3 ? "stumps0" : "bowler", true); return; }
      if (o.dismissal === "lbw") { sc.camera(s.appeal >= 0 ? "celebration" : "batter", s.appeal >= 0 ? "bowler" : "striker", true); return; }
      const fi = o.fielder ?? (o.dismissal === "caughtBehind" ? 0 : -1);
      if (fi >= 0 && s.ballMode === "held") { sc.camera("celebration", FIELDERS[fi]?.keeper ? "keeper" : `f${fi}`, true); return; }
      sc.camera("ball", "ball");
      return;
    }
    if (o.kind === "runs" && o.runs >= 4) { sc.camera("ball", "ball"); return; }
    if (o.kind === "runs" && s.ballMode === "free") { sc.camera("batter", "striker"); return; }
    bowlerEnd(false);
  }

  dispose() { this.sc.dispose(); }
}

export function createBowlingView(host: HTMLElement, o: ViewOptions): BowlingView { return new BowlingView(host, o); }

export { BAT_Z, KEEPER_Z };
