"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Flag, LogIn, Trash2, Trophy } from "lucide-react";
import { competitionMatchCount } from "@/league/engine";
import { ApiError } from "@/lib/api";
import { DIFFICULTY_LABEL, FORMAT_LABEL, leagueApi, type TournamentDetail } from "@/lib/league-api";
import { cn } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/primitives";
import { ChampionScreen } from "../champion";
import { FixtureRow, FixturesByMatchday, PlayoffBracket } from "../fixtures";
import { PointsTable } from "../points-table";
import { ChampionBanner, heroStats, NextMatchCard } from "../season-dashboard";
import { Leaders, SquadView, StatsTable } from "../stats";
import { ordinal, teamInk } from "../team";
import { LeagueDataProvider, useLeague } from "../league-data";
import { SeasonSkeleton } from "../skeletons";
import { useMeReady } from "../use-me-ready";
import { GroupsBracketPreview, KnockoutBracket } from "./bracket";
import { BackLink, CompetitionHero, LeagueTabs, ProgressLine, SectionTitle, StatStrip } from "../ui/primitives";

type Tab = "champion" | "overview" | "fixtures" | "standings" | "bracket" | "stats" | "squad";

/** One line describing the format: "Knockout · 5 teams · seeded by strength". */
export function formatLine(t: { format: TournamentDetail["tournament"]["format"]; structure: TournamentDetail["tournament"]["structure"] }) {
  const st = t.structure;
  const parts = [FORMAT_LABEL[t.format], `${st.seeds.length} teams`];
  if (t.format !== "KNOCKOUT") parts.push(st.rounds === 2 ? "double round robin" : "single round robin");
  if (t.format === "ROUND_ROBIN") parts.push(st.finish === "FINAL" ? "then a final" : st.finish === "PLAYOFFS" ? "then playoffs" : "table winner is champion");
  if (t.format !== "ROUND_ROBIN") parts.push(st.seeding === "STRENGTH" ? "seeded by squad strength" : "random draw");
  return parts.join(" · ");
}

function pointsNote(d: TournamentDetail): string {
  const r = d.tournament.pointsRule ?? { win: 2, tie: 1, loss: 0, noResult: 1 };
  return d.tournament.tieRule === "SHARED"
    ? `Points: win ${r.win} · tie ${r.tie} · loss ${r.loss} – level ${d.tournament.format === "GROUPS" ? "group" : "league"} matches share points; knockout ties always go to a Super Over.`
    : `Points: win ${r.win} · loss ${r.loss} – level matches are decided by a Super Over (counted under T).`;
}

/** Plain-language finish for the champion screen ("Runner-up", "2nd in Group A · Semi-final"). */
function finishText(d: TournamentDetail) {
  const f = d.tournament.awards?.userFinish;
  if (!f) return "Tournament complete.";
  const pos = f.position ? `${ordinal(f.position)} in ${f.group ? `Group ${f.group}` : "the league"}` : null;
  const reached = f.reached === "Runner-up" ? "runner-up" : /stage$/.test(f.reached) ? `out in the ${f.reached.toLowerCase()}` : f.reached === "Champions" ? "champions" : `out in the ${f.reached}`;
  return `Your tournament: ${[pos, reached].filter(Boolean).join(" · ")}.`;
}

function ConfirmDialog({ title, body, confirm, onConfirm, onCancel, pending, error, danger }: {
  title: string; body: string; confirm: string; onConfirm: () => void; onCancel: () => void; pending: boolean; error: unknown; danger?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="w-full max-w-md rounded-2xl border border-line bg-bg-2 p-5 shadow-2xl">
        <h2 id="confirm-title" className="font-display text-lg font-bold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{body}</p>
        {!!error && <div className="mt-3"><Alert>{error instanceof ApiError ? error.message : "Something went wrong – try again."}</Alert></div>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} autoFocus>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={pending}>{confirm}</Button>
        </div>
      </div>
    </div>
  );
}

export function TournamentDashboard({ id }: { id: string }) {
  const { me: meData, pending: mePending } = useMeReady();
  const qc = useQueryClient();
  const router = useRouter();
  const key = ["league", "tournament", id];
  const q = useQuery({ queryKey: key, queryFn: () => leagueApi.tournament(id), enabled: !!meData, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 });
  const [tab, setTab] = useState<Tab | null>(null);
  const statsQ = useQuery({ queryKey: ["league", "tournament-stats", id], queryFn: () => leagueApi.tournamentStats(id), enabled: !!q.data && (tab === "stats" || tab === "squad") });
  const [confirm, setConfirm] = useState<"abandon" | "delete" | null>(null);
  const advance = useMutation({
    mutationFn: () => leagueApi.advanceTournament(id),
    onSuccess: (d) => { qc.setQueryData(key, d); void qc.invalidateQueries({ queryKey: ["league", "tournament-stats", id] }); void qc.invalidateQueries({ queryKey: ["league", "tournaments"] }); },
  });
  const abandon = useMutation({
    mutationFn: () => leagueApi.abandonTournament(id),
    onSuccess: () => { setConfirm(null); void qc.invalidateQueries({ queryKey: ["league", "tournaments"] }); void q.refetch(); },
  });
  const remove = useMutation({
    mutationFn: () => leagueApi.deleteTournament(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["league", "tournaments"] }); qc.removeQueries({ queryKey: key }); router.push("/league#tournaments"); },
  });

  if (mePending || (meData && q.isLoading)) return <SeasonSkeleton />;
  if (!meData) return <EmptyState mascot="wave" title="Sign in to see this tournament" description="Tournaments are private to the account that created them." action={<LinkButton href={`/login?next=/league/tournament/${id}`}><LogIn className="h-4 w-4" /> Log in</LinkButton>} />;
  if (q.error || !q.data) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 400);
    return <EmptyState mascot={notFound ? "lost" : "oops"} title={notFound ? "Tournament not found" : "We can't load this tournament right now"} description={notFound ? "It may have been deleted, or it belongs to another account." : "Please try again in a moment."} action={<LinkButton href="/league">Back to the league</LinkButton>} />;
  }

  const d = q.data;
  const t = d.tournament;
  const st = t.structure;
  const user = t.teamId;
  const completed = t.status === "COMPLETED";
  const hasBracket = t.format !== "ROUND_ROBIN" || t.structure.finish !== "NONE";
  const tabs: { id: Tab; label: string; icon?: React.ReactNode }[] = [
    ...(completed && t.championTeamId ? [{ id: "champion" as Tab, label: "Champion", icon: <Trophy className="h-4 w-4 text-warning" aria-hidden /> }] : []),
    { id: "overview", label: "Overview" }, { id: "fixtures", label: "Fixtures & results" },
    ...(t.format !== "KNOCKOUT" ? [{ id: "standings" as Tab, label: t.format === "GROUPS" ? "Groups" : "Table" }] : []),
    ...(hasBracket ? [{ id: "bracket" as Tab, label: t.format === "ROUND_ROBIN" ? (st.finish === "FINAL" ? "Final" : "Playoffs") : "Bracket" }] : []),
    { id: "stats", label: "Stats" }, { id: "squad", label: "Squad" },
  ];
  const active: Tab = tab && tabs.some((x) => x.id === tab) ? tab : tabs[0].id;
  const recent = d.fixtures.filter((f) => f.status === "COMPLETED").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.matchday - a.matchday).slice(0, 5);
  const total = competitionMatchCount(t.format, st.seeds.length, st.rounds, st.finish).total;
  const userTable = t.format === "GROUPS" ? d.groups.find((g) => g.table.some((r) => r.teamId === user))?.table : d.table;
  const userRowRaw = userTable?.find((r) => r.teamId === user);
  const userRow = userRowRaw && userTable ? { row: userRowRaw, of: userTable.length } : null;

  const standings = (compact: boolean) => {
    if (t.format === "ROUND_ROBIN" && d.table) {
      const rows = compact ? d.table.filter((r) => r.position <= 5 || r.teamId === user) : d.table;
      const line = st.finish === "PLAYOFFS" ? 4 : st.finish === "FINAL" ? 2 : 1;
      const text = st.finish === "PLAYOFFS" ? "Top 4 go to the playoffs." : st.finish === "FINAL" ? "Top 2 meet in the final." : "The team on top after every match is champion.";
      return <PointsTable rows={rows} userTeam={user} compact={compact} qualifyLine={line} qualifyText={text} caption="Tournament table" pointsNote={compact ? undefined : pointsNote(d)} />;
    }
    if (t.format === "GROUPS") {
      return (
        <div className={cn("grid gap-4", !compact && "xl:grid-cols-2")}>
          {d.groups.map((g) => (
            <section key={g.id} aria-labelledby={`group-${g.id}`}>
              <h3 id={`group-${g.id}`} className="mb-2 flex items-center gap-2 font-display text-base font-bold"><span className="grid h-6 w-6 place-items-center rounded-md bg-violet/20 font-gaming text-sm text-violet-soft">{g.id}</span>Group {g.id}</h3>
              <PointsTable rows={g.table} userTeam={user} compact={compact} qualifyLine={2} qualifyText="Top 2 go to the semi-finals." caption={`Group ${g.id} table`} pointsNote={compact ? undefined : pointsNote(d)} />
            </section>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <LeagueDataProvider datasetId={t.datasetId} fallback={<SeasonSkeleton />}>
      <div className="space-y-6 pb-12">
        <div className="space-y-3">
          <BackLink href="/league#tournaments">League hub</BackLink>
          <TournamentHero d={d} action={
            <>
              {t.status === "ACTIVE" && <Button variant="ghost" size="sm" onClick={() => setConfirm("abandon")}><Flag className="h-4 w-4" /> Abandon</Button>}
              <Button variant="ghost" size="sm" onClick={() => setConfirm("delete")}><Trash2 className="h-4 w-4" /> Delete</Button>
            </>
          }>
            <ProgressLine done={d.progress.completed} total={total} />
            {userRow && <StatStrip items={heroStats(userRow.row, userRow.of)} />}
          </TournamentHero>
        </div>

        {t.status === "ABANDONED" && <Alert tone="info">You abandoned this tournament. Its results stay viewable until you delete it.</Alert>}
        {advance.error && <Alert>{advance.error instanceof ApiError ? advance.error.message : "Couldn't simulate – try again."}</Alert>}
        {advance.data && advance.data.simulated.length > 0 && !advance.isPending && (
          <Alert tone="info">Simulated {advance.data.simulated.length} AI fixture{advance.data.simulated.length === 1 ? "" : "s"}. Results are under Fixtures & results.</Alert>
        )}

        <LeagueTabs label="Tournament sections" tabs={tabs} active={active} onChange={setTab} />

        <div role="tabpanel">
          {active === "champion" && t.championTeamId && (
            <ChampionScreen champion={t.championTeamId} userTeam={user} awards={t.awards} heading={`${t.name} champions`} trophy={t.name} finishText={finishText(d)} recordsTitle="Tournament records" />
          )}
          {active === "overview" && (
            <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
              <div className="space-y-5">
                {completed && t.championTeamId ? (
                  <ChampionBanner teamId={t.championTeamId} onOpen={() => setTab("champion")} />
                ) : <NextMatchCard d={{ season: t, nextMatch: d.nextMatch, nextAction: d.nextAction }} onAdvance={() => advance.mutate()} advancing={advance.isPending} what="tournament" />}
                <section aria-labelledby="recent-h">
                  <SectionTitle id="recent-h" action={recent.length ? <button onClick={() => setTab("fixtures")} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-soft hover:underline">All fixtures <ArrowRight className="h-4 w-4" /></button> : null}>Recent results</SectionTitle>
                  {recent.length ? <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">{recent.map((f) => <FixtureRow key={f.id} f={f} userTeam={user} showMatchday={t.format !== "KNOCKOUT"} />)}</div>
                    : <EmptyState mascot="sleep" tone="cyan" title="No results yet" description="Results appear here as fixtures are played or simulated." />}
                </section>
              </div>
              <section>
                {t.format === "KNOCKOUT" ? (
                  <>
                    <SectionTitle action={<button onClick={() => setTab("bracket")} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-soft hover:underline">Full bracket <ArrowRight className="h-4 w-4" /></button>}>Your path</SectionTitle>
                    <BracketSummary d={d} />
                  </>
                ) : (
                  <>
                    <SectionTitle action={<button onClick={() => setTab("standings")} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-soft hover:underline">{t.format === "GROUPS" ? "Full tables" : "Full table"} <ArrowRight className="h-4 w-4" /></button>}>{t.format === "GROUPS" ? "Groups" : "Table"}</SectionTitle>
                    {standings(true)}
                  </>
                )}
              </section>
            </div>
          )}
          {active === "fixtures" && <FixturesByMatchday fixtures={d.fixtures} userTeam={user} />}
          {active === "standings" && standings(false)}
          {active === "bracket" && (
            t.format === "ROUND_ROBIN" ? (
              d.playoffs && st.finish === "PLAYOFFS" ? <PlayoffBracket playoffs={d.playoffs} userTeam={user} /> : d.playoffs ? <FinalOnly d={d} /> : null
            ) : d.bracket ? <KnockoutBracket rounds={d.bracket} fixtures={d.fixtures} userTeam={user} /> : <GroupsBracketPreview />
          )}
          {(active === "stats" || active === "squad") && (
            statsQ.isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-44 rounded-2xl" />)}</div>
              : statsQ.error || !statsQ.data ? <EmptyState mascot="oops" title="We can't load stats right now" description="Please try again in a moment." />
              : active === "stats" ? (
                statsQ.data.players.length === 0 ? <EmptyState mascot="sleep" title="No stats yet" description="Player stats build up as matches are played or simulated." /> : (
                  <div className="space-y-6">
                    {statsQ.data.provisional && <p className="inline-flex items-center gap-2 rounded-full border border-cyan/25 bg-cyan/[0.07] px-3 py-1 text-xs text-cyan"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-cyan" />Tournament in progress – figures update after every completed match.</p>}
                    <Leaders players={statsQ.data.players} overs={t.overs} />
                    <section aria-labelledby="all-h"><SectionTitle id="all-h">All players</SectionTitle><StatsTable players={statsQ.data.players} userTeam={user} /></section>
                  </div>
                )
              ) : <SquadView teamId={user} players={statsQ.data.players} />
          )}
        </div>

        {confirm === "abandon" && (
          <ConfirmDialog title="Abandon this tournament?" body="It stops counting towards your 5 tournaments in progress and can't be resumed. You can still view or delete it afterwards."
            confirm="Abandon tournament" danger onConfirm={() => abandon.mutate()} onCancel={() => setConfirm(null)} pending={abandon.isPending} error={abandon.error} />
        )}
        {confirm === "delete" && (
          <ConfirmDialog title="Delete this tournament?" body="The tournament, its fixtures, scorecards and stats are removed for good. XP you already earned stays."
            confirm="Delete for good" danger onConfirm={() => remove.mutate()} onCancel={() => setConfirm(null)} pending={remove.isPending} error={remove.error} />
        )}
      </div>
    </LeagueDataProvider>
  );
}

function TournamentHero({ d, action, children }: { d: TournamentDetail; action?: React.ReactNode; children: React.ReactNode }) {
  const L = useLeague();
  const t = d.tournament;
  const ink = teamInk(L.team(t.teamId));
  return (
    <CompetitionHero teamId={t.teamId} ink={ink} eyebrow="Custom tournament" title={t.name} status={t.status} actions={action}
      subtitle={<><p>You are <b style={{ color: ink }}>{L.teamName(t.teamId)}</b> · {t.overs} overs · {DIFFICULTY_LABEL[t.difficulty]}</p><p className="mt-0.5 text-xs">{formatLine(t)}</p></>}>
      {children}
    </CompetitionHero>
  );
}

/** Overview card for a knockout: the user's path (their matches so far) or the current round. */
function BracketSummary({ d }: { d: TournamentDetail }) {
  const user = d.tournament.teamId;
  const mine = d.fixtures.filter((f) => f.home === user || f.away === user);
  const bye = d.bracket?.[0]?.matches.some((m) => m.bye && m.winner === user);
  return (
    <div className="space-y-2">
      {bye && <p className="rounded-xl border border-dashed border-line px-3 py-2 text-sm text-muted">Your team has a first-round bye (a top seed).</p>}
      {mine.length ? mine.map((f) => <FixtureRow key={f.id} f={f} userTeam={user} />) : <p className="text-sm text-muted">Your first match is drawn once the earlier round is played.</p>}
    </div>
  );
}

function FinalOnly({ d }: { d: TournamentDetail }) {
  const p = d.playoffs!;
  return (
    <div className="max-w-xl space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-warning">Final · 1st v 2nd</h3>
      {p.final ? <FixtureRow f={p.final} userTeam={d.tournament.teamId} /> : <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">The final is drawn once every league match is complete: the top two on the table meet.</p>}
    </div>
  );
}
