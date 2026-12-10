/**
 * Engine v5 decision review (MIRRORED – see types.ts): third-umpire referrals for run outs / stumpings and the DRS for
 * LBW / caught decisions. Pure helpers – match.ts decides when they apply and keeps the hidden truth of a pending
 * REVIEW in MatchState.drs (stripped by redactState). All draws come from the ball's own "review" RNG stream.
 *
 * DRS model (IPL-like): 2 unsuccessful reviews per team per innings (1 in a Super Over); an "umpire's call" keeps the
 * review. The technology verdict ("truth") is drawn when the ball is played:
 *  - on-field OUT, LBW: truth out 60% / umpire's call 17% / not out 23% (more not-outs on a leg-stump line);
 *  - on-field OUT, caught behind / bat-pad: no edge 10%;
 *  - turned-down appeal (pad or feather): LBW out 20% / umpire's call 20% / not out 60%; caught behind: edge 20%.
 * Ball tracking is generated to match the verdict and the delivery: pitching outside leg ⇒ not out, an umpire's call on
 * impact or wickets ⇒ the on-field decision stands.
 */
import type { Rng } from "./rng";
import type { BallEvent, BallTracking, Delivery, MatchState, Review } from "./types";

export type Verdict = "out" | "not_out" | "umpires_call";

/** Reviews per team per innings (Super Over: 1). */
export const REVIEWS_PER_INNINGS = 2;
export const REVIEWS_PER_SUPER_OVER = 1;

/** Unsuccessful reviews left for a side ("batting" / "fielding") in an innings, from its ball log. 0 before engine v5. */
export function reviewsLeftIn(balls: readonly BallEvent[], side: "batting" | "fielding", superOver: boolean): number {
  let lost = 0;
  for (const b of balls) if (b.review?.kind === "drs" && b.review.by === side && b.review.result === "upheld") lost++;
  return Math.max(0, (superOver ? REVIEWS_PER_SUPER_OVER : REVIEWS_PER_INNINGS) - lost);
}

/** Reviews left for `side` in innings `inningsIndex` of a match (0 for engines < 5 or an unknown innings). */
export function reviewsLeft(st: MatchState, inningsIndex: number, side: "batting" | "fielding"): number {
  const inn = st.innings[inningsIndex];
  if (!inn || st.v < 5) return 0;
  return reviewsLeftIn(inn.balls, side, inn.superOver > 0);
}

/** The technology verdict for an LBW decision / appeal, with ball tracking consistent with it and the delivery. */
export function lbwTruth(onField: "out" | "not_out", d: Pick<Delivery, "line" | "length">, rng: Rng): { verdict: Verdict; tracking: BallTracking } {
  const leg = d.line === "leg";
  const verdict: Verdict = onField === "out"
    ? rng.weighted<Verdict>([["out", leg ? 0.45 : 0.6], ["umpires_call", leg ? 0.15 : 0.17], ["not_out", leg ? 0.4 : 0.23]])
    : rng.weighted<Verdict>([["out", 0.2], ["umpires_call", 0.2], ["not_out", 0.6]]);
  const pitchIn = (): BallTracking["pitching"] => (d.line === "off" && rng.chance(0.4) ? "outside_off" : "in_line");
  if (verdict === "out") return { verdict, tracking: { pitching: pitchIn(), impact: "in_line", wickets: "hitting" } };
  if (verdict === "umpires_call") {
    const onImpact = rng.chance(d.line === "off" ? 0.45 : 0.25);
    return { verdict, tracking: { pitching: pitchIn(), impact: onImpact ? "umpires_call" : "in_line", wickets: onImpact ? "hitting" : "umpires_call" } };
  }
  const shortish = d.length === "good" || d.length === "short" || d.length === "bouncer";
  const reason = rng.weighted<"leg" | "impact" | "missing">([
    ["leg", leg ? 3 : 0],
    ["impact", d.line === "off" ? 2 : d.line === "leg" ? 1 : 0.6],
    ["missing", (shortish ? 2.2 : 1) + (leg ? 1 : 0)],
  ]);
  if (reason === "leg") return { verdict, tracking: { pitching: "outside_leg", impact: rng.chance(0.5) ? "in_line" : "outside", wickets: rng.chance(0.6) ? "hitting" : "missing" } };
  if (reason === "impact") return { verdict, tracking: { pitching: pitchIn(), impact: "outside", wickets: rng.chance(0.5) ? "hitting" : "missing" } };
  return { verdict, tracking: { pitching: pitchIn(), impact: "in_line", wickets: "missing" } };
}

/** The verdict for a caught-behind / bat-pad decision or appeal (UltraEdge: edge or not). */
export function caughtTruth(onField: "out" | "not_out", rng: Rng): { verdict: Verdict; edge: boolean } {
  const edge = rng.chance(onField === "out" ? 0.9 : 0.2);
  return { verdict: edge ? "out" : "not_out", edge };
}

/** Result of a review taken against the on-field decision (umpire's call keeps it). */
export function reviewResult(onField: "out" | "not_out", verdict: Verdict): { result: "overturned" | "upheld" | "umpires_call"; out: boolean } {
  if (verdict === "umpires_call") return { result: "umpires_call", out: onField === "out" };
  if ((verdict === "out") === (onField === "out")) return { result: "upheld", out: onField === "out" };
  return { result: "overturned", out: verdict === "out" };
}

/**
 * AI review policy: reviews mostly when the truth favours it (it has a feel for it, imperfectly), more sparingly with
 * the last review. `side` = the side that may review (batting: given out; fielding: appeal turned down).
 */
export function aiReviews(side: "batting" | "fielding", verdict: Verdict, left: number, rng: Rng): boolean {
  if (left <= 0) return false;
  const favours = side === "batting" ? verdict === "not_out" : verdict === "out";
  let p = favours ? (side === "batting" ? 0.75 : 0.6) : verdict === "umpires_call" ? (side === "batting" ? 0.4 : 0.35) : side === "batting" ? 0.15 : 0.12;
  if (left === 1) p *= 0.7;
  return rng.chance(p);
}

/** Third-umpire referral for a run out / stumping that was given OUT (null when it wasn't close enough to go upstairs). */
export function thirdUmpireOut(kind: "run_out" | "stumped", batter: string, end: 0 | 1, rng: Rng): Review | null {
  if (!rng.chance(kind === "run_out" ? 0.8 : 0.6)) return null;
  return { kind: "third_umpire", for: kind, out: true, margin: 1 + rng.int(kind === "run_out" ? 25 : 15), batter, end };
}

/** A tight call referred upstairs that was NOT out (the batter made his ground). */
export function thirdUmpireNotOut(kind: "run_out" | "stumped", batter: string, end: 0 | 1, rng: Rng): Review {
  return { kind: "third_umpire", for: kind, out: false, margin: -(1 + rng.int(kind === "run_out" ? 20 : 12)), batter, end };
}

/**
 * Appeal on a dot ball the batter didn't hit (v5): LBW on a straight / leg line at full or good length, caught behind
 * on a ball around off. `beaten` 0..1 = how badly the batter missed (1 for the AI model, which has no contact value).
 * Returns the appeal or null.
 */
export function appealOn(d: Pick<Delivery, "line" | "length">, beaten: number, rng: Rng): "lbw" | "caught" | null {
  const fullish = d.length === "yorker" || d.length === "full" || d.length === "good";
  const pLbw = fullish ? (d.line === "middle" ? 0.06 : d.line === "leg" ? 0.05 : d.line === "off" ? 0.02 : 0) * beaten : 0;
  const pCaught = (d.line === "off" || d.line === "wide-off") && d.length !== "yorker" && d.length !== "full_toss" ? 0.02 * beaten : 0;
  const r = rng.next();
  if (r < pLbw) return "lbw";
  if (r < pLbw + pCaught) return "caught";
  return null;
}
