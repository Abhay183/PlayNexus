"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Crown, LogIn, Plus } from "lucide-react";
import { DIFFICULTY_LABEL, FORMAT_LABEL, leagueApi, type TournamentListItem } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { ProgressLine } from "../ui/primitives";
import { Crest, teamInk } from "../team";
import { LeagueDataProvider, useLeague } from "../league-data";
import { useMeReady } from "../use-me-ready";

/** Same limit the server enforces (GET /league/meta rules.tournaments.maxActive). */
export const MAX_ACTIVE_TOURNAMENTS = 5;

function Card({ t }: { t: TournamentListItem }) {
  return (
    <LeagueDataProvider datasetId={t.datasetId} fallback={<div className="skeleton h-32 rounded-2xl" />}>
      <CardInner t={t} />
    </LeagueDataProvider>
  );
}

function CardInner({ t }: { t: TournamentListItem }) {
  const L = useLeague();
  const done = t.status === "COMPLETED";
  return (
    <Link href={`/league/tournament/${t.id}`} className="group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-line bg-card/70 p-4 transition-colors hover:border-violet/50 hover:bg-card-hover/70">
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5" style={{ background: `linear-gradient(90deg, ${teamInk(L.team(done && t.championTeamId ? t.championTeamId : t.teamId))}, transparent)` }} />
      <div className="flex items-center gap-3">
        <Crest teamId={done && t.championTeamId ? t.championTeamId : t.teamId} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display font-bold">{t.name ?? "Tournament"}</div>
          <div className="truncate text-xs text-muted">{FORMAT_LABEL[t.format]} · {t.teams} teams · {t.overs} overs · {DIFFICULTY_LABEL[t.difficulty]}</div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
      </div>
      {done ? (
        <div className="flex items-center gap-1.5 text-xs">
          <Crown className="h-4 w-4 text-warning" />
          <span className="min-w-0 truncate">{t.championTeamId === t.teamId ? <b className="text-warning">You won it</b> : <>Champions: <b>{t.championTeamId ? L.teamName(t.championTeamId) : "–"}</b></>}</span>
        </div>
      ) : t.status === "ABANDONED" ? (
        <p className="text-xs text-muted">Abandoned · you played as {L.teamName(t.teamId)}</p>
      ) : (
        <>
          <ProgressLine done={t.matchesCompleted} total={t.matchesTotal} />
          <div className="flex justify-between gap-2 text-xs text-muted"><span className="truncate">You are {L.teamName(t.teamId)}</span><span className="shrink-0 font-semibold text-violet-soft">Resume →</span></div>
        </>
      )}
    </Link>
  );
}

export function MyTournaments() {
  const { me, pending } = useMeReady();
  const q = useQuery({ queryKey: ["league", "tournaments"], queryFn: leagueApi.tournaments, enabled: !!me, staleTime: 10_000 });
  if (pending || (me && q.isLoading)) {
    return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-32 rounded-2xl" />)}</div>;
  }
  if (!me) {
    return <EmptyState mascot="wave" title="Sign in to create a tournament" description="Pick 3–12 teams, choose knockout, round robin or groups, and play your team's matches ball by ball." action={<LinkButton href="/login?next=/league/tournament/new"><LogIn className="h-4 w-4" /> Log in</LinkButton>} />;
  }
  if (q.isError) return <EmptyState mascot="oops" title="We can't load your tournaments right now" description="Please try again in a moment." />;
  const all = q.data ?? [];
  const active = all.filter((t) => t.status === "ACTIVE");
  const completed = all.filter((t) => t.status === "COMPLETED");
  const abandoned = all.filter((t) => t.status === "ABANDONED");
  const full = active.length >= MAX_ACTIVE_TOURNAMENTS;
  const create = full
    ? <span className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm text-muted">{MAX_ACTIVE_TOURNAMENTS} tournaments in progress – finish, abandon or delete one to start another</span>
    : <LinkButton href="/league/tournament/new"><Plus className="h-4 w-4" /> Create a tournament</LinkButton>;
  if (!all.length) {
    return <EmptyState mascot="play" tone="cyan" title="No custom tournaments yet" description="Pick the teams, the format (knockout, round robin or groups → knockout) and the overs. Your team plays; everyone else is simulated." action={create} />;
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted"><b className="font-gaming text-base tabular-nums text-fg">{active.length}/{MAX_ACTIVE_TOURNAMENTS}</b> in progress · <b className="font-gaming text-base tabular-nums text-fg">{completed.length}</b> completed</p>
        {create}
      </div>
      <section aria-labelledby="t-active">
        <h3 id="t-active" className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">In progress</h3>
        {active.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{active.map((t) => <Card key={t.id} t={t} />)}</div>
          : <p className="rounded-xl border border-dashed border-line p-3 text-sm text-muted">Nothing in progress.</p>}
      </section>
      {completed.length > 0 && (
        <section aria-labelledby="t-done">
          <h3 id="t-done" className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Completed</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{completed.map((t) => <Card key={t.id} t={t} />)}</div>
        </section>
      )}
      {abandoned.length > 0 && (
        <details className="group rounded-xl border border-line bg-card/40 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-fg">Abandoned ({abandoned.length}) – view or delete</summary>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{abandoned.map((t) => <Card key={t.id} t={t} />)}</div>
        </details>
      )}
    </div>
  );
}
