"use client";
/**
 * Match header bar (broadcast "match strip"): back link, both teams (crest, name, short code, score), format chips
 * (overs, difficulty, stage, conditions) and a status chip (Pre-match / Live / Innings break / Result).
 * Everything shown comes from the match state or the fixture metadata.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { oversString, type Conditions, type MatchState } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";
import { ConditionsChip } from "./controls-v3";

export type MatchStatus = "pre" | "live" | "break" | "result";
const STATUS: Record<MatchStatus, { label: string; cls: string; dot?: string }> = {
  pre: { label: "Pre-match", cls: "border-line bg-white/[0.04] text-muted" },
  live: { label: "Live", cls: "border-danger/40 bg-danger/15 text-[#ff8197]", dot: "bg-danger pn-live" },
  break: { label: "Innings break", cls: "border-warning/40 bg-warning/10 text-warning", dot: "bg-warning" },
  result: { label: "Result", cls: "border-success/40 bg-success/10 text-success", dot: "bg-success" },
};

export interface HeaderInfo {
  /** Back link (season / tournament / exhibition setup). */
  back?: { href: string; label: string };
  /** Stage text, e.g. "Matchday 3" or "Final". */
  stage?: string;
  /** Extra chip (e.g. "Exhibition · not saved"). */
  badge?: ReactNode;
  /** Right-aligned actions (e.g. "New exhibition"). */
  actions?: ReactNode;
}

/** Main-innings score of a team ("142/6 (20.0)"), or null if it hasn't batted. */
function teamScore(st: MatchState | null, team: string) {
  const inn = st?.innings.find((i) => i.superOver === 0 && i.battingTeam === team);
  if (!inn) return null;
  return { runs: `${inn.runs}/${inn.wickets}`, overs: oversString(inn.legal) };
}

export function MatchHeaderBar({ st, home, away, status, overs, difficulty, conditions, info }: {
  st: MatchState | null; home: string; away: string; status: MatchStatus; overs: number; difficulty: string; conditions?: Conditions | null; info?: HeaderInfo;
}) {
  const L = useLeague();
  const s = STATUS[status];
  const batting = status === "live" ? st?.innings.at(-1)?.battingTeam : undefined;
  const side = (id: string, right: boolean) => {
    const sc = teamScore(st, id);
    return (
      <div className={cn("flex min-w-0 items-center gap-2 sm:gap-3", right ? "justify-self-start" : "flex-row-reverse justify-self-end text-right")}>
        <Crest teamId={id} size={34} className="shrink-0 max-sm:h-8 max-sm:w-7" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {right && batting === id && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-label="batting" />}
            <span className="font-display text-sm font-bold sm:hidden">{L.teamShort(id)}</span>
            <span className="hidden font-display text-[15px] font-bold leading-tight lg:inline">{L.teamName(id)}</span>
            <span className="hidden font-display text-[15px] font-bold sm:inline lg:hidden">{L.teamShort(id)}</span>
            {!right && batting === id && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-label="batting" />}
          </div>
          <div className="text-[11px] leading-tight text-muted">
            {sc ? <span className="whitespace-nowrap"><b className="font-gaming text-sm font-bold tabular-nums text-fg">{sc.runs}</b> <span className="tabular-nums">({sc.overs})</span></span> : <span className="hidden sm:inline">{L.teamShort(id)}{status === "pre" ? "" : " · yet to bat"}</span>}
          </div>
        </div>
      </div>
    );
  };
  return (
    <header className="overflow-hidden rounded-2xl border border-line bg-[linear-gradient(100deg,rgb(128_92_255/0.10),transparent_40%,transparent_60%,rgb(0_212_255/0.07))] bg-card/60" aria-label={`${L.teamName(home)} versus ${L.teamName(away)}`}>
      <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-4">
        {info?.back && (
          <Link href={info.back.href} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-bg/60 text-muted transition-colors hover:text-fg sm:h-auto sm:w-auto sm:grid-flow-col sm:gap-1.5 sm:px-3 sm:py-2" aria-label={`Back to ${info.back.label}`} data-tip={`Back to ${info.back.label}`} data-tip-align="start">
            <ArrowLeft className="h-4 w-4" /><span className="hidden text-sm font-medium sm:inline">{info.back.label}</span>
          </Link>
        )}
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
          {side(home, false)}
          <span className="grid h-8 w-8 place-items-center rounded-full border border-line bg-bg/70 font-gaming text-[11px] font-bold tracking-wider text-muted">VS</span>
          {side(away, true)}
        </div>
        <span className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold uppercase tracking-wider", s.cls)} data-testid="match-status">
          {s.dot && <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden />}{s.label}
        </span>
        {info?.actions && <div className="hidden shrink-0 sm:block">{info.actions}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line/70 bg-bg/30 px-3 py-1.5 text-[11px] text-muted sm:px-4">
        {info?.stage && <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-semibold text-fg/85">{info.stage}</span>}
        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5">{overs} over{overs === 1 ? "" : "s"} a side</span>
        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5">{difficulty}</span>
        {conditions && <ConditionsChip c={conditions} inn={st?.phase === "PLAY" ? st.innings.at(-1) : null} />}
        {info?.badge}
        {info?.actions && <div className="ml-auto sm:hidden">{info.actions}</div>}
      </div>
    </header>
  );
}

/** Consistent small chip for the header's badge slot. */
export function HeaderBadge({ tone = "warning", children }: { tone?: "warning" | "cyan"; children: ReactNode }) {
  return <span className={cn("rounded-md border px-1.5 py-0.5 font-semibold", tone === "warning" ? "border-warning/30 bg-warning/10 text-warning" : "border-cyan/30 bg-cyan/10 text-cyan")}>{children}</span>;
}
