/**
 * Engine v4 fielding layer (MIRRORED – see types.ts).
 *
 * The batting models (model3.ts) decide what the batter did: runs, or a dismissal with a hint (edge / skied / miss /
 * run). This layer then decides what the FIELD did with it, using the field preset in force and the fielders' ratings:
 *
 *  - who is where: `placeFielders` puts the nine outfielders (XI minus keeper and bowler) on the preset's spots
 *    (best fielders to the close catching spots, then the deep, then the ring) – the 3D scene uses the same function;
 *  - catches: every catching chance gets a fielder in the region the ball went, a style (edge → keeper / slip cordon,
 *    skied → running / boundary / regulation, the bowler for caught & bowled) and a difficulty; harder chances and
 *    weaker fielders drop more (~10–15% of chances overall). To keep catches taken the same as v3, extra chances are
 *    created on 0–2 run balls at the rate that replaces the dropped ones (`chanceRate`, set by match.ts);
 *  - would-be fours: a deep fielder in that region sometimes saves on the rope (4 → 3 or 2), otherwise is often
 *    seen chasing ("beaten"); a ring fielder occasionally dives to stop one;
 *  - singles / twos: diving stops (1 → 0), misfields (+1, rarely to the rope), and run-out chances – the v3 run outs
 *    are the chances that were taken; missed shies / fumbled throws are added on top (no change to the score).
 *
 * All draws come from the ball's own "fielding" RNG stream, so v1–v3 matches (which never call this) are untouched.
 */
import { CLOSE_SPOTS, type FieldSpot, fieldPositions } from "./field";
import type { Rng } from "./rng";
import type { Direction, FieldPreset, FieldingPlay, Wicket } from "./types";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Unit-field coordinates (right-hander, +x = off side, −y = towards the bowler) of every region name the engine emits. */
export const REGION_XY: Readonly<Record<string, readonly [number, number]>> = {
  "slip": [0.12, 0.16], "2nd slip": [0.2, 0.15], "gully": [0.3, 0.1], "short leg": [-0.12, 0.02], "silly point": [0.12, -0.03],
  "point": [0.42, 0.0], "backward point": [0.42, 0.14], "cover": [0.38, -0.25], "extra cover": [0.26, -0.38], "mid-off": [0.12, -0.45], "mid-on": [-0.12, -0.45],
  "midwicket": [-0.38, -0.2], "square leg": [-0.42, 0.05], "short fine leg": [-0.25, 0.3], "short third man": [0.28, 0.3],
  "third man": [0.55, 0.78], "deep point": [0.93, 0.08], "deep cover": [0.8, -0.5], "deep extra cover": [0.55, -0.8], "long-off": [0.3, -0.92],
  "long-on": [-0.3, -0.92], "the sightscreen": [0, -1], "deep midwicket": [-0.82, -0.45], "cow corner": [-0.62, -0.75], "deep square leg": [-0.95, 0.12],
  "backward square leg": [-0.78, 0.5], "leg slip": [-0.12, 0.16], "short midwicket": [-0.2, -0.22], "fine leg": [-0.5, 0.82], "the keeper": [0, 0.22], "the bowler": [0, -0.85],
};

/** Angle of a point in degrees: 0 = straight back past the bowler, +90 = square on the off side, ±180 = behind. */
const angleOf = (x: number, y: number) => (Math.atan2(x, -y) * 180) / Math.PI;
const angDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

export interface FielderSpot { playerId: string; spot: FieldSpot }


/**
 * The nine outfielders on their spots for a preset (right-hander coordinates – mirror x for a left-hander). `fielders`
 * are the fielding XI minus keeper and bowler with their (difficulty-adjusted) fielding rating. Deterministic: best
 * fielders (rating, then id) go to the close catching spots first, then the deep spots, then the ring.
 */
export function placeFielders(fielders: readonly { id: string; field: number }[], preset: FieldPreset, maxOut: number, custom?: readonly string[] | null): FielderSpot[] {
  const spots = fieldPositions(preset, maxOut, false, custom);
  const prio = (s: FieldSpot) => (CLOSE_SPOTS.has(s.name) ? 0 : s.deep ? 1 : 2);
  const order = spots.map((s, i) => ({ s, i })).sort((a, b) => prio(a.s) - prio(b.s) || a.i - b.i).map((x) => x.s);
  const ranked = [...fielders].sort((a, b) => b.field - a.field || (a.id < b.id ? -1 : 1));
  return ranked.slice(0, order.length).map((f, i) => ({ playerId: f.id, spot: order[i] }));
}

export interface FieldingCtx {
  spots: FielderSpot[];
  keeper: string;
  bowler: string;
  /** Fielding rating (difficulty-adjusted) of a fielding-side player. */
  rating: (id: string) => number;
}

export interface FieldingIn {
  /** Runs off the bat decided by the batting model. */
  runs: number;
  wicket: Wicket | null;
  /** Hint of the batting model's dismissal (edge / skied / miss / run), null when not out. */
  hint: "edge" | "miss" | "skied" | "run" | null;
  /** Ball was a no-ball or a free hit: no catch can count. */
  noCatch: boolean;
  /** Byes / leg-byes (bat never touched it): no fielding play. */
  byes: boolean;
  /** Free-hit dismissal that was cancelled. */
  freeHitSaved: boolean;
  region: string | null;
  direction: Direction;
  lofted: boolean;
  /** Per-ball probability of an extra catching chance on a 0–2 run ball (replaces the dropped ones – see match.ts). */
  chanceRate: number;
  /** Per-ball probability of a missed run-out chance on a 1 or 2. */
  runOutMissRate: number;
  striker: string;
}

export interface FieldingOut {
  runs: number;
  wicket: Wicket | null;
  region: string | null;
  fielding: FieldingPlay | null;
}

/** Base drop probability per chance difficulty (× the fielder factor 1.45 − 0.9·field/100: 1.0 at 50, 0.64 at 90). */
export const DROP_BASE: Record<"sitter" | "regulation" | "hard", number> = { sitter: 0.03, regulation: 0.08, hard: 0.27 };
/** Would-be four with a deep fielder within 30° of its line: chance of a save on the rope (× field / 70). */
export const BOUNDARY_SAVE = 0.07;
/** Share of the batting model's run outs that the fielders miss (× 1.6 − field/100). */
export const RUN_OUT_MISSED = 0.4;

const SECTOR: Record<Direction, [number, number]> = { off: [15, 165], straight: [-40, 40], leg: [-165, -15] };
const inSector = (s: FieldSpot, dir: Direction) => {
  const a = angleOf(s.x, s.y);
  const [lo, hi] = SECTOR[dir];
  return a >= lo && a <= hi;
};

/** Region name for a spot (lower case, as regionFor writes them). */
export const spotRegion = (s: FieldSpot) => s.name.toLowerCase();

/** The fielder nearest (by angle) to a region, among deep or ring spots, within `maxDeg`; null if none. */
function nearestTo(ctx: FieldingCtx, region: string | null, deep: boolean, maxDeg: number): FielderSpot | null {
  const xy = region ? REGION_XY[region] : undefined;
  if (!xy) return null;
  const a = angleOf(xy[0], xy[1]);
  let best: FielderSpot | null = null, bd = Infinity;
  for (const f of ctx.spots) {
    if (f.spot.deep !== deep) continue;
    const d = angDiff(a, angleOf(f.spot.x, f.spot.y));
    if (d <= maxDeg && d < bd) { bd = d; best = f; }
  }
  return best;
}

/** v5 helper: the fielder nearest (by angle) to a region among deep (or ring) spots within `maxDeg`; null if none. */
export const nearestFielder = (ctx: FieldingCtx, region: string | null, deep: boolean, maxDeg: number): FielderSpot | null => nearestTo(ctx, region, deep, maxDeg);

const dropFactor = (field: number) => clamp(1.45 - 0.9 * (field / 100), 0.5, 1.4);

type CatchStyle = Extract<FieldingPlay, { kind: "catch" }>["style"];
type Chance = Extract<FieldingPlay, { kind: "dropped" }>["chance"];

/** Who gets a catching chance, where, and how hard it is. */
function catchingChance(ctx: FieldingCtx, inp: FieldingIn, edge: boolean, preset: { keeperFirst: boolean; bowlerFirst: boolean }, rng: Rng): { fielder: string; region: string; style: CatchStyle; chance: Chance } {
  const grade = (style: CatchStyle): Chance => (style === "regulation" || style === "keeper" ? (rng.chance(0.25) ? "sitter" : "regulation") : style === "caught_and_bowled" ? (rng.chance(0.5) ? "regulation" : "hard") : "hard");
  if (preset.keeperFirst) {
    const style: CatchStyle = "keeper";
    const chance: Chance = rng.chance(0.2) ? "hard" : grade(style);
    return { fielder: ctx.keeper, region: "the keeper", style, chance };
  }
  if (preset.bowlerFirst) return { fielder: ctx.bowler, region: "the bowler", style: "caught_and_bowled", chance: grade("caught_and_bowled") };
  if (edge) {
    const cordon = ctx.spots.filter((f) => f.spot.name === "Slip" || f.spot.name === "2nd slip" || f.spot.name === "Gully");
    if (cordon.length) {
      const f = rng.pick(cordon);
      const style: CatchStyle = rng.chance(0.35) ? "diving" : "regulation";
      return { fielder: f.playerId, region: spotRegion(f.spot), style, chance: grade(style) };
    }
    // No slips: the edge carries to the keeper.
    return { fielder: ctx.keeper, region: "the keeper", style: "keeper", chance: rng.chance(0.3) ? "hard" : grade("keeper") };
  }
  // Skied / mistimed: a fielder in the direction of the shot – deep more often for lofted shots.
  const wantDeep = rng.chance(inp.lofted ? 0.62 : 0.3);
  let pool = ctx.spots.filter((f) => inSector(f.spot, inp.direction) && f.spot.deep === wantDeep);
  if (!pool.length) pool = ctx.spots.filter((f) => inSector(f.spot, inp.direction));
  if (!pool.length) pool = ctx.spots;
  const f = rng.pick(pool);
  let style: CatchStyle;
  if (f.spot.deep) style = rng.weighted<CatchStyle>([["boundary", 30], ["running", 40], ["regulation", 30]]);
  else if (CLOSE_SPOTS.has(f.spot.name)) style = rng.chance(0.4) ? "diving" : "regulation";
  else style = rng.weighted<CatchStyle>([["running", 28], ["diving", 22], ["regulation", 50]]);
  return { fielder: f.playerId, region: spotRegion(f.spot), style, chance: grade(style) };
}

/** Applies the fielding layer to one (non-wide) delivery. Pure: returns the adjusted runs / wicket / region. */
export function applyFielding(inp: FieldingIn, ctx: FieldingCtx, rng: Rng): FieldingOut {
  let { runs, wicket, region } = inp;
  const out = (fielding: FieldingPlay | null): FieldingOut => ({ runs, wicket, region, fielding });
  if (inp.byes || inp.freeHitSaved) return out(null);

  // 1. Catches the batting model produced: the chance is taken or put down.
  if (wicket?.kind === "caught") {
    const c = catchingChance(ctx, inp, inp.hint === "edge", { keeperFirst: wicket.fielder === ctx.keeper, bowlerFirst: wicket.fielder === ctx.bowler }, rng);
    region = c.region;
    if (rng.chance(clamp(DROP_BASE[c.chance] * dropFactor(ctx.rating(c.fielder)), 0, 0.6))) {
      wicket = null;
      runs = rng.weighted<number>([[0, 50], [1, 38], [2, 12]]);
      return out({ kind: "dropped", fielder: c.fielder, chance: c.chance });
    }
    wicket = { ...wicket, fielder: c.fielder };
    return out({ kind: "catch", fielder: c.fielder, style: c.style });
  }

  // 2. Run outs the batting model produced are run-out chances: most are taken, RUN_OUT_MISSED of them are missed
  //    (the batters then complete the run they were going for).
  if (wicket?.kind === "run_out") {
    // The fielder is the thrower (direct hit, or a throw to the keeper / bowler).
    const direct = rng.chance(0.4);
    const ring = ctx.spots.filter((f) => !f.spot.deep);
    const near = nearestTo(ctx, region, false, 60) ?? rng.pick(ring.length ? ring : ctx.spots);
    const fielder = near.playerId;
    if (!region) region = spotRegion(near.spot);
    if (rng.chance(RUN_OUT_MISSED * clamp(1.6 - ctx.rating(fielder) / 100, 0.6, 1.4))) {
      wicket = null;
      runs += 1;
      return out({ kind: "run_out_chance", fielder, direct, hit: false });
    }
    wicket = { ...wicket, fielder };
    return out({ kind: "run_out_chance", fielder, direct, hit: true });
  }
  if (wicket) return out(null); // bowled, lbw, stumped, hit wicket

  // 3. Extra catching chances on 0–2 run balls (the replacements for dropped catches – see the header).
  if (runs <= 2 && !inp.noCatch && inp.chanceRate > 0 && rng.chance(inp.chanceRate)) {
    const edge = !inp.lofted && rng.chance(0.35);
    const keeperFirst = edge && rng.chance(0.55);
    const c = catchingChance(ctx, inp, edge, { keeperFirst, bowlerFirst: !edge && rng.chance(0.06) }, rng);
    region = c.region;
    if (rng.chance(clamp(DROP_BASE[c.chance] * dropFactor(ctx.rating(c.fielder)), 0, 0.6))) return out({ kind: "dropped", fielder: c.fielder, chance: c.chance });
    runs = 0;
    wicket = { kind: "caught", batter: inp.striker, bowler: ctx.bowler, fielder: c.fielder };
    return out({ kind: "catch", fielder: c.fielder, style: c.style });
  }

  // 4. Would-be fours: saved on the rope, stopped by a diving ring fielder, or chased in vain.
  if (runs === 4) {
    const deep = nearestTo(ctx, region, true, 30);
    if (deep && rng.chance(BOUNDARY_SAVE * clamp(ctx.rating(deep.playerId) / 70, 0.5, 1.4))) {
      const saved = rng.chance(0.6) ? 1 : 2;
      runs = 4 - saved;
      return out({ kind: "boundary_save", fielder: deep.playerId, saved });
    }
    const ring = nearestTo(ctx, region, false, 22);
    if (!inp.lofted && ring && rng.chance(0.03 * clamp(ctx.rating(ring.playerId) / 70, 0.5, 1.4))) {
      runs = rng.chance(0.6) ? 0 : 1;
      return out({ kind: "diving_stop", fielder: ring.playerId, saved: 4 - runs });
    }
    const chaser = nearestTo(ctx, region, true, 50);
    if (chaser && rng.chance(0.7)) return out({ kind: "beaten", fielder: chaser.playerId });
    if (ring && rng.chance(0.35)) return out({ kind: "beaten", fielder: ring.playerId });
    return out(null);
  }

  // 5. Singles and twos: run-out chances that were missed, diving stops, misfields.
  if (runs === 1 || runs === 2) {
    // Singles are fielded in the ring, twos in the deep.
    const near = nearestTo(ctx, region, runs === 2, runs === 2 ? 40 : 35);
    if (near && rng.chance(inp.runOutMissRate)) {
      const direct = rng.chance(0.65);
      return out({ kind: "run_out_chance", fielder: near.playerId, direct, hit: false });
    }
    if (near && runs === 1 && rng.chance(0.055 * clamp(ctx.rating(near.playerId) / 70, 0.5, 1.4))) {
      runs = 0;
      return out({ kind: "diving_stop", fielder: near.playerId, saved: 1 });
    }
    if (near && rng.chance((runs === 1 ? 0.03 : 0.02) * clamp(1.6 - ctx.rating(near.playerId) / 100, 0.6, 1.4))) {
      // Rarely the fumble runs away to the rope (all four runs to the batter, like an overthrow boundary).
      const toRope = runs === 1 && rng.chance(0.1);
      const extra = toRope ? 3 : 1;
      runs += extra;
      return out({ kind: "misfield", fielder: near.playerId, extra });
    }
  }
  return out(null);
}
