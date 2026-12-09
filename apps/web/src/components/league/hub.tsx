"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, History, LogIn, Play, Plus } from "lucide-react";
import { leagueGamesPerTeam } from "@/league/engine";
import { DIFFICULTY_LABEL, leagueApi, type SeasonListItem } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { ProgressLine } from "./ui/primitives";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";
import { CapIcon } from "./cap";
import { StrengthBars } from "./team-picker";
import { useMeReady } from "./use-me-ready";

export const MAX_ACTIVE = 3;

export function useSeasons(enabled: boolean) {
  return useQuery({ queryKey: ["league", "seasons"], queryFn: leagueApi.seasons, enabled, staleTime: 10_000 });
}

/** Hero art: the published dataset's crests fanned out (decorative). */
export function CrestFan({ className }: { className?: string }) {
  return (
    <LeagueDataProvider fallback={<div className={cn("relative mx-auto aspect-[4/3] w-full max-w-md", className)} aria-hidden />}>
      <CrestFanInner className={className} />
    </LeagueDataProvider>
  );
}

function CrestFanInner({ className }: { className?: string }) {
  const { teams } = useLeague();
  const step = Math.min(17, 156 / Math.max(1, teams.length - 1));
  return (
    <div className={cn("relative mx-auto aspect-[4/3] w-full max-w-md", className)} aria-hidden>
      {teams.map((t, i) => {
        const a = (i - (teams.length - 1) / 2) * step;
        return (
          <div key={t.id} className="absolute left-1/2 top-[96%] h-0 w-0" style={{ transform: `rotate(${a}deg)` }}>
            <div className="absolute -translate-x-1/2" style={{ bottom: 150 }}>
              <Crest teamId={t.id} size={64} className="drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)]" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SeasonCard({ s }: { s: SeasonListItem }) {
  return (
    <LeagueDataProvider datasetId={s.datasetId} fallback={<div className="skeleton h-36 rounded-2xl" />}>
      <SeasonCardInner s={s} />
    </LeagueDataProvider>
  );
}

function SeasonCardInner({ s }: { s: SeasonListItem }) {
  const L = useLeague();
  return (
    <Link href={`/league/season/${s.id}`} className="group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-line p-4 transition-colors hover:border-violet/50" style={{ background: `radial-gradient(120% 120% at 0% 0%, ${teamInk(L.team(s.teamId))}22, transparent 60%), #171D2E` }}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5" style={{ background: `linear-gradient(90deg, ${teamInk(L.team(s.teamId))}, transparent)` }} />
      <div className="flex items-center gap-3">
        <Crest teamId={s.teamId} size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display font-bold" style={{ color: teamInk(L.team(s.teamId)) }}>{L.teamName(s.teamId)}</div>
          <div className="text-xs text-muted">{s.overs} overs · {s.length === "QUICK" ? "Quick" : "Full"} season · {DIFFICULTY_LABEL[s.difficulty]}</div>
        </div>
        <ChevronRight className="h-5 w-5 text-muted transition-transform group-hover:translate-x-0.5" />
      </div>
      <ProgressLine done={s.matchesCompleted} total={s.matchesTotal} label="fixtures" />
    </Link>
  );
}

export function MySeasons() {
  const { me: meData, pending: mePending } = useMeReady();
  const seasons = useSeasons(!!meData);
  if (mePending || (meData && seasons.isLoading)) {
    return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}</div>;
  }
  if (!meData) {
    return (
      <EmptyState
        mascot="wave"
        title="Sign in to run a season"
        description="Seasons, fixtures and stats are saved to your account. You can still play a quick exhibition match without one."
        action={<div className="flex flex-wrap justify-center gap-2"><LinkButton href="/login?next=/league"><LogIn className="h-4 w-4" /> Log in</LinkButton><LinkButton href="/league/exhibition" variant="secondary">Play an exhibition</LinkButton></div>}
      />
    );
  }
  if (seasons.isError) return <EmptyState mascot="oops" title="We can't load your seasons right now" description="Please try again in a moment." />;
  const active = (seasons.data ?? []).filter((s) => s.status === "ACTIVE");
  const completed = (seasons.data ?? []).filter((s) => s.status === "COMPLETED").length;
  return (
    <div className="space-y-3">
      {active.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{active.map((s) => <SeasonCard key={s.id} s={s} />)}</div>
      ) : (
        <EmptyState mascot="play" tone="cyan" title="No season in progress" description="Pick a franchise, choose your format and play your way to the final." action={<LinkButton href="/league/new"><Plus className="h-4 w-4" /> Start a new season</LinkButton>} />
      )}
      <p className="text-xs text-muted">
        {active.length}/{MAX_ACTIVE} active seasons.{" "}
        {completed > 0 && <Link href="/league/history" className="font-semibold text-violet-soft hover:underline">{completed} completed season{completed === 1 ? "" : "s"} in your history</Link>}
      </p>
    </div>
  );
}

export function HubActions() {
  const { me: meData, pending: mePending } = useMeReady();
  const seasons = useSeasons(!!meData);
  const full = (seasons.data ?? []).filter((s) => s.status === "ACTIVE").length >= MAX_ACTIVE;
  if (mePending) return <div className="mt-6 flex gap-3" aria-hidden><div className="skeleton h-12 w-48 rounded-lg" /><div className="skeleton h-12 w-56 rounded-lg" /></div>;
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      {meData ? (
        full ? <span className="inline-flex h-12 items-center rounded-lg border border-line px-4 text-sm text-muted">3 seasons active – finish or abandon one to start another</span>
          : <LinkButton href="/league/new" size="lg"><Plus className="h-5 w-5" /> Start new season</LinkButton>
      ) : (
        <LinkButton href="/login?next=/league/new" size="lg"><LogIn className="h-5 w-5" /> Sign in to start a season</LinkButton>
      )}
      <LinkButton href="/league/exhibition" size="lg" variant="secondary"><Play className="h-5 w-5" /> Quick exhibition match</LinkButton>
      {meData && <LinkButton href="/league/history" size="lg" variant="ghost"><History className="h-5 w-5" /> Season history</LinkButton>}
    </div>
  );
}

export function FranchiseGallery() {
  return (
    <LeagueDataProvider fallback={<div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton h-56 rounded-2xl" />)}</div>}>
      <FranchiseGalleryInner />
    </LeagueDataProvider>
  );
}

function FranchiseGalleryInner() {
  const { teams } = useLeague();
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
      {teams.map((t) => (
        <Link key={t.id} href={`/league/new?team=${t.id}`} className="group flex flex-col rounded-2xl border border-line p-4 transition-colors hover:border-white/25" style={{ background: `linear-gradient(160deg, ${t.colors.primary}40, transparent 55%), #171D2E` }}>
          <Crest teamId={t.id} size={56} />
          <h3 className="mt-3 font-display font-bold leading-tight">{t.name}</h3>
          <p className="text-[11px] italic text-muted">“{t.motto}”</p>
          <p className="mt-2 flex-1 text-xs text-fg/80">{t.style}</p>
          <p className="mt-1 text-[11px] text-muted">{t.ground}</p>
          <div className="mt-3 hidden sm:block"><StrengthBars teamId={t.id} /></div>
          <span className="mt-3 text-xs font-semibold text-violet-soft opacity-80 group-hover:opacity-100">Manage this franchise →</span>
        </Link>
      ))}
    </div>
  );
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const countWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** Hub hero text: league name, tagline and team count from the published dataset. */
export function HubHeading() {
  return (
    <LeagueDataProvider fallback={<div className="space-y-3" aria-busy="true"><div className="skeleton h-12 w-3/4 rounded-lg" /><div className="skeleton h-16 w-full max-w-xl rounded-lg" /></div>}>
      <HubHeadingInner />
    </LeagueDataProvider>
  );
}

function HubHeadingInner() {
  const L = useLeague();
  const words = L.league.name.trim().split(/\s+/);
  const tail = words.length > 1 ? words.slice(-2).join(" ") : words[0];
  const head = words.length > 1 ? words.slice(0, -2).join(" ") : "";
  return (
    <>
      <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">{head && `${head} `}<span className="text-gradient">{tail}</span></h1>
      {L.league.tagline && <p className="mt-2 font-semibold text-fg/90">{L.league.tagline}</p>}
      <p className="mt-3 max-w-xl text-muted">
        Take charge of one of {countWord(L.teams.length)} T20 franchises. Pick your XI, call the toss, choose your bowlers and play every ball yourself – or simulate when you&apos;re short on time.
        Every stat comes from matches played in your own league; nothing here is real-world data.
      </p>
    </>
  );
}

/** "How a season works" bullets, with game counts and award names from the published dataset. */
export function HowItWorks() {
  return (
    <LeagueDataProvider fallback={<div className="skeleton h-28 rounded-xl" />}>
      <HowItWorksInner />
    </LeagueDataProvider>
  );
}

function HowItWorksInner() {
  const L = useLeague();
  const n = L.teams.length;
  const { runLeader, wicketLeader, mvp, emerging } = L.awards;
  return (
    <ul className="list-disc space-y-1 pl-5">
      <li>Quick season: every team plays each other once ({leagueGamesPerTeam(n, "QUICK")} league games). Full season: home and away ({leagueGamesPerTeam(n, "FULL")}).{n % 2 === 1 && " With an odd number of teams, one team has a bye each matchday."}</li>
      <li>Two points for a win. Ties go to a Super Over. Level on points? Net run rate decides.</li>
      <li>Top four reach the playoffs: Qualifier 1 (1st v 2nd), Eliminator (3rd v 4th), Qualifier 2, then the Final.</li>
      <li>
        Awards: <span className="inline-flex items-center gap-1 align-middle"><CapIcon colour={runLeader.colour} size={18} />{runLeader.name}</span> (most runs),{" "}
        <span className="inline-flex items-center gap-1 align-middle"><CapIcon colour={wicketLeader.colour} size={18} />{wicketLeader.name}</span> (most wickets), {mvp.name} (points formula) and {emerging.name} (23 or under).
      </li>
    </ul>
  );
}
