import type { TableRow } from "@/league/engine";
import { cn } from "@/lib/format";
import { TeamTag } from "./team";

/**
 * Points table: P W L T Pts NRR + last-5 form. Rows inside the qualification zone carry an amber marker and a
 * dashed line is drawn under the last qualifying place. User's team highlighted. `qualifyText` overrides the footer copy (custom tournaments);
 * qualifyLine 0 = no zone.
 */
export function PointsTable({ rows, userTeam, compact, qualifyLine = 4, pointsNote, qualifyText, caption }: { rows: TableRow[]; userTeam?: string; compact?: boolean; qualifyLine?: number; pointsNote?: string; qualifyText?: string; caption?: string }) {
  // Tied is always shown: a level main innings can happen in any season (Super Over or shared points).
  // There is no NR column: NPL matches can't be abandoned (no rain), so it could never be non-zero.
  const thBase = "whitespace-nowrap px-2 py-2.5 text-xs font-semibold uppercase tracking-wide text-subtle";
  const th = `${thBase} text-right`;
  const thl = `${thBase} text-left`;
  const td = "px-2 py-2.5 text-right tabular-nums";
  const rowBg = (me: boolean) => (me ? "bg-[#2a2415]" : "");
  return (
    <div className="overflow-hidden rounded-md border border-line">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{caption ?? `Points table – top ${qualifyLine} qualify for the playoffs`}</caption>
          <thead className="border-b border-line bg-bg-2">
            <tr>
              <th scope="col" className={cn(thl, "sticky left-0 z-[1] w-10 bg-bg-2 pl-4")}>#</th>
              <th scope="col" className={cn(thl, "sticky left-10 z-[1] bg-bg-2")}>Team</th>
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
                <tr key={r.teamId} className={cn("relative border-t border-line first:border-t-0", rowBg(me), qualifyLine > 0 && r.position === qualifyLine && "border-b border-b-line-strong [border-bottom-style:dashed]")}>
                  <td className={cn("sticky left-0 z-[1] w-10 py-2.5 pl-4 pr-2 text-left", me ? "bg-[#2a2415]" : "bg-bg")}>
                    <span aria-hidden className={cn("absolute inset-y-1 left-0 w-[3px]", inZone ? "bg-accent" : "bg-transparent")} />
                    <span className={cn("font-semibold tabular-nums", inZone ? "text-fg" : "text-muted")}>{r.position}</span>
                  </td>
                  <td className={cn("sticky left-10 z-[1] max-w-[11rem] px-2 py-2.5 sm:max-w-none", me ? "bg-[#2a2415]" : "bg-bg")}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <TeamTag teamId={r.teamId} short={compact} responsive={!compact} highlight={me} className="min-w-0" />
                      {me && <span className="shrink-0 rounded bg-accent px-1.5 py-px text-xs font-semibold leading-4 text-accent-ink">You</span>}
                      {inZone && <span className="sr-only">(qualification place)</span>}
                    </span>
                  </td>
                  <td className={td}>{r.played}</td>
                  <td className={td}>{r.won}</td>
                  <td className={td}>{r.lost}</td>
                  <td className={td}>{r.tied ?? 0}</td>
                  <td className={cn(td, "font-semibold text-fg")}>{r.points}</td>
                  <td className={cn(td, compact ? "pr-4" : "pr-2", r.nrr > 0 ? "text-success" : r.nrr < 0 ? "text-danger" : "text-muted")}>{r.nrr > 0 ? "+" : r.nrr < 0 ? "−" : ""}{Math.abs(r.nrr).toFixed(3)}</td>
                  {!compact && (
                    <td className="hidden py-2.5 pl-2 pr-4 sm:table-cell">
                      <span className="flex justify-end gap-1" aria-label={`Last ${r.form.length}: ${r.form.join(" ") || "none"}`}>
                        {r.form.length === 0 && <span className="text-xs text-muted">–</span>}
                        {r.form.map((f, i) => <span key={i} className={cn("grid h-5 w-5 place-items-center rounded text-xs font-semibold", f === "W" ? "bg-success/20 text-success" : f === "T" ? "bg-white/[0.08] text-muted" : "bg-danger/15 text-danger")}>{f}</span>)}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="flex gap-2 border-t border-line bg-bg-2 px-4 py-2.5 text-xs leading-relaxed text-muted">
        {qualifyLine > 0 && <span aria-hidden className="mt-1 inline-block h-2.5 w-[3px] shrink-0 bg-accent" />}
        <span>{qualifyLine > 0 ? (qualifyText ?? `Top ${qualifyLine} qualify for the playoffs.`) : qualifyText} Ties on points split by net run rate, then head-to-head.{pointsNote ? ` ${pointsNote}` : ""}</span>
      </p>
    </div>
  );
}
