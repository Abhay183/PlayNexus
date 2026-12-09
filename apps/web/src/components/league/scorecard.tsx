"use client";
import { useState } from "react";
import { conditionsLabel, type InningsCard, type Scorecard } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "./team";
import { useLeague } from "./league-data";

const th = "px-2 py-2 text-right font-medium text-muted first:text-left";
const td = "px-2 py-1.5 text-right tabular-nums first:text-left";

function inningsLabel(teamShort: (id: string) => string, inn: InningsCard, i: number) {
  return inn.superOver ? `Super Over ${inn.superOver} · ${teamShort(inn.battingTeam)}` : `${i === 0 ? "1st" : "2nd"} inns · ${teamShort(inn.battingTeam)}`;
}

/** Full scorecard with an innings switcher (main innings + any super overs). */
export function ScorecardView({ card, highlightTeam, compact }: { card: Scorecard; highlightTeam?: string; compact?: boolean }) {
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
            className={cn("rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors", i === sel ? "border-violet/60 bg-violet/15 text-fg" : "border-line text-muted hover:text-fg")}
          >
            {inningsLabel(teamShort, x, i)} <span className="tabular-nums">{x.runs}/{x.wickets}</span>
          </button>
        ))}
      </div>
      <InningsTable inn={inn} highlight={inn.battingTeam === highlightTeam} compact={compact} leaders={card.captains?.[inn.battingTeam]} keeper={card.keepers?.[inn.battingTeam]} />
      {card.captains && <p className="text-[11px] text-muted">(c) captain · (vc) vice-captain · † wicket-keeper – &ldquo;c †&rdquo; means caught behind by the keeper.</p>}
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
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-bg-2/60 px-3 py-2">
        <span className="flex min-w-0 items-center gap-2 font-display font-semibold">
          <Crest teamId={inn.battingTeam} size={22} />
          <span className="truncate" style={{ color: highlight ? teamInk(L.team(inn.battingTeam)) : undefined }}>{teamName(inn.battingTeam)}</span>
        </span>
        <span className="shrink-0 font-gaming text-xl font-bold tabular-nums">
          {inn.runs}/{inn.wickets} <span className="text-sm font-medium text-muted">({inn.overs}{inn.maxOvers ? `/${inn.maxOvers}` : ""} ov)</span>
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[460px] text-sm">
          <caption className="sr-only">Batting – {teamName(inn.battingTeam)}</caption>
          <thead className="bg-white/[0.03] text-xs"><tr><th scope="col" className={th}>Batter</th><th scope="col" className={th}>R</th><th scope="col" className={th}>B</th><th scope="col" className={th}>4s</th><th scope="col" className={th}>6s</th><th scope="col" className={th}>SR</th></tr></thead>
          <tbody>
            {inn.batting.map((b) => (
              <tr key={b.playerId} className="border-t border-white/[0.05]">
                <td className={td}>
                  <div className="font-medium">{b.name}{badge(b.playerId) && <span className="ml-0.5 text-[11px] font-bold text-warning">{badge(b.playerId)}</span>}{L.player(b.playerId)?.overseas ? <span className="ml-1 text-[10px] text-cyan" title="Overseas">✈</span> : null}</div>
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
      <div className="overflow-x-auto rounded-xl border border-line">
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
              <li key={p.wicket} className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-1.5 text-xs">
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
