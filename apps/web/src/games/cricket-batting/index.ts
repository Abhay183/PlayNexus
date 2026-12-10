/**
 * Boundary Blitz – an original cricket batting chase.
 *
 * The CPU bowler sends down 3 overs (18 legal balls). You have 3 wickets to
 * reach the target (EASY 30 / NORMAL 36 / HARD 40). Time each swing, pick a
 * direction (leg / straight / off) and choose to keep it down or loft it.
 *
 * SCORING (see rules.ts → finalScore)
 *   score = 10 × team runs (wides included)
 *         + on a win only: 150 + 25 × balls to spare, bonus capped at 550.
 *
 * ANTI-CHEAT DERIVATION (meta.json)
 *   maxScore 1000: the chase stops the instant the target is reached, so team
 *     runs ≤ target − 1 + 6 ≤ 40 + 5 = 45 → 450; the win bonus is capped at 550.
 *     Realistically unreachable (a 40 chase needs ≥ 7 balls → bonus ≤ 425).
 *   maxScorePerSecond 40: every legal ball takes >= ~6 s of game time (0.9 s
 *     ready + 1.45 s run-up + >= 0.64 s ball flight + ~1.6 s until a six
 *     clears the rope + 1.4 s result hold), plus a 1.8 s finish hold. The best
 *     possible run (EASY, five sixes in five balls) is 300 + 475 = 775 points
 *     in >= ~33 s, about 24 points/s. 40/s leaves headroom but rejects absurd scores.
 *   minSessionSec 10: the quickest possible run (three wickets in three balls)
 *     still lasts ≥ 3 × ~4.0 s + 1.8 s ≈ 14 s.
 */
import { canvasGame, clamp, PALETTE, rand, type CanvasApi } from "../engine/canvas-game";
import {
  BALLS, CFG, CONTACT_Y, REL_Y, SWING_LAG, WICKETS, ballAt, chooseDelivery, classify, finalScore,
  hitsStumps, makeField, pathAt, resolveShot, stumpsTime,
  type Cfg, type Delivery, type Fielder, type ShotResult,
} from "./rules";
import {
  CAM, H, W, drawBatter, drawFigure, drawGround, drawPitch, drawStadium, drawStumps, makeSeats, project, type Seat,
} from "./draw";

import { BATTER, BOWLER_X, FINISH_HOLD, READY_T, RESULT_HOLD, RUNUP_START, RUNUP_T, SIM_SPEED, SWING_DUR } from "./timing";
import { gfxOf, with3d } from "../cricket3d/host";
import { drawHud3d, drawLoading } from "./hud3d";

const ACCENT = "#1FD1A5";

type Phase = "ready" | "runup" | "ball" | "shot" | "result" | "finish";
/** `world`: spawned at a projected 2D world point (bat, bounce, stumps) – the 3D view draws its own there. */
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; g: number; world?: boolean }
interface Sfx { at: number; run: (api: CanvasApi) => void }
interface Banner { text: string; sub: string; color: string; t: number; big: boolean }

interface S {
  cfg: Cfg;
  phase: Phase;
  pt: number;
  runs: number;
  wkts: number;
  balls: number;
  last6: string[];
  field: Fielder[];
  fpos: { x: number; y: number }[];
  fFrom: { x: number; y: number }[];
  del: Delivery;
  // input
  dir: number;
  loft: boolean;
  aimFlash: number;
  // swing
  swingAt: number; // ball-time of the press, -1 = not yet
  swingErr: number;
  contactAt: number;
  shot: ShotResult | null;
  contactPos: { x: number; y: number; z: number };
  // shot playback
  st: number;
  runsShown: number;
  applied: boolean;
  knock: number;
  knockSide: number;
  banner: Banner | null;
  timing: { err: number; text: string; t: number } | null;
  lastBoundary: boolean;
  cheer: number;
  shake: number;
  particles: Particle[];
  sfx: Sfx[];
  clock: number;
  stepCd: number;
  over: boolean;
  won: boolean;
  finishText: string;
  overMsg: string;
  guide: number;
  bounced: boolean;
  touch: boolean;
  /** Presentation only: the ball's game-space position this frame (filled by render() for the 3D view / HUD). */
  ball3d: { x: number; y: number; z: number } | null;
}

/** Boundary Blitz state as read by the 3D view and HUD (presentation never writes gameplay fields). */
export type BattingState = S;

const seats: Seat[] = makeSeats(1500);
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : 1 - (1 - t) * (1 - t) * (1 - t));

function newBall(s: S) {
  s.phase = "ready";
  s.pt = 0;
  s.del = chooseDelivery(s.cfg, s.lastBoundary);
  s.swingAt = -1;
  s.swingErr = 0;
  s.contactAt = -1;
  s.shot = null;
  s.st = 0;
  s.runsShown = 0;
  s.applied = false;
  s.knock = 0;
  s.bounced = false;
  s.fFrom = s.fpos.map((p) => ({ ...p }));
}

function setField(s: S) {
  s.field = makeField(s.cfg, Math.floor(s.balls / 6));
  if (s.fpos.length !== s.field.length) s.fpos = s.field.map((f) => ({ x: f.x, y: f.y }));
}

/* ------------------------------------------------------------------- sound */
function queue(s: S, delay: number, run: (api: CanvasApi) => void) { s.sfx.push({ at: s.clock + delay, run }); }
function crowdRoar(s: S, size: number) {
  for (let i = 0; i < 6 + size * 6; i++) {
    queue(s, i * 0.05, (api) => {
      const f = rand(320, 760);
      api.ctx.sound.tone(f, rand(160, 320), { type: "triangle", volume: 0.035 + 0.02 * size, slideTo: f * rand(1.05, 1.3) });
    });
  }
}
function crowdGroan(s: S) {
  queue(s, 0.05, (api) => api.ctx.sound.tone(520, 520, { type: "sine", volume: 0.09, slideTo: 260 }));
  queue(s, 0.12, (api) => api.ctx.sound.tone(430, 480, { type: "triangle", volume: 0.06, slideTo: 220 }));
}
function batCrack(api: CanvasApi, perfect: boolean) {
  api.ctx.sound.tone(1650, 45, { type: "square", volume: 0.22, slideTo: 700 });
  api.ctx.sound.play("hit");
  if (perfect) api.ctx.sound.tone(2600, 90, { type: "triangle", volume: 0.16, slideTo: 2100 });
}
function stumpsClatter(s: S, api: CanvasApi) {
  api.ctx.sound.play("hit");
  api.ctx.sound.tone(760, 90, { type: "square", volume: 0.16, slideTo: 420 });
  queue(s, 0.06, (a) => a.ctx.sound.tone(980, 70, { type: "square", volume: 0.12, slideTo: 560 }));
  queue(s, 0.13, (a) => a.ctx.sound.play("thud"));
}

/* --------------------------------------------------------------- particles */
function burst(s: S, x: number, y: number, n: number, colors: string[], speed: number, gravity = 420, size = 3, world = false) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = rand(speed * 0.3, speed);
    const life = rand(0.5, 1.1);
    s.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.3, life, max: life, color: colors[i % colors.length], size: rand(size * 0.6, size * 1.3), g: gravity, world });
  }
}

/* ----------------------------------------------------------------- swing */
function swing(s: S, api: CanvasApi) {
  if (s.phase !== "ball" || s.swingAt >= 0) return;
  const t = s.pt;
  if (t > stumpsTime(s.del)) return;
  s.swingAt = t;
  s.swingErr = t + SWING_LAG - s.del.T;
  api.ctx.sound.play("swipe");
  const c = classify(s.cfg, s.swingErr);
  if (c === "miss") return;
  s.contactAt = clamp(s.del.T, t, t + SWING_LAG);
}

function setAim(s: S, dir: number, loft: boolean, api: CanvasApi, quiet = false) {
  const changed = Math.abs(dir - s.dir) > 0.25 || loft !== s.loft;
  s.dir = dir;
  s.loft = loft;
  if (changed) { s.aimFlash = 1; if (!quiet) api.ctx.sound.play("move"); }
}

function pointerAim(s: S, x: number, y: number) {
  return { dir: clamp((x - W / 2) / (W * 0.3), -1, 1), loft: y < H * 0.5 };
}

/* --------------------------------------------------------------- outcome */
function applyOutcome(s: S, api: CanvasApi) {
  if (s.applied || !s.shot) return;
  s.applied = true;
  const ev = s.shot.event;
  const o = ev.outcome;
  s.runs += ev.runs;
  if (o !== "wide") s.balls++;
  if (o === "bowled" || o === "caught") s.wkts++;
  s.last6.push(o === "wide" ? "Wd" : o === "bowled" || o === "caught" ? "W" : ev.runs === 0 ? "•" : String(ev.runs));
  if (s.last6.length > 6) s.last6.shift();
  s.lastBoundary = o === "four" || o === "six";
  api.setScore(s.runs * 10);
  const color = o === "six" ? PALETTE.amber : o === "four" ? ACCENT : o === "bowled" || o === "caught" ? PALETTE.red : o === "wide" ? PALETTE.cyan : PALETTE.text;
  s.banner = { text: ev.text, sub: ev.sub, color, t: 0, big: o !== "runs" && o !== "dot" && o !== "wide" };
  if (o === "six") {
    s.cheer = 2.4; s.shake = 0.5;
    api.ctx.sound.play("powerup");
    queue(s, 0.2, (a) => a.ctx.sound.play("combo"));
    crowdRoar(s, 2);
    for (let i = 0; i < 4; i++) queue(s, i * 0.18, () => burst(s, rand(120, W - 120), rand(80, 170), 34, [PALETTE.amber, ACCENT, PALETTE.cyan, "#FFFFFF", PALETTE.violet], 260, 160, 3));
  } else if (o === "four") {
    s.cheer = 1.6;
    api.ctx.sound.play("score");
    crowdRoar(s, 1);
    burst(s, W / 2, 200, 30, [ACCENT, PALETTE.cyan, "#FFFFFF"], 220, 200, 3);
  } else if (o === "caught") {
    s.cheer = 0.8;
    api.ctx.sound.play("thud");
    queue(s, 0.12, (a) => a.ctx.sound.play("error"));
    crowdGroan(s);
  } else if (o === "bowled") {
    s.cheer = 0.6;
    queue(s, 0.1, (a) => a.ctx.sound.play("error"));
    crowdGroan(s);
  } else if (o === "wide") {
    api.ctx.sound.play("tick");
    queue(s, 0.12, (a) => a.ctx.sound.play("tick"));
  } else if (o === "dot") {
    api.ctx.sound.play("tick");
  }
}

function checkEnd(s: S, api: CanvasApi): boolean {
  if (s.runs >= s.cfg.target) {
    s.won = true;
    s.finishText = s.balls < BALLS ? `CHASED DOWN · ${BALLS - s.balls} BALL${BALLS - s.balls === 1 ? "" : "S"} TO SPARE` : "CHASED DOWN ON THE LAST BALL";
  } else if (s.wkts >= WICKETS) {
    s.finishText = `ALL OUT · ${s.cfg.target - s.runs} SHORT`;
  } else if (s.balls >= BALLS) {
    s.finishText = s.runs === s.cfg.target - 1 ? "SCORES LEVEL · TIE, NOT ENOUGH" : `FELL ${s.cfg.target - s.runs} SHORT`;
  } else return false;
  s.over = true;
  s.phase = "finish";
  s.pt = 0;
  api.ctx.sound.play(s.won ? "win" : "lose");
  if (s.won) {
    s.cheer = 3;
    crowdRoar(s, 3);
    for (let i = 0; i < 6; i++) queue(s, i * 0.22, () => burst(s, rand(100, W - 100), rand(60, 200), 40, [ACCENT, PALETTE.amber, PALETTE.cyan, "#FFFFFF", PALETTE.violet], 300, 140, 3.4));
  }
  return true;
}

function nextBall(s: S, api: CanvasApi) {
  if (checkEnd(s, api)) return;
  const overDone = s.balls > 0 && s.balls % 6 === 0 && s.shot?.event.outcome !== "wide";
  s.overMsg = "";
  if (overDone) {
    s.overMsg = `END OF OVER ${s.balls / 6} · FIELD CHANGE`;
    api.ctx.sound.play("select");
    const keepPos = s.fpos;
    setField(s);
    s.fpos = keepPos.length === s.field.length ? keepPos : s.field.map((f) => ({ x: f.x, y: f.y }));
  }
  newBall(s);
}

/* --------------------------------------------------------------- game */
const game = canvasGame<S>({
  width: W,
  height: H,
  background: "#050816",
  init(api) {
    const cfg = CFG[api.ctx.difficulty];
    const s: S = {
      cfg, phase: "ready", pt: 0, runs: 0, wkts: 0, balls: 0, last6: [], field: [], fpos: [], fFrom: [],
      del: chooseDelivery(cfg, false), dir: 0, loft: false, aimFlash: 0,
      swingAt: -1, swingErr: 0, contactAt: -1, shot: null, contactPos: { x: 0, y: 0, z: 0 },
      st: 0, runsShown: 0, applied: false, knock: 0, knockSide: 0, banner: null, timing: null, lastBoundary: false,
      cheer: 0, shake: 0, particles: [], sfx: [], clock: 0, stepCd: 0, over: false, won: false, finishText: "", overMsg: "",
      guide: 1, bounced: false, ball3d: null,
      touch: typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches,
    };
    setField(s);
    s.fpos = s.field.map((f) => ({ x: f.x, y: f.y }));
    newBall(s);
    return s;
  },

  onKeyDown(s, key, api) {
    if (s.over) return;
    if (key === " " || key === "Enter") { swing(s, api); return; }
    const k = key.length === 1 ? key.toLowerCase() : key;
    const step = Math.round(s.dir / 0.8);
    if (k === "ArrowLeft" || k === "a") setAim(s, Math.max(-1, step - 1) * 0.8, s.loft, api);
    else if (k === "ArrowRight" || k === "d") setAim(s, Math.min(1, step + 1) * 0.8, s.loft, api);
    else if (k === "ArrowUp" || k === "w") setAim(s, s.dir, true, api);
    else if (k === "ArrowDown" || k === "s") setAim(s, s.dir, false, api);
  },
  onPointerDown(s, p, api) {
    if (s.over) return;
    // 3D HUD controls (aim row, loft, swing, help, map) – same actions as the keys.
    const gfx = gfxOf<S>(api.ctx);
    const hit = gfx?.hit(p, W, H);
    if (gfx && hit) {
      if (hit === "swing") swing(s, api);
      else if (hit === "loft") setAim(s, s.dir, !s.loft, api);
      else if (hit.startsWith("aim:")) setAim(s, Number(hit.slice(4)), s.loft, api);
      else if (hit === "help") gfx.ui.helpOff = true;
      else if (hit === "map") gfx.ui.map = !gfx.ui.map;
      return;
    }
    const a = pointerAim(s, p.x, p.y);
    setAim(s, a.dir, a.loft, api, s.phase === "ball");
    s.guide = Math.max(s.guide, 0.6);
    swing(s, api);
  },
  onPointerMove(s, p, api) {
    if (s.over || p.down || s.phase === "ball") return;
    const a = pointerAim(s, p.x, p.y);
    s.dir = a.dir;
    if (a.loft !== s.loft) { s.loft = a.loft; s.aimFlash = 1; }
    void api;
  },

  update(s, dt, api) {
    s.clock += dt;
    s.pt += dt;
    s.aimFlash = Math.max(0, s.aimFlash - dt * 2.5);
    s.cheer = Math.max(0, s.cheer - dt * 0.8);
    s.shake = Math.max(0, s.shake - dt * 1.6);
    if (s.banner) s.banner.t += dt;
    if (s.timing) s.timing.t += dt;
    if (s.balls >= 2) s.guide = Math.max(0, s.guide - dt * 0.25);
    for (const q of s.sfx) if (q.at <= s.clock) q.run(api);
    s.sfx = s.sfx.filter((q) => q.at > s.clock);
    for (const p of s.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= 0.99; p.life -= dt; }
    s.particles = s.particles.filter((p) => p.life > 0);

    if (s.phase === "ready") {
      // fielders jog back to their (possibly new) marks
      const k = ease(s.pt / READY_T);
      s.fpos = s.fFrom.map((f, i) => ({ x: f.x + (s.field[i].x - f.x) * k, y: f.y + (s.field[i].y - f.y) * k }));
      if (s.pt >= READY_T) { s.phase = "runup"; s.pt = 0; s.stepCd = 0.25; s.banner = null; }
    } else if (s.phase === "runup") {
      s.stepCd -= dt;
      if (s.stepCd <= 0) { s.stepCd = 0.24 - s.pt * 0.05; api.ctx.sound.tone(95, 45, { type: "sine", volume: 0.07, slideTo: 60 }); }
      if (s.pt >= RUNUP_T) {
        s.phase = "ball";
        s.pt = 0;
        api.ctx.sound.play("whoosh");
        s.overMsg = "";
      }
    } else if (s.phase === "ball") {
      const d = s.del;
      if (!s.bounced && s.pt >= d.T * ((REL_Y - d.yb) / (REL_Y - CONTACT_Y))) {
        s.bounced = true;
        if (d.length !== "yorker") api.ctx.sound.tone(130, 50, { type: "sine", volume: 0.12, slideTo: 80 });
        const b = project(ballAt(d, s.pt).x, d.yb, 0);
        burst(s, b.x, b.y, 6, ["#D8BE8A", "#B59A68"], 40, 120, 1.6, true);
      }
      const bi = s.fpos.length - 1; // bowler follows through
      const fk = ease(s.pt / 0.9);
      s.fpos[bi] = { x: BOWLER_X + (s.field[bi].x - BOWLER_X) * fk, y: 19.4 + (s.field[bi].y - 19.4) * fk };
      if (s.contactAt >= 0 && s.pt >= s.contactAt) {
        // bat meets ball
        const o = ballAt(d, s.contactAt);
        s.contactPos = o;
        s.shot = resolveShot(d, { dir: s.dir, loft: s.loft, err: s.swingErr }, s.cfg, s.field, o);
        s.timing = { err: s.swingErr, text: s.shot.timing, t: 0 };
        const c = s.shot.contact;
        if (c === "miss") {
          // e.g. swung over a yorker: the ball carries on
          s.contactAt = -1;
          s.shot = null;
          s.swingAt = s.swingAt >= 0 ? s.swingAt : 0;
        } else {
          if (c === "edge") { api.ctx.sound.tone(2300, 30, { type: "square", volume: 0.12 }); api.ctx.sound.play("tick"); }
          else batCrack(api, c === "perfect");
          const p = project(o.x, o.y, o.z);
          burst(s, p.x, p.y, c === "perfect" ? 22 : 12, c === "perfect" ? ["#FFFFFF", PALETTE.amber, ACCENT] : ["#FFFFFF", "#F3DDAA"], c === "perfect" ? 260 : 160, 300, 2.2, true);
          if (c === "perfect") s.shake = 0.25;
          s.phase = "shot";
          s.st = 0;
          s.pt = 0;
          s.fFrom = s.fpos.map((f) => ({ ...f }));
          return;
        }
      }
      // no contact: stumps or keeper
      const ts = stumpsTime(d);
      if (s.knock === 0 && s.pt >= ts && hitsStumps(d)) {
        s.knock = 0.001;
        s.knockSide = Math.sign(ballAt(d, ts).x) || 1;
        stumpsClatter(s, api);
        s.shake = 0.45;
        const p = project(0, 0, 0.72);
        burst(s, p.x, p.y, 18, ["#F2E2BC", "#E9D7B0", "#FFFFFF"], 220, 500, 2.4, true);
        if (s.timing === null || s.swingAt < 0) s.timing = s.swingAt >= 0 ? { err: s.swingErr, text: timingLabel(s), t: 0 } : null;
        s.shot = missResult(s, true);
        applyOutcome(s, api);
        s.phase = "result";
        s.pt = 0;
        return;
      }
      if (s.pt >= d.T * 1.24) {
        api.ctx.sound.play("thud"); // into the keeper's gloves
        s.timing = s.swingAt >= 0 ? { err: s.swingErr, text: timingLabel(s), t: 0 } : null;
        s.shot = missResult(s, false);
        applyOutcome(s, api);
        s.phase = "result";
        s.pt = 0;
      }
    } else if (s.phase === "shot") {
      const sh = s.shot!;
      const ev = sh.event;
      const prev = s.st;
      s.st += dt * SIM_SPEED;
      // chasing fielder
      if (ev.fielder >= 0 && ev.fielder < s.fpos.length && sh.path) {
        const from = s.fFrom[ev.fielder];
        const k = ease((s.st - 0.25) / Math.max(0.3, ev.tEvent - 0.25));
        s.fpos[ev.fielder] = { x: from.x + (ev.at.x - from.x) * k, y: from.y + (ev.at.y - from.y) * k };
      }
      // runs ticking up while the batters cross
      const runT = (ev.tDone - 0.1) / Math.max(1, ev.runs || 1);
      if (ev.outcome === "runs") {
        const shown = Math.min(ev.runs, Math.floor(s.st / Math.max(0.8, runT)));
        if (shown > s.runsShown) { s.runsShown = shown; api.ctx.sound.play("coin"); }
      }
      const decisive = ev.outcome === "four" || ev.outcome === "six" || ev.outcome === "caught" || ev.outcome === "bowled";
      if (decisive && prev < ev.tEvent && s.st >= ev.tEvent) {
        applyOutcome(s, api);
        if (ev.outcome === "bowled") {
          s.knock = 0.001; s.knockSide = 1; stumpsClatter(s, api); s.shake = 0.4;
        }
      }
      if (!decisive && prev < ev.tEvent && s.st >= ev.tEvent && ev.outcome !== "wide") api.ctx.sound.play("thud");
      if (!decisive && s.st >= ev.tDone && !s.applied) applyOutcome(s, api);
      if (s.applied && s.st >= Math.max(ev.tEvent, ev.tDone) + 0.15) { s.phase = "result"; s.pt = 0; }
    } else if (s.phase === "result") {
      if (s.shot && s.shot.path) s.st += dt * SIM_SPEED;
      if (s.pt >= RESULT_HOLD) nextBall(s, api);
    } else if (s.phase === "finish") {
      if (s.pt >= FINISH_HOLD) {
        const score = finalScore(s.runs, s.won, BALLS - s.balls);
        api.setScore(score);
        api.end({ score, won: s.won });
      }
    }
    if (s.knock > 0) s.knock += dt;
  },

  render(s, g, api) {
    const t = api.time;
    const gfx = gfxOf<S>(api.ctx);
    if (gfx && gfx.mode !== "2d") {
      // 3D stage underneath; in 3D mode this canvas is a transparent input surface and the HUD has its own layer.
      g.clearRect(0, 0, W, H);
      if (gfx.mode === "loading" || !gfx.view) { drawLoading(g); return; }
      s.ball3d = ballWorld(s);
      gfx.view.frame(s, t);
      gfx.drawHud((hg, w, h) => {
        // Screen-space sparks (the 3D view draws its own at world points).
        const sx = w / W, sy = h / H;
        for (const p of s.particles) {
          if (p.world) continue;
          hg.globalAlpha = clamp(p.life / p.max, 0, 1);
          hg.fillStyle = p.color;
          hg.fillRect(p.x * sx - p.size / 2, p.y * sy - p.size / 2, p.size, p.size);
        }
        hg.globalAlpha = 1;
        return drawHud3d(s, hg, w, h, gfx.ui);
      });
      return;
    }
    const shx = s.shake > 0 ? Math.sin(t * 70) * 6 * s.shake : 0;
    const shy = s.shake > 0 ? Math.cos(t * 55) * 4 * s.shake : 0;
    drawStadium(g, t, seats, s.cheer, shx, shy);
    drawGround(g, shx, shy);

    // bounce marker (pitch-map assist on easier levels)
    let mark: { x: number; y: number; a: number } | null = null;
    if (s.phase === "ball" && s.cfg.marker <= 1 && s.del.length !== "yorker") {
      const f = s.pt / s.del.T;
      if (f >= s.cfg.marker) mark = { x: ballAt(s.del, s.del.T * ((REL_Y - s.del.yb) / (REL_Y - CONTACT_Y))).x, y: s.del.yb, a: Math.min(1, (f - s.cfg.marker) * 6) };
    }
    drawPitch(g, shx, shy, mark);

    // ----- world objects sorted far → near
    type Obj = { d: number; draw: () => void };
    const objs: Obj[] = [];
    const ballW = ballWorld(s);
    // bowler's end stumps
    objs.push({ d: 20.12 - CAM.y, draw: () => drawStumps(g, 20.12, shx, shy, 0, 0) });
    // umpire
    objs.push({ d: 22.6 - CAM.y, draw: () => { const p = project(0.45, 22.6, 0, shx, shy); drawFigure(g, p.x, p.y, p.s, { shirt: "#E9EDF5", pants: "#1A2238", hat: "#E9EDF5" }); } });
    // non-striker
    objs.push({ d: 19.6 - CAM.y, draw: () => { const p = project(1.25, 19.6, 0, shx, shy); drawFigure(g, p.x, p.y, p.s, { shirt: "#1FD1A5", pants: "#F2F4F8", hat: "#0B2236" }); } });
    // fielders (bowler handled separately during run-up)
    const bi = s.field.length - 1;
    s.fpos.forEach((f, i) => {
      if (i === bi && (s.phase === "ready" || s.phase === "runup")) return;
      if (f.y - CAM.y < 2.2 || s.field[i].name === "keeper") return;
      const chasing = s.shot && s.shot.event.fielder === i && (s.phase === "shot" || s.phase === "result");
      const caught = chasing && s.shot!.event.outcome === "caught" && s.st >= s.shot!.event.tEvent;
      objs.push({
        d: f.y - CAM.y,
        draw: () => {
          const p = project(f.x, f.y, 0, shx, shy);
          drawFigure(g, p.x, p.y, p.s, {
            shirt: i === bi ? "#FF6B4A" : "#E5484D", pants: "#F2F4F8", hat: "#1A2238",
            run: chasing ? t * 16 : 0, jump: caught ? Math.abs(Math.sin(t * 9)) * 0.5 : 0,
          });
        },
      });
    });
    // bowler run-up / delivery stride
    if (s.phase === "ready" || s.phase === "runup") {
      const k = s.phase === "ready" ? 0 : Math.min(1, s.pt / RUNUP_T);
      const y = RUNUP_START + (19.4 - RUNUP_START) * (k * 0.7 + 0.3 * k * k);
      const deliv = k > 0.72;
      const arm = deliv ? Math.PI * 2 * ((k - 0.72) / 0.28) + Math.PI * 0.15 : undefined;
      objs.push({
        d: y - CAM.y,
        draw: () => {
          const p = project(BOWLER_X, y, 0, shx, shy);
          drawFigure(g, p.x, p.y, p.s, { shirt: "#FF6B4A", pants: "#F2F4F8", hat: "#1A2238", run: s.phase === "runup" ? s.pt * 15 : 0, arm, jump: deliv ? Math.sin(((k - 0.72) / 0.28) * Math.PI) * 0.35 : 0 });
        },
      });
    }
    // batter + striker's stumps
    objs.push({ d: BATTER.y - CAM.y, draw: () => drawBatterNow(s, g, shx, shy) });
    objs.push({ d: 0 - CAM.y, draw: () => drawStumps(g, 0, shx, shy, s.knock, s.knockSide) });
    // ball
    if (ballW) objs.push({ d: ballW.y - CAM.y - 0.01, draw: () => drawBall(s, g, ballW, shx, shy) });
    objs.sort((a, b) => b.d - a.d);
    for (const o of objs) o.draw();

    // particles
    for (const p of s.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.globalAlpha = 1;

    drawHud(s, g, t);
  },
});

/* ------------------------------------------------------------- helpers */
function timingLabel(s: S) {
  const ms = Math.round(Math.abs(s.swingErr) * 1000);
  return `${s.swingErr < 0 ? "EARLY" : "LATE"} · ${ms}ms · MISSED`;
}

function missResult(s: S, bowled: boolean): ShotResult {
  const d = s.del;
  const swung = s.swingAt >= 0;
  let ev;
  if (bowled) ev = { outcome: "bowled" as const, text: "BOWLED!", sub: swung ? "Through the gate" : "Left it… and lost the stumps" };
  else if (d.wide && !swung) ev = { outcome: "wide" as const, text: "WIDE", sub: "One run added · ball to be re-bowled" };
  else if (d.wide) ev = { outcome: "wide" as const, text: "WIDE", sub: "Too wide to reach · one run added" };
  else ev = { outcome: "dot" as const, text: swung ? "BEATEN!" : "LEFT ALONE", sub: swung ? "Past the edge · dot ball" : "Dot ball" };
  return {
    contact: "miss", path: null, edge: false, timing: "",
    event: { ...ev, runs: ev.outcome === "wide" ? 1 : 0, tEvent: 0, tDone: 0, fielder: -1, at: { x: 0, y: 0 } , dropped: false },
  };
}

/** Where the ball is right now in world space, or null when not in play. */
function ballWorld(s: S): { x: number; y: number; z: number; trail: { x: number; y: number; z: number }[] } | null {
  const d = s.del;
  if (s.phase === "ball" || (s.phase === "result" && !s.shot?.path)) {
    if (s.phase === "result") {
      if (s.shot?.event.outcome !== "bowled" && s.shot?.event.outcome !== "caught") return null;
      if (s.shot?.event.outcome === "caught") return null;
      // bowled: ball rests by the stumps
      const p = ballAt(d, stumpsTime(d));
      return { x: p.x, y: -0.2, z: 0.05, trail: [] };
    }
    if (s.pt > d.T * 1.24) return null;
    const trail = [];
    for (let i = 1; i <= 7; i++) trail.push(ballAt(d, Math.max(0, s.pt - i * 0.014)));
    return { ...ballAt(d, s.pt), trail };
  }
  if ((s.phase === "shot" || s.phase === "result") && s.shot) {
    const sh = s.shot, ev = sh.event;
    if (!sh.path) {
      // edge to keeper / slip: ball deflects behind the batter
      const tt = s.st;
      if (tt > 0.5) return null;
      const o = s.contactPos;
      const p = { x: o.x + tt * (ev.at.x - o.x) * 2, y: o.y + tt * (ev.at.y - o.y) * 2, z: o.z + tt * 1.2 };
      return { ...p, trail: [] };
    }
    const path = sh.path;
    const st = s.st;
    if ((ev.outcome === "runs" || ev.outcome === "dot") && st > ev.tEvent) {
      // thrown back to the keeper
      const k = clamp((st - ev.tEvent - 0.25) / Math.max(0.2, ev.tDone - ev.tEvent - 0.25), 0, 1);
      const a = ev.at;
      if (k >= 1) return null;
      return { x: a.x + (0 - a.x) * k, y: a.y + (-2.5 - a.y) * k, z: 1.2 + Math.sin(k * Math.PI) * Math.min(14, Math.hypot(a.x, a.y) * 0.25), trail: [] };
    }
    const p = pathAt(path, st);
    if (ev.dropped && st > path.tEnd) p.z = Math.max(0, p.z - (st - path.tEnd) * 6);
    const trail = [];
    for (let i = 1; i <= 8; i++) trail.push(pathAt(path, Math.max(0, st - i * 0.03)));
    return { ...p, trail };
  }
  return null;
}

function drawBall(s: S, g: CanvasRenderingContext2D, b: { x: number; y: number; z: number; trail: { x: number; y: number; z: number }[] }, shx: number, shy: number) {
  if (b.y - CAM.y < 1.2) return;
  const p = project(b.x, b.y, b.z, shx, shy);
  const sh = project(b.x, b.y, 0, shx, shy);
  const r = Math.max(3, 0.036 * p.s * 1.9);
  // shadow
  g.fillStyle = `rgba(0,0,0,${clamp(0.4 - b.z * 0.03, 0.08, 0.4)})`;
  g.beginPath();
  g.ellipse(sh.x, sh.y, r * 1.1, r * 0.4, 0, 0, Math.PI * 2);
  g.fill();
  // trail
  if (b.trail.length) {
    g.strokeStyle = s.phase === "shot" ? "rgba(31,209,165,0.8)" : "rgba(255,255,255,0.75)";
    g.lineCap = "round";
    let prev = p;
    b.trail.forEach((q, i) => {
      if (q.y - CAM.y < 1.2) return;
      const pq = project(q.x, q.y, q.z, shx, shy);
      g.globalAlpha = 0.5 * (1 - i / b.trail.length);
      g.lineWidth = r * 1.6 * (1 - i / b.trail.length);
      g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(pq.x, pq.y); g.stroke();
      prev = pq;
    });
    g.globalAlpha = 1;
  }
  const bg = g.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, 0.5, p.x, p.y, r);
  bg.addColorStop(0, "#FFFFFF");
  bg.addColorStop(1, "#C9D2E3");
  g.shadowColor = s.phase === "shot" ? ACCENT : "#FFFFFF";
  g.shadowBlur = 16;
  g.fillStyle = bg;
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;
}

function batAngle(s: S): { bat: number; lean: number } {
  // stance → backlift during the run-up → swing → follow-through
  const stance = 0.2;
  if (s.phase === "ready") return { bat: stance, lean: 0 };
  if (s.phase === "runup") return { bat: stance + (2.1 - stance) * ease(clamp((s.pt - 0.7) / 0.6, 0, 1)), lean: 0 };
  const follow = s.loft ? -2.7 : s.dir < -0.3 ? -1.7 : s.dir > 0.3 ? -2.2 : -2.3;
  const lean = s.dir;
  let since = -1;
  if (s.phase === "ball") since = s.swingAt >= 0 ? s.pt - s.swingAt : -1;
  else if (s.swingAt >= 0 || s.shot?.path || s.shot?.contact === "edge") since = 1;
  if (since < 0) return { bat: 2.1, lean: 0 };
  const k = clamp(since / SWING_DUR, 0, 1);
  // fast downswing, slower follow-through
  const e = k < 0.35 ? (k / 0.35) * 0.55 : 0.55 + 0.45 * ease((k - 0.35) / 0.65);
  return { bat: 2.1 + (follow - 2.1) * e, lean: lean * e };
}

function drawBatterNow(s: S, g: CanvasRenderingContext2D, shx: number, shy: number) {
  const p = project(BATTER.x, BATTER.y, 0, shx, shy);
  const { bat, lean } = batAngle(s);
  drawBatter(g, p.x, p.y, p.s, bat, lean, 0);
}

/* ------------------------------------------------------------------ HUD */
function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 12) {
  g.fillStyle = "rgba(6,10,24,0.78)";
  g.strokeStyle = "rgba(31,209,165,0.28)";
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.stroke();
}

function drawHud(s: S, g: CanvasRenderingContext2D, t: number) {
  g.textBaseline = "middle";
  // ----- scoreboard
  panel(g, 10, 10, 238, 104);
  g.textAlign = "left";
  g.fillStyle = ACCENT;
  g.font = "800 12px system-ui, sans-serif";
  g.fillText(`CHASING ${s.cfg.target}`, 22, 27);
  g.fillStyle = PALETTE.muted;
  g.textAlign = "right";
  const legal = Math.min(s.balls, BALLS);
  g.fillText(`OVERS ${Math.floor(legal / 6)}.${legal % 6} / 3`, 236, 27);
  g.textAlign = "left";
  g.fillStyle = PALETTE.text;
  g.font = "900 34px system-ui, sans-serif";
  const sc = `${s.runs}/${s.wkts}`;
  g.fillText(sc, 20, 58);
  const need = Math.max(0, s.cfg.target - s.runs), left = BALLS - legal;
  g.font = "700 13px system-ui, sans-serif";
  g.fillStyle = PALETTE.amber;
  const rrr = left > 0 ? (need / (left / 6)).toFixed(2) : "–";
  g.fillText(need > 0 ? `NEED ${need} OFF ${left}` : "TARGET REACHED", 124, 50);
  g.fillStyle = PALETTE.muted;
  g.font = "600 12px system-ui, sans-serif";
  g.fillText(need > 0 ? `REQ. RATE ${rrr}` : `${left} balls spare`, 124, 67);
  // wickets pips
  for (let i = 0; i < WICKETS; i++) {
    g.fillStyle = i < s.wkts ? PALETTE.red : "rgba(247,248,252,0.18)";
    g.beginPath(); g.roundRect(22 + i * 16, 80, 11, 24, 3); g.fill();
  }
  // last six balls strip
  for (let i = 0; i < 6; i++) {
    const v = s.last6[i];
    const x = 80 + i * 27, y = 92;
    let col = "rgba(247,248,252,0.08)", tc: string = PALETTE.muted;
    if (v === "W") { col = PALETTE.red; tc = "#fff"; }
    else if (v === "6") { col = PALETTE.amber; tc = "#1a1205"; }
    else if (v === "4") { col = ACCENT; tc = "#04241c"; }
    else if (v === "Wd") { col = "rgba(0,212,255,0.25)"; tc = PALETTE.cyan; }
    else if (v) { col = "rgba(247,248,252,0.16)"; tc = PALETTE.text; }
    g.fillStyle = col;
    g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = tc;
    g.textAlign = "center";
    g.font = `800 ${v === "Wd" ? 9 : 12}px system-ui, sans-serif`;
    g.fillText(v ?? "", x, y + 1);
  }

  drawRadar(s, g);

  // ----- delivery info / phase prompt (top centre)
  g.textAlign = "center";
  let prompt = "";
  let pc: string = PALETTE.muted;
  if (s.phase === "ready") { prompt = s.overMsg || (s.balls === 0 && s.runs === 0 ? "THE CHASE BEGINS" : "BOWLER WALKING BACK"); pc = s.overMsg ? PALETTE.amber : PALETTE.muted; }
  else if (s.phase === "runup") { prompt = "BOWLER RUNNING IN · GET READY"; pc = PALETTE.text; }
  else if (s.phase === "ball" || s.phase === "shot" || s.phase === "result") { prompt = `${s.del.label.toUpperCase()} · ${s.del.kmh} KM/H`; pc = PALETTE.cyan; }
  if (prompt && s.phase !== "finish") {
    g.font = "700 13px system-ui, sans-serif";
    const w = g.measureText(prompt).width + 28;
    g.fillStyle = "rgba(6,10,24,0.6)";
    g.beginPath(); g.roundRect(W / 2 - w / 2, 14, w, 26, 13); g.fill();
    g.fillStyle = pc;
    g.fillText(prompt, W / 2, 28);
  }

  // ----- banner
  if (s.banner && (s.phase === "shot" || s.phase === "result") ) {
    const b = s.banner;
    const a = clamp(b.t * 5, 0, 1);
    const pop = 1 + 0.25 * Math.max(0, 1 - b.t * 4);
    g.save();
    g.globalAlpha = a;
    g.translate(W / 2, 150);
    g.scale(pop, pop);
    const bh = b.big ? 108 : 84;
    const bgr = g.createLinearGradient(-260, 0, 260, 0);
    bgr.addColorStop(0, "rgba(5,8,22,0)");
    bgr.addColorStop(0.2, "rgba(5,8,22,0.72)");
    bgr.addColorStop(0.8, "rgba(5,8,22,0.72)");
    bgr.addColorStop(1, "rgba(5,8,22,0)");
    g.fillStyle = bgr;
    g.fillRect(-260, -bh / 2 - 4, 520, bh);
    g.font = `900 ${b.big ? 60 : 40}px system-ui, sans-serif`;
    g.fillStyle = b.color;
    g.shadowColor = b.color;
    g.shadowBlur = 26;
    g.fillText(b.text, 0, 0);
    g.shadowBlur = 0;
    g.font = "700 15px system-ui, sans-serif";
    g.fillStyle = PALETTE.text;
    g.fillText(b.sub, 0, b.big ? 42 : 34);
    g.restore();
  } else if (s.phase === "shot" && s.shot && s.shot.event.outcome === "runs" && s.runsShown > 0) {
    g.font = "900 34px system-ui, sans-serif";
    g.fillStyle = PALETTE.text;
    panel(g, W / 2 - 120, 126, 240, 48, 24);
    g.fillStyle = PALETTE.text;
    g.fillText(`RUNNING… ${s.runsShown}`, W / 2, 151);
  }

  // ----- timing meter
  if (s.timing && (s.phase === "shot" || s.phase === "result") && s.timing.t < 3) {
    const y = 228, w = 240, x0 = W / 2 - w / 2;
    const span = s.cfg.E * 1.25;
    g.globalAlpha = clamp(s.timing.t * 5, 0, 1) * clamp((3 - s.timing.t) * 2, 0, 1);
    panel(g, x0 - 12, y - 20, w + 24, 48, 10);
    const zone = (a: number, b: number, c: string) => { g.fillStyle = c; g.fillRect(x0 + ((a + span) / (2 * span)) * w, y - 4, ((b - a) / (2 * span)) * w, 8); };
    zone(-span, span, "rgba(255,77,109,0.45)");
    zone(-s.cfg.E, s.cfg.E, "rgba(255,181,71,0.6)");
    zone(-s.cfg.G, s.cfg.G, "rgba(0,212,255,0.6)");
    zone(-s.cfg.P, s.cfg.P, ACCENT);
    const mx = x0 + clamp((s.timing.err + span) / (2 * span), 0, 1) * w;
    g.fillStyle = "#FFFFFF";
    g.beginPath(); g.moveTo(mx, y - 6); g.lineTo(mx - 6, y - 14); g.lineTo(mx + 6, y - 14); g.closePath(); g.fill();
    g.font = "700 11px system-ui, sans-serif";
    g.fillStyle = PALETTE.muted;
    g.textAlign = "left"; g.fillText("EARLY", x0, y + 15);
    g.textAlign = "right"; g.fillText("LATE", x0 + w, y + 15);
    g.textAlign = "center"; g.fillStyle = PALETTE.text; g.fillText(s.timing.text, W / 2, y + 15);
    g.globalAlpha = 1;
  }

  // ----- aim selector (bottom right, clear of the batter)
  const ay = H - 28, sx0 = W - 338;
  const segs = [["LEG", -0.8], ["STRAIGHT", 0], ["OFF", 0.8]] as const;
  panel(g, sx0, ay - 20, 328, 40, 20);
  segs.forEach(([label, v], i) => {
    const x = sx0 + 8 + i * 76;
    const active = Math.abs(s.dir - v) < 0.4 || (i === 0 && s.dir < -0.4) || (i === 2 && s.dir > 0.4);
    g.fillStyle = active ? "rgba(31,209,165,0.92)" : "rgba(247,248,252,0.07)";
    g.shadowColor = ACCENT;
    g.shadowBlur = active ? 6 + s.aimFlash * 12 : 0;
    g.beginPath(); g.roundRect(x, ay - 13, 72, 26, 13); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = active ? "#04241c" : PALETTE.muted;
    g.font = "800 11px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(label, x + 36, ay + 1);
  });
  // continuous aim needle
  const nx = sx0 + 8 + 36 + ((clamp(s.dir, -1, 1) + 0.8) / 1.6) * 152;
  g.fillStyle = "#FFFFFF";
  g.beginPath(); g.moveTo(nx, ay - 15); g.lineTo(nx - 5, ay - 22); g.lineTo(nx + 5, ay - 22); g.closePath(); g.fill();
  const lx = sx0 + 240;
  g.fillStyle = s.loft ? PALETTE.amber : "rgba(247,248,252,0.07)";
  g.shadowColor = PALETTE.amber;
  g.shadowBlur = s.loft ? 8 + s.aimFlash * 12 : 0;
  g.beginPath(); g.roundRect(lx, ay - 13, 80, 26, 13); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = s.loft ? "#1a1205" : PALETTE.muted;
  g.fillText(s.loft ? "▲ LOFTED" : "▼ GROUND", lx + 40, ay + 1);

  // ----- control hints / touch-zone guide
  if (s.guide > 0 && s.phase !== "finish") {
    g.globalAlpha = s.guide * 0.9;
    g.setLineDash([5, 7]);
    g.strokeStyle = "rgba(247,248,252,0.25)";
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, H * 0.5); g.lineTo(W, H * 0.5); g.stroke();
    g.beginPath(); g.moveTo(W * 0.37, H * 0.5); g.lineTo(W * 0.37, H - 60); g.moveTo(W * 0.63, H * 0.5); g.lineTo(W * 0.63, H - 60); g.stroke();
    g.setLineDash([]);
    g.font = "700 12px system-ui, sans-serif";
    g.fillStyle = PALETTE.text;
    g.textAlign = "right";
    g.fillText("▲ TAP ABOVE = LOFT", W - 14, H * 0.5 - 12);
    g.fillText("▼ TAP BELOW = ALONG THE GROUND", W - 14, H * 0.5 + 12);
    g.textAlign = "left";
    g.fillText("← LEG SIDE", 14, H - 66);
    g.textAlign = "right";
    g.fillText("OFF SIDE →", W - 14, H - 66);
    g.globalAlpha = 1;
  }
  panel(g, 10, H - 48, 206, 40, 12);
  g.font = "700 11px system-ui, sans-serif";
  g.fillStyle = PALETTE.text;
  g.textAlign = "left";
  g.fillText(s.touch ? "TAP TO SWING" : "SPACE / TAP  ·  SWING", 22, H - 36);
  g.fillStyle = PALETTE.muted;
  g.fillText(s.touch ? "TAP SPOT = AIM · TOP = LOFT" : "←/→ AIM  ·  ↑ LOFT  ·  ↓ GROUND", 22, H - 20);

  // ----- finish
  if (s.phase === "finish") {
    const a = clamp(s.pt * 3, 0, 1);
    g.globalAlpha = a;
    g.fillStyle = "rgba(5,8,22,0.55)";
    g.fillRect(0, 140, W, 120);
    g.font = "900 48px system-ui, sans-serif";
    g.textAlign = "center";
    const c = s.won ? ACCENT : PALETTE.red;
    g.fillStyle = c;
    g.shadowColor = c;
    g.shadowBlur = 24;
    g.fillText(s.won ? "TARGET CHASED!" : "CHASE OVER", W / 2, 186);
    g.shadowBlur = 0;
    g.font = "700 16px system-ui, sans-serif";
    g.fillStyle = PALETTE.text;
    g.fillText(s.finishText, W / 2, 226);
    g.globalAlpha = 1;
  }
  void t;
}

function drawRadar(s: S, g: CanvasRenderingContext2D) {
  const cx = W - 76, cy = 80, sc = 0.98;
  panel(g, W - 146, 10, 136, 150, 12);
  const toR = (x: number, y: number) => ({ x: cx + x * sc * 0.98, y: cy - (y - 9) * sc * 0.98 });
  g.fillStyle = "rgba(46,145,87,0.45)";
  g.strokeStyle = "rgba(247,248,252,0.7)";
  g.lineWidth = 1.2;
  g.beginPath(); g.ellipse(cx, cy, 60 * sc * 0.98, 62 * sc * 0.98, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = "rgba(247,248,252,0.22)";
  g.setLineDash([2, 3]);
  g.beginPath(); g.ellipse(cx, cy, 27 * sc, 29 * sc, 0, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  const a = toR(-1.5, 20), b = toR(1.5, -1);
  g.fillStyle = "#D8BE8A";
  g.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  // shot path
  const sh = s.shot;
  if (sh && sh.path && (s.phase === "shot" || s.phase === "result")) {
    g.strokeStyle = sh.event.outcome === "six" ? PALETTE.amber : sh.event.outcome === "four" ? ACCENT : sh.event.outcome === "caught" ? PALETTE.red : "#FFFFFF";
    g.lineWidth = 1.6;
    g.beginPath();
    const end = Math.min(s.st, sh.path.tEnd);
    for (let tt = 0; tt <= end; tt += 0.05) { const p = pathAt(sh.path, tt); const r = toR(p.x, p.y); if (tt === 0) g.moveTo(r.x, r.y); else g.lineTo(r.x, r.y); }
    g.stroke();
  }
  // fielders
  s.fpos.forEach((f, i) => {
    const r = toR(f.x, f.y);
    g.fillStyle = i === s.fpos.length - 1 ? "#FF6B4A" : "#E5484D";
    g.beginPath(); g.arc(r.x, r.y, 2.6, 0, Math.PI * 2); g.fill();
  });
  const bt = toR(BATTER.x, BATTER.y);
  g.fillStyle = ACCENT;
  g.beginPath(); g.arc(bt.x, bt.y, 3, 0, Math.PI * 2); g.fill();
  // aim wedge
  const th = (s.dir * 68 * Math.PI) / 180;
  g.strokeStyle = s.loft ? PALETTE.amber : "rgba(31,209,165,0.9)";
  g.lineWidth = 1.5;
  g.setLineDash([3, 3]);
  g.beginPath(); g.moveTo(bt.x, bt.y); g.lineTo(bt.x + Math.sin(th) * 34, bt.y - Math.cos(th) * 34); g.stroke();
  g.setLineDash([]);
  const bw = ballWorld(s);
  if (bw) {
    const r = toR(bw.x, bw.y);
    g.fillStyle = "#FFFFFF";
    g.beginPath(); g.arc(r.x, r.y, 2.4, 0, Math.PI * 2); g.fill();
  }
  g.font = "700 9px system-ui, sans-serif";
  g.fillStyle = PALETTE.muted;
  g.textAlign = "center";
  g.fillText("FIELD MAP", cx, 151);
}

/** The canvas game wrapped with its lazily loaded 3D broadcast view (2D renderer kept as the fallback). */
export default with3d<S>(game, () => import("./view3d").then((m) => m.createBattingView));
