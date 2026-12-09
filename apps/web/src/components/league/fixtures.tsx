import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { STAGE_LABEL, type FixtureSummary, type SeasonDetail } from "@/lib/league-api";
import { cn } from "@/lib/format";
import { Crest } from "./team";
import { useLeague } from "./league-data";

/** Stage text for a fixture: the tournament label when present ("Group A", "Semi-final"), else the season stage name. */
export const fixtureStageText = (f: Pick<FixtureSummary, "stage" | "label">) => f.label ?? STAGE_LABEL[f.stage];

/** Legal balls → cricket overs notation ("3.4"). */
const oversOf = (balls: number) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;

function StatusTag({ f }: { f: FixtureSummary }) {
  if (f.status === "COMPLETED") return <span className="text-muted">Result</span>;
  if (f.status === "IN_PROGRESS") return <span className="inline-flex items-center gap-1 font-bold text-cyan"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-cyan motion-safe:animate-pulse" />Live</span>;
  return <span className="text-muted">Scheduled</span>;
}

/**
 * One fixture as a compact scoreline card: header (stage / matchday + status), one line per team with the
 * main-innings score and overs, then the result in full. Completed matches link to their scorecard; the
 * user's own fixtures link to the match centre.
 */
export function FixtureRow({ f, userTeam, compact, showMatchday, hideStage }: { f: FixtureSummary; userTeam: string; compact?: boolean; showMatchday?: boolean; hideStage?: boolean }) {
  const L = useLeague();
  const { teamName, teamShort } = L;
  const done = f.status === "COMPLETED";
  const href = done || f.isUserMatch ? `/league/match/${f.id}` : null;
  const stage = hideStage ? null : f.stage !== "LEAGUE" || f.group ? fixtureStageText(f) : showMatchday ? `Matchday ${f.matchday}` : null;
  const side = (team: string) => {
    const t = f.result?.teams[team];
    const won = done && f.result?.winner === team;
    const lost = done && !!f.result?.winner && !won;
    return (
      <div className={cn("flex min-w-0 items-center gap-2.5", lost && "opacity-60")}>
        <Crest teamId={team} size={compact ? 20 : 24} />
        <span className={cn("min-w-0 flex-1 truncate", won || team === userTeam ? "font-semibold text-fg" : "text-fg/85")} title={teamName(team)}>
          {compact ? teamShort(team) : teamName(team)}
        </span>
        {team === userTeam && <span className="shrink-0 rounded bg-violet/25 px-1.5 py-px text-[10px] font-bold leading-4 text-violet-soft">YOU</span>}
        {t && (
          <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
            {!compact && <span className="text-[11px] text-muted">{oversOf(t.balls)} ov</span>}
            <span className={cn("min-w-[3.25rem] text-right font-gaming text-base font-bold", won ? "text-fg" : "text-fg/80")}>{t.runs}/{t.wickets}</span>
          </span>
        )}
      </div>
    );
  };
  const body = (
    <>
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider">
        <span className={cn("truncate", f.stage === "LEAGUE" ? "text-muted" : "text-warning")}>{stage ?? (f.isUserMatch ? "Your match" : "")}</span>
        <span className="flex shrink-0 items-center gap-2">
          {f.isUserMatch && stage && <span className="text-violet-soft">Your match</span>}
          <StatusTag f={f} />
          {href && <ChevronRight className="-mr-1 h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />}
        </span>
      </div>
      <div className="grid gap-1.5 text-sm">{side(f.home)}{side(f.away)}</div>
      {done && f.result?.text && <p className={cn("mt-2 border-t border-white/[0.06] pt-2 text-xs", f.result.winner === userTeam ? "text-success" : "text-muted")}>{f.result.text}</p>}
    </>
  );
  const cls = cn("group block rounded-xl border px-3 py-2.5", f.isUserMatch ? "border-violet/35 bg-violet/[0.07]" : "border-line bg-card/60");
  return href
    ? <Link href={href} className={cn(cls, "transition-colors hover:border-violet/60 hover:bg-card-hover/70")} aria-label={`${teamName(f.home)} v ${teamName(f.away)}${f.result ? ` – ${f.result.text}` : ""}`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}

export function FixturesByMatchday({ fixtures, userTeam: user }: { fixtures: FixtureSummary[]; userTeam: string }) {
  const days = new Map<number, FixtureSummary[]>();
  for (const f of fixtures) days.set(f.matchday, [...(days.get(f.matchday) ?? []), f]);
  return (
    <div className="space-y-7">
      {[...days.entries()].map(([d, list]) => {
        const stage = list[0].stage;
        const played = list.filter((f) => f.status === "COMPLETED").length;
        const title = stage === "LEAGUE" ? `Matchday ${d}` : list[0].label ? [...new Set(list.map(fixtureStageText))].join(" & ") : `Playoffs · ${list.map((f) => STAGE_LABEL[f.stage]).join(" & ")}`;
        return (
          <section key={d} aria-labelledby={`md-${d}`}>
            <div className="mb-2.5 flex items-center gap-3">
              <h3 id={`md-${d}`} className={cn("shrink-0 font-display text-sm font-bold uppercase tracking-wider", stage === "LEAGUE" ? "text-fg" : "text-warning")}>{title}</h3>
              <span aria-hidden className="h-px flex-1 bg-line" />
              <span className="shrink-0 text-xs tabular-nums text-muted">{played === list.length ? "Complete" : `${played}/${list.length} played`}</span>
            </div>
            <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">{list.map((f) => <FixtureRow key={f.id} f={f} userTeam={user} />)}</div>
          </section>
        );
      })}
    </div>
  );
}

/** Playoff bracket: Q1 + Eliminator → Q2 → Final, drawn as three connected columns from md up. */
export function PlayoffBracket({ playoffs, userTeam: user }: { playoffs: SeasonDetail["playoffs"]; userTeam: string }) {
  const L = useLeague();
  const { teamName } = L;
  const q = playoffs.qualified;
  const slot = (f: FixtureSummary | null, label: string, note: string, a?: string, b?: string, seeds?: [number, number]) => (
    <div className="relative">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1 text-[11px]">
        <span className="font-bold uppercase tracking-wider text-warning">{label}</span>
        <span className="truncate text-muted">{note}</span>
      </div>
      {f ? <FixtureRow f={f} userTeam={user} hideStage /> : (
        <div className="space-y-1.5 rounded-xl border border-dashed border-line bg-card/40 p-2.5 text-sm">
          {[a, b].map((t, i) => (
            <div key={i} className="flex h-9 items-center gap-2.5 rounded-lg bg-bg-2/60 px-2.5">
              {seeds && <span className="w-5 text-xs font-bold tabular-nums text-muted">{seeds[i]}</span>}
              {t ? <><Crest teamId={t} size={20} /><span className={cn("truncate", t === user ? "font-semibold text-fg" : "text-fg/85")}>{teamName(t)}</span></> : <span className="italic text-muted">To be decided</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
  const connector = "hidden md:block absolute top-1/2 -right-3 w-3 border-t border-line";
  return (
    <div className="space-y-4">
      <div className="grid items-center gap-6 md:grid-cols-3 md:gap-6">
        <div className="relative space-y-5">
          {slot(playoffs.q1, "Qualifier 1", "1st v 2nd · winner to Final", q[0], q[1], [1, 2])}
          {slot(playoffs.elim, "Eliminator", "3rd v 4th · loser out", q[2], q[3], [3, 4])}
          <span aria-hidden className={connector} />
        </div>
        <div className="relative">
          <span aria-hidden className="absolute -left-3 top-1/2 hidden w-3 border-t border-line md:block" />
          {slot(playoffs.q2, "Qualifier 2", "Q1 loser v Elim winner")}
          <span aria-hidden className={connector} />
        </div>
        <div className="relative">
          <span aria-hidden className="absolute -left-3 top-1/2 hidden w-3 border-t border-line md:block" />
          {slot(playoffs.final, "Final", "Q1 winner v Q2 winner")}
        </div>
      </div>
      {!playoffs.leagueComplete && <p className="text-xs text-muted">The bracket fills in once every league match is complete. The current top four are on the points table.</p>}
    </div>
  );
}
