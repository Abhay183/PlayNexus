"use client";
/**
 * Engine v5 decision graphics:
 *  - ReviewPrompt: the user's side may review the on-field decision (pending REVIEW). Review / Accept, reviews left,
 *    a 15 s countdown (the match centre auto-accepts on expiry), keyboard R / A / Enter.
 *  - DecisionCard: the HUD version of a third-umpire referral or a DRS review (ball tracking rows / edge detection),
 *    used when the 3D scene has no such moment (2D fallback, older scene build). Pending → decision.
 * Every value shown comes from the engine event; nothing is decided here.
 */
import { Tv } from "lucide-react";
import type { BallEvent, Pending, Review } from "@/league/engine";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/format";
import { DECISION_LABEL, reviewOutcome, TRACK_LABEL } from "./derive";

type ReviewPending = Extract<Pending, { kind: "REVIEW" }>;

/** Review tokens: filled = left, hollow = used. */
function ReviewDots({ left, of }: { left: number; of: number }) {
  return (
    <span className="flex items-center gap-1" aria-label={`${left} review${left === 1 ? "" : "s"} left`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={cn("h-2.5 w-2.5 rounded-full border", i < left ? "border-cyan bg-cyan shadow-[0_0_8px_rgb(0_212_255/0.8)]" : "border-white/30 bg-transparent")} aria-hidden />
      ))}
    </span>
  );
}

/** `where`: "stage" = the glass card over the 3D view; "dock" = compact buttons in the side panel. */
export function ReviewPrompt({ p, batter, seconds, total, busy, onReview, onAccept, where = "stage", of = 2 }: {
  p: ReviewPending; batter: string; seconds: number; total: number; busy: boolean; onReview: () => void; onAccept: () => void; where?: "stage" | "dock";
  /** Reviews per innings (2; a Super Over has 1). */
  of?: number;
}) {
  const out = p.onField === "out";
  const what = p.decision === "caught" ? "Caught" : "LBW";
  const title = out ? `Given OUT – ${what}` : `NOT OUT – ${what} appeal turned down`;
  const sub = p.side === "batting"
    ? `${batter} has been given out ${p.decision === "caught" ? "caught" : "LBW"}. Review the decision?`
    : `The umpire turned down your ${p.decision === "caught" ? "caught-behind" : "LBW"} appeal against ${batter}. Review it?`;
  const pct = Math.max(0, Math.min(1, seconds / total));
  const secs = Math.ceil(seconds);
  const buttons = (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={onReview} disabled={busy} data-testid={where === "stage" ? "drs-review" : "drs-review-dock"}
        className="flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan to-[#4f7dff] font-display text-base font-bold text-[#04121a] shadow-[0_10px_24px_-10px_rgb(0_212_255/0.9)] touch-manipulation hover:brightness-110 disabled:opacity-50 [@media(max-height:520px)]:h-11">
        <Tv className="h-4 w-4" aria-hidden />Review<Kbd className="border-black/20 bg-black/10 text-[#04121a] max-lg:hidden">R</Kbd>
      </button>
      <button type="button" onClick={onAccept} disabled={busy} autoFocus={where === "stage"} data-testid={where === "stage" ? "drs-accept" : "drs-accept-dock"}
        className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.07] font-display text-base font-bold text-white touch-manipulation hover:bg-white/[0.12] disabled:opacity-50 [@media(max-height:520px)]:h-11">
        Accept<Kbd className="border-white/25 bg-white/10 text-white max-lg:hidden">A</Kbd>
      </button>
    </div>
  );
  if (where === "dock") {
    return (
      <div className="space-y-2" data-testid="drs-dock">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan">Decision review</div>
            <div className="truncate font-display text-sm font-bold">{title}</div>
          </div>
          <span className="shrink-0 font-gaming text-lg font-bold tabular-nums text-white/85" aria-hidden>{secs}s</span>
        </div>
        {/* Portrait phones: the stage card right above has the same buttons. */}
        <div className="max-sm:portrait:hidden">{buttons}</div>
        <p className="hidden text-[12px] text-muted max-sm:portrait:block">Review or accept on the stage above – the decision stands if the time runs out.</p>
      </div>
    );
  }
  return (
    <div className="mc-shift absolute inset-x-0 top-14 z-30 flex justify-center px-2 sm:top-16 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)] [@media(orientation:landscape)_and_(max-height:520px)]:top-14"
      data-testid="drs-panel">
      <div role="alertdialog" aria-labelledby="drs-title" aria-describedby="drs-sub" className="pn-rise w-full max-w-md overflow-hidden rounded-2xl border border-cyan/30 bg-[#070a14]/92 text-white shadow-[0_24px_60px_-18px_rgb(0_0_0/0.95)] backdrop-blur-md">
        <div className="flex items-stretch">
          <div className={cn("w-1.5 shrink-0", out ? "bg-danger" : "bg-cyan")} aria-hidden />
          <div className="min-w-0 flex-1 space-y-2.5 p-3 sm:p-3.5 [@media(max-height:520px)]:space-y-1.5 [@media(max-height:520px)]:p-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-cyan"><Tv className="h-3.5 w-3.5" aria-hidden />Decision review system</div>
                <h2 id="drs-title" className={cn("font-gaming text-xl font-bold uppercase italic leading-tight tracking-wide sm:text-2xl [@media(max-height:520px)]:text-lg", out ? "text-danger" : "text-white")}>{title}</h2>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-gaming text-2xl font-bold leading-none tabular-nums" aria-hidden>{secs}</div>
                <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/55">sec</div>
              </div>
            </div>
            <p id="drs-sub" className="text-[13px] leading-snug text-white/80 [@media(max-height:520px)]:text-xs">{sub} <span className="sr-only">{secs} seconds to decide; the decision is accepted automatically when the time runs out.</span></p>
            <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
              <span className="flex items-center gap-2">Reviews left <ReviewDots left={p.reviewsLeft} of={Math.max(of, p.reviewsLeft)} /></span>
              <span className="max-sm:hidden">Umpire&apos;s call keeps the review</span>
            </div>
            {buttons}
          </div>
        </div>
        <div className="h-1 bg-white/10" role="progressbar" aria-label="Time to decide" aria-valuemin={0} aria-valuemax={total} aria-valuenow={secs}>
          <div className={cn("h-full transition-[width] duration-200 ease-linear", seconds <= 5 ? "bg-warning" : "bg-cyan")} style={{ width: `${pct * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

/** Ball-tracking row colours: red = supports OUT, amber = umpire's call, green = supports NOT OUT. */
type RowTone = "out" | "call" | "not";
const ROW_TONE: Record<RowTone, string> = { out: "bg-danger/85 text-white", call: "bg-warning text-[#241400]", not: "bg-success/85 text-[#03140a]" };

/**
 * HUD decision card (third umpire / DRS) – shown over the stage while the decision is "pending", then with the
 * verdict. Used when the 3D scene has no such moment.
 */
export function DecisionCard({ review, event, phase, batter, team }: {
  review: Review; event: BallEvent; phase: "pending" | "result"; batter: string; team?: string;
}) {
  const out = reviewOutcome(review) === "out";
  const verdict = review.kind === "drs" && review.result === "umpires_call" ? "UMPIRE'S CALL" : out ? "OUT" : "NOT OUT";
  const head = review.kind === "third_umpire"
    ? `Third umpire · ${review.for === "run_out" ? "Run out" : "Stumping"}`
    : `DRS · ${DECISION_LABEL[review.decision]} · ${review.by === "batting" ? "batting" : "fielding"} review${team ? ` (${team})` : ""}`;
  const t = review.kind === "drs" && review.decision === "lbw" ? review.tracking : null;
  const rows: { k: string; v: string; tone: RowTone }[] = t
    ? [
      { k: "Pitching", v: TRACK_LABEL.pitching[t.pitching], tone: t.pitching === "outside_leg" ? "not" : "out" },
      { k: "Impact", v: TRACK_LABEL.impact[t.impact], tone: t.impact === "in_line" ? "out" : t.impact === "umpires_call" ? "call" : "not" },
      { k: "Wickets", v: TRACK_LABEL.wickets[t.wickets], tone: t.wickets === "hitting" ? "out" : t.wickets === "umpires_call" ? "call" : "not" },
    ]
    : review.kind === "drs" && review.decision === "caught" && review.edge !== null
      ? [{ k: "UltraEdge", v: review.edge ? "Spike – edge" : "No spike", tone: review.edge ? "out" : "not" }]
      : [];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center px-2 sm:top-16 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)] [@media(orientation:landscape)_and_(max-height:520px)]:top-14" data-testid="decision-card" data-phase={phase}>
      <div className="pn-rise w-full max-w-sm overflow-hidden rounded-2xl border border-white/10 bg-[#070a14]/92 text-white shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
          <span className="flex min-w-0 items-center gap-1.5 truncate text-[10px] font-bold uppercase tracking-[0.18em] text-cyan"><Tv className="h-3.5 w-3.5 shrink-0" aria-hidden />{head}</span>
          <span className="shrink-0 text-[10px] tabular-nums text-white/55">{event.label}</span>
        </div>
        <div className="space-y-1.5 px-3 py-2">
          <div className="truncate text-[13px] text-white/80">{batter}</div>
          {rows.map((r) => (
            <div key={r.k} className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/60">{r.k}</span>
              <span className={cn("rounded px-2 py-0.5 text-[11px] font-bold", phase === "pending" ? "bg-white/10 text-white/40" : ROW_TONE[r.tone])}>{phase === "pending" ? "…" : r.v}</span>
            </div>
          ))}
          {review.kind === "third_umpire" && phase === "result" && (
            <div className="text-[11px] text-white/70">{out ? `Short of the crease by ${Math.abs(Math.round(review.margin))} cm` : `In by ${Math.abs(Math.round(review.margin))} cm`}</div>
          )}
        </div>
        <div className={cn("grid place-items-center py-2 font-gaming text-2xl font-bold italic tracking-[0.2em] sm:text-3xl",
          phase === "pending" ? "bg-white/[0.06] text-white/80" : verdict === "UMPIRE'S CALL" ? "bg-warning text-[#241400]" : out ? "bg-danger text-white" : "bg-success text-[#03140a]")}>
          {phase === "pending" ? <span className="pn-live text-lg tracking-[0.3em]">DECISION PENDING</span> : verdict}
        </div>
      </div>
    </div>
  );
}
