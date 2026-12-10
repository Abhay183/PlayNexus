/**
 * Engine v5 presentation moments (pure – no three.js / DOM, unit-tested): the end of an over (change of ends), the
 * third umpire (run outs / stumpings) and a DRS review (ball tracking for LBW, UltraEdge for caught). Same
 * PresentScript format as presentations.ts; the renderer plays them through the PresentGate (skippable, promise).
 *
 * Nothing here decides anything: the review, its tracking verdicts, the margin and the final decision all come
 * from the engine's event. The ball path drawn by the tracking graphic is built to agree with those verdicts.
 */
import type { BallEvent, BallTracking, Review } from "../../../../league/engine/types";
import { Builder, buildTimeline, DIVE_REACH, deliverySeed, REFERRAL_WAIT, type ActorId, type Timeline, type Track } from "./choreographer";
import { clamp, hash32, mulberry, type V2, type V3 } from "./math";
import { planDelivery } from "./physics";
import { idleState, mapClock, pose, shell, type CamPose, type CamShot, type PresentScript, type ReviewGraphics, type Verdict } from "./presentations";
import type { MatchContext, OverChangePresentation, OverlayKind, OverlayPayload, ScenePlayer } from "./types";
import { CENTRE_Y, CONTACT_Y, PITCH_LEN, POPPING, endPoint, offSign, screenPoint } from "./world";

type ThirdUmpireReview = Extract<Review, { kind: "third_umpire" }>;
type DrsReview = Extract<Review, { kind: "drs" }>;

const at = (x: number, y: number) => ({ k: "at" as const, x, y });
const RED = "#ef4444", GREEN = "#22c55e", AMBER = "#f59e0b";
const verdictColor = (v: Verdict) => (v === "green" ? GREEN : v === "red" ? RED : AMBER);

/** Point of the stadium seen from the other end (180° about the centre of the ground). */
const rot = (p: V2): V2 => endPoint(p[0], p[1], 1);

/* ------------------------------------------------------------------ end of over / change of ends */

/**
 * End of an over: the fielders jog across to their places for the next over, the batters meet mid-pitch for a glove
 * punch, the umpires swap roles, then a cut to the new end (the stadium turns 180° under the cut) and the camera
 * settles behind the new bowler. Ends in the next ball's idle tableau.
 *
 * `prev` is the context of the last ball of the over (its fielders' spots and ends); without it the players start
 * where the next tableau puts them (seen from the old end).
 */
export function overChangeScript(o: OverChangePresentation, rm: boolean, next: MatchContext, prev: MatchContext | null): PresentScript {
  const e1: 0 | 1 = next.end ?? ((o.over % 2) as 0 | 1);
  const e0: 0 | 1 = e1 === 1 ? 0 : 1;
  const nb = typeof o.nextBowler === "string" ? { id: o.nextBowler, name: o.nextBowler } : o.nextBowler;
  const ctx: MatchContext = { ...next, end: e1, bowler: nb && nb.id !== next.bowler.id ? { ...next.bowler, ...nb } : next.bowler };
  const idle = idleState(ctx);
  const b = new Builder();
  const T1 = 3300, duration = rm ? 2600 : 6200;
  const screen = o.summary ?? `END OF OVER ${o.over}`;
  // Where each player of the next tableau stood at the end of the last over (in the old end's frame).
  const old = new Map<string, V2>();
  if (prev && prev.end !== e1) {
    for (const st of idleState({ ...prev, end: e0 }).values()) if (st.track.player && st.track.kind !== "batter") old.set(st.track.player, st.at);
  }
  for (const [id, st] of idle) {
    const tr = st.track, home = st.at, act = tr.actions[0];
    if (rm) { b.add(id, tr.kind, tr.player, tr.side, tr.mirror, home, act.clip, act.face); continue; }
    // Old frame: the batters are already at their ends; everyone else starts at his old spot (or, unknown, where he
    // ends up), then jogs across towards his new place (seen from the old end).
    const target = rot(home);
    const start: V2 = tr.kind === "batter" ? target : old.get(tr.player) ?? target;
    if (tr.kind === "batter") {
      b.add(id, tr.kind, tr.player, tr.side, tr.mirror, start, "nsIdle", at(0, CENTRE_Y));
      const meet: V2 = [id === "striker" ? 0.3 : -0.3, CENTRE_Y + (start[1] > CENTRE_Y ? 0.55 : -0.55)];
      const tA = b.move(id, 250, meet, "jog", { ms: 2100, clip: "gloveTouch", upper: "batWalkIn", face: at(0, CENTRE_Y) });
      b.play(id, tA + 80, "gloveTouch", at(-meet[0], CENTRE_Y + (CENTRE_Y - meet[1])));
      // After the cut (new frame): back to the crease, then take guard / back up.
      b.pos.set(id, rot(meet));
      b.move(id, T1, home, "jog", { ms: 2300, clip: act.clip, face: act.face, upper: "batWalkIn" });
      continue;
    }
    b.add(id, tr.kind, tr.player, tr.side, tr.mirror, start, tr.kind === "umpire" ? "umpIdle" : "ready", at(target[0], target[1]));
    const d = Math.hypot(target[0] - start[0], target[1] - start[1]);
    const k = d > 1 ? Math.min(1, 0.55 + 12 / Math.max(d, 1)) : 1;
    const mid: V2 = [start[0] + (target[0] - start[0]) * Math.min(k, 0.98), start[1] + (target[1] - start[1]) * Math.min(k, 0.98)];
    const gait = tr.kind === "umpire" || d < 14 ? "walk" : "jog";
    const t0 = 200 + ((hash32(id) % 7) * 60);
    if (d > 0.4) b.move(id, t0, mid, gait, { ms: T1 - t0 - 50, ease: "lin", upper: tr.kind === "umpire" ? undefined : "walkIn", face: { k: "move" } });
    // New frame after the cut: the rest of the way, then the tableau clip.
    b.pos.set(id, rot(mid));
    const rest = Math.hypot(home[0] - rot(mid)[0], home[1] - rot(mid)[1]);
    b.move(id, T1, home, rest < 14 ? "walk" : "jog", { ms: clamp((rest / (rest < 14 ? 1.5 : 3.6)) * 1000, 300, duration - T1 - 200), clip: act.clip, face: act.face, upper: tr.kind === "umpire" ? undefined : "walkIn" });
  }
  const tl = shell(ctx, duration);
  tl.tracks = [...b.tracks.values()];
  tl.bowlEnd = rm ? e1 : e0;
  tl.crowd = [{ t: 0, level: 0.3, wave: false }];
  tl.cues = rm ? [] : [{ t: 2400, cue: "crowd", v: 0.35 }];
  let shots: CamShot[];
  if (rm) {
    const wide = pose([-34, CENTRE_Y - 30, 24], [0, CENTRE_Y, 0], 40);
    shots = [{ t0: 0, t1: 1400, a: wide, b: wide }, { t0: 1400, t1: duration, a: "broadcast", b: "broadcast" }];
  } else {
    // Old frame: a wide side-on view of the field moving, then the glove punch mid-pitch. New frame (after the cut at
    // T1): a crane down from high behind the new bowler's arm into the broadcast frame.
    const w0 = pose([-46, CENTRE_Y - 26, 30], [0, CENTRE_Y + 4, 0], 44), w1 = pose([-38, CENTRE_Y - 14, 22], [0, CENTRE_Y, 0.5], 40);
    const m0 = pose([-5.8, CENTRE_Y - 2.4, 1.7], [0, CENTRE_Y, 1.15], 30), m1 = pose([-5.2, CENTRE_Y - 1.2, 1.65], [0, CENTRE_Y, 1.15], 28);
    const c0 = pose([2, PITCH_LEN + 46, 26], [0, PITCH_LEN * 0.35, 0], 34), c1 = pose([0.6, PITCH_LEN + 30, 9], [0, 2, 0.6], 22);
    shots = [
      { t0: 0, t1: 2000, a: w0, b: w1, ease: "smooth" },
      { t0: 2000, t1: T1, a: m0, b: m1, ease: "lin" },
      { t0: T1, t1: 5300, a: c0, b: c1, ease: "smooth" },
      { t0: 5300, t1: duration, a: c1, b: "broadcast", ease: "smooth" },
    ];
  }
  return {
    kind: "overChange", hudHidden: false, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0, kits: ctx.teams ?? { batting: { primary: "#4338CA", secondary: "#CBD5E1", accent: "#22D3EE" }, bowling: { primary: "#B91C1C", secondary: "#F1F5F9", accent: "#FACC15" } },
    endSwitch: rm ? undefined : { at: T1, to: e1 }, screens: [{ t: 0, text: screen }],
  };
}

/* ------------------------------------------------------------------ third umpire */

/** Script overlays copied from a timeline segment [from, to) shifted to script time `at`. */
function overlaysFrom(tl: Timeline, from: number, to: number, scriptAt: number, kinds: OverlayKind[]): { t: number; kind: OverlayKind; payload: OverlayPayload }[] {
  return tl.overlays.filter((o) => o.t >= from && o.t < to && kinds.includes(o.kind)).map((o) => ({ t: scriptAt + (o.t - from), kind: o.kind, payload: o.payload }));
}

/**
 * Big-screen camera: from high over the middle of the ground (above the roof line, so the stand does not hide it)
 * across to the screen, framed in the lower middle of the picture (the decision banner sits above it).
 */
function screenShot(end: 0 | 1 | undefined): CamPose {
  const s = screenPoint(end);
  const eye: V3 = [-s[0] * 0.05, CENTRE_Y - (s[1] - CENTRE_Y) * 0.05, s[2] + 10];
  return pose(eye, [s[0], s[1], s[2] + 2.5], 15);
}

/**
 * Third umpire: slow-motion side-on replay at the stumps with the crease line, freeze frame as the bails come off,
 * big screen DECISION PENDING → OUT / NOT OUT, then (out) the celebration and the walk-off; (not out) play on.
 * Built from the event's own sequence (staged with the referral's margin), so it matches the ball just shown.
 */
export function thirdUmpireScript(review: ThirdUmpireReview, ev: BallEvent, ctx: MatchContext, next: MatchContext | undefined, rm: boolean): PresentScript {
  const src = buildTimeline({ delivery: ev.delivery, ctx, event: { ...ev, review }, next, referralDecided: true, reducedMotion: rm });
  const ref = src.referral;
  const end: 0 | 1 = ref?.end ?? review.end;
  const tB = ref?.t ?? (src.stumps[0]?.t ?? src.outcome ?? src.arrive);
  const out = review.out;
  const off = offSign(ctx.handedness);
  const creaseY = end === 1 ? PITCH_LEN - POPPING : POPPING;
  const slow = rm ? 1 : 0.3;
  const win = rm ? 0 : 1100; // timeline ms replayed in slow motion before the break
  const S1 = Math.round(win / slow); // script ms of the slow-motion replay
  const F = rm ? 1800 : 2200; // freeze frame (DECISION PENDING)
  const B = rm ? 1400 : 1700; // big screen with the decision
  const D = S1 + F; // decision time (script)
  const after = out ? 3600 : 2200; // aftermath at normal speed
  const duration = D + B + after;
  // Clock: slow motion into the break, freeze, then (after the big-screen cut) the decided sequence at full speed.
  const tDec = out ? tB + REFERRAL_WAIT - 300 : tB + 900;
  const clock: [number, number][] = rm
    ? [[0, tB], [D + B, tB], [D + B + 1, tDec]]
    : [[0, tB - win], [S1, tB], [D + B, tB], [D + B + 1, tDec]];
  const tl: Timeline = { ...src, kind: "present", end: src.end + 1e9, pending: false };
  // Cues / crowd in script time (the sequence's own cues would fire on the wrong clock).
  tl.cues = rm ? [{ t: D, cue: out ? "crowdBig" : "crowd", v: 0.8 }] : [{ t: S1, cue: "stumps", v: 0.6 }, { t: S1 + 200, cue: "crowd", v: 0.5 }, { t: D, cue: out ? "crowdBig" : "crowd", v: out ? 1 : 0.7 }];
  tl.crowd = [{ t: 0, level: 0.45, wave: false }, { t: D, level: out ? 0.95 : 0.7, wave: false }];
  // Cameras: square of the crease (the line edge-on), a push in on the freeze, the big screen, then the aftermath.
  const sx = end === 0 ? off : -off;
  const look: V3 = [0.2 * sx, creaseY, 0.35];
  const side0 = pose([7.5 * sx, creaseY + 0.15, 0.95], look, 24), side1 = pose([5.2 * sx, creaseY, 0.8], look, 20);
  const freeze0 = pose([3.6 * sx, creaseY, 0.62], [0.35 * sx, creaseY, 0.25], 16), freeze1 = pose([3.1 * sx, creaseY, 0.55], [0.4 * sx, creaseY, 0.22], 13);
  const scr = screenShot(ctx.end);
  const endY = end === 1 ? PITCH_LEN : 0;
  const aft0 = pose([-16 * off, endY + (end === 1 ? 10 : -10), 9], [0, endY + (end === 1 ? -3 : 3), 0.8], 36);
  const aft1 = pose([-22 * off, endY + (end === 1 ? 14 : -12), 13], [0, CENTRE_Y * 0.6 + endY * 0.4, 0.8], 40);
  const shots: CamShot[] = rm
    ? [{ t0: 0, t1: D, a: freeze0, b: freeze0 }, { t0: D, t1: D + B, a: scr, b: scr }, { t0: D + B, t1: duration, a: aft1, b: aft1 }]
    : [
      { t0: 0, t1: S1, a: side0, b: side1, ease: "lin" },
      { t0: S1, t1: D, a: freeze0, b: freeze1, ease: "out" },
      { t0: D, t1: D + B, a: scr, b: pose(scr.eye, scr.look, 13), ease: "smooth" },
      { t0: D + B, t1: duration, a: aft0, b: aft1, ease: "smooth" },
    ];
  const verdict: Verdict = out ? "red" : "green";
  const word = out ? "OUT" : "NOT OUT";
  const what = review.for === "stumped" ? "STUMPING" : "RUN OUT";
  const review3: ReviewGraphics = {
    title: `THIRD UMPIRE · ${what}`,
    crease: { end, at: 0 },
    decision: { text: word, sub: `${Math.abs(review.margin)} cm ${review.margin > 0 ? "short" : "in"}`, verdict, at: D },
    until: D + B + 1200,
  };
  // WICKET / WALK_OFF / NEW_BATTER of the decided sequence, re-timed onto the aftermath.
  // (Kept inside the moment: the new batter's card comes up before it ends.)
  const overlays = out ? overlaysFrom(src, tDec, src.end, D + B, ["WICKET", "WALK_OFF", "NEW_BATTER"]).map((o) => ({ ...o, t: Math.min(o.t, duration - 300) })) : [];
  return {
    kind: "thirdUmpire", hudHidden: false, duration, reducedMotion: rm, timeline: tl, shots, orbit: 0, kits: ctx.teams ?? defaultKits(),
    clock, screens: [{ t: 0, text: "DECISION PENDING" }, { t: D, text: word, color: verdictColor(verdict) }],
    review: review3, overlays,
    bigScreen: "DECISION PENDING",
  };
}

/* ------------------------------------------------------------------ DRS */

/** Ball-tracking path that agrees with the engine's verdicts (pitching / impact / wickets). Pure; exported for tests. */
export function trackingPath(t: BallTracking, ev: BallEvent, ctx: MatchContext): { release: V3; bounce: V3 | null; impact: V3; stumps: V3 } {
  const off = offSign(ctx.handedness);
  const d = ev.delivery;
  const spin = ctx.bowlerType === "spin";
  const plan = planDelivery(d, { off, arm: ctx.bowler.arm ?? "R", spin, bowlType: ctx.bowler.bowl, rnd: mulberry(deliverySeed(d, ctx)) });
  const r = mulberry(hash32(`${ev.n}:${ev.label}:drs`));
  // Pitching (world x of the bounce, + = off side for this batter).
  const pitchX = t.pitching === "in_line" ? (r() - 0.5) * 0.14 : t.pitching === "outside_off" ? (0.2 + r() * 0.12) * off : -(0.2 + r() * 0.12) * off;
  // Impact on the pad (a little in front of the batting crease).
  const impX = t.impact === "in_line" ? (r() - 0.5) * 0.12 : t.impact === "umpires_call" ? (0.13 + r() * 0.025) * Math.sign(pitchX || off) : (0.24 + r() * 0.08) * (t.pitching === "outside_leg" ? -off : off);
  const impZ = clamp(plan.arrive[2] * 0.85, 0.18, 0.6);
  const impact: V3 = [impX, CONTACT_Y - 0.2, impZ];
  // Projection at the stumps: hitting well inside, clipping (umpire's call) or missing (wide or over the top).
  const drift = Math.sign(impX - pitchX || off);
  let sx: number, sz: number;
  if (t.wickets === "hitting") { sx = clamp(impX * 0.6, -0.05, 0.05); sz = clamp(impZ + 0.06, 0.15, 0.55); }
  else if (t.wickets === "umpires_call") { sx = 0.118 * drift; sz = clamp(impZ + 0.08, 0.2, 0.6); }
  else if (impZ > 0.48 || d.length === "short" || d.length === "bouncer") { sx = clamp(impX * 0.6, -0.08, 0.08); sz = 0.86 + r() * 0.08; }
  else { sx = (0.21 + r() * 0.08) * drift; sz = clamp(impZ + 0.05, 0.15, 0.6); }
  const bounce: V3 | null = plan.bounce ? [pitchX, plan.bounce[1], 0.036] : null;
  return { release: [plan.release[0], plan.release[1], plan.release[2]], bounce, impact, stumps: [sx, 0, sz] };
}

function trackingPanels(t: BallTracking): { label: string; value: string; verdict: Verdict }[] {
  return [
    { label: "PITCHING", value: t.pitching === "in_line" ? "IN LINE" : t.pitching === "outside_off" ? "OUTSIDE OFF" : "OUTSIDE LEG", verdict: t.pitching === "outside_leg" ? "red" : "green" },
    { label: "IMPACT", value: t.impact === "in_line" ? "IN LINE" : t.impact === "outside" ? "OUTSIDE" : "UMPIRE'S CALL", verdict: t.impact === "in_line" ? "green" : t.impact === "outside" ? "red" : "amber" },
    { label: "WICKETS", value: t.wickets === "hitting" ? "HITTING" : t.wickets === "missing" ? "MISSING" : "UMPIRE'S CALL", verdict: t.wickets === "hitting" ? "green" : t.wickets === "missing" ? "red" : "amber" },
  ];
}

/** Final decision of a review (from the result and the on-field call). */
export function reviewOutcome(rv: DrsReview): { out: boolean; text: string; sub: string; verdict: Verdict } {
  const overturned = rv.result === "overturned";
  const out = overturned ? rv.onField === "not_out" : rv.onField === "out";
  const text = rv.result === "umpires_call" ? "UMPIRE'S CALL" : out ? "OUT" : "NOT OUT";
  const sub = overturned ? "DECISION OVERTURNED" : rv.result === "umpires_call" ? `${out ? "OUT" : "NOT OUT"} · REVIEW RETAINED` : `${out ? "OUT" : "NOT OUT"} · REVIEW LOST`;
  return { out, text, sub, verdict: rv.result === "umpires_call" ? "amber" : out ? "red" : "green" };
}

/**
 * DRS review: the player's "T", a slow-motion replay of the ball, then the virtual view (players hidden) with the
 * ball-tracking path for an LBW (PITCHING / IMPACT / WICKETS panels), or the side-on replay with the UltraEdge panel
 * for a catch; ends with the decision on screen, the umpire's signal and (out) the walk-off.
 */
export function drsReviewScript(rv: DrsReview, ev: BallEvent, ctx: MatchContext, next: MatchContext | undefined, rm: boolean): PresentScript {
  const res = reviewOutcome(rv);
  const lbw = rv.decision === "lbw" && !!rv.tracking;
  // The replay must show what was reviewed: an LBW shout off the pad / a caught-behind shout, even when the final
  // event is not out (no wicket, no appeal field).
  const shown: BallEvent = ev.wicket ? ev : { ...ev, appeal: ev.appeal ?? rv.decision };
  const src = buildTimeline({ delivery: ev.delivery, ctx, event: shown, next, reducedMotion: rm });
  const A = src.arrive, R = src.release;
  const off = offSign(ctx.handedness);
  // Phase lengths (script ms).
  const T0 = rm ? 0 : 1500; // the "T"
  const replayWin = A + 250 - (R - 300); // timeline ms replayed
  const slowR = lbw ? 0.45 : 0.2;
  const S1 = rm ? 0 : Math.round((lbw ? replayWin : 650) / slowR);
  const G = lbw ? (rm ? 3000 : 5200) : (rm ? 2600 : 2000); // tracking graphic / second edge angle
  const P2 = T0 + S1; // graphic starts
  const D = P2 + G; // decision
  const B = rm ? 1300 : 1700; // decision on screen
  const after = res.out ? 3400 : 2000;
  const duration = D + B + after;
  // Tracks: the event's own sequence (replay), then a tableau region far beyond its end for the "T" and the aftermath.
  const base = Math.ceil(src.end) + 20000;
  const tlT: Timeline = { ...src, tracks: src.tracks.map((t) => ({ ...t, actions: [...t.actions] })), ball: [...src.ball], kind: "present", end: base + 1e9, pending: false };
  const idle = idleState(ctx);
  const tableau = (id: ActorId): V2 => idle.get(id)?.at ?? [0, 0];
  const addAct = (tr: Track, t: number, clip: string, p: V2, face: Track["actions"][number]["face"], o: Partial<Track["actions"][number]> = {}) => tr.actions.push({ t, clip, from: [p[0], p[1]], to: [p[0], p[1]], m0: t, m1: t, ease: "lin", face, ...o });
  const reviewer: ActorId = rv.by === "batting" ? "striker" : "bowler";
  const tT = base; // the "T" region (timeline time)
  const tAfter = base + 8000; // aftermath region
  // Out batter (for the walk-off).
  const victim: ActorId = rv.batter === ev.nonStriker ? "nonStriker" : "striker";
  for (const tr of tlT.tracks) {
    const home = tableau(tr.id);
    const first = idle.get(tr.id)?.track.actions[0];
    // The "T": everyone in the tableau, the reviewer (batter at his crease / the bowler mid-pitch) signals.
    const tp: V2 = tr.id === "bowler" && rv.by === "fielding" ? [0.6, PITCH_LEN * 0.55] : home;
    addAct(tr, tT, tr.id === reviewer ? "reviewT" : first?.clip ?? "idle", tp, tr.id === reviewer ? at(0, tr.id === "bowler" ? 0 : PITCH_LEN) : first?.face ?? at(0, 0));
    // Aftermath: the decision, then the walk-off for an out (fielders celebrate) or back to the tableau.
    addAct(tr, tAfter, first?.clip ?? "idle", home, first?.face ?? at(0, 0));
    if (tr.kind === "umpire" && tr.id === "umpBowl") addAct(tr, tAfter + 300, res.out ? "sigOut" : "umpNotOut", home, { k: "yaw", v: Math.PI });
    if (res.out) {
      if (tr.id === victim) {
        addAct(tr, tAfter + 200, "dismissed", home, at(home[0] - 30, home[1] - 40));
        tr.actions.push({ t: tAfter + 1500, clip: "dismissed", gait: "walk", upper: "batTuck", from: [home[0], home[1]], to: [home[0] - 4 * off, home[1] + 3], m0: tAfter + 1500, m1: tAfter + 5500, ease: "lin", face: { k: "move" } });
      } else if (tr.side === "bowling") addAct(tr, tAfter + 250 + (hash32(tr.id) % 5) * 90, tr.id === "bowler" || tr.id === "keeper" ? "jumpPump" : "clap", home, at(0, CENTRE_Y));
    } else if (tr.side === "bowling" && (tr.id === "bowler" || tr.id === "keeper")) addAct(tr, tAfter + 400, "handsOnHead", home, at(0, CENTRE_Y));
  }
  tlT.ball.push({ k: "held", t0: tT, t1: tAfter, actor: "bowler", p: [0, PITCH_LEN, 1] }, { k: "hidden", t0: tAfter, t1: base + 1e9 });
  // No broken stumps in the tableau regions (lbw / caught never break them anyway).
  // Clock: the T, the slow replay, the graphic (frozen at the ball's arrival), the aftermath.
  const tFrz = lbw ? A + 150 : A + 300;
  const clock: [number, number][] = rm
    ? [[0, tFrz], [D + B, tFrz], [D + B + 1, tAfter]]
    : [[0, tT], [T0, tT + T0], [T0 + 1, lbw ? R - 300 : A - 250], [P2, lbw ? R - 300 + replayWin : A + 400], [P2 + 1, tFrz], [D + B, tFrz], [D + B + 1, tAfter]];
  const hideRigs: [number, number][] = lbw ? [[P2, D + B]] : [];
  // Cameras.
  const rp = tableau(reviewer === "bowler" ? "bowler" : "striker");
  const tPose = reviewer === "striker" ? pose([rp[0] + 3.6 * off, rp[1] + 3.2, 1.6], [rp[0], rp[1], 1.25], 30) : pose([2.8, PITCH_LEN * 0.55 - 3.6, 1.6], [0.6, PITCH_LEN * 0.55, 1.25], 30);
  const shots: CamShot[] = [];
  if (!rm) shots.push({ t0: 0, t1: T0, a: tPose, b: tPose });
  if (lbw) {
    if (!rm) shots.push({ t0: T0, t1: P2, a: "broadcast", b: "broadcast" });
    // Virtual view: high behind the bowler, down to the stumps as the projection lands, then a side look.
    const g0 = pose([0.4, PITCH_LEN + 9, 4.2], [0, 7, 0.2], 34), g1 = pose([1.4 * off, 10.5, 1.5], [0, 0.6, 0.45], 30), g2 = pose([3.2 * off, 3.6, 1.15], [0, 0.4, 0.45], 30);
    shots.push({ t0: P2, t1: P2 + G * 0.55, a: g0, b: g1, ease: "smooth" }, { t0: P2 + G * 0.55, t1: D, a: g1, b: g2, ease: "smooth" });
  } else {
    // Side-on at the bat (UltraEdge), then from behind the keeper.
    const s0 = pose([5.2 * off, CONTACT_Y + 0.2, 0.95], [0.2 * off, CONTACT_Y, 0.7], 22);
    const s1 = pose([-1.2 * off, -7, 1.4], [0, CONTACT_Y, 0.75], 22);
    if (!rm) shots.push({ t0: T0, t1: P2, a: s0, b: s0 });
    shots.push({ t0: P2, t1: D, a: rm ? s0 : s1, b: rm ? s0 : s1 });
  }
  const scr = screenShot(ctx.end);
  shots.push({ t0: D, t1: D + B, a: scr, b: pose(scr.eye, scr.look, 13), ease: "smooth" });
  const ump = tableau("umpBowl");
  shots.push({ t0: D + B, t1: duration, a: pose([ump[0] + 3.5, ump[1] - 4.5, 1.8], [ump[0], ump[1], 1.45], 28), b: res.out ? pose([-8 * off, 9, 4], [0, 3, 1], 34) : pose([ump[0] + 4.2, ump[1] - 5.4, 1.9], [ump[0], ump[1], 1.4], 30), ease: "smooth" });
  const g: ReviewGraphics = {
    title: lbw ? "DRS · BALL TRACKING" : "DRS · ULTRAEDGE",
    decision: { text: res.text, sub: res.sub, verdict: res.verdict, at: D },
    until: D + B + 900,
  };
  if (lbw) {
    const path = trackingPath(rv.tracking!, ev, ctx);
    const panels = trackingPanels(rv.tracking!);
    const step = G / 4.2;
    g.tracking = { ...path, t0: P2 + 100, t1: P2 + step * 1.2, p0: P2 + step * 1.5, p1: P2 + step * 2.4, panels: panels.map((p, i) => ({ ...p, at: P2 + step * (1.25 + i * 0.9) })) };
  } else {
    g.edge = { sweep: rm ? [0, Math.max(1, P2)] : [T0, P2], spikeAt: rv.edge ? (rm ? 0 : T0 + Math.round((A - (A - 250)) / slowR)) : null, panelAt: T0 };
  }
  const overlays: { t: number; kind: OverlayKind; payload: OverlayPayload }[] = [];
  if (res.out) {
    const batterP: ScenePlayer = [ctx.striker, ctx.nonStriker].find((p) => p.id === rv.batter) ?? ctx.striker;
    overlays.push({ t: D + B + 300, kind: "WICKET", payload: { dismissal: rv.decision, batter: batterP, bowler: ctx.bowler, fielder: rv.decision === "caught" ? (ev.wicket?.fielder ? { id: ev.wicket.fielder, name: ev.wicket.fielder } : ctx.keeper) : null } });
    overlays.push({ t: D + B + 1500, kind: "WALK_OFF", payload: { batter: batterP } });
    const incoming = next ? [next.striker, next.nonStriker].find((p) => p.id !== ev.striker && p.id !== ev.nonStriker) : undefined;
    if (incoming) overlays.push({ t: D + B + 2600, kind: "NEW_BATTER", payload: { player: incoming, team: next?.teams?.batting ?? ctx.teams?.batting } });
  }
  const cueList = rm ? [] : [{ t: T0 * 0.3, cue: "crowd" as const, v: 0.5 }, { t: D, cue: res.out ? ("crowdBig" as const) : ("crowd" as const), v: res.out ? 0.9 : 0.7 }];
  tlT.cues = cueList;
  tlT.crowd = [{ t: 0, level: 0.4, wave: false }, { t: D, level: res.out ? 0.95 : 0.7, wave: false }];
  return {
    kind: "drsReview", hudHidden: false, duration, reducedMotion: rm, timeline: tlT, shots, orbit: 0, kits: ctx.teams ?? defaultKits(),
    clock, hideRigs, review: g, overlays,
    screens: [{ t: 0, text: "DRS REVIEW" }, { t: D, text: res.text, color: verdictColor(res.verdict) }],
    bigScreen: "DRS REVIEW",
  };
}

function defaultKits() {
  return { batting: { primary: "#4338CA", secondary: "#CBD5E1", accent: "#22D3EE" }, bowling: { primary: "#B91C1C", secondary: "#F1F5F9", accent: "#FACC15" } };
}

/** Diving reach re-exported for tests (bat end beyond a diving batter's root). */
export { DIVE_REACH, mapClock };
