"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, LogIn, Plus } from "lucide-react";
import { DIFFICULTY_LABEL, leagueApi, STAGE_REACHED_LABEL, type HistoryResponse } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { EmptyState, StatBlock, StatGroup } from "@/components/ui/primitives";
import { RecordsList } from "./champion";
import { HistorySkeleton } from "./skeletons";
import { Crest, ordinal } from "./team";
import { CapIcon } from "./cap";
import { LeagueDataProvider, useLeague } from "./league-data";
import { useMeReady } from "./use-me-ready";
import { BackLink, PageTitle, SectionTitle } from "./ui/primitives";


export function SeasonHistory() {
  const { me: meData, pending: mePending } = useMeReady();
  const q = useQuery({ queryKey: ["league", "history"], queryFn: leagueApi.history, enabled: !!meData });
  const head = (
    <div className="mb-6">
      <PageTitle back={<BackLink href="/league">League</BackLink>} title="Season history" description="Your completed league seasons. Everything here comes from matches played in your own seasons." />
    </div>
  );
  if (mePending || (meData && q.isLoading)) return <HistorySkeleton />;
  if (!meData) return <>{head}<EmptyState mascot="wave" title="Sign in to see your history" action={<LinkButton href="/login?next=/league/history"><LogIn className="h-4 w-4" /> Log in</LinkButton>} /></>;
  if (q.error || !q.data) return <>{head}<EmptyState mascot="oops" title="We can't load your history right now" description="Give it a minute and reload." /></>;
  const { seasons, summary, records } = q.data;
  return (
    <div className="pb-12">
      {head}
      <StatGroup className="mb-10 border-y border-line py-5 sm:grid-cols-3">
        <StatBlock label="Seasons completed" value={summary.completed} />
        <StatBlock label="Titles won" value={summary.titles} accent />
        <StatBlock label="Seasons abandoned" value={summary.abandoned} />
      </StatGroup>
      {seasons.length === 0 ? (
        <EmptyState mascot="sleep" title="No completed seasons yet" description="Finish a season and its champion, awards and records will be kept here." action={<LinkButton href="/league/new"><Plus className="h-4 w-4" /> Start a season</LinkButton>} />
      ) : (
        <div className="space-y-8">
          <section>
            <SectionTitle>Records from your completed seasons</SectionTitle>
            <RecordsList records={records} />
          </section>
          <section>
            <SectionTitle>Seasons</SectionTitle>
            <ul className="divide-y divide-line rounded-md border border-line bg-card">
              {seasons.map((s) => (
                <li key={s.id}>
                  <LeagueDataProvider datasetId={s.datasetId} fallback={<div className="skeleton m-3 h-20 rounded" />}><SeasonRow s={s} /></LeagueDataProvider>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

/** One completed season, shown with the team / award names of the dataset version it was played with. */
function SeasonRow({ s }: { s: HistoryResponse["seasons"][number] }) {
  const L = useLeague();
  const f = s.awards?.userFinish;
  const won = s.championTeamId === s.teamId;
  return (
    <Link href={`/league/season/${s.id}`} className="flex flex-wrap items-center gap-4 p-4 transition-colors duration-150 hover:bg-card-hover">
      <Crest teamId={s.teamId} size={44} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-display text-xl font-semibold leading-tight">{L.teamName(s.teamId)} {won && <span className="rounded bg-accent px-1.5 py-px font-sans text-xs font-semibold text-accent-ink">Champions</span>}</div>
        <div className="text-xs text-muted">{L.league.name} · {s.overs} overs · {s.length === "QUICK" ? "Quick" : "Full"} · {DIFFICULTY_LABEL[s.difficulty]} · finished {s.completedAt ? new Date(s.completedAt).toLocaleDateString() : "–"}</div>
        {f && <div className="mt-1 text-sm">Your finish: <b>{ordinal(f.leaguePosition)}</b> in the league · <b>{STAGE_REACHED_LABEL[f.stageReached]}</b></div>}
      </div>
      <div className="grid min-w-0 gap-1 text-xs text-muted sm:w-80">
        {s.championTeamId && <span className="flex items-center gap-1.5"><Crest teamId={s.championTeamId} size={14} /> Champions: <b className="text-fg">{L.teamName(s.championTeamId)}</b></span>}
        {s.awards?.goldBat && <span className="flex items-center gap-1.5"><CapIcon colour={L.awards.runLeader.colour} size={16} />{L.awards.runLeader.name}: <b className="text-fg">{s.awards.goldBat.name}</b> ({s.awards.goldBat.detail})</span>}
        {s.awards?.goldBall && <span className="flex items-center gap-1.5"><CapIcon colour={L.awards.wicketLeader.colour} size={16} />{L.awards.wicketLeader.name}: <b className="text-fg">{s.awards.goldBall.name}</b> ({s.awards.goldBall.detail})</span>}
        {s.awards?.mvp && <span>{L.awards.mvp.name}: <b className="text-fg">{s.awards.mvp.name}</b> ({s.awards.mvp.detail})</span>}
      </div>
      <ChevronRight className="h-5 w-5 text-subtle" aria-hidden />
    </Link>
  );
}
