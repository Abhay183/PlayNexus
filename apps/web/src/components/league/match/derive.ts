/** Pure helpers that derive display data from a MatchState (no React). */
import {
  canBowl, indexRoster, maxOversPerBowler, overSummary, reviewsLeftIn, tuningFor, type BallEvent, type OverCard, type Difficulty, type InningsCard, type InningsState, type MatchState, type Review, type Scorecard,
} from "@/league/engine";

export const currentInnings = (st: MatchState): InningsState | null => st.innings[st.innings.length - 1] ?? null;

/** The scorecard innings matching a state innings (main innings and super overs live in separate lists). */
export function cardFor(card: Scorecard, inn: InningsState): InningsCard | undefined {
  const list = inn.superOver ? card.superOvers : card.innings;
  return list.find((c) => c.index === inn.index) ?? list[inn.superOver ? inn.superOver - 1 : inn.index];
}

/** Why a bowler can't bowl the next over (null if eligible). */
export function bowlerBlock(st: MatchState, inn: InningsState, id: string, eligible: string[]): string | null {
  if (eligible.includes(id)) return null;
  const p = indexRoster(st.config.roster).player(id);
  const xi = st.xi[inn.bowlingTeam];
  if (!p || !canBowl(p)) return p?.role === "WK" ? "Wicket-keeper – doesn't bowl" : "Not a bowler";
  if (xi?.keeper === id) return "Keeping wicket";
  if (inn.barredBowlers.includes(id)) return "Bowled the previous super over";
  const quota = inn.superOver ? 1 : maxOversPerBowler(st.config.overs);
  const done = Math.floor((inn.bowlerBalls[id] ?? 0) / 6);
  if (done >= quota) return `Quota used (${done}/${quota} over${quota === 1 ? "" : "s"})`;
  if (inn.lastOverBowler === id) return "Bowled the last over";
  return "Needed later – picking them now would leave an over nobody can legally bowl";
}

export interface TimingFeedback { label: string; tone: "perfect" | "good" | "off" }

/** Human timing feedback for a signed error (negative = early). Windows follow the difficulty table. */
export function timingFeedback(ms: number, difficulty: Difficulty, engineVersion = 2): TimingFeedback {
  const t = tuningFor(difficulty, engineVersion);
  const a = Math.abs(Math.round(ms));
  if (a <= t.perfect) return { label: a <= 8 ? "Perfect" : `Perfect (${ms < 0 ? "early" : "late"} ${a}ms)`, tone: "perfect" };
  const word = ms < 0 ? "Early" : "Late";
  if (a >= 400) return { label: ms < 0 ? "Way too early" : "Too late – missed it", tone: "off" };
  return { label: `${word} ${a}ms`, tone: a <= t.good ? "good" : "off" };
}

/** Short ball label for the this-over strip and commentary chips. */
export function ballChip(e: BallEvent): { text: string; tone: "dot" | "run" | "four" | "six" | "wicket" | "extra" } {
  if (e.wicket && !e.freeHitSaved) return { text: "W", tone: "wicket" };
  if (e.extras?.kind === "wd") return { text: e.extras.runs > 1 ? `${e.extras.runs}wd` : "wd", tone: "extra" };
  if (e.extras?.kind === "nb") return { text: e.runs ? `${e.runs}nb` : "nb", tone: "extra" };
  if (e.boundary === 6) return { text: "6", tone: "six" };
  if (e.boundary === 4) return { text: "4", tone: "four" };
  if (e.extras && (e.extras.kind === "b" || e.extras.kind === "lb")) return { text: `${e.extras.runs}${e.extras.kind}`, tone: "extra" };
  if (e.total === 0) return { text: "•", tone: "dot" };
  return { text: String(e.total), tone: "run" };
}

export const CHIP_TONE: Record<ReturnType<typeof ballChip>["tone"], string> = {
  dot: "bg-white/[0.06] text-muted",
  run: "bg-white/10 text-fg",
  four: "bg-cyan/20 text-cyan",
  six: "bg-warning/20 text-warning",
  wicket: "bg-danger/25 text-danger",
  extra: "bg-violet/20 text-violet-soft",
};

const DISMISSAL_HEAD: Record<NonNullable<BallEvent["wicket"]>["kind"], string> = {
  bowled: "Bowled", caught: "Caught", lbw: "LBW", run_out: "Run out", stumped: "Stumped", hit_wicket: "Hit wicket",
};

/** Headline for a ball result overlay. */
export function ballHeadline(e: BallEvent): { text: string; tone: "wicket" | "six" | "four" | "extra" | "run" | "dot" } {
  if (e.wicket && !e.freeHitSaved) {
    const k = DISMISSAL_HEAD[e.wicket.kind];
    return { text: `OUT! ${k}`, tone: "wicket" };
  }
  if (e.boundary === 6) return { text: "SIX!", tone: "six" };
  if (e.boundary === 4) return { text: "FOUR!", tone: "four" };
  if (e.extras?.kind === "wd") return { text: "Wide", tone: "extra" };
  if (e.extras?.kind === "nb") return { text: e.runs ? `No-ball +${e.runs}` : "No-ball – free hit next", tone: "extra" };
  if (e.freeHitSaved) return { text: "Saved by the free hit!", tone: "extra" };
  if (e.extras) return { text: `${e.extras.runs} ${e.extras.kind === "b" ? "bye" : "leg-bye"}${e.extras.runs > 1 ? "s" : ""}`, tone: "extra" };
  if (e.runs === 0) return { text: "Dot ball", tone: "dot" };
  return { text: `${e.runs} run${e.runs > 1 ? "s" : ""}`, tone: "run" };
}

/** Required run rate when chasing (null otherwise). */
export function chaseInfo(inn: InningsState) {
  if (inn.target === null) return null;
  const need = inn.target - inn.runs;
  const left = inn.maxOvers * 6 - inn.legal;
  return { need, left, rrr: left > 0 ? (need * 6) / left : null };
}

/* ------------------------------------------------------------------ end of over (engine-independent, pure display) */

/**
 * The end-of-over card's figures: the engine's pure `overSummary` (ball log only, so it works for every engine
 * version) plus what the card adds – the chase equation, the striker flag and the bowler's maidens.
 */
export interface OverCardData extends Omit<OverCard, "over" | "batters" | "bowler"> {
  /** 0-based over index that was completed. */
  over: number;
  /** Still needed / balls left when chasing (null otherwise). */
  need: { runs: number; balls: number } | null;
  batters: { id: string; runs: number; balls: number; striker: boolean }[];
  bowler: OverCard["bowler"] & { maidens: number | null };
}

export function overCardOf(inn: InningsState, overIndex: number, card?: InningsCard): OverCardData | null {
  const o = overSummary(inn, overIndex);
  if (!o) return null;
  const last = o.balls[o.balls.length - 1];
  const legal = inn.balls.slice(0, inn.balls.indexOf(last) + 1).filter((b) => b.legal).length;
  const needRuns = inn.target !== null ? inn.target - o.score[0] : null;
  return {
    ...o,
    over: o.over - 1,
    wickets: o.balls.filter((b) => b.wicket && !b.freeHitSaved).length,
    need: needRuns !== null ? { runs: Math.max(0, needRuns), balls: Math.max(0, inn.maxOvers * 6 - legal) } : null,
    batters: o.batters.map((b, i) => ({ ...b, striker: i === 0 })),
    bowler: { ...o.bowler, maidens: card?.bowling.find((x) => x.playerId === o.bowler.id)?.maidens ?? null },
  };
}

/* ------------------------------------------------------------------ reviews (engine v5) */

/** The decision that stands after a review. */
export function reviewOutcome(r: Review): "out" | "not_out" {
  if (r.kind === "third_umpire") return r.out ? "out" : "not_out";
  const flipped = r.result === "overturned";
  return (r.onField === "out") !== flipped ? "out" : "not_out";
}

export const DECISION_LABEL: Record<"lbw" | "caught", string> = { lbw: "LBW", caught: "Caught" };
export const TRACK_LABEL = {
  pitching: { in_line: "In line", outside_off: "Outside off", outside_leg: "Outside leg" },
  impact: { in_line: "In line", outside: "Outside", umpires_call: "Umpire's call" },
  wickets: { hitting: "Hitting", missing: "Missing", umpires_call: "Umpire's call" },
} as const;

/** Headline + detail of a finished review (HUD banner, aria-live, scorecard). */
export function reviewText(r: Review, name: (id: string) => string): { title: string; detail: string; tone: "out" | "not_out" | "stands" } {
  const out = reviewOutcome(r) === "out";
  if (r.kind === "third_umpire") {
    const cm = Math.abs(Math.round(r.margin));
    const what = r.for === "run_out" ? "Run out" : "Stumping";
    return { title: `Third umpire: ${out ? "OUT" : "NOT OUT"}`, detail: `${what} – ${name(r.batter)} ${out ? `short of the crease${cm ? ` by ${cm} cm` : ""}` : `made it${cm ? ` by ${cm} cm` : ""}`}`, tone: out ? "out" : "not_out" };
  }
  const how = r.result === "overturned" ? "Decision overturned" : r.result === "umpires_call" ? "Umpire's call – review retained" : "Decision upheld – review lost";
  const ev = r.decision === "lbw" && r.tracking
    ? ` · ${TRACK_LABEL.pitching[r.tracking.pitching]}, impact ${TRACK_LABEL.impact[r.tracking.impact].toLowerCase()}, ${TRACK_LABEL.wickets[r.tracking.wickets].toLowerCase()}`
    : r.decision === "caught" && r.edge !== null ? ` · ${r.edge ? "Edge detected" : "No edge"}` : "";
  return { title: `DRS: ${out ? "OUT" : "NOT OUT"}`, detail: `${how}${ev}`, tone: r.result === "umpires_call" ? "stands" : out ? "out" : "not_out" };
}

export interface ReviewEntry { label: string; kind: "drs" | "third_umpire"; text: string; tone: "out" | "not_out" | "stands" }
export interface InningsReviews {
  /** DRS per team in this innings (only teams that could review: both sides). */
  drs: { team: string; used: number; lost: number; left: number | null }[];
  entries: ReviewEntry[];
}

/** Review log for the scorecard, keyed by innings index (empty for engines < 5). */
export function reviewsByInnings(st: MatchState | null | undefined, name: (id: string) => string): Record<number, InningsReviews> {
  const out: Record<number, InningsReviews> = {};
  if (!st || st.v < 5) return out;
  for (const inn of st.innings) {
    const entries: ReviewEntry[] = [];
    const per = { batting: { used: 0, lost: 0 }, fielding: { used: 0, lost: 0 } };
    for (const b of inn.balls) {
      const r = b.review;
      if (!r) continue;
      const t = reviewText(r, name);
      if (r.kind === "drs") {
        per[r.by].used++;
        if (r.result === "upheld") per[r.by].lost++;
        const team = r.by === "batting" ? inn.battingTeam : inn.bowlingTeam;
        entries.push({ label: b.label, kind: "drs", text: `${DECISION_LABEL[r.decision]} review (${name(team)}) – ${name(r.batter)}: ${t.title.replace("DRS: ", "")} · ${t.detail}`, tone: t.tone });
      } else {
        entries.push({ label: b.label, kind: "third_umpire", text: `${t.title} · ${t.detail}`, tone: t.tone });
      }
    }
    const left = (side: "batting" | "fielding") => reviewsLeftIn(inn.balls, side, inn.superOver > 0);
    out[inn.index] = {
      drs: [
        { team: inn.battingTeam, ...per.batting, left: left("batting") },
        { team: inn.bowlingTeam, ...per.fielding, left: left("fielding") },
      ],
      entries,
    };
  }
  return out;
}
