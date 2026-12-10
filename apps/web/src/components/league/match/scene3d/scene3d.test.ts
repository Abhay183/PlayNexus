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

test("broadcast camera: striker, keeper, slip and the waiting bowler sit inside the HUD-safe band; stands at the top", async () => {
  const THREE = await import("three");
  const { CameraDirector, fitFov } = await import("./camera3d");
  assert.equal(fitFov(20, 16 / 9), 20);
  assert.ok(fitFov(20, 390 / 844) > 20 && fitFov(20, 390 / 844) <= 70);
  const SAFE = { none: { top: 0, bottom: 0 }, desktop: { top: 0.06, bottom: 0.14 }, phone: { top: 0.08, bottom: 0.25 }, landscape: { top: 0.1, bottom: 0.28 } };
  for (const [name, sa] of Object.entries(SAFE)) {
    for (const aspect of [16 / 9, 16 / 10, 844 / 390, 9 / 14, 390 / 844]) {
      for (const off of [1, -1]) {
        const d = new CameraDirector(aspect);
        d.setSafeArea(sa);
        assert.deepEqual(d.getSafeArea(), sa);
        d.set("broadcast", undefined, true);
        d.update(16, { ball: new THREE.Vector3(), ballVisible: false, actor: () => null, actorYaw: () => 0, stumps: (e) => new THREE.Vector3(0, e ? 20.12 : 0, 0.4), off });
        d.camera.updateMatrixWorld(true);
        const ndc = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(d.camera);
        const lo = -1 + 2 * sa.bottom, hi = 1 - 2 * sa.top;
        const tag = `${name} @ ${aspect.toFixed(2)} off ${off}`;
        const pts = {
          striker: ndc(-0.42 * off, 1.05, 1.8), strikerFeet: ndc(-0.42 * off, 1.05, 0), keeper: ndc(0.55 * off, -11.5, 0.9),
          slip: ndc(2.4 * off, -11.5, 1.2), bowlerHead: ndc(1.55 * off, PITCH_LEN + 2.3, 1.8),
        };
        for (const [k, p] of Object.entries(pts)) assert.ok(Math.abs(p.x) < 0.95 && p.y > lo && p.y < hi, `${k} inside the safe band (${tag}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
        // Horizon / far stand above the striker and still in frame (the "broadcast" look: stadium at the top).
        const stand = ndc(0, PITCH_LEN + 75, 10);
        assert.ok(stand.y > pts.striker.y && stand.y < 1, `far stand at the top (${tag}: ${stand.y.toFixed(2)})`);
        // Striker size: ≥ 12 % of the canvas at desktop 16:9-ish, ≥ 7 % on the tightest phone layouts.
        const h = (pts.striker.y - pts.strikerFeet.y) / 2;
        assert.ok(h >= (aspect >= 1.5 && sa.bottom <= 0.14 ? 0.12 : 0.07), `striker height (${tag}: ${h.toFixed(3)})`);
      }
    }
  }
});

test("safe-area lens: the safe fov maps exactly onto the band between the HUD insets", async () => {
  const { safeLens, ndcOfAngle, CameraDirector } = await import("./camera3d");
  for (const [top, bottom] of [[0, 0], [0.06, 0.14], [0.08, 0.25], [0.1, 0.28]]) {
    const fovSafe = 24;
    const L = safeLens(fovSafe, top, bottom);
    assert.ok(Math.abs(L.scale - (1 - top - bottom)) < 1e-9);
    assert.ok(L.fov >= fovSafe - 1e-9);
    // Rays at ±fovSafe/2 hit the safe band edges (NDC −1 + 2·bottom and 1 − 2·top).
    assert.ok(Math.abs(ndcOfAngle(fovSafe / 2, L.fov, L.offset) - (1 - 2 * top)) < 1e-6, `top edge ${top}/${bottom}`);
    assert.ok(Math.abs(ndcOfAngle(-fovSafe / 2, L.fov, L.offset) - (-1 + 2 * bottom)) < 1e-6, `bottom edge ${top}/${bottom}`);
  }
  const d = new CameraDirector(16 / 9);
  assert.deepEqual(d.getSafeArea(), { top: 0, bottom: 0 });
});

/* ------------------------------------------------------------------ presentations (pre / post-match moments) */

test("presentation scripts: durations, reduced-motion variants, HUD hint, finite camera, coin lands on its result", async () => {
  const P = await import("./presentations");
  const s = byKey("four");
  const ctx = s.ctx;
  const bat = { kit: ctx.teams!.batting, players: [ctx.striker, ctx.nonStriker] };
  const bowl = { kit: ctx.teams!.bowling, players: [ctx.bowler, ...ctx.fielders, ctx.keeper], keeperId: ctx.keeper.id, captainId: ctx.bowler.id };
  const kits = ctx.teams!;
  const build = (rm: boolean) => ({
    prematch: P.preMatchScript(ctx, rm, kits),
    toss: P.tossScript({ callerTeam: bat, otherTeam: bowl, call: "heads", result: "tails", winnerChoice: "bowl" }, rm, ctx),
    walkout: P.walkoutScript({ battingTeam: bat, bowlingTeam: bowl, context: ctx }, rm, ctx),
    innings: P.inningsBreakScript({ battingTeam: bat, bowlingTeam: bowl, context: ctx, scoreText: "ABC 154/6 (20)", targetText: "TARGET 155" }, rm, ctx),
    winBat: P.matchWinScript({ winner: "batting", context: ctx }, rm, ctx),
    winBowl: P.matchWinScript({ winner: "bowling", context: ctx }, rm, ctx),
    trophy: P.trophyScript({ kit: kits.bowling, playerIds: [ctx.bowler.id, ...ctx.fielders.map((f) => f.id), ctx.keeper.id], captainId: ctx.bowler.id }, rm, ctx),
  });
  const full = build(false), reduced = build(true);
  const bc = { eye: [0, -30, 7] as V3, look: [0, 10, 0] as V3, fov: 20 };
  for (const [k, sc] of Object.entries(full)) {
    const r = reduced[k as keyof typeof reduced];
    assert.equal(sc.reducedMotion, false); assert.equal(r.reducedMotion, true);
    assert.ok(r.duration <= sc.duration, `${k}: reduced motion is not longer`);
    assert.ok(sc.duration <= 10_000, `${k}: ≤ 10 s (${sc.duration})`);
    assert.equal(sc.hudHidden, k !== "prematch", `${k}: HUD hint`);
    assert.equal(P.preMatchScript(ctx, false, kits).kind, "prematch");
    for (const script of [sc, r]) {
      const out = { eye: [0, 0, 0] as V3, look: [0, 0, 0] as V3, fov: 0 };
      for (let t = 0; t <= script.duration + 3000; t += 97) {
        P.sampleCam(script, t, bc, out);
        assert.ok([...out.eye, ...out.look, out.fov].every(Number.isFinite), `${k}: finite camera at ${t}`);
        assert.ok(out.fov > 5 && out.fov < 80, `${k}: sane fov at ${t} (${out.fov})`);
        assert.ok(out.eye[2] > 0.3, `${k}: camera above ground at ${t}`);
      }
      // Reduced motion: no orbit in the hold, and cuts instead of moves (sample at shot start == shot end).
      if (script.reducedMotion) {
        const a = { eye: [0, 0, 0] as V3, look: [0, 0, 0] as V3, fov: 0 }, b = { eye: [0, 0, 0] as V3, look: [0, 0, 0] as V3, fov: 0 };
        P.sampleCam(script, script.duration + 1000, bc, a); P.sampleCam(script, script.duration + 9000, bc, b);
        assert.deepEqual(a, b, `${k}: reduced-motion hold is static`);
      }
    }
    // Deterministic: building the same moment twice gives the same timeline.
    assert.deepEqual(JSON.stringify(sc.timeline), JSON.stringify(build(false)[k as keyof typeof full].timeline), `${k}: deterministic`);
  }
  // Coin: starts in the hand, lands at its target, face matches the result.
  const toss = full.toss;
  assert.ok(toss.coin);
  const c = toss.coin!;
  const end = P.coinState(c, c.t1 + 500, { x: 0, y: 0, z: 0, rot: 0 });
  assert.ok(Math.abs(end.x - c.to[0]) < 1e-6 && Math.abs(end.y - c.to[1]) < 1e-6 && Math.abs(end.z - c.to[2]) < 1e-6);
  const mid = P.coinState(c, (c.t0 + c.t1) / 2, { x: 0, y: 0, z: 0, rot: 0 });
  assert.ok(mid.z > Math.max(c.from[2], c.to[2]), "coin rises during the flip");
  const tails = P.coinState(c, c.t1, { x: 0, y: 0, z: 0, rot: 0 }).rot;
  const heads = P.coinState(P.tossScript({ callerTeam: bat, otherTeam: bowl, call: "heads", result: "heads" }, false, ctx).coin!, c.t1, { x: 0, y: 0, z: 0, rot: 0 }).rot;
  assert.ok(Math.abs(Math.cos(tails) - Math.cos(heads)) > 1.9, "heads and tails land on opposite faces");
  // Trophy: captain + 10 team-mates with varied heights and unique shirt numbers.
  const tr = full.trophy;
  assert.ok(tr.trophy);
  const people = tr.timeline.tracks.filter((t) => t.number !== undefined);
  assert.ok(people.length >= 11, `trophy squad ${people.length}`);
  assert.equal(new Set(people.map((t) => t.number)).size, people.length, "unique shirt numbers");
  assert.ok(new Set(people.map((t) => (t.scale ?? 1).toFixed(3))).size >= 4, "varied heights");
});

test("presentation gate: promise resolves once on completion or skip, replaced / closed moments resolve completed:false, events in order", async () => {
  const { PresentGate } = await import("./presentations");
  const ev: string[] = [];
  const g = new PresentGate((e) => ev.push(`${e.kind}:${e.phase}:${e.hudHidden}`));
  // 1. plays to the end, then is left.
  const a = g.open("toss", true);
  assert.equal(g.playing, true);
  assert.equal(g.finish(false), true);
  assert.equal(g.finish(true), false, "finish is idempotent");
  assert.deepEqual(await a, { skipped: false, completed: true });
  assert.equal(g.active, true, "holds the end state until left");
  assert.equal(g.close(), true);
  assert.equal(g.active, false);
  // 2. skipped.
  const b = g.open("walkout", true);
  g.finish(true);
  assert.deepEqual(await b, { skipped: true, completed: true });
  // 3. replaced by another moment mid-way.
  const c = g.open("inningsBreak", true);
  const d = g.open("matchWin", true);
  assert.deepEqual(await c, { skipped: false, completed: false });
  // 4. closed (ball played / stop) while playing.
  g.close();
  assert.deepEqual(await d, { skipped: false, completed: false });
  assert.equal(g.close(), false, "closing twice is a no-op");
  // 5. destroy closes silently.
  const e = g.open("trophy", true);
  g.close(true);
  assert.deepEqual(await e, { skipped: false, completed: false });
  assert.deepEqual(ev, [
    "toss:start:true", "toss:hold:true", "toss:exit:false",
    "walkout:start:true", "walkout:hold:true", "walkout:exit:false",
    "inningsBreak:start:true", "inningsBreak:exit:false", "matchWin:start:true", "matchWin:exit:false",
    "trophy:start:true",
  ]);
});
