/**
 * Match conditions (engine v3, MIRRORED – see types.ts): pitch + weather, chosen per match.
 *
 * Deterministic: when a season / exhibition doesn't fix them, they are drawn from the match seed + id
 * (`conditionsFor`), so a replay always sees the same conditions.
 *
 * Effects (documented, deliberately modest – see conditionEffect):
 *  - green pitch: seam for pace (harder to score off, more edges); spin slightly less effective.
 *  - overcast: swing for pace in the first 40% of each innings.
 *  - dry / turning pitch: turn for spin (harder to score off, more wickets); pace slightly less effective.
 *  - slow pitch: everything a little harder to hit cleanly, fewer sixes; slower balls / cutters grip more.
 *  - flat pitch: easier batting for everyone, more sixes.
 *  - humid + night: dew from 40% of the second innings – the ball is wet, so spinners lose grip and
 *    turn (much easier to score off) and every bowler is a little less accurate.
 */
import { rngFromKey } from "./rng";
import type { Conditions, DeliveryKind, Pitch, Weather } from "./types";

export const PITCHES: readonly Pitch[] = ["flat", "green", "dry", "slow"];
export const WEATHERS: readonly Weather[] = ["clear", "overcast", "humid"];

export const PITCH_LABELS: Record<Pitch, string> = { flat: "Flat", green: "Green", dry: "Dry / turning", slow: "Slow" };
export const WEATHER_LABELS: Record<Weather, string> = { clear: "Clear", overcast: "Overcast", humid: "Humid" };
export const PITCH_NOTES: Record<Pitch, string> = {
  flat: "Good for batting – true bounce, more boundaries.",
  green: "Grass cover – seam movement for the quicks.",
  dry: "Dry and cracked – spinners get turn and grip.",
  slow: "Two-paced – hard to time, slower balls grip.",
};
export const WEATHER_NOTES: Record<Weather, string> = {
  clear: "No help in the air.",
  overcast: "Cloud cover – swing for the quicks early in each innings.",
  humid: "Humid – at night, dew makes the ball wet late in the chase.",
};

export function isConditions(x: unknown): x is Conditions {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const c = x as Record<string, unknown>;
  const keys = Object.keys(c);
  return keys.length === 3 && PITCHES.includes(c.pitch as Pitch) && WEATHERS.includes(c.weather as Weather) && typeof c.night === "boolean";
}

/** Random-but-deterministic conditions for one match (weights: flat 35, green 20, dry 25, slow 20; clear 50, overcast 25, humid 25; 50% night). */
export function conditionsFor(seed: string, matchId: string): Conditions {
  const rng = rngFromKey(`${seed}|${matchId}|conditions`);
  const pitch = rng.weighted<Pitch>([["flat", 35], ["green", 20], ["dry", 25], ["slow", 20]]);
  const weather = rng.weighted<Weather>([["clear", 50], ["overcast", 25], ["humid", 25]]);
  const night = rng.chance(0.5);
  return { pitch, weather, night };
}

/** Dew is on: humid night match, second main innings, from 40% of its overs. */
export function dewActive(c: Conditions, inningsIndex: number, legal: number, maxOvers: number): boolean {
  return c.weather === "humid" && c.night && inningsIndex === 1 && legal >= Math.ceil(maxOvers * 6 * 0.4);
}

export interface ConditionEffect {
  /** Added to delivery difficulty (dq, −1..1 scale): positive = harder to score off. */
  dq: number;
  /** Wicket probability multiplier. */
  wMul: number;
  /** Six probability multiplier. */
  sixMul: number;
  /** Added to the bowler's effective accuracy (negative = less accurate). */
  accuracy: number;
}

/** Effect of the conditions on one delivery. `overFrac` = legal balls bowled / innings balls. */
export function conditionEffect(c: Conditions, spin: boolean, kind: DeliveryKind, inningsIndex: number, legal: number, maxOvers: number): ConditionEffect {
  const e: ConditionEffect = { dq: 0, wMul: 1, sixMul: 1, accuracy: 0 };
  const overFrac = legal / Math.max(1, maxOvers * 6);
  switch (c.pitch) {
    case "flat": e.dq -= 0.07; e.sixMul *= 1.08; break;
    case "green": if (spin) e.dq -= 0.03; else { e.dq += 0.08; e.wMul *= 1.1; } break;
    case "dry": if (spin) { e.dq += 0.2; e.wMul *= 1.12; } else e.dq -= 0.02; break;
    case "slow": e.dq += 0.03; e.sixMul *= 0.9; if (kind === "slower" || kind === "quicker" || kind === "arm_ball") e.dq += 0.05; break;
  }
  if (c.weather === "overcast" && !spin && overFrac < 0.4) { e.dq += 0.07; e.wMul *= 1.08; }
  if (dewActive(c, inningsIndex, legal, maxOvers)) {
    e.accuracy -= 0.05;
    if (spin) { e.dq -= 0.18; e.wMul *= 0.88; } else e.dq -= 0.03;
  }
  return e;
}

export function conditionsLabel(c: Conditions): string {
  return `${PITCH_LABELS[c.pitch]} pitch · ${WEATHER_LABELS[c.weather]}${c.night ? " · Night" : " · Day"}`;
}
