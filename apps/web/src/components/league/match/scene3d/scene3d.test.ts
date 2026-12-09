/**
 * Unit tests for the pure parts of the 3D match scene (physics, choreographer, animation evaluation).
 * The web app has no test runner, so these use Node's built-in runner via the API's tsx loader:
 *   cd apps/api && node --import tsx --test ../web/src/components/league/match/scene3d/scene3d.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIPS, clipMark, newPose, P, sampleClip } from "./anim";
import { buildIdle, buildTimeline, fielderHomes, nearestFielder, sameDelivery, type Timeline } from "./choreographer";
import { evalTrack } from "./evaluate";
import { mulberry, type V3 } from "./math";
import { planDelivery, sampleBall } from "./physics";
import { findSamples, type SampleBall } from "./samples";
import { BOUNDARY_R, CONTACT_Y, PITCH_LEN, flightMs, fromCentre } from "./world";

const samples: SampleBall[] = findSamples(100);
const byKey = (k: string) => { const s = samples.find((x) => x.key === k); assert.ok(s, `sample ${k} found`); return s!; };
const full = (s: SampleBall, extra: Partial<Parameters<typeof buildTimeline>[0]> = {}) => buildTimeline({ delivery: s.event.delivery, ctx: s.ctx, event: s.event, next: s.next ?? undefined, ...extra });

test("real engine samples cover every sequence kind", () => {
  for (const k of ["dot-defend", "dot-beaten", "runs-1", "runs-2", "runs-3", "four", "six", "wide", "noball", "byes", "leg-byes", "bowled", "caught-deep", "caught-dive", "caught", "caught-keeper", "lbw", "stumped", "run-out", "hit-wicket"]) byKey(k);
});

test("BallPhysics: delivery plan is deterministic and arrives at the bat line on time", () => {
  const d = byKey("four").event.delivery;
  const a = planDelivery(d, { off: 1, arm: "R", spin: false, rnd: mulberry(42) });
  const b = planDelivery(d, { off: 1, arm: "R", spin: false, rnd: mulberry(42) });
  assert.deepEqual(a, b);
  assert.equal(a.flight, flightMs(d.speed));
  const out: V3 = [0, 0, 0];
  const res = { visible: false, held: null as string | null, seg: -1 };
  sampleBall(a.segs, a.flight, out, res);
  assert.ok(Math.abs(out[1] - CONTACT_Y) < 1e-6, "y at the bat line");
  assert.ok(Math.abs(out[0] - a.arrive[0]) < 1e-6 && Math.abs(out[2] - a.arrive[2]) < 1e-6, "x/z at arrival");
  if (a.bounceAt !== null) { sampleBall(a.segs, a.bounceAt, out, res); assert.ok(out[2] < 0.05, "pitches on the ground"); }
});

test("BallPhysics: every timeline's ball path is continuous (no teleports between segments)", () => {
  const out: V3 = [0, 0, 0], prev: V3 = [0, 0, 0];
  const res = { visible: false, held: null as string | null, seg: -1 };
  for (const s of samples) {
    const tl = full(s);
    for (let i = 1; i < tl.ball.length; i++) {
      const a = tl.ball[i - 1], b = tl.ball[i];
      if (a.k === "held" || b.k === "held" || a.k === "hidden" || b.k === "hidden") continue;
      sampleBall([a], a.t1 - 1e-6, prev, res);
      sampleBall([b], b.t0, out, res);
      const gap = Math.hypot(out[0] - prev[0], out[1] - prev[1], out[2] - prev[2]);
      assert.ok(gap < 0.25, `${s.key}: segment ${i} gap ${gap.toFixed(2)} m`);
    }
  }
});

test("Choreographer is deterministic (replay = identical timeline)", () => {
  for (const s of samples) assert.deepEqual(full(s), full(s), s.key);
});

test("delivery part is identical before and after the result is known (no double bowl, no jump)", () => {
  for (const s of samples) {
    const pre = buildTimeline({ delivery: s.event.delivery, ctx: s.ctx });
    const post = full(s);
    assert.equal(pre.release, post.release);
    assert.equal(pre.arrive, post.arrive);
    // Ball identical up to arrival.
    const a: V3 = [0, 0, 0], b: V3 = [0, 0, 0];
    const r = { visible: false, held: null as string | null, seg: -1 };
    for (let t = pre.release; t <= pre.arrive; t += 25) {
      sampleBall(pre.ball, t, a, r); sampleBall(post.ball, t, b, r);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-9, `${s.key} @${t}`);
    }
    assert.ok(pre.pending && !post.pending);
  }
  assert.ok(sameDelivery(byKey("six").event.delivery, JSON.parse(JSON.stringify(byKey("six").event.delivery))));
});

test("timeline ordering: release < contact ≤ outcome ≤ umpire signal ≤ end", () => {
  for (const s of samples) {
    const tl = full(s);
    assert.ok(tl.release > 0 && tl.release < tl.arrive, `${s.key} release before arrival`);
    if (tl.contact !== null) assert.ok(tl.contact >= tl.arrive - 1, `${s.key} contact at arrival`);
    assert.ok(tl.outcome !== null && tl.outcome >= tl.arrive - 1, `${s.key} outcome after contact`);
    if (tl.signal !== null && s.key !== "noball") assert.ok(tl.signal >= tl.outcome! - 60, `${s.key} signal after outcome (${tl.signal} vs ${tl.outcome})`);
    assert.ok(tl.end >= (tl.signal ?? 0), `${s.key} ends after the signal`);
    const releaseCue = tl.cues.find((c) => c.cue === "release");
    assert.equal(releaseCue?.t, tl.release);
    for (let i = 1; i < tl.cams.length; i++) assert.ok(tl.cams[i].t >= tl.cams[i - 1].t);
  }
});

test("sequence lengths stay within limits (wickets ≈ ≤ 6.5 s from contact, others ≤ 6.5 s)", () => {
  for (const s of samples) {
    const tl = full(s);
    const after = tl.end - tl.arrive;
    const limit = s.key === "run-out" ? 9000 : 6600;
    assert.ok(after <= limit, `${s.key}: ${Math.round(after)} ms after contact`);
    assert.ok(tl.end - tl.release <= 11000, `${s.key} total`);
  }
});

test("overlay hooks: FOUR / SIX / WICKET / NEW_BATTER / WIDE / NO_BALL fire for the right events", () => {
  const kinds = (k: string) => full(byKey(k)).overlays.map((o) => o.kind);
  assert.ok(kinds("four").includes("FOUR"));
  assert.ok(kinds("six").includes("SIX"));
  assert.ok(kinds("wide").includes("WIDE"));
  const nb = kinds("noball");
  assert.ok(nb.includes("NO_BALL") && nb.includes("FREE_HIT"));
  for (const k of ["bowled", "caught-deep", "lbw", "stumped", "run-out", "hit-wicket"]) {
    const o = kinds(k);
    assert.ok(o.includes("WICKET") && o.includes("WALK_OFF"), k);
  }
  const b = full(byKey("bowled"));
  assert.ok(b.overlays.some((o) => o.kind === "NEW_BATTER" && o.payload.player), "new batter card with the incoming player");
  assert.ok(b.stumps.length === 1 && b.stumps[0].end === 0, "striker's stumps broken");
});

test("choreographer sends the nearest fielder after a boundary", () => {
  for (const k of ["four", "six"]) {
    const s = byKey(k);
    const tl = full(s);
    const fs = fielderHomes(s.ctx);
    const chaser = tl.tracks.find((t) => t.id === tl.chaser)!;
    const target = chaser.actions.find((a) => a.gait === "sprint")!.to;
    assert.equal(tl.chaser, nearestFielder(fs, target[0], target[1]).id, k);
  }
  const fs = fielderHomes(byKey("four").ctx);
  const f = fs[3];
  assert.equal(nearestFielder(fs, f.home[0] + 0.5, f.home[1]).id, f.id);
});

test("caught: the named fielder (from the event) makes the catch and holds the ball", () => {
  for (const k of ["caught-deep", "caught-dive", "caught", "caught-keeper", "caught-bowler"]) {
    const s = byKey(k);
    const tl = full(s);
    const held = tl.ball.find((b) => b.k === "held" && b.t0 >= tl.arrive);
    assert.ok(held && held.k === "held", k);
    const tr = tl.tracks.find((t) => t.id === held.actor)!;
    assert.equal(tr.player, s.event.wicket!.fielder, `${k}: catcher is ${s.event.wicket!.fielder}`);
  }
});

test("six lands beyond the rope; four crosses the rope along the ground", () => {
  const six = full(byKey("six"));
  const fly = six.ball.find((b) => b.k === "fly" && b.t0 === six.arrive);
  assert.ok(fly && fly.k === "fly");
  const out: V3 = [0, 0, 0];
  sampleBall([fly], fly.t1, out, { visible: false, held: null, seg: -1 });
  assert.ok(fromCentre(out[0], out[1]) > BOUNDARY_R + 5);
  const four = full(byKey("four"));
  const roll = four.ball.find((b) => b.k === "roll");
  assert.ok(roll && roll.k === "roll" && fromCentre(roll.p1[0], roll.p1[1]) > BOUNDARY_R);
});

test("run-out: the throw breaks the stumps at the end the victim runs to, just before the dive lands", () => {
  const s = byKey("run-out");
  const tl = full(s);
  assert.equal(tl.stumps.length, 1);
  const brk = tl.stumps[0];
  const victim = s.event.wicket!.batter === s.event.striker ? "striker" : "nonStriker";
  const tr = tl.tracks.find((t) => t.id === victim)!;
  const dive = tr.actions.find((a) => a.clip === "diveCrease")!;
  assert.ok(dive, "victim dives");
  assert.ok(Math.abs(dive.to[1] - (brk.end === 1 ? PITCH_LEN : 0)) < 2.5, "dives towards the broken end");
  assert.ok(Math.abs(brk.t - (dive.t + 150)) < 400, "throw arrives as the dive lands");
});

test("animation: clips sample deterministically, marks are inside the clips, evaluation never yields NaN", () => {
  for (const [name, def] of Object.entries(CLIPS)) {
    assert.ok(clipMark(name) <= def.dur, name);
    const a = sampleClip(name, def.dur * 0.37, newPose()), b = sampleClip(name, def.dur * 0.37, newPose());
    assert.deepEqual(a, b);
  }
  const pose = newPose(), root = { x: 0, y: 0, yaw: 0, hidden: false };
  for (const s of samples) {
    const tl: Timeline = full(s);
    for (const tr of tl.tracks) for (let t = 0; t <= tl.end; t += 97) {
      evalTrack(tr, t, pose, root);
      for (let i = 0; i < pose.length; i++) assert.ok(Number.isFinite(pose[i]), `${s.key} ${tr.id} ${i}`);
      assert.ok(Number.isFinite(root.x) && Number.isFinite(root.y) && Number.isFinite(root.yaw));
    }
  }
  // Release frame: the bowling arm is overhead (shoulder raise ≈ −π … −3.6) at the release time.
  const tl = full(byKey("four"));
  evalTrack(tl.tracks.find((t) => t.id === "bowler")!, tl.release, pose, root);
  assert.ok(pose[P.shFR] < -3.0 && pose[P.shFR] > -3.8, `arm at release ${pose[P.shFR]}`);
});

test("idle tableau keeps everyone at home", () => {
  const s = byKey("four");
  const idle = buildIdle(s.ctx);
  for (const tr of idle.tracks) assert.equal(tr.actions.length, 1);
  assert.equal(idle.pending, false);
});

/* ------------------------------------------------------------------ camera framing (broadcast polish) */

test("broadcast camera frames striker, keeper, slip and bowler's crease at 16:9, 16:10 and phone aspects", async () => {
  const THREE = await import("three");
  const { CameraDirector, fitFov } = await import("./camera3d");
  assert.equal(fitFov(20, 16 / 9), 20);
  assert.ok(fitFov(20, 390 / 844) > 20 && fitFov(20, 390 / 844) <= 70);
  for (const aspect of [16 / 9, 16 / 10, 844 / 390, 9 / 14, 390 / 844]) {
    for (const off of [1, -1]) {
      const d = new CameraDirector(aspect);
      d.set("broadcast", undefined, true);
      d.update(16, { ball: new THREE.Vector3(), ballVisible: false, actor: () => null, actorYaw: () => 0, stumps: (e) => new THREE.Vector3(0, e ? 20.12 : 0, 0.4), off });
      d.camera.updateMatrixWorld(true);
      const ndc = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(d.camera);
      const pts = { striker: ndc(-0.42 * off, 1.05, 1.8), strikerFeet: ndc(-0.42 * off, 1.05, 0), keeper: ndc(0.55 * off, -11.5, 0.9), slip: ndc(2.4 * off, -11.5, 1.2), slip2: ndc(3.5 * off, -11, 1.2), crease: ndc(0.4, 19, 0) };
      for (const [k, p] of Object.entries(pts)) assert.ok(Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.97, `${k} in frame at aspect ${aspect.toFixed(2)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
      // TV framing: bowler's crease near the bottom edge, the 22 yards fill about half the frame height.
      assert.ok(pts.crease.y < -0.7, `crease near the bottom at aspect ${aspect.toFixed(2)} (${pts.crease.y.toFixed(2)})`);
      const pitchSpan = (pts.strikerFeet.y - pts.crease.y) / 2;
      assert.ok(pitchSpan > (aspect >= 1.5 ? 0.52 : 0.38), `pitch span at aspect ${aspect.toFixed(2)} (${pitchSpan.toFixed(2)})`);
      // Striker ≥ 19 % of the frame height at 16:9 / wider, ≥ 14 % on narrower (phone portrait) canvases.
      const h = (pts.striker.y - pts.strikerFeet.y) / 2;
      assert.ok(h >= (aspect >= 16 / 9 - 1e-6 ? 0.19 : 0.14), `striker height at aspect ${aspect.toFixed(2)} (${h.toFixed(3)})`);
    }
  }
});
