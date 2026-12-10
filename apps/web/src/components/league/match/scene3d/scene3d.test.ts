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
import { DIVE_FWD, DIVE_SIDE, diveSpan, eventFielding, type FieldingPlay, isFieldingPlay, planBeatenDive, planDivingStop, runEase, SPRINT, sprintDist, sprintMs, withFielding } from "./fielding";
import { FIELDING_KEYS, findSamples, type SampleBall } from "./samples";
import { sceneContextFor } from "./context";
import { DEFAULT_ROSTER } from "../../../../league/engine/data";
import { simulateMatch } from "../../../../league/engine/match";
import { BOUNDARY_R, CONTACT_Y, PITCH_LEN, flightMs, fromCentre } from "./world";

const allSamples: SampleBall[] = findSamples(100, undefined, true);
/** One real engine ball per sequence kind (the classic set). */
const samples: SampleBall[] = allSamples.filter((s) => !s.key.startsWith("fp-"));
/** One real engine v4 ball per fielding play (BallEvent.fielding). */
const fpSamples: SampleBall[] = allSamples.filter((s) => s.key.startsWith("fp-"));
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

test("sequence lengths stay within limits (wickets with celebration ≤ 9 s from contact, run-outs ≤ 9.5 s, others ≤ 8.8 s)", () => {
  for (const s of [...samples, ...fpSamples]) {
    const tl = full(s);
    const after = tl.end - tl.arrive;
    const limit = tl.kind === "run-out" ? 9500 : s.event.wicket ? 9000 : 8800;
    assert.ok(after <= limit, `${s.key}: ${Math.round(after)} ms after contact`);
    assert.ok(tl.end - tl.release <= 12000, `${s.key} total`);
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

test("boundary chase: the fielder sent is the one who can get nearest first (and the named one on v4 plays)", () => {
  const four = byKey("four");
  const tl = full(four);
  const fs = fielderHomes(four.ctx);
  assert.ok(fs.some((f) => f.id === tl.chaser), "a fielder chases");
  if (four.event.fielding?.kind === "beaten") assert.equal(tl.tracks.find((t) => t.id === tl.chaser)!.player, four.event.fielding.fielder, "v4: the named fielder chases");
  const six = full(byKey("six"));
  const sixTr = six.tracks.find((t) => t.id === six.chaser)!;
  const end = sixTr.actions[sixTr.actions.length - 1].to;
  assert.ok(fromCentre(end[0], end[1]) > BOUNDARY_R - 12, "six: the chaser ends up out at the rope");
  const f = fs[3];
  assert.equal(nearestFielder(fs, f.home[0] + 0.5, f.home[1]).id, f.id);
});

test("caught: the named fielder (from the event) makes the catch and holds the ball", () => {
  for (const k of ["caught-deep", "caught-dive", "caught", "caught-keeper", "caught-bowler"]) {
    const s = byKey(k);
    const tl = full(s);
    // The ball is in the named fielder's hands at the moment the catch is completed (a relay ends with him).
    const held = tl.ball.find((b) => b.k === "held" && b.t0 <= tl.outcome! + 1 && b.t1 > tl.outcome! + 1);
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

/* ------------------------------------------------------------------ fielding plays (scene v3) */

/** The same event as a v1–v3 event (no `fielding` key): the scene derives the play itself. */
const legacy = (s: SampleBall): SampleBall => { const ev = { ...s.event }; delete ev.fielding; return { ...s, event: ev }; };
const fpByKey = (k: string) => { const s = fpSamples.find((x) => x.key === k); assert.ok(s, `fielding sample ${k} found`); return s!; };
const ballPos = (tl: Timeline, t: number): V3 => { const o: V3 = [0, 0, 0]; sampleBall(tl.ball, t, o, { visible: false, held: null, seg: -1 }); return o; };
const rootAt = (tl: Timeline, id: string, t: number) => { const pose = newPose(), root = { x: 0, y: 0, yaw: 0, hidden: false }; evalTrack(tl.tracks.find((x) => x.id === id)!, t, pose, root); return { pose, root }; };

test("real engine v4 samples cover every fielding play", () => {
  for (const k of FIELDING_KEYS.map((f) => f.key)) fpByKey(k);
});

test("fielding model: sprint maths are consistent and the run ease accelerates then holds top speed", () => {
  for (const d of [0.5, 3, 4.8, 10, 25, 60]) assert.ok(Math.abs(sprintDist(sprintMs(d)) - d) < 1e-6, `inverse at ${d} m`);
  assert.ok(sprintMs(30) > 30 / SPRINT.vmax * 1000, "standing start is slower than top speed throughout");
  let prev = 0;
  for (let u = 0; u <= 1.0001; u += 0.01) { const k = runEase(u, 0.3); assert.ok(k >= prev - 1e-9); prev = k; }
  assert.equal(runEase(0, 0.3), 0); assert.ok(Math.abs(runEase(1, 0.3) - 1) < 1e-9);
  // Constant speed after the acceleration phase.
  const v1 = runEase(0.6, 0.3) - runEase(0.5, 0.3), v2 = runEase(0.9, 0.3) - runEase(0.8, 0.3);
  assert.ok(Math.abs(v1 - v2) < 1e-9);
});

test("intercept maths: a planned beaten dive ends a hand-width short at full stretch; an out-of-reach fielder gets no dive", () => {
  // Ball rolling along +y from the bat at 22 m/s (on the ground).
  const ball = (t: number, out: V3): V3 => { out[0] = 0; out[1] = 1.5 + 18 * (t / 1000); out[2] = 0.036; return out; };
  for (const margin of [0.2, 0.35, 0.6]) {
    const p = planBeatenDive([5, 30], ball, 190, 0, 3000, margin)!;
    assert.ok(p, `plan for ${margin}`);
    assert.ok(Math.abs(p.margin - margin) < 1e-6, `margin ${p.margin}`);
    assert.ok(p.start >= 190, "never starts before he can react");
    assert.equal(p.tTakeoff, p.tPass - DIVE_FWD.mark);
    // The sprint really gets him to the take-off point in time, and the dive's span puts the hands short of the ball.
    assert.ok(sprintDist(p.tTakeoff - p.start) >= p.run - 1e-6);
    const hands = Math.hypot(p.hands[0] - p.takeoff[0], p.hands[1] - p.takeoff[1]);
    assert.ok(Math.abs(hands - diveSpan(DIVE_FWD)) < 1e-6);
    // One step earlier he could not have got there (the plan is the first moment he can).
    const q = planBeatenDive([5, 30], ball, 190, 0, p.tPass - 20, margin);
    assert.equal(q, null);
  }
  assert.equal(planBeatenDive([60, 20], ball, 190, 0, 2500, 0.3), null, "too far away for a dive");
  const st = planDivingStop([5, 20], [2.8, 20], 1200, 190);
  assert.ok(st.slack >= 0 && st.start >= 190, "a ring fielder 2.2 m from the line gets there in time");
});

test("four: when the chasing fielder dives, the ball beats his hands by a small margin at full stretch (v4 + derived)", () => {
  let dived = 0;
  for (const s of [fpByKey("fp-beaten"), legacy(byKey("four"))]) {
    const tl = full(s);
    if (tl.play !== "beaten-dive") continue;
    dived++;
    const e = tl.effort!;
    assert.ok(e.margin >= 0.15 && e.margin <= 0.7, `${s.key}: margin ${e.margin.toFixed(2)} m`);
    // The ball is where the plan says, and the gap is measured at that moment.
    const b = ballPos(tl, e.t);
    assert.ok(Math.hypot(b[0] - e.ball[0], b[1] - e.ball[1]) < 1e-6);
    assert.ok(Math.abs(Math.hypot(b[0] - e.hands[0], b[1] - e.hands[1]) - e.margin) < 1e-6);
    // His body really is there, stretched out in the air (not yet landed) when the ball passes.
    const { pose, root } = rootAt(tl, e.actor, e.t);
    const hx = root.x + Math.sin(root.yaw) * DIVE_FWD.reach, hy = root.y + Math.cos(root.yaw) * DIVE_FWD.reach;
    assert.ok(Math.hypot(hx - e.hands[0], hy - e.hands[1]) < 0.3, `${s.key}: hands where planned (${Math.hypot(hx - e.hands[0], hy - e.hands[1]).toFixed(2)})`);
    assert.ok(pose[P.bodyP] > 1.2 && pose[P.hop] > 0.1, `${s.key}: full stretch, airborne (bodyP ${pose[P.bodyP].toFixed(2)}, hop ${pose[P.hop].toFixed(2)})`);
    const dive = tl.tracks.find((x) => x.id === e.actor)!.actions.find((a) => a.clip === "diveFwd")!;
    assert.ok(dive.t <= e.t - 250 && dive.t + 450 > e.t, "took off before the ball arrived and is still in the air");
    // He crossed the field at sprint pace from the moment of contact (not a stroll after the ball).
    const run = tl.tracks.find((x) => x.id === e.actor)!.actions.find((a) => a.ease === "run");
    if (run) assert.ok(run.m0 - tl.arrive < 900, `${s.key}: reacted ${Math.round(run.m0 - tl.arrive)} ms after contact`);
  }
  assert.ok(dived >= 1, "at least one sample four is close enough for a dive");
});

test("four: effort matches the chance – dives only when it is within reach, never held back, no needless dives or slides", () => {
  const teams = DEFAULT_ROSTER.teams.map((t) => t.id);
  const plays: Record<string, number> = {};
  let fours = 0;
  for (const engine of [3, 4]) for (let i = 0; i < 3; i++) {
    const st = simulateMatch({ matchId: `effort-${i}`, seed: `effort-${i}`, overs: 20, difficulty: "NORMAL", home: teams[i % teams.length], away: teams[(i + 3) % teams.length], roster: DEFAULT_ROSTER, engine });
    for (const inn of st.innings) for (const ev of inn.balls) {
      if (ev.boundary !== 4) continue;
      const ctx = sceneContextFor(st, inn, ev);
      if (!ctx) continue;
      const tl = buildTimeline({ delivery: ev.delivery, ctx, event: ev });
      fours++;
      plays[tl.play] = (plays[tl.play] ?? 0) + 1;
      const grounded = tl.tracks.filter((t) => t.id.startsWith("f") && t.actions.some((a) => a.clip === "diveFwd" || a.clip === "slide"));
      if (tl.play === "beaten-dive") {
        assert.deepEqual(grounded.map((t) => t.id), [tl.effort!.actor], "only the chaser dives");
        const run = tl.tracks.find((t) => t.id === tl.effort!.actor)!.actions.find((a) => a.ease === "run");
        if (run) assert.ok(run.m0 - tl.arrive - SPRINT.react < 400, `dive not held back (${Math.round(run.m0 - tl.arrive)} ms)`);
      } else if (tl.play === "chase-slide") {
        assert.ok(grounded.length === 1 && tl.effort!.margin < 6, `slides only when he gets there with it (${tl.effort!.margin.toFixed(1)} m)`);
      } else {
        assert.equal(grounded.length, 0, `${tl.play}: nobody dives or slides when it is out of reach`);
      }
    }
  }
  const onGround = ((plays["beaten-dive"] ?? 0) + (plays["chase-slide"] ?? 0)) / fours;
  assert.ok(fours > 40, `enough fours (${fours})`);
  assert.ok(onGround < 0.5, `most fours are chased, not dived at (${(onGround * 100).toFixed(0)}% on the ground: ${JSON.stringify(plays)})`);
  assert.ok((plays["chase-ease"] ?? 0) + (plays["watch-four"] ?? 0) > 0 && (plays["beaten-dive"] ?? 0) > 0, JSON.stringify(plays));
});

test("saves get there in time: diving stop (hands meet the ball) and the boundary save (never crosses the rope)", () => {
  const ds = full(fpByKey("fp-diving_stop"));
  assert.equal(ds.play, "diving-stop");
  const e = ds.effort!;
  const held = ds.ball.find((b) => b.k === "held" && Math.abs(b.t0 - e.t) < 1);
  assert.ok(held && held.k === "held" && held.actor === e.actor, "stopped ball is in his hands");
  const lunge = ds.tracks.find((x) => x.id === e.actor)!.actions.find((a) => a.clip === "diveRight")!;
  assert.ok(lunge.t >= ds.arrive + SPRINT.react - 1 && lunge.t <= e.t - 200, "dives after reacting, before the ball arrives");
  const { root } = rootAt(ds, e.actor, e.t);
  const reach = Math.hypot(root.x - e.hands[0], root.y - e.hands[1]);
  assert.ok(reach < DIVE_SIDE.reach + 0.5, `body within a dive's reach of the ball (${reach.toFixed(2)} m)`);
  for (const s of [fpByKey("fp-boundary_save")]) {
    const tl = full(s);
    assert.ok(tl.play.startsWith("rope-save"), tl.play);
    let maxR = 0;
    for (let t = tl.arrive; t <= tl.end; t += 10) { const p = ballPos(tl, t); maxR = Math.max(maxR, fromCentre(p[0], p[1])); }
    assert.ok(maxR < BOUNDARY_R, `ball stays inside the rope (max ${maxR.toFixed(1)})`);
    const ef = tl.effort!;
    const { root: r } = rootAt(tl, ef.actor, ef.t);
    assert.ok(Math.hypot(r.x - ef.hands[0], r.y - ef.hands[1]) < 1.2, "slides in to the ball as it arrives");
    assert.equal(tl.tracks.find((x) => x.id === ef.actor)!.player, s.event.fielding!.fielder);
  }
});

test("every fielding play (engine v4 and derived v1–v3) resolves without errors and never contradicts the result", () => {
  const pose = newPose(), root = { x: 0, y: 0, yaw: 0, hidden: false };
  const out: V3 = [0, 0, 0], prev: V3 = [0, 0, 0];
  const res = { visible: false, held: null as string | null, seg: -1 };
  const all = [...samples, ...fpSamples].flatMap((s) => [s, legacy(s)]);
  for (const s of all) {
    for (const extra of [{}, { reducedMotion: true }, { hints: { hatTrick: true } }, { hints: { lastWicket: true } }]) {
      const tl = full(s, extra);
      const tag = `${s.key}${s.event.fielding === undefined ? " (legacy)" : ""} ${JSON.stringify(extra)}`;
      assert.deepEqual(tl, full(s, extra), `${tag}: deterministic`);
      assert.ok(tl.outcome !== null && Number.isFinite(tl.end), tag);
      for (const tr of tl.tracks) for (let t = 0; t <= tl.end; t += 131) {
        evalTrack(tr, t, pose, root);
        assert.ok(pose.every(Number.isFinite) && Number.isFinite(root.x) && Number.isFinite(root.y) && Number.isFinite(root.yaw), `${tag} ${tr.id} @${t}`);
      }
      for (let i = 1; i < tl.ball.length; i++) {
        const a = tl.ball[i - 1], b = tl.ball[i];
        assert.ok(b.t0 >= a.t0 - 1e-6, `${tag}: ball segments in order`);
        if (a.k === "held" || b.k === "held" || a.k === "hidden" || b.k === "hidden") continue;
        sampleBall([a], a.t1 - 1e-6, prev, res); sampleBall([b], b.t0, out, res);
        assert.ok(Math.hypot(out[0] - prev[0], out[1] - prev[1], out[2] - prev[2]) < 0.3, `${tag}: ball continuity at ${i}`);
      }
      const ov = tl.overlays.map((o) => o.kind);
      const ev = s.event;
      if (ov.includes("FOUR")) assert.equal(ev.boundary, 4, `${tag}: FOUR only on a four`);
      if (ev.boundary === 4 && (!ev.extras || ev.extras.kind === "nb")) assert.ok(ov.includes("FOUR"), `${tag}: a four shows FOUR`);
      assert.equal(ov.includes("SIX"), ev.boundary === 6, `${tag}: SIX iff a six`);
      assert.equal(ov.includes("WICKET"), !!ev.wicket, `${tag}: WICKET iff out`);
      const runsOv = tl.overlays.find((o) => o.kind === "RUNS");
      if (runsOv) assert.equal(runsOv.payload.runs, ev.runs, `${tag}: runs shown = runs scored`);
      if (!ev.wicket && !ev.boundary && !ev.extras && ev.runs > 0) assert.ok(runsOv, `${tag}: runs banner`);
      if (ev.wicket?.kind === "caught") {
        const held = tl.ball.find((b) => b.k === "held" && b.t0 <= tl.outcome! + 1 && b.t1 > tl.outcome! + 1);
        assert.ok(held && held.k === "held" && tl.tracks.find((x) => x.id === held.actor)!.player === ev.wicket.fielder, `${tag}: completed by ${ev.wicket.fielder}`);
      }
      if (ev.wicket) assert.ok(tl.celebration, `${tag}: celebration`);
      if (tl.fielding && ev.wicket?.fielder && (tl.fielding.kind === "catch" || tl.fielding.kind === "run_out_chance")) assert.equal(tl.fielding.fielder, ev.wicket.fielder, `${tag}: credited fielder`);
      if (!ev.boundary) {
        for (let t = tl.arrive; t <= tl.end; t += 25) { const p = ballPos(tl, t); if (!ev.extras) assert.ok(fromCentre(p[0], p[1]) < BOUNDARY_R + 0.5 || tl.ball.some((b) => b.k === "hidden"), `${tag}: ball inside the rope @${t}`); }
      }
    }
  }
});

test("derived plays (v1–v3 events) are deterministic and labelled as derived; engine plays are kept as given", () => {
  for (const s of [...samples, ...fpSamples]) {
    const a = full(legacy(s)), b = full(legacy(s));
    assert.deepEqual(a, b, s.key);
    if (a.fielding) assert.equal(a.fieldingSource, "derived", s.key);
    const v4 = full(s);
    if (s.event.fielding) { assert.equal(v4.fieldingSource, "engine", s.key); assert.deepEqual(v4.fielding, eventFielding(s.event), s.key); }
  }
  assert.equal(full(legacy(byKey("four"))).fielding?.kind, "beaten");
  assert.equal(full(legacy(byKey("run-out"))).fielding?.kind, "run_out_chance");
});

test("eventFielding reconciles the engine play with the result (the result always wins)", () => {
  const caught = byKey("caught").event;
  assert.equal((eventFielding(withFielding(caught, { kind: "catch", fielder: "someone-else", style: "diving" })) as { fielder: string }).fielder, caught.wicket!.fielder);
  assert.equal(eventFielding(withFielding(caught, { kind: "dropped", fielder: "x", chance: "sitter" })), null, "no drop on a dismissal");
  const four = byKey("four").event;
  assert.equal(eventFielding(withFielding(four, { kind: "boundary_save", fielder: "x", saved: 1 })), null, "no save on a boundary");
  const ro = byKey("run-out").event;
  assert.equal((eventFielding(withFielding(ro, { kind: "run_out_chance", fielder: ro.wicket!.fielder ?? "x", direct: true, hit: false })) as { hit: boolean }).hit, true, "hit forced by the run-out wicket");
  assert.equal(eventFielding(withFielding(four, { kind: "bogus", fielder: "x" } as unknown as FieldingPlay)), null, "malformed play ignored");
  assert.ok(isFieldingPlay({ kind: "misfield", fielder: "a", extra: 1 }) && !isFieldingPlay({ kind: "misfield", fielder: "a" }));
});

test("wicket celebrations vary by dismissal and context; reduced motion keeps them short and still", () => {
  const variants = new Set<string>();
  for (const s of [...samples, ...fpSamples].filter((x) => x.event.wicket)) {
    const tl = full(s);
    variants.add(tl.celebration!);
    const rm = full(s, { reducedMotion: true });
    assert.equal(rm.celebration, "still", s.key);
    assert.ok(rm.walkOff! - rm.outcome! <= tl.walkOff! - tl.outcome!, `${s.key}: reduced motion is not longer`);
    const pav = tl.cams.find((c) => c.mode === "pavilion")!.t;
    assert.ok(pav - tl.outcome! <= 3800, `${s.key}: celebration ≤ 3.8 s before the camera leaves it (${Math.round(pav - tl.outcome!)})`);
    // Team-mates actually come together (≥ 3 fielding players within 3 m of each other as the camera leaves).
    const fieldSide = tl.tracks.filter((t) => t.side === "bowling");
    const ends = fieldSide.map((t) => { const { root } = rootAt(tl, t.id, pav - 100); return [root.x, root.y] as const; });
    const crowded = ends.some((p) => ends.filter((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 3).length >= 3);
    // A catch taken far out (deep, on the rope) is the exception: nobody can reach the catcher in time,
    // so he and the bowler run towards each other instead.
    const hero = tl.tracks.find((t) => t.side === "bowling" && t.actions.some((a) => a.clip === "tossUp"));
    const far = (() => {
      if (tl.celebration !== "catch-toss" || !hero) return false;
      const h = rootAt(tl, hero.id, tl.outcome!).root, bw = rootAt(tl, "bowler", tl.outcome!).root;
      const h2 = rootAt(tl, hero.id, pav - 100).root, bw2 = rootAt(tl, "bowler", pav - 100).root;
      return Math.hypot(h.x - bw.x, h.y - bw.y) > 30 && Math.hypot(h2.x - bw2.x, h2.y - bw2.y) < Math.hypot(h.x - bw.x, h.y - bw.y) - 15;
    })();
    assert.ok(crowded || far, `${s.key}: team-mates converge`);
  }
  for (const v of ["run-away", "catch-toss", "keeper-whoop", "run-out-stumps"]) assert.ok(variants.has(v), `variant ${v}`);
  const hat = full(byKey("bowled"), { hints: { hatTrick: true } });
  assert.equal(hat.celebration, "hat-trick");
  const lastW = full(byKey("caught"), { hints: { lastWicket: true } });
  assert.equal(lastW.celebration, "last-wicket");
  const movers = (tl: Timeline) => tl.tracks.filter((t) => t.side === "bowling" && t.actions.some((a) => a.t > tl.outcome! && a.gait)).length;
  assert.ok(movers(lastW) > movers(full(byKey("caught"))), "the whole side joins in on the last wicket");
});

test("fielding cams (chase / closeup / rope) keep their subject inside the HUD-safe band at desktop and phone sizes", async () => {
  const THREE = await import("three");
  const { CameraDirector } = await import("./camera3d");
  const SAFE = [{ a: 1440 / 900, s: { top: 0.08, bottom: 0.14 } }, { a: 390 / 844, s: { top: 0.08, bottom: 0.25 } }, { a: 844 / 390, s: { top: 0.1, bottom: 0.28 } }];
  const fielder = new THREE.Vector3(38, -30, 0), ballP = new THREE.Vector3(30, -22, 0.1);
  for (const { a, s } of SAFE) {
    for (const mode of ["chase", "closeup", "rope"] as const) {
      const d = new CameraDirector(a);
      d.setSafeArea(s);
      d.set(mode, "f1", true);
      const focus = { ball: ballP, ballVisible: true, actor: (id: string) => (id === "f1" ? fielder.clone() : null), actorYaw: () => 2.2, stumps: (e: 0 | 1) => new THREE.Vector3(0, e ? 20.12 : 0, 0.4), off: 1 };
      for (let i = 0; i < 3; i++) d.update(16, focus);
      d.camera.updateMatrixWorld(true);
      const lo = -1 + 2 * s.bottom, hi = 1 - 2 * s.top;
      const tag = `${mode} @ ${a.toFixed(2)}`;
      for (const [name, p] of [["fielder feet", new THREE.Vector3(fielder.x, fielder.y, 0.05)], ["fielder head", new THREE.Vector3(fielder.x, fielder.y, 1.8)], ...(mode === "chase" ? [["ball", ballP] as const] : [])] as const) {
        const q = p.clone().project(d.camera);
        assert.ok(Math.abs(q.x) < 0.97 && q.y > lo - 0.02 && q.y < hi + 0.02 && q.z < 1, `${tag}: ${name} in the safe band (${q.x.toFixed(2)}, ${q.y.toFixed(2)})`);
      }
      assert.ok(d.camera.position.z > 0.3 && Number.isFinite(d.camera.fov));
    }
  }
});
