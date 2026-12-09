"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, FastForward, Flag, LogIn, Play, Trophy } from "lucide-react";
import { ApiError } from "@/lib/api";
import { DIFFICULTY_LABEL, leagueApi, STAGE_LABEL, type SeasonDetail } from "@/lib/league-api";
import { cn } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/primitives";
import { ChampionScreen } from "./champion";
import { FixtureRow, FixturesByMatchday, PlayoffBracket } from "./fixtures";
import { PointsTable } from "./points-table";
import { Leaders, SquadView, StatsTable } from "./stats";
import { Crest, ordinal, teamInk } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";
import { SeasonSkeleton } from "./skeletons";
import { useMeReady } from "./use-me-ready";
import { BackLink, CompetitionHero, LeagueTabs, ProgressLine, SectionTitle, StatStrip, type StatItem } from "./ui/primitives";

/** "Points: win 2 · tie 1 · loss 0 – level league matches go to a Super Over." (the season's own rule). */
function pointsNote(d: SeasonDetail): string {
  const r = d.season.pointsRule ?? { win: 2, tie: 1, loss: 0, noResult: 1 };
  return d.season.tieRule === "SHARED"
    ? `Points: win ${r.win} · tie ${r.tie} · loss ${r.loss} – level league matches are tied and share points (playoffs use a Super Over).`
    : `Points: win ${r.win} · loss ${r.loss} – level matches are decided by a Super Over (counted under T).`;
}

type Tab = "overview" | "fixtures" | "table" | "stats" | "squad" | "playoffs" | "champion";

/** Next-match card (seasons and custom tournaments). `what` = "season" | "tournament" in the copy. */
export function NextMatchCard({ d, onAdvance, advancing, what = "season" }: {
  d: { season: { status: string; teamId: string }; nextMatch: SeasonDetail["nextMatch"]; nextAction: SeasonDetail["nextAction"] }; onAdvance: () => void; advancing: boolean; what?: "season" | "tournament";
}) {
  const L = useLeague();
  const n = d.nextMatch;
  const user = d.season.teamId;
  if (d.season.status !== "ACTIVE") return null;
  if (!n) {
    return (
      <div className="rounded-2xl border border-line bg-card/70 p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan">Up next</p>
        <h3 className="mt-1 font-display text-lg font-bold">Your matches are done for this {what}</h3>
        <p className="mt-1 text-sm text-muted">The remaining fixtures are AI v AI. Simulate them to finish the {what} and crown a champion.</p>
        {d.nextAction === "ADVANCE" && <Button className="mt-4" onClick={onAdvance} loading={advancing}><FastForward className="h-4 w-4" /> Simulate the rest of the {what}</Button>}
      </div>
    );
  }
  const { teamName, teamShort, team } = L;
  const inkOf = (id: string) => teamInk(team(id));
  const stageText = n.stage === "LEAGUE" ? `${n.group ? `Group ${n.group} · ` : ""}Matchday ${n.matchday}` : n.label ?? STAGE_LABEL[n.stage];
  const sideBlock = (id: string, where: string) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
      <Crest teamId={id} size={72} className="drop-shadow-[0_10px_18px_rgba(0,0,0,0.5)]" />
      <div className="min-w-0">
        <div className="font-display text-sm font-bold leading-tight sm:text-base" style={{ color: id === user ? inkOf(id) : undefined }}>{teamName(id)}</div>
        <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{teamShort(id)} · {where}{id === user ? " · you" : ""}</div>
      </div>
    </div>
  );
  return (
    <div className="relative overflow-hidden rounded-2xl border border-violet/30" style={{ background: `linear-gradient(110deg, ${inkOf(n.home)}2b, transparent 42%, transparent 58%, ${inkOf(n.away)}2b), #151B2C` }}>
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5 sm:px-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan">Next match</p>
        <p className={cn("truncate text-[11px] font-bold uppercase tracking-wider", n.stage === "LEAGUE" ? "text-muted" : "text-warning")}>{stageText}</p>
      </div>
      <div className="flex items-center justify-center gap-3 px-4 py-5 sm:gap-6 sm:px-6">
        {sideBlock(n.home, "Home")}
        <span className="shrink-0 font-gaming text-3xl font-bold text-white/30">VS</span>
        {sideBlock(n.away, "Away")}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/[0.06] bg-black/15 px-4 py-3">
        {d.nextAction === "ADVANCE" ? (
          <>
            <Button onClick={onAdvance} loading={advancing}><FastForward className="h-4 w-4" /> Simulate to my next match</Button>
            <span className="text-xs text-muted">{n.pendingAiBefore} AI fixture{n.pendingAiBefore === 1 ? "" : "s"} to play first</span>
          </>
        ) : (
          <LinkButton href={`/league/match/${n.id}`} size="lg"><Play className="h-5 w-5" /> {n.status === "IN_PROGRESS" ? "Resume match" : "Play match"}</LinkButton>
        )}
      </div>
    </div>
  );
}

export function SeasonDashboard({ id }: { id: string }) {
  const { me: meData, pending: mePending } = useMeReady();
  const qc = useQueryClient();
  const router = useRouter();
  const key = ["league", "season", id];
  const q = useQuery({ queryKey: key, queryFn: () => leagueApi.season(id), enabled: !!meData, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 });
  const [tab, setTab] = useState<Tab | null>(null);
  const statsQ = useQuery({ queryKey: ["league", "stats", id], queryFn: () => leagueApi.stats(id), enabled: !!q.data && (tab === "stats" || tab === "squad") });
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const advance = useMutation({
    mutationFn: () => leagueApi.advance(id),
    onSuccess: (d) => { qc.setQueryData(key, d); void qc.invalidateQueries({ queryKey: ["league", "stats", id] }); void qc.invalidateQueries({ queryKey: ["league", "seasons"] }); },
  });
  const abandon = useMutation({
    mutationFn: () => leagueApi.abandon(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["league"] }); router.push("/league"); },
  });

  if (mePending || (meData && q.isLoading)) return <SeasonSkeleton />;
  if (!meData) return <EmptyState mascot="wave" title="Sign in to see this season" description="Seasons are private to the account that created them." action={<LinkButton href={`/login?next=/league/season/${id}`}><LogIn className="h-4 w-4" /> Log in</LinkButton>} />;
  if (q.error || !q.data) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 400);
    return <EmptyState mascot={notFound ? "lost" : "oops"} title={notFound ? "Season not found" : "We can't load this season right now"} description={notFound ? "It may have been removed, or it belongs to another account." : "Please try again in a moment."} action={<LinkButton href="/league">Back to the league</LinkButton>} />;
  }

  const d = q.data;
  const s = d.season;
  const user = s.teamId;
  const completed = s.status === "COMPLETED";
  const playoffsReached = d.fixtures.some((f) => f.stage !== "LEAGUE") || d.playoffs.leagueComplete;
  const tabs: { id: Tab; label: string; icon?: React.ReactNode }[] = [
    ...(completed && s.championTeamId ? [{ id: "champion" as Tab, label: "Champion", icon: <Trophy className="h-4 w-4 text-warning" aria-hidden /> }] : []),
    { id: "overview", label: "Overview" }, { id: "fixtures", label: "Fixtures & results" }, { id: "table", label: "Points table" },
    ...(playoffsReached ? [{ id: "playoffs" as Tab, label: "Playoffs" }] : []),
    { id: "stats", label: "Stats" }, { id: "squad", label: "Squad" },
  ];
  const active: Tab = tab && tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const recent = d.fixtures.filter((f) => f.status === "COMPLETED").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.matchday - a.matchday).slice(0, 5);
  const userRow = d.table.find((r) => r.teamId === user);
  const mini = d.table.filter((r) => r.position <= 5 || r.teamId === user);

  // Every name / colour on this page comes from the dataset version the season was created with.
  return (
    <LeagueDataProvider datasetId={s.datasetId} fallback={<SeasonSkeleton />}>
    <div className="space-y-6 pb-12">
      <div className="space-y-3">
        <BackLink href="/league">League hub</BackLink>
        <SeasonHero user={user} status={s.status} action={s.status === "ACTIVE" ? <Button variant="ghost" size="sm" onClick={() => setConfirmAbandon(true)}><Flag className="h-4 w-4" /> Abandon season</Button> : null}
          subtitle={<>{s.overs}-over {s.length === "QUICK" ? "Quick" : "Full"} season · {DIFFICULTY_LABEL[s.difficulty]}{completed && s.championTeamId ? <> · Champions: <TeamNameText id={s.championTeamId} className="font-semibold text-warning" /></> : null}</>}>
          <ProgressLine done={d.progress.completed} total={d.progress.total} />
          {userRow && <StatStrip items={heroStats(userRow, d.table.length)} />}
        </SeasonHero>
      </div>

      {advance.error && <Alert>{advance.error instanceof ApiError ? advance.error.message : "Couldn't simulate – try again."}</Alert>}
      {advance.data && advance.data.simulated.length > 0 && !advance.isPending && (
        <Alert tone="info">Simulated {advance.data.simulated.length} AI fixture{advance.data.simulated.length === 1 ? "" : "s"}. Results are under Fixtures & results.</Alert>
      )}

      <LeagueTabs label="Season sections" tabs={tabs} active={active} onChange={setTab} />

      <div role="tabpanel">
        {active === "champion" && s.championTeamId && <ChampionScreen champion={s.championTeamId} userTeam={user} awards={s.awards} />}
        {active === "overview" && (
          <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
            <div className="space-y-5">
              {completed && s.championTeamId ? (
                <ChampionBanner teamId={s.championTeamId} onOpen={() => setTab("champion")} />
              ) : <NextMatchCard d={d} onAdvance={() => advance.mutate()} advancing={advance.isPending} />}
              <section aria-labelledby="recent-h">
                <SectionTitle id="recent-h" action={recent.length ? <button onClick={() => setTab("fixtures")} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-soft hover:underline">All fixtures <ArrowRight className="h-4 w-4" /></button> : null}>Recent results</SectionTitle>
                {recent.length ? <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">{recent.map((f) => <FixtureRow key={f.id} f={f} userTeam={user} showMatchday />)}</div>
                  : <EmptyState mascot="sleep" tone="cyan" title="No results yet" description="Results appear here as fixtures are played or simulated." />}
              </section>
            </div>
            <section aria-labelledby="table-h">
              <SectionTitle id="table-h" action={<button onClick={() => setTab("table")} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-soft hover:underline">Full table <ArrowRight className="h-4 w-4" /></button>}>Points table</SectionTitle>
              <PointsTable rows={mini} userTeam={user} compact />
            </section>
          </div>
        )}
        {active === "fixtures" && <FixturesByMatchday fixtures={d.fixtures} userTeam={user} />}
        {active === "table" && <PointsTable rows={d.table} userTeam={user} pointsNote={pointsNote(d)} />}
        {active === "playoffs" && <PlayoffBracket playoffs={d.playoffs} userTeam={user} />}
        {(active === "stats" || active === "squad") && (
          statsQ.isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-44 rounded-2xl" />)}</div>
            : statsQ.error || !statsQ.data ? <EmptyState mascot="oops" title="We can't load stats right now" description="Please try again in a moment." />
            : active === "stats" ? (
              statsQ.data.players.length === 0 ? <EmptyState mascot="sleep" title="No stats yet" description="Player stats build up as matches are played or simulated." /> : (
                <div className="space-y-6">
                  {statsQ.data.provisional && <p className="inline-flex items-center gap-2 rounded-full border border-cyan/25 bg-cyan/[0.07] px-3 py-1 text-xs text-cyan"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-cyan" />Season in progress – figures update after every completed match.</p>}
                  <Leaders players={statsQ.data.players} overs={s.overs} />
                  <section aria-labelledby="all-h"><SectionTitle id="all-h">All players</SectionTitle><StatsTable players={statsQ.data.players} userTeam={user} /></section>
                </div>
              )
            ) : <SquadView teamId={user} players={statsQ.data.players} />
        )}
      </div>

      {confirmAbandon && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="abandon-title">
          <div className="w-full max-w-md rounded-2xl border border-line bg-bg-2 p-5 shadow-2xl">
            <h2 id="abandon-title" className="font-display text-lg font-bold">Abandon this season?</h2>
            <p className="mt-1 text-sm text-muted">It stops counting towards your 3 active seasons and can&apos;t be resumed. Abandoned seasons don&apos;t appear in your history.</p>
            {abandon.error && <div className="mt-3"><Alert>{abandon.error instanceof ApiError ? abandon.error.message : "Couldn't abandon – try again."}</Alert></div>}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmAbandon(false)} autoFocus>Keep playing</Button>
              <Button variant="danger" onClick={() => abandon.mutate()} loading={abandon.isPending}>Abandon season</Button>
            </div>
          </div>
        </div>
      )}
    </div>
    </LeagueDataProvider>
  );
}

/** Hero stat tiles from the user's real table row. */
export function heroStats(r: { position: number; points: number; won: number; lost: number; tied?: number; played: number; nrr: number }, teams: number): StatItem[] {
  return [
    { label: "Position", short: "Pos", value: <>{ordinal(r.position)}<span className="ml-1 hidden text-xs font-semibold text-muted sm:inline">/ {teams}</span></>, tone: "accent" },
    { label: "Points", short: "Pts", value: r.points },
    { label: "Played", short: "P", value: r.played },
    { label: "W–L", hint: "Won – lost (ties after the slash)", value: `${r.won}–${r.lost}${r.tied ? `/${r.tied}` : ""}` },
    { label: "NRR", hint: "Net run rate", value: `${r.nrr > 0 ? "+" : r.nrr < 0 ? "−" : ""}${Math.abs(r.nrr).toFixed(3)}`, tone: r.nrr > 0 ? "success" : r.nrr < 0 ? "danger" : "default" },
  ];
}

export function SeasonHero({ user, action, children, eyebrow, status, subtitle }: { user: string; action?: React.ReactNode; children: React.ReactNode; eyebrow?: string; status?: "ACTIVE" | "COMPLETED" | "ABANDONED"; subtitle?: React.ReactNode }) {
  const L = useLeague();
  const ink = teamInk(L.team(user));
  return (
    <CompetitionHero teamId={user} ink={ink} eyebrow={eyebrow ?? L.league.name} title={L.teamName(user)} titleColor={ink} subtitle={subtitle} status={status} actions={action}>
      {children}
    </CompetitionHero>
  );
}

/** Overview banner for a finished competition: champion crest + name, opens the Champion tab. */
export function ChampionBanner({ teamId, onOpen }: { teamId: string; onOpen: () => void }) {
  const L = useLeague();
  return (
    <button onClick={onOpen} className="group relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-warning/35 p-4 text-left transition-colors hover:border-warning/60 sm:p-5" style={{ background: "radial-gradient(120% 140% at 0% 50%, rgb(255 181 71 / 0.18), transparent 60%), #171D2E" }}>
      <Crest teamId={teamId} size={60} className="drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-warning"><Trophy className="h-3.5 w-3.5" aria-hidden /> Champions</span>
        <span className="block break-words font-display text-xl font-bold">{L.teamName(teamId)}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-warning transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}

function TeamNameText({ id, className }: { id: string; className?: string }) {
  return <span className={className}>{useLeague().teamName(id)}</span>;
}
