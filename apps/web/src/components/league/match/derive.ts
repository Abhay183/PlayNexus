/** Pure helpers that derive display data from a MatchState (no React). */
import {
  canBowl, indexRoster, maxOversPerBowler, tuningFor, type BallEvent, type Difficulty, type InningsCard, type InningsState, type MatchState, type Scorecard,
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
