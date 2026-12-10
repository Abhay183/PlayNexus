/**
 * Boundary Blitz – 3D broadcast presentation (three.js, lazily loaded).
 *
 * Reads the game state every frame and shows it in the league's procedural stadium: behind-the-bowler TV
 * camera, the CPU bowler's run-up / delivery stride / release synced to the game's release moment, the ball
 * on the game's own trajectory (seam, shadow, trail), shot animations per stroke timed to the player's swing,
 * batters running the runs the game awarded, fielders chasing / catching / throwing at the game's decided
 * moments, umpire signals, broken stumps and a ball-follow camera on big hits. It never changes the game:
 * every position and outcome comes from rules.ts / index.ts.
 */
import { GameScene3D, type Kit } from "../cricket3d/game-scene";
import { groundToWorld, type GroundShape } from "../cricket3d/ground";
import type { View3D, ViewOptions } from "../cricket3d/host";
import { clamp, clipDuration, clipMark, faceTo, Mover, newPose, smooth } from "../cricket3d/motion";
import { BOUND_A, BOUND_B, CONTACT_Y, GROUND_CY, REL_Y, SWING_LAG, ballAt, pathAt, stumpsTime, type Length } from "./rules";
import { BATTER, RUNUP_T, SIM_SPEED } from "./timing";
import type { BattingState } from "./index";

/** Fictional kits (no real teams): the player's side in teal, the CPU side in crimson. */
export const KIT_BAT: Kit = { primary: "#0E7C66", secondary: "#EAFBF6", accent: "#1FD1A5", short: "BLZ", name: "Blitz XI" };
export const KIT_BOWL: Kit = { primary: "#B3243A", secondary: "#F2F4F8", accent: "#FF6B4A", short: "CPU", name: "Night Hawks" };

const GROUND: GroundShape = { cy: GROUND_CY, ax: BOUND_A, by: BOUND_B };
const STRIKER_YAW = Math.PI / 2;
const NS_HOME = { x: 1.2, y: 19.6 };
const MARK = { x: 0.35, y: 28.3 };
const PRE_STRIDE = { x: 0.05, y: 20.3 };
const RELEASE_ROOT = { x: -0.1, y: 18.9 };
const STRIDE_AT = RUNUP_T - 0.45; // bowlPace's release mark is 0.45 s into the clip
const UMP_BOWL = { x: -0.6, y: 22.5 };
const UMP_LEG = { x: -21, y: 1.1 };
const LANE = { striker: -0.95, nonStriker: 0.95 };
const ENDS = [1.0, 19.1];

function shotClip(dir: number, loft: boolean, len: Length): string {
  if (len === "short" || len === "bouncer") return dir < -0.25 ? "pull" : dir > 0.25 ? "cut" : loft ? "loft" : "drive";
  if (loft) return "loft";
  return "drive";
}

interface BallMemo {
  tRunup: number;
  tRelease: number;
  tPress: number;
  tContact: number;
  tKnock: number;
  bounced: boolean;
  contactFx: boolean;
  stumpsFx: boolean;
  banner: unknown;
  chase4: number;
  aim: number;
  shot: string;
}

export class BattingView implements View3D<BattingState> {
  private sc: GameScene3D;
  private pose = newPose();
  private movers = new Map<string, Mover>();
  private last = -1;
  private lastW = 0;
  private lastH = 0;
  private prevPhase = "";
  private m: BallMemo = this.memo();
  private w = { x: 0, y: 0 };
  private hand = { x: 0, y: 0, z: 0 };
  private reduced: boolean;
  private screenKey = "";

  constructor(host: HTMLElement, o: ViewOptions) {
    this.reduced = o.reducedMotion;
    this.sc = new GameScene3D(host, { quality: o.quality, reducedMotion: o.reducedMotion, night: true, batting: KIT_BAT, bowling: KIT_BOWL, onContextLost: o.onContextLost, league: { name: "Boundary Blitz Night Series", short: "BLZ" } });
    this.sc.camera("broadcast", undefined, true);
  }

  private memo(): BallMemo {
    return { tRunup: -1, tRelease: -1, tPress: -1, tContact: -1, tKnock: -1, bounced: false, contactFx: false, stumpsFx: false, banner: null, chase4: -1, aim: 0, shot: "drive" };
  }

  private mover(id: string): Mover {
    let m = this.movers.get(id);
    if (!m) { m = new Mover(id); this.movers.set(id, m); }
    return m;
  }

  private world(x: number, y: number) { return groundToWorld(GROUND, x, y, this.w); }

  stats() { return this.sc.stats(); }

  frame(s: BattingState, time: number) {
    const dt = this.last < 0 ? 0 : Math.max(0, time - this.last);
    const cw = this.sc.canvas.clientWidth, ch = this.sc.canvas.clientHeight;
    const resized = cw !== this.lastW || ch !== this.lastH;
    this.lastW = cw; this.lastH = ch;
    if (dt === 0 && this.last >= 0 && !resized) return; // paused / not started: keep the last frame
    this.last = time;
    this.bookkeep(s, time);
    this.drawActors(s, time, dt);
    this.drawBall(s, time);
    this.drawStumps(s, time);
    this.direct(s, time);
    this.crowd(s);
    const key = `${s.runs}/${s.wkts}/${s.balls}`;
    if (key !== this.screenKey) {
      this.screenKey = key;
      const legal = Math.min(s.balls, 18);
      const need = Math.max(0, s.cfg.target - s.runs);
      this.sc.setBigScreen(`BLZ ${s.runs}/${s.wkts}  ·  ${Math.floor(legal / 6)}.${legal % 6} OV  ·  ${need > 0 ? `NEED ${need}` : "WON"}`);
    }
    this.sc.render(dt * 1000, resized);
  }

  /* ---------------------------------------------------------------- per-ball bookkeeping */

  private bookkeep(s: BattingState, time: number) {
    if (s.phase !== this.prevPhase) {
      if (s.phase === "ready") { this.m = this.memo(); this.sc.resetTrail(); }
      if (s.phase === "runup") this.m.tRunup = time - s.pt;
      if (s.phase === "ball") this.m.tRelease = time - s.pt;
      if (s.phase === "shot") this.m.tContact = time - s.pt / 1;
      this.prevPhase = s.phase;
    }
    const m = this.m;
    if (s.phase === "ball" && s.swingAt >= 0 && m.tPress < 0) {
      m.tPress = time - (s.pt - s.swingAt);
      m.shot = shotClip(s.dir, s.loft, s.del.length);
      m.aim = s.dir;
    }
    if (s.phase === "shot" && s.shot?.path && m.tContact >= 0) {
      // Bend the follow-through towards where the ball actually went.
      const th = Math.atan2(s.shot.path.dx, s.shot.path.dy);
      m.aim += (clamp(th / (68 * Math.PI / 180), -1, 1) - m.aim) * 0.25;
    }
    if (s.knock > 0 && m.tKnock < 0) m.tKnock = time - (s.knock - 0.001);
  }

  /* ---------------------------------------------------------------- actors */

  private drawActors(s: BattingState, time: number, dt: number) {
    this.drawStriker(s, time, dt);
    this.drawNonStriker(s, time, dt);
    this.drawBowler(s, time, dt);
    this.drawField(s, time, dt);
    // Umpires.
    const ev = s.shot?.event;
    const applied = s.applied && ev;
    let sig = "", sigT = 0;
    if (applied && (s.phase === "shot" || s.phase === "result" || s.phase === "finish")) {
      const o = ev.outcome;
      sig = o === "six" ? "sigSix" : o === "four" ? "sigFour" : o === "wide" ? "sigWide" : o === "caught" ? "sigOut" : "";
      sigT = (s.phase === "result" ? s.pt + 0.2 : 0.1) + (o === "caught" ? 0 : 0);
    }
    const watching = s.phase === "runup" || s.phase === "ball";
    const ub = this.mover("umpBowl");
    ub.update(UMP_BOWL.x, UMP_BOWL.y, dt, Math.PI);
    ub.pose(this.pose, sig || (watching ? "umpWatch" : "umpIdle"), sig ? sigT : time, { now: time, forceClip: true });
    this.sc.place("umpBowl", "umpire", "umpire", this.pose, UMP_BOWL.x, UMP_BOWL.y, Math.PI, false, "ump1");
    const ul = this.mover("umpLeg");
    ul.update(UMP_LEG.x, UMP_LEG.y, dt, Math.PI / 2);
    ul.pose(this.pose, "umpIdle", time, { now: time, forceClip: true });
    this.sc.place("umpLeg", "umpire", "umpire", this.pose, UMP_LEG.x, UMP_LEG.y, Math.PI / 2, false, "ump2");
  }

  /** Run plan for the batters (outcome "runs"): which end each is at, by time since contact. */
  private runPos(s: BattingState, time: number, who: "striker" | "nonStriker"): { x: number; y: number; running: boolean } | null {
    const ev = s.shot?.event;
    if (!ev || ev.outcome !== "runs" || ev.runs <= 0 || this.m.tContact < 0) return null;
    if (s.phase !== "shot" && s.phase !== "result") return null;
    const n = ev.runs;
    const tDoneReal = ev.tDone / SIM_SPEED;
    const start = 0.42;
    const runDur = Math.max(0.9, (tDoneReal - start - 0.05) / n);
    const tau = time - this.m.tContact - start;
    const startEnd = who === "striker" ? 0 : 1;
    const lane = who === "striker" ? LANE.striker : LANE.nonStriker;
    if (tau < 0) return null;
    const k = Math.min(n, Math.floor(tau / runDur));
    const frac = k >= n ? 0 : smooth((tau - k * runDur) / runDur);
    const from = (startEnd + k) % 2, to = (startEnd + k + 1) % 2;
    const y = k >= n ? ENDS[(startEnd + n) % 2] : ENDS[from] + (ENDS[to] - ENDS[from]) * frac;
    return { x: lane, y, running: k < n };
  }

  private drawStriker(s: BattingState, time: number, dt: number) {
    const m = this.m;
    const mv = this.mover("striker");
    const ev = s.shot?.event;
    const run = this.runPos(s, time, "striker");
    let x = BATTER.x, y = BATTER.y, yaw = STRIKER_YAW;
    let clip = "stance", ct = time, aim = 0, force = true, upper: string | undefined;
    const out = ev && (ev.outcome === "bowled" || ev.outcome === "caught") && s.applied;
    if (s.phase === "runup") {
      const t0 = RUNUP_T - 0.42;
      if (s.pt >= t0) { clip = "trigger"; ct = s.pt - t0; }
    } else if (s.phase === "ball" || s.phase === "shot" || s.phase === "result" || s.phase === "finish") {
      if (m.tPress >= 0) {
        clip = m.shot;
        aim = m.aim;
        const mark = clipMark(clip);
        const c = time - m.tPress;
        ct = c < SWING_LAG ? mark - 0.18 + (c / SWING_LAG) * 0.18 : mark + (c - SWING_LAG);
      } else if (s.phase === "ball") {
        const T = s.del.T;
        if (s.pt < T - 0.1) { clip = "trigger"; ct = 0.5 + (s.pt); } else { clip = "leave"; ct = s.pt - (T - 0.1); }
      } else { clip = "leave"; ct = 0.4 + (time - (m.tRelease + s.del.T)); }
      const done = ct > clipDuration(clip) + 0.15;
      if (run) {
        x = run.x; y = run.y;
        if (run.running || mv.speed > 0.6) { force = false; upper = "runCarry"; clip = "groundBat"; ct = 0.6; }
        else { clip = "nsIdle"; ct = time; yaw = y > 10 ? Math.PI : 0; }
      } else if (out && (done || m.tPress < 0)) {
        clip = "dismissed"; ct = time - (m.tKnock >= 0 ? m.tKnock : m.tContact >= 0 ? m.tContact + 0.8 : time - 0.1);
      } else if (ev && (ev.outcome === "four" || ev.outcome === "six") && s.applied && done) {
        clip = "batCelebrate"; ct = Math.min(1.2, (time - m.tContact) - clipDuration(m.shot));
      } else if (done && m.tPress >= 0) {
        // Back to the crease stance after the follow-through.
        clip = "stance"; ct = time;
      }
      if (s.phase === "finish") {
        if (s.won) { clip = "batCelebrate"; ct = Math.min(1.2, s.pt); } else if (!out) { clip = "dismissed"; ct = Math.min(1.4, s.pt); }
        force = true;
      }
    }
    if (run && (run.running || mv.speed > 0.6)) yaw = mv.yaw;
    mv.update(x, y, dt, yaw);
    mv.pose(this.pose, clip, ct, { aim, now: time, forceClip: force, upper });
    this.sc.place("striker", "batter", "batting", this.pose, mv.x, mv.y, force ? yaw : mv.yaw, false, "bat-1");
  }

  private drawNonStriker(s: BattingState, time: number, dt: number) {
    const mv = this.mover("nonStriker");
    const run = this.runPos(s, time, "nonStriker");
    let x = NS_HOME.x, y = NS_HOME.y, yaw = Math.PI;
    const ct = time;
    let clip = "nsIdle", force = true, upper: string | undefined;
    if (s.phase === "runup") {
      const k = smooth((s.pt - 0.6) / 0.85);
      y = NS_HOME.y - 1.6 * k;
      if (k > 0 && k < 1) { force = false; upper = "backUp"; }
      clip = "backUp";
    } else if (s.phase === "ball") { y = NS_HOME.y - 1.6; clip = "backUp"; }
    else if (run) {
      x = run.x; y = run.y;
      if (run.running || mv.speed > 0.6) { force = false; upper = "runCarry"; clip = "groundBat"; }
      else { yaw = y > 10 ? Math.PI : 0; }
    } else if ((s.phase === "shot" || s.phase === "result") && s.shot) { y = NS_HOME.y - 1.6; clip = "backUp"; }
    mv.update(x, y, dt, yaw);
    mv.pose(this.pose, clip, ct, { now: time, forceClip: force, upper });
    this.sc.place("nonStriker", "batter", "batting", this.pose, mv.x, mv.y, force ? yaw : mv.yaw, false, "bat-2");
  }

  private drawBowler(s: BattingState, time: number, dt: number) {
    const bi = s.field.length - 1;
    const mv = this.mover("bowler");
    const yaw = Math.PI;
    let x = MARK.x, y = MARK.y, clip = "idle", ct = time, force = true;
    if (s.phase === "ready") { /* at the top of the mark */ }
    else if (s.phase === "runup") {
      if (s.pt < STRIDE_AT) {
        const k = s.pt / STRIDE_AT;
        x = MARK.x + (PRE_STRIDE.x - MARK.x) * k;
        y = MARK.y + (PRE_STRIDE.y - MARK.y) * k;
        force = false;
      } else {
        const k = smooth((s.pt - STRIDE_AT) / 0.45);
        x = PRE_STRIDE.x + (RELEASE_ROOT.x - PRE_STRIDE.x) * k;
        y = PRE_STRIDE.y + (RELEASE_ROOT.y - PRE_STRIDE.y) * k;
        clip = "bowlPace"; ct = s.pt - STRIDE_AT;
      }
    } else if (s.phase === "ball" && s.pt < 0.65) {
      const f = s.field[bi];
      const k = smooth(s.pt / 0.9);
      x = RELEASE_ROOT.x + (f.x - RELEASE_ROOT.x) * k;
      y = RELEASE_ROOT.y + (f.y - RELEASE_ROOT.y) * k;
      clip = "bowlPace"; ct = 0.45 + s.pt;
    } else {
      // Follow-through done: the bowler fields like everyone else.
      this.drawFielder(s, bi, time, dt, "bowler", "bowler");
      return;
    }
    mv.update(x, y, dt, yaw, yaw);
    mv.pose(this.pose, clip, ct, { now: time, forceClip: force });
    this.sc.place("bowler", "bowler", "bowling", this.pose, mv.x, mv.y, force ? yaw : mv.yaw, false, "bowl-1");
    if (s.phase === "ready" || s.phase === "runup") {
      if (this.sc.handOf("bowler", this.hand, false)) this.sc.setBall(true, this.hand.x, this.hand.y, this.hand.z);
    }
  }

  private drawField(s: BattingState, time: number, dt: number) {
    const bi = s.field.length - 1;
    // Visual-only chase for fours (the rules have no chaser): the nearest outfielder runs after the ball.
    const ev = s.shot?.event;
    if (ev && ev.outcome === "four" && this.m.chase4 < 0 && s.shot?.path) {
      let best = -1, bd = Infinity;
      s.field.forEach((f, i) => { if (i === bi || f.name === "keeper") return; const d = Math.hypot(f.x - ev.at.x, f.y - ev.at.y); if (d < bd) { bd = d; best = i; } });
      this.m.chase4 = best >= 0 && bd < 45 ? best : -2;
    }
    for (let i = 0; i < s.field.length; i++) {
      if (i === bi) continue;
      const keeper = s.field[i].name === "keeper";
      this.drawFielder(s, i, time, dt, keeper ? "keeper" : `f${i}`, keeper ? "keeper" : "fielder");
    }
  }

  private drawFielder(s: BattingState, i: number, time: number, dt: number, id: string, kind: "fielder" | "keeper" | "bowler") {
    const mv = this.mover(id);
    const f = s.fpos[i] ?? s.field[i];
    let gx = f.x, gy = f.y;
    const sh = s.shot, ev = sh?.event;
    const st = s.st;
    const live = (s.phase === "shot" || s.phase === "result") && ev;
    const ball = s.phase === "ball" || live ? this.ballGame(s) : null;
    let clip = kind === "keeper" ? "keep" : kind === "bowler" ? "ready" : "ready", ct = time, force = false;
    let face: number | undefined;
    // Visual chase on a four.
    if (live && ev.outcome === "four" && this.m.chase4 === i && sh?.path) {
      const k = smooth((st - 0.3) / Math.max(0.4, ev.tEvent - 0.3));
      const tx = ev.at.x - (ev.at.x - f.x) * 0.06, ty = ev.at.y - (ev.at.y - f.y) * 0.06;
      gx = f.x + (tx - f.x) * k * 0.92; gy = f.y + (ty - f.y) * k * 0.92;
      if (st > ev.tEvent) { clip = "slide"; ct = (st - ev.tEvent) / SIM_SPEED; force = true; }
    }
    if (live && ev.fielder === i) {
      const catchAt = ev.outcome === "caught" ? ev.tEvent : ev.dropped && sh?.path ? sh.path.tEnd : -1;
      if (catchAt >= 0) {
        const b = sh?.path ? pathAt(sh.path, catchAt) : { z: 0.8 };
        const high = b.z > 1.9;
        const reach = Math.hypot(ev.at.x - (s.field[i].x), ev.at.y - (s.field[i].y));
        const dive = !high && reach > 3.2 && ev.outcome === "caught";
        const cclip = kind === "keeper" ? "keepTake" : dive ? "diveRight" : high ? "catchHigh" : "catch";
        const cs = catchAt - clipMark(cclip) * SIM_SPEED;
        if (st >= cs) { clip = cclip; ct = (st - cs) / SIM_SPEED; force = true; }
      }
      if (ev.outcome !== "caught" && sh?.path) {
        // Fielded: pick up, then throw to the keeper.
        if (st >= ev.tEvent - 0.3 && st < ev.tEvent + 0.1) { clip = "pickup"; ct = (st - (ev.tEvent - 0.3)) / SIM_SPEED; force = true; }
        else if (st >= ev.tEvent + 0.1) { clip = "throw"; ct = 0.42 + (st - (ev.tEvent + 0.25)) / SIM_SPEED; force = true; face = faceTo(gx, gy, 0, -2.5); }
      }
      if (kind === "keeper" && !sh?.path && ev.outcome === "caught") { clip = "keepTake"; ct = Math.max(0, (s.phase === "result" ? 0.5 + s.pt : s.pt) - 0.1); force = true; }
    }
    // Keeper takes deliveries the batter missed, and the throw-ins.
    if (kind === "keeper") {
      if (s.phase === "ball" && s.contactAt < 0) {
        const tArr = s.del.T * 1.2;
        if (s.pt > tArr - 0.25) { clip = "keepTake"; ct = s.pt - tArr + 0.25; force = true; }
      } else if (s.phase === "result" && !sh?.path && ev && ev.outcome !== "caught" && ev.outcome !== "bowled") { clip = "keepTake"; ct = 0.25 + s.pt + 0.1; force = true; }
      else if (live && sh?.path && ev.outcome !== "caught" && ev.outcome !== "four" && ev.outcome !== "six" && st > ev.tDone - 0.25) { clip = "keepTake"; ct = (st - (ev.tDone - 0.25)) / SIM_SPEED; force = true; }
      else if (live && ev.fielder !== i) { clip = "ready"; }
    }
    if (s.phase === "finish" && kind !== "keeper") { clip = s.won ? "ready" : "celebrate"; ct = s.pt; force = true; }
    if (live && ev.outcome === "caught" && st > ev.tEvent + 0.5 && ev.fielder === i) { clip = "celebrate"; ct = st - ev.tEvent; force = true; }
    if (live && (ev.outcome === "bowled") && kind === "bowler" && s.applied) { clip = "celebrate"; ct = s.phase === "result" ? s.pt : 0; force = true; }
    const w = this.world(gx, gy);
    if (face === undefined) face = ball ? faceTo(w.x, w.y, ball.x, ball.y) : kind === "keeper" ? 0 : faceTo(w.x, w.y, 0, 10);
    mv.update(w.x, w.y, dt, face);
    mv.pose(this.pose, clip, ct, { now: time, forceClip: force });
    this.sc.place(id, kind, "bowling", this.pose, mv.x, mv.y, mv.yaw, false, `fld-${i}`);
  }

  /* ---------------------------------------------------------------- ball */

  /** Ball in world coordinates (from the game's own ball model), or null. */
  private ballGame(s: BattingState): { x: number; y: number; z: number } | null {
    const b = s.ball3d;
    if (!b) return null;
    const near = s.phase === "ball";
    if (near) return b;
    const w = this.world(b.x, b.y);
    return { x: w.x, y: w.y, z: b.z };
  }

  private drawBall(s: BattingState, time: number) {
    if (s.phase === "ready" || s.phase === "runup") return; // in the bowler's hand (drawBowler)
    const m = this.m;
    const ev = s.shot?.event;
    // Caught: the ball sits in the catcher's hands.
    if (ev && ev.outcome === "caught" && (s.phase === "result" || s.phase === "finish" || (s.phase === "shot" && s.st >= ev.tEvent))) {
      const id = ev.fielder === s.field.length - 1 ? "bowler" : s.field[ev.fielder]?.name === "keeper" ? "keeper" : `f${ev.fielder}`;
      if (ev.fielder >= 0 && this.sc.handOf(id, this.hand, true)) { this.sc.setBall(true, this.hand.x, this.hand.y, this.hand.z); return; }
    }
    const b = this.ballGame(s);
    if (!b) {
      // Taken by the keeper (miss / wide) or back in his gloves after a throw.
      if (s.phase === "result" || s.phase === "ball" || s.phase === "shot") {
        if ((!ev || ev.outcome === "dot" || ev.outcome === "wide" || ev.outcome === "runs") && this.sc.handOf("keeper", this.hand, true)) { this.sc.setBall(true, this.hand.x, this.hand.y, this.hand.z); return; }
      }
      this.sc.setBall(false);
      return;
    }
    const hit = s.phase === "shot" || (s.phase === "result" && !!s.shot?.path);
    this.sc.setBall(true, b.x, b.y, Math.max(0.036, b.z), { trail: true, spin: 0.35, trailColor: hit ? "#7CF5D6" : "#ffffff" });
    // Bounce dust, contact sparks.
    if (s.phase === "ball" && !m.bounced && s.pt >= s.del.T * ((REL_Y - s.del.yb) / (REL_Y - CONTACT_Y))) {
      m.bounced = true;
      if (s.del.length !== "yorker") this.sc.burst(ballAt(s.del, s.pt).x, s.del.yb, 0.02, "#d8be8a", 10, 1.6, 0.9);
    }
    if (s.phase === "shot" && !m.contactFx) {
      m.contactFx = true;
      const c = s.contactPos;
      const perfect = s.shot?.contact === "perfect";
      this.sc.burst(c.x, c.y, c.z, perfect ? "#ffe9a8" : "#ffffff", perfect ? 22 : 10, perfect ? 3.2 : 2, 1.6);
    }
    void time;
  }

  private drawStumps(s: BattingState, time: number) {
    const m = this.m;
    if (s.knock > 0 && m.tKnock >= 0) {
      const since = time - m.tKnock;
      const x = ballAt(s.del, stumpsTime(s.del)).x;
      const struck = x > 0.05 ? 1 : x < -0.05 ? -1 : 0;
      this.sc.setStumps(0, Math.max(0, since), -1, struck, 0x5eed ^ (s.balls * 977));
      if (!m.stumpsFx) { m.stumpsFx = true; this.sc.burst(0, 0, 0.6, "#f2e2bc", 24, 3, 2.2); }
    } else this.sc.setStumps(0, null);
    this.sc.setStumps(1, null);
  }

  /* ---------------------------------------------------------------- broadcast direction */

  private direct(s: BattingState, time: number) {
    const sc = this.sc;
    const m = this.m;
    const ev = s.shot?.event;
    if (s.phase === "ready" || s.phase === "runup" || s.phase === "ball") {
      if (m.tKnock >= 0) { sc.camera("wicket", "stumps0", true); return; }
      sc.camera("broadcast", undefined, s.phase === "ready" && s.pt < 0.05);
      return;
    }
    if (s.phase === "finish") {
      sc.camera("celebration", s.won ? "striker" : "bowler", s.pt < 0.05);
      return;
    }
    if (!ev) { sc.camera("broadcast"); return; }
    const sinceContact = m.tContact >= 0 ? time - m.tContact : 0;
    const o = ev.outcome;
    if (o === "bowled") {
      const since = m.tKnock >= 0 ? time - m.tKnock : 0;
      if (since < 1.4) sc.camera("wicket", "stumps0", true);
      else sc.camera("celebration", "bowler", true);
      return;
    }
    if (o === "caught") {
      const id = ev.fielder === s.field.length - 1 ? "bowler" : s.field[ev.fielder]?.name === "keeper" ? "keeper" : `f${ev.fielder}`;
      const caught = s.phase === "result" || s.st >= ev.tEvent;
      if (!s.shot?.path) { if (sinceContact > 0.35 || s.phase === "result") sc.camera("celebration", id, true); return; }
      if (caught && (s.phase === "result" ? true : s.st >= ev.tEvent + 0.25)) sc.camera("celebration", id, true);
      else if (sinceContact > 0.25) sc.camera("ball", "ball");
      return;
    }
    if (o === "wide" || o === "dot" && !s.shot?.path) { sc.camera("broadcast"); return; }
    const path = s.shot?.path;
    if (!path) { sc.camera("broadcast"); return; }
    const far = path.air ? path.vh * path.tLand > 22 : path.vh > 18;
    if (o === "four") {
      if (s.st > ev.tEvent - 0.7 || s.phase === "result") sc.camera("boundary", "ball", true);
      else if (sinceContact > 0.25) sc.camera("ball", "ball");
      return;
    }
    if (o === "six") {
      if (s.phase === "result" && s.pt > 0.7) sc.camera("celebration", "striker", true);
      else if (sinceContact > 0.2) sc.camera("ball", "ball");
      return;
    }
    // Runs / dot off the bat: follow the ball while it travels, back to the main camera once it's thrown in.
    if (far && sinceContact > 0.25 && s.st < ev.tEvent + 0.3) sc.camera("ball", "ball");
    else if (s.st >= ev.tEvent + 0.3 && ev.runs > 0) sc.camera("side", undefined);
    else if (s.st >= ev.tEvent + 0.3) sc.camera("broadcast");
  }

  private crowd(s: BattingState) {
    const b = s.banner;
    if (b === this.m.banner || !b) return;
    this.m.banner = b;
    const o = s.shot?.event.outcome;
    if (o === "six") this.sc.cheer(1, true);
    else if (o === "four") this.sc.cheer(0.75);
    else if (o === "caught" || o === "bowled") this.sc.cheer(0.6);
    if (s.won) this.sc.cheer(1, true);
  }

  groundAt() { return null; }

  dispose() { this.sc.dispose(); }
}

export function createBattingView(host: HTMLElement, o: ViewOptions): BattingView { return new BattingView(host, o); }
