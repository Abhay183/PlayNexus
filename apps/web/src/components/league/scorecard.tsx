"use client";
import { useState } from "react";
import { conditionsLabel, type InningsCard, type Scorecard } from "@/league/engine";
import type { InningsReviews } from "./match/derive";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "./team";
import { useLeague } from "./league-data";

const th = "px-2 py-2 text-right font-medium text-muted first:text-left";
const td = "px-2 py-1.5 text-right tabular-nums first:text-left";

function inningsLabel(teamShort: (id: string) => string, inn: InningsCard, i: number) {
  return inn.superOver ? `Super Over ${inn.superOver} · ${teamShort(inn.battingTeam)}` : `${i === 0 ? "1st" : "2nd"} inns · ${teamShort(inn.battingTeam)}`;
}

/** Full scorecard with an innings switcher (main innings + any super overs). */
export function ScorecardView({ card, highlightTeam, compact, reviews }: { card: Scorecard; highlightTeam?: string; compact?: boolean;
  /** Engine v5: DRS used / left and third-umpire decisions per innings index (see match/derive reviewsByInnings). */
  reviews?: Record<number, InningsReviews> }) {
  const L = useLeague();
  const { teamName, teamShort } = L;
  const all = [...card.innings, ...card.superOvers];
  const [sel, setSel] = useState(Math.max(0, card.innings.length - 1));
  const inn = all[Math.min(sel, all.length - 1)];
  if (!inn) return <p className="text-sm text-muted">No balls bowled yet.</p>;
  return (
    <div className="space-y-4">
      {card.toss && (
        <p className="text-xs text-muted">
          Toss: {teamName(card.toss.winner)} won ({card.toss.coin}) and chose to {card.toss.decision} first.
          {card.conditions && <> · {conditionsLabel(card.conditions)}</>}
        </p>
      )}
      <div role="tablist" aria-label="Innings" className="flex flex-wrap gap-1.5">
        {all.map((x, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === sel}
            onClick={() => setSel(i)}
            className={cn("rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors", i === sel ? "border-accent/50 bg-accent-soft text-fg" : "border-line text-muted hover:text-fg")}
          >
            {inningsLabel(teamShort, x, i)} <span className="tabular-nums">{x.runs}/{x.wickets}</span>
          </button>
        ))}
      </div>
      <InningsTable inn={inn} highlight={inn.battingTeam === highlightTeam} compact={compact} leaders={card.captains?.[inn.battingTeam]} keeper={card.keepers?.[inn.battingTeam]} />
      <FieldingNotes inn={inn} />
      {(inn.reviews || reviews?.[inn.index]) && <ReviewNotes inn={inn} log={reviews?.[inn.index]} />}
      {card.captains && <p className="text-xs text-muted">(c) captain · (vc) vice-captain · † wicket-keeper – &ldquo;c †&rdquo; means caught behind by the keeper.</p>}
    </div>
  );
}

export function InningsTable({ inn, highlight, compact, leaders, keeper }: {
  inn: InningsCard; highlight?: boolean; compact?: boolean; leaders?: { captain: string; viceCaptain: string }; keeper?: string;
}) {
  const badge = (id: string) => `${leaders?.captain === id ? " (c)" : leaders?.viceCaptain === id ? " (vc)" : ""}${leaders && keeper === id ? " †" : ""}`;
  const L = useLeague();
  const { teamName } = L;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-bg-2 px-3 py-2">
        <span className="flex min-w-0 items-center gap-2 font-display font-semibold">
          <Crest teamId={inn.battingTeam} size={22} />
          <span className="truncate" style={{ color: highlight ? teamInk(L.team(inn.battingTeam)) : undefined }}>{teamName(inn.battingTeam)}</span>
        </span>
        <span className="shrink-0 font-display text-[1.375rem] font-semibold leading-tight tabular-nums">
          {inn.runs}/{inn.wickets} <span className="text-sm font-medium text-muted">({inn.overs}{inn.maxOvers ? `/${inn.maxOvers}` : ""} ov)</span>
        </span>
      </div>
      <div className="overflow-x-auto rounded-md border border-line">
        <table className="w-full min-w-[460px] text-sm">
          <caption className="sr-only">Batting – {teamName(inn.battingTeam)}</caption>
          <thead className="bg-white/[0.03] text-xs"><tr><th scope="col" className={th}>Batter</th><th scope="col" className={th}>R</th><th scope="col" className={th}>B</th><th scope="col" className={th}>4s</th><th scope="col" className={th}>6s</th><th scope="col" className={th}>SR</th></tr></thead>
          <tbody>
            {inn.batting.map((b) => (
              <tr key={b.playerId} className="border-t border-white/[0.05]">
                <td className={td}>
                  <div className="font-medium">{b.name}{badge(b.playerId) && <span className="ml-0.5 text-xs font-bold text-warning">{badge(b.playerId)}</span>}{L.player(b.playerId)?.overseas ? <span className="ml-1 text-[11px] text-info" title="Overseas">✈</span> : null}</div>
                  <div className="text-xs text-muted">{b.dismissal}</div>
                </td>
                <td className={cn(td, "font-semibold", !b.out && "text-success")}>{b.runs}{!b.out ? "*" : ""}</td>
                <td className={td}>{b.balls}</td><td className={td}>{b.fours}</td><td className={td}>{b.sixes}</td><td className={td}>{b.sr.toFixed(1)}</td>
              </tr>
            ))}
            <tr className="border-t border-white/[0.05] text-muted">
              <td className={td}>Extras</td>
              <td className={cn(td, "text-fg")}>{inn.extras.total}</td>
              <td className={cn(td, "text-xs")} colSpan={4}>wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {inn.didNotBat.length > 0 && <p className="text-xs text-muted"><span className="font-semibold text-fg/80">Did not bat:</span> {inn.didNotBat.map((id) => L.player(id)?.short ?? id).join(", ")}</p>}
      {inn.fallOfWickets.length > 0 && (
        <p className="text-xs text-muted"><span className="font-semibold text-fg/80">Fall of wickets:</span> {inn.fallOfWickets.map((f) => `${f.runs}-${f.wicket} (${f.name}, ${f.over})`).join(" · ")}</p>
      )}
      <div className="overflow-x-auto rounded-md border border-line">
        <table className="w-full min-w-[460px] text-sm">
          <caption className="sr-only">Bowling – {teamName(inn.bowlingTeam)}</caption>
          <thead className="bg-white/[0.03] text-xs"><tr><th scope="col" className={th}>Bowler</th><th scope="col" className={th}>O</th><th scope="col" className={th}>M</th><th scope="col" className={th}>R</th><th scope="col" className={th}>W</th><th scope="col" className={th}>Econ</th>{!compact && <><th scope="col" className={th}>Dots</th><th scope="col" className={th}>Wd</th><th scope="col" className={th}>Nb</th></>}</tr></thead>
          <tbody>
            {inn.bowling.map((b) => (
              <tr key={b.playerId} className="border-t border-white/[0.05]">
                <td className={cn(td, "font-medium")}>{b.name}</td>
                <td className={td}>{b.overs}</td><td className={td}>{b.maidens}</td><td className={td}>{b.runs}</td>
                <td className={cn(td, "font-semibold", b.wickets > 0 && "text-warning")}>{b.wickets}</td><td className={td}>{b.econ.toFixed(2)}</td>
                {!compact && <><td className={td}>{b.dots}</td><td className={td}>{b.wides}</td><td className={td}>{b.noBalls}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {inn.partnerships.length > 0 && !compact && (
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Partnerships</h4>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {inn.partnerships.map((p) => (
              <li key={p.wicket} className="flex items-center justify-between rounded-md bg-white/[0.03] px-3 py-1.5 text-xs">
                <span className="truncate text-muted">{p.wicket}{["st", "nd", "rd"][p.wicket - 1] ?? "th"} wkt · {p.batters.map((id) => L.player(id)?.short ?? id).join(" & ")}</span>
                <span className="shrink-0 tabular-nums">{p.runs} ({p.balls}){p.unbroken ? "*" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** v4+: dropped catches, missed run outs and boundary saves in this innings (only when there were any). */
function FieldingNotes({ inn }: { inn: InningsCard }) {
  const L = useLeague();
  let drops = 0, missed = 0, saves = 0;
  for (const f of Object.values(inn.fielding ?? {})) { drops += f.drops ?? 0; missed += f.missedRunOuts ?? 0; saves += f.saves ?? 0; }
  if (!drops && !missed && !saves) return null;
  const parts = [drops && `${drops} dropped catch${drops === 1 ? "" : "es"}`, missed && `${missed} missed run out${missed === 1 ? "" : "s"}`, saves && `${saves} run-saving stop${saves === 1 ? "" : "s"}`].filter(Boolean);
  return <p className="text-xs text-muted" data-testid="fielding-notes"><span className="font-semibold text-fg/80">In the field ({L.teamShort(inn.bowlingTeam)}):</span> {parts.join(" · ")}</p>;
}

/**
 * v5: reviews used / left per team (the engine's InningsCard.reviews counts when present, else the ball log) and every
 * decision that went upstairs (from the ball log, when the match state is available).
 */
function ReviewNotes({ inn, log }: { inn: InningsCard; log?: InningsReviews }) {
  const L = useLeague();
  const c = inn.reviews;
  const drs = c
    ? [{ team: inn.battingTeam, used: c.batting.taken, lost: c.batting.lost, left: c.batting.left as number | null }, { team: inn.bowlingTeam, used: c.fielding.taken, lost: c.fielding.lost, left: c.fielding.left as number | null }]
    : log?.drs ?? [];
  const entries = log?.entries ?? [];
  return (
    <div className="space-y-1.5" data-testid="review-notes">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Reviews</h4>
      <p className="text-xs text-muted">
        {drs.map((d, i) => (
          <span key={d.team}>{i > 0 && " · "}<b className="font-semibold text-fg/80">{L.teamShort(d.team)}</b> DRS {d.used} used{d.lost ? ` (${d.lost} unsuccessful)` : ""}{d.left !== null ? `, ${d.left} left` : ""}</span>
        ))}
        {c && (c.thirdUmpire.out + c.thirdUmpire.notOut > 0) && <span> · Third umpire: {c.thirdUmpire.out} out, {c.thirdUmpire.notOut} not out</span>}
      </p>
      {entries.length > 0 ? (
        <ul className="space-y-1">
          {entries.map((e, i) => (
            <li key={i} className="flex gap-2 rounded-md bg-white/[0.03] px-3 py-1.5 text-xs">
              <span className="shrink-0 tabular-nums text-muted">{e.label}</span>
              <span className={cn("min-w-0", e.tone === "out" ? "text-danger" : e.tone === "not_out" ? "text-success" : "text-warning")}>{e.text}</span>
            </li>
          ))}
        </ul>
      ) : log ? <p className="text-xs text-muted">No decisions went upstairs.</p> : null}
    </div>
  );
}
