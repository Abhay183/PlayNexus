import type { TableRow } from "@/league/engine";
import { cn } from "@/lib/format";
import { TeamTag } from "./team";

/**
 * Points table: P W L T Pts NRR + last-5 form. Rows inside the qualification zone carry a cyan marker and a
 * dashed line is drawn under the last qualifying place. User's team highlighted. `qualifyText` overrides the footer copy (custom tournaments);
 * qualifyLine 0 = no zone.
 */
export function PointsTable({ rows, userTeam, compact, qualifyLine = 4, pointsNote, qualifyText, caption }: { rows: TableRow[]; userTeam?: string; compact?: boolean; qualifyLine?: number; pointsNote?: string; qualifyText?: string; caption?: string }) {
  // Tied is always shown: a level main innings can happen in any season (Super Over or shared points).
  // There is no NR column: NPL matches can't be abandoned (no rain), so it could never be non-zero.
  const thBase = "px-2 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted";
  const th = `${thBase} text-right`;
  const thl = `${thBase} text-left`;
  const td = "px-2 py-2.5 text-right tabular-nums";
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card/60">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{caption ?? `Points table – top ${qualifyLine} qualify for the playoffs`}</caption>
          <thead className="border-b border-line bg-bg-2/80">
            <tr>
              <th scope="col" className={cn(thl, "w-10 pl-4")}>#</th>
              <th scope="col" className={thl}>Team</th>
              <th scope="col" className={th}><abbr title="Played" className="no-underline">P</abbr></th>
              <th scope="col" className={th}><abbr title="Won" className="no-underline">W</abbr></th>
              <th scope="col" className={th}><abbr title="Lost" className="no-underline">L</abbr></th>
              <th scope="col" className={th}><abbr title="Tied – level after both innings (decided by a Super Over unless points are shared)" className="no-underline">T</abbr></th>
              <th scope="col" className={cn(thBase, "text-right text-fg")}><abbr title="Points" className="no-underline">Pts</abbr></th>
              <th scope="col" className={cn(th, !compact && "pr-2", compact && "pr-4")}><abbr title="Net run rate" className="no-underline">NRR</abbr></th>
              {!compact && <th scope="col" className={cn(th, "hidden pr-4 sm:table-cell")}>Form</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const me = r.teamId === userTeam;
              const inZone = qualifyLine > 0 && r.position <= qualifyLine;
              return (
                <tr key={r.teamId} className={cn("relative border-t border-white/[0.05] first:border-t-0", me && "bg-violet/[0.12]", qualifyLine > 0 && r.position === qualifyLine && "border-b border-b-cyan/60 [border-bottom-style:dashed]")}>
                  <td className="relative py-2.5 pl-4 pr-2 text-left">
                    <span aria-hidden className={cn("absolute inset-y-1 left-0 w-[3px] rounded-r-full", inZone ? "bg-cyan" : me ? "bg-violet" : "bg-transparent")} />
                    <span className={cn("font-gaming text-base font-bold tabular-nums", inZone ? "text-fg" : "text-muted")}>{r.position}</span>
                  </td>
                  <td className="max-w-[11rem] px-2 py-2.5 sm:max-w-none">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <TeamTag teamId={r.teamId} short={compact} responsive={!compact} highlight={me} className="min-w-0" />
                      {me && <span className="shrink-0 rounded bg-violet/25 px-1.5 py-px text-[10px] font-bold leading-4 text-violet-soft">YOU</span>}
                      {inZone && <span className="sr-only">(qualification place)</span>}
                    </span>
                  </td>
                  <td className={td}>{r.played}</td>
                  <td className={td}>{r.won}</td>
                  <td className={td}>{r.lost}</td>
                  <td className={td}>{r.tied ?? 0}</td>
                  <td className={cn(td, "font-gaming text-base font-bold text-fg")}>{r.points}</td>
                  <td className={cn(td, compact ? "pr-4" : "pr-2", r.nrr > 0 ? "text-success" : r.nrr < 0 ? "text-danger" : "text-muted")}>{r.nrr > 0 ? "+" : r.nrr < 0 ? "−" : ""}{Math.abs(r.nrr).toFixed(3)}</td>
                  {!compact && (
                    <td className="hidden py-2.5 pl-2 pr-4 sm:table-cell">
                      <span className="flex justify-end gap-1" aria-label={`Last ${r.form.length}: ${r.form.join(" ") || "none"}`}>
                        {r.form.length === 0 && <span className="text-xs text-muted">–</span>}
                        {r.form.map((f, i) => <span key={i} className={cn("grid h-5 w-5 place-items-center rounded-md text-[10px] font-bold", f === "W" ? "bg-success/20 text-success" : f === "T" ? "bg-warning/20 text-warning" : "bg-danger/20 text-danger")}>{f}</span>)}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="flex gap-2 border-t border-line bg-bg-2/40 px-4 py-2.5 text-[11px] leading-relaxed text-muted">
        {qualifyLine > 0 && <span aria-hidden className="mt-1 inline-block h-2.5 w-[3px] shrink-0 rounded-full bg-cyan" />}
        <span>{qualifyLine > 0 ? (qualifyText ?? `Top ${qualifyLine} qualify for the playoffs.`) : qualifyText} Ties on points split by net run rate, then head-to-head.{pointsNote ? ` ${pointsNote}` : ""}</span>
      </p>
    </div>
  );
}
