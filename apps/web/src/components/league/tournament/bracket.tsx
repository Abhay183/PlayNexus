"use client";
/**
 * Knockout bracket for custom tournaments (engine competition.ts BracketRound[]): one column per round from lg up,
 * rounds stacked on smaller screens. Byes, "to be decided" slots, scores and links to every played / playable match.
 */
import Link from "next/link";
import { Trophy } from "lucide-react";
import type { BracketMatch, BracketRound } from "@/league/engine";
import type { FixtureSummary } from "@/lib/league-api";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";

function Side({ team, f, placeholder, userTeam, winner }: { team: string | null; f: FixtureSummary | null; placeholder: string; userTeam: string; winner: string | null }) {
  const L = useLeague();
  if (!team) return <div className="flex h-9 items-center rounded-lg border border-dashed border-white/[0.08] px-2.5 text-xs italic text-muted">{placeholder}</div>;
  const t = f?.result?.teams[team];
  const lost = !!winner && winner !== team;
  return (
    <div className={cn("flex h-9 min-w-0 items-center gap-2 rounded-lg bg-bg-2/60 px-2.5 text-sm", lost && "opacity-55", winner === team && "bg-success/[0.08] ring-1 ring-success/40")}>
      <Crest teamId={team} size={18} />
      <span className={cn("min-w-0 flex-1 truncate", team === userTeam && "font-semibold text-fg")} title={L.teamName(team)}>
        <span className="hidden lg:inline xl:hidden">{L.teamShort(team)}</span><span className="lg:hidden xl:inline">{L.teamName(team)}</span>
      </span>
      {team === userTeam && <span className="shrink-0 rounded bg-violet/25 px-1.5 py-px text-[10px] font-bold leading-4 text-violet-soft">YOU</span>}
      {t && <span className="shrink-0 font-gaming text-base font-bold tabular-nums">{t.runs}/{t.wickets}</span>}
    </div>
  );
}

function MatchCard({ m, round, rounds, fixture, userTeam, inStub, outStub }: { m: BracketMatch; round: BracketRound; rounds: BracketRound[]; fixture: FixtureSummary | null; userTeam: string; inStub?: boolean; outStub?: boolean }) {
  const prev = rounds[m.round - 2];
  const feeder = (i: number) => (prev ? `Winner of ${prev.name} ${i + 1}` : "To be decided");
  const n = round.matches.length > 1 ? ` ${m.slot + 1}` : "";
  const body = (
    <>
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="font-semibold uppercase tracking-wider text-warning">{round.name}{n}</span>
        {m.bye ? <span className="text-muted">Bye</span>
          : fixture?.status === "COMPLETED" ? <span className="text-muted">Result</span>
          : fixture?.status === "IN_PROGRESS" ? <span className="font-semibold text-cyan">In progress</span>
          : fixture?.isUserMatch ? <span className="font-semibold text-violet-soft">Your match</span>
          : fixture ? <span className="text-muted">Scheduled</span> : null}
      </div>
      <div className="space-y-1">
        <Side team={m.a} f={fixture} placeholder={m.bye ? "Bye" : feeder(m.slot * 2)} userTeam={userTeam} winner={m.bye ? null : m.winner} />
        <Side team={m.b} f={fixture} placeholder={m.bye ? "Bye" : feeder(m.slot * 2 + 1)} userTeam={userTeam} winner={m.bye ? null : m.winner} />
      </div>
      {m.bye && m.winner && <p className="mt-1.5 text-[11px] text-muted">Goes straight through to the next round.</p>}
      {fixture?.result && <p className="mt-1.5 line-clamp-2 text-[11px] text-muted">{fixture.result.text}</p>}
    </>
  );
  const cls = cn("block rounded-2xl border p-2.5", fixture?.isUserMatch ? "border-violet/40 bg-violet/[0.07]" : "border-line bg-card/70", m.bye && "border-dashed opacity-80");
  const href = fixture && (fixture.status === "COMPLETED" || fixture.isUserMatch) ? `/league/match/${fixture.id}` : null;
  return (
    <div className="relative">
      {inStub && <span aria-hidden className="absolute -left-4 top-1/2 hidden w-4 border-t border-line lg:block" />}
      {outStub && <span aria-hidden className="absolute -right-4 top-1/2 hidden w-4 border-t border-line lg:block" />}
      {href ? <Link href={href} className={cn(cls, "transition-colors hover:border-violet/60")}>{body}</Link> : <div className={cls}>{body}</div>}
    </div>
  );
}

export function KnockoutBracket({ rounds, fixtures, userTeam }: { rounds: BracketRound[]; fixtures: FixtureSummary[]; userTeam: string }) {
  const fx = (m: BracketMatch) => fixtures.find((f) => (f.stage === "KO" || f.stage === "FINAL") && f.round === m.round && f.slot === m.slot) ?? null;
  const champion = rounds[rounds.length - 1]?.matches[0]?.winner ?? null;
  return (
    <div className="grid gap-6 lg:grid-flow-col lg:auto-cols-fr lg:gap-8" role="list" aria-label="Knockout bracket">
      {rounds.map((r, ri) => (
        <section key={r.round} role="listitem" aria-labelledby={`round-${r.round}`} className="flex flex-col">
          <h3 id={`round-${r.round}`} className="mb-3 flex items-center gap-2 border-b border-line pb-2 text-xs font-bold uppercase tracking-wider text-fg">
            <span className="whitespace-nowrap">{r.name}</span><span className="whitespace-nowrap font-medium normal-case text-muted">{r.teams} teams</span>
          </h3>
          <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-col lg:justify-around">
            {r.matches.map((m) => <MatchCard key={m.slot} m={m} round={r} rounds={rounds} fixture={fx(m)} userTeam={userTeam} inStub={ri > 0} outStub={ri < rounds.length - 1 || !!champion} />)}
          </div>
        </section>
      ))}
      {champion && <ChampionSlot team={champion} />}
    </div>
  );
}

function ChampionSlot({ team }: { team: string }) {
  const L = useLeague();
  return (
    <section role="listitem" className="flex flex-col">
      <h3 className="mb-3 border-b border-warning/30 pb-2 text-xs font-bold uppercase tracking-wider text-warning">Champions</h3>
      <div className="relative flex flex-1 items-center">
        <span aria-hidden className="absolute -left-4 top-1/2 hidden w-4 border-t border-warning/40 lg:block" />
        <div className="flex w-full flex-col items-center gap-2 rounded-2xl border border-warning/40 p-5 text-center" style={{ background: "radial-gradient(100% 100% at 50% 0%, rgb(255 181 71 / 0.2), transparent 70%), #171D2E" }}>
          <Trophy className="h-5 w-5 text-warning" aria-hidden />
          <Crest teamId={team} size={64} className="drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]" />
          <span className="break-words font-display text-lg font-bold leading-tight">{L.teamName(team)}</span>
        </div>
      </div>
    </section>
  );
}

/** Groups → knockout before the groups finish: the semi-final pairings are known only by position. */
export function GroupsBracketPreview() {
  const slot = (title: string, a: string, b: string) => (
    <div className="rounded-2xl border border-dashed border-line bg-card/50 p-2.5">
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-warning">{title}</div>
      <div className="space-y-1 text-xs italic text-muted">
        <div className="flex h-9 items-center rounded-lg border border-dashed border-white/[0.08] px-2.5">{a}</div>
        <div className="flex h-9 items-center rounded-lg border border-dashed border-white/[0.08] px-2.5">{b}</div>
      </div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{slot("Semi-final 1", "Group A winner", "Group B runner-up")}{slot("Semi-final 2", "Group B winner", "Group A runner-up")}</div>
        <div className="flex items-center">{slot("Final", "Winner of Semi-final 1", "Winner of Semi-final 2")}</div>
      </div>
      <p className="text-xs text-muted">The semi-finals are drawn when every group match is complete. Group tables are under Groups.</p>
    </div>
  );
}
