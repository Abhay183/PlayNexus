"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, ListOrdered, LogIn, MessageSquareText } from "lucide-react";
import { buildScorecard, type MatchState } from "@/league/engine";
import { ApiError } from "@/lib/api";
import { DIFFICULTY_LABEL, leagueApi, STAGE_LABEL, type MatchView } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { RemoteDriver } from "./match/driver";
import { Commentary, feedOf } from "./match/hud";
import { MatchCentre } from "./match/match-centre";
import { MatchSummary, ResultCard } from "./match/result-panel";
import { MatchHeaderBar, type HeaderInfo } from "./match/match-header";
import { reviewsByInnings } from "./match/derive";
import { RunChart } from "./run-chart";
import { ScorecardView } from "./scorecard";
import { MatchSkeleton } from "./skeletons";
import { datasetKey, LeagueDataProvider, useLeague } from "./league-data";
import { useMeReady } from "./use-me-ready";

/** Where "back" goes: the season dashboard, or the tournament dashboard for custom-tournament matches. */
export const competitionHref = (m: Pick<MatchView, "seasonId" | "competition">) => (m.competition?.kind === "TOURNAMENT" ? `/league/tournament/${m.seasonId}` : `/league/season/${m.seasonId}`);

function stageText(m: MatchView) {
  if (m.stageLabel) return m.stage === "LEAGUE" ? `${m.stageLabel} · Matchday ${m.matchday}` : m.stageLabel;
  return m.stage === "LEAGUE" ? `Matchday ${m.matchday}` : STAGE_LABEL[m.stage];
}

function headerInfo(m: MatchView): HeaderInfo {
  const tour = m.competition?.kind === "TOURNAMENT";
  return { back: { href: competitionHref(m), label: tour ? m.competition!.name ?? "Tournament" : "Season" }, stage: stageText(m) };
}

/** A completed match (or an AI fixture): header, result, top performers, scorecard, charts, commentary. */
function MatchReport({ m }: { m: MatchView }) {
  const card = useMemo(() => m.scorecard ?? (m.state ? buildScorecard(m.state) : null), [m]);
  const L = useLeague();
  const reviews = useMemo(() => reviewsByInnings(m.state, (id) => L.player(id)?.name ?? L.teamName(id)), [m.state, L]);
  const [tab, setTab] = useState<"scorecard" | "chart" | "commentary">("scorecard");
  const tour = m.competition?.kind === "TOURNAMENT";
  const back = <LinkButton href={competitionHref(m)} variant="secondary">{tour ? "Back to tournament" : "Back to season"}</LinkButton>;
  const header = <MatchHeaderBar st={m.state} home={m.home} away={m.away} status={card?.result ? "result" : "pre"} overs={m.overs} difficulty={DIFFICULTY_LABEL[m.difficulty]} conditions={m.conditions ?? null} info={headerInfo(m)} />;
  if (!card) return <div className="space-y-4">{header}<EmptyState mascot="sleep" title="This match hasn't been played yet" description={tour ? "It will be simulated when the tournament reaches it." : "It will be simulated when the season reaches this matchday."} action={back} /></div>;
  const TABS = { scorecard: { label: "Scorecard", Icon: ListOrdered }, chart: { label: "Worm & Manhattan", Icon: BarChart3 }, commentary: { label: "Commentary", Icon: MessageSquareText } } as const;
  return (
    <div className="space-y-3">
      {header}
      <div className="grid gap-3 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] lg:items-start">
        <ResultCard card={card} userTeam={m.isUserMatch ? m.userTeamId : null}><div className="flex flex-wrap gap-2">{back}</div></ResultCard>
        <MatchSummary card={card} />
      </div>
      <section className="rounded-2xl border border-line bg-card/60 p-2.5 sm:p-4" aria-label="Match report">
        <div role="tablist" aria-label="Match report" className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-bg/60 p-1 scrollbar-thin">
          {(["scorecard", "chart", "commentary"] as const).map((t) => {
            const { label, Icon } = TABS[t];
            return (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${tab === t ? "bg-violet text-white shadow-[0_4px_14px_-4px_rgb(128_92_255/0.8)]" : "text-muted hover:bg-white/5 hover:text-fg"}`}>
                <Icon className="h-4 w-4" aria-hidden />{label}
              </button>
            );
          })}
        </div>
        <div role="tabpanel" className="mt-3">
          {tab === "scorecard" && <ScorecardView card={card} highlightTeam={m.userTeamId} reviews={reviews} />}
          {tab === "chart" && <RunChart innings={card.innings} maxOvers={m.overs} />}
          {tab === "commentary" && (m.state ? <div className="max-h-[560px] overflow-y-auto pr-1 scrollbar-thin"><Commentary items={feedOf(m.state.innings)} max={400} /></div> : <p className="text-sm text-muted">Ball-by-ball commentary isn&apos;t available for this match.</p>)}
        </div>
      </section>
    </div>
  );
}

export function SeasonMatch({ id }: { id: string }) {
  const { me: meData, pending: mePending } = useMeReady();
  const qc = useQueryClient();
  // One round trip to the toss screen: the match request starts at once (in parallel with the session check, not after
  // it; a guest just gets the sign-in prompt below) and carries the season's dataset version, which is put in the
  // dataset cache so <LeagueDataProvider> renders without a second request.
  const q = useQuery({
    queryKey: ["league", "match", id],
    queryFn: async () => {
      const { dataset, ...match } = await leagueApi.matchWithDataset(id);
      if (dataset) qc.setQueryData(datasetKey(dataset.id), dataset);
      return match;
    },
    staleTime: Infinity, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });
  const [driver] = useState(() => new RemoteDriver(id));
  // The server's sequence number as loaded: actions carry it (409 + resync if stale), and an unacknowledged action
  // remembered from before a reload that the server has since decided is dropped instead of being re-sent.
  const loadedSeq = q.data?.seq;
  useEffect(() => { driver.prime(loadedSeq); }, [driver, loadedSeq]);

  if (mePending || (meData && q.isLoading)) return <MatchSkeleton />;
  if (!meData) return <EmptyState mascot="wave" title="Sign in to play this match" description="Season matches are saved to your account." action={<LinkButton href={`/login?next=/league/match/${id}`}><LogIn className="h-4 w-4" /> Log in</LinkButton>} />;
  if (q.error || !q.data) {
    const nf = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 400);
    return <EmptyState mascot={nf ? "lost" : "oops"} title={nf ? "Match not found" : "We can't load this match right now"} description={nf ? "It may belong to another account." : "Please try again in a moment."} action={<LinkButton href="/league">Back to the league</LinkButton>} />;
  }
  const m = q.data;
  const playable = m.isUserMatch && m.status !== "COMPLETED" && m.seasonStatus === "ACTIVE";
  // Names / colours come from the dataset version this match's season was created with.
  if (!playable) return <LeagueDataProvider datasetId={m.datasetId} fallback={<MatchSkeleton />}><MatchReport m={m} /></LeagueDataProvider>;

  return (
    <LeagueDataProvider datasetId={m.datasetId} fallback={<MatchSkeleton />}>
    <MatchCentre
      driver={driver}
      initial={m.state}
      meta={{ home: m.home, away: m.away, userTeam: m.userTeamId, overs: m.overs, difficulty: m.difficulty, engineVersion: m.engineVersion, conditions: m.conditions ?? null, final: m.stage === "FINAL" }}
      onStateChange={(st: MatchState) => {
        if (st.phase === "DONE") {
          for (const k of ["season", "tournament", "stats", "tournament-stats"]) void qc.invalidateQueries({ queryKey: ["league", k, m.seasonId] });
          void qc.invalidateQueries({ queryKey: ["league", "seasons"] });
          void qc.invalidateQueries({ queryKey: ["league", "tournaments"] });
        }
      }}
      headerInfo={headerInfo(m)}
      doneActions={<LinkButton href={competitionHref(m)}>{m.competition?.kind === "TOURNAMENT" ? "Back to tournament" : "Back to season"}</LinkButton>}
    />
    </LeagueDataProvider>
  );
}
