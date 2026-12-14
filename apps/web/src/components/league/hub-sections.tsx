"use client";
/**
 * League hub, laid out like a franchise league's own site: masthead with the league's real format,
 * the signed-in user's next fixture, the franchises as team cards in their own colours, and the
 * route from the league stage to the final. Every name and number comes from the published dataset
 * or the user's own seasons; nothing here is hard-coded per league.
 */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Award, ChevronRight, MapPin, Star } from "lucide-react";
import { leagueGamesPerTeam } from "@/league/engine";
import { leagueApi, STAGE_LABEL, type SeasonDetail, type SeasonListItem } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { Crest, ordinal, teamInk, teamMark } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";
import { CapIcon } from "./cap";
import { allStrengths, rank } from "./team-picker";
import { HubActions, useSeasons } from "./hub";
import { useMeReady } from "./use-me-ready";

/* ------------------------------------------------------------------ masthead */

export function LeagueMasthead() {
  return (
    <LeagueDataProvider fallback={<MastheadSkeleton />}>
      <MastheadInner />
    </LeagueDataProvider>
  );
}

function MastheadSkeleton() {
  return (
    <section className="grid gap-8 border-b border-line py-8 sm:py-12 lg:grid-cols-[1.4fr_1fr]" aria-busy="true">
      <div className="space-y-4"><div className="skeleton h-5 w-40 rounded" /><div className="skeleton h-16 w-3/4 rounded" /><div className="skeleton h-12 w-full max-w-lg rounded" /></div>
      <div className="skeleton h-56 rounded-md" />
    </section>
  );
}

function MastheadInner() {
  const L = useLeague();
  const n = L.teams.length;
  const facts: [string, string][] = [
    [String(n), "franchises"],
    [String(leagueGamesPerTeam(n, "FULL")), "league games each, home and away"],
    ["4", "teams reach the playoffs"],
    ["2–20", "overs a side, your choice"],
  ];
  return (
    <section className="border-b border-line py-8 sm:py-12">
      <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-stretch">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-accent">
            <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden />
            {L.league.shortName && L.league.shortName !== L.league.name ? `${L.league.shortName} · T20 franchise league` : "T20 franchise league"}
          </p>
          <h1 className="mt-2 font-display text-[2.75rem] font-bold uppercase leading-[0.95] sm:text-6xl lg:text-7xl">{L.league.name}</h1>
          <p className="mt-4 max-w-xl text-fg/85">
            Take charge of a franchise for a full season. Pick your XI, call the toss, set the field and play every ball,
            or simulate the games you don&apos;t want to play. The table, the caps and the awards come from your own results.
          </p>
          <HubActions />
          <dl className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
            {facts.map(([v, k]) => (
              <div key={k} className="bg-bg-2 px-4 py-3">
                <dt className="sr-only">{k}</dt>
                <dd className="font-display text-3xl font-bold leading-none">{v}</dd>
                <dd className="mt-1 text-xs leading-snug text-muted">{k}</dd>
              </div>
            ))}
          </dl>
        </div>
        <NextUp />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ next up */

/** The user's next fixture in their most recent active season; otherwise the franchise wall. */
function NextUp() {
  const { me, pending } = useMeReady();
  const seasons = useSeasons(!!me);
  const active = (seasons.data ?? []).filter((s) => s.status === "ACTIVE");
  if (pending || (me && seasons.isLoading)) return <div className="skeleton min-h-56 rounded-md" aria-hidden />;
  if (!me || active.length === 0) return <FranchiseWall />;
  return <NextFixture s={active[0]} />;
}

function NextFixture({ s }: { s: SeasonListItem }) {
  const q = useQuery({ queryKey: ["league", "season", s.id], queryFn: () => leagueApi.season(s.id), staleTime: 10_000 });
  if (q.isLoading) return <div className="skeleton min-h-56 rounded-md" aria-hidden />;
  if (!q.data) return <FranchiseWall />;
  return (
    <LeagueDataProvider datasetId={s.datasetId} fallback={<div className="skeleton min-h-56 rounded-md" aria-hidden />}>
      <NextFixtureCard d={q.data} />
    </LeagueDataProvider>
  );
}

function NextFixtureCard({ d }: { d: SeasonDetail }) {
  const L = useLeague();
  const me = d.season.teamId;
  const m = d.nextMatch;
  const row = d.table.find((r) => r.teamId === me);
  const href = `/league/season/${d.season.id}`;
  const home = m ? L.team(m.home) : undefined;
  const stage = m ? (m.label ?? (m.stage === "LEAGUE" ? `Matchday ${m.matchday}` : STAGE_LABEL[m.stage])) : null;
  return (
    <section aria-labelledby="next-up-h" className="flex flex-col overflow-hidden rounded-md border border-line bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="next-up-h" className="text-sm font-semibold">{m ? "Your next match" : "Season complete"}</h2>
        <span className="text-xs text-muted">{d.progress.completed}/{d.progress.total} matches played</span>
      </div>
      {m ? (
        <div className="flex flex-1 flex-col justify-center px-4 py-6 sm:px-5">
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-muted">{stage}</p>
          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <FixtureSide teamId={m.home} mine={m.home === me} />
            <span className="font-display text-xl font-semibold text-subtle">v</span>
            <FixtureSide teamId={m.away} mine={m.away === me} />
          </div>
          {home?.ground && (
            <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />{home.ground}{home.city ? `, ${home.city}` : ""}
            </p>
          )}
          {!m.isUserMatch && d.nextMatch && d.nextMatch.pendingAiBefore > 0 && (
            <p className="mt-2 text-center text-xs text-subtle">{d.nextMatch.pendingAiBefore} other match{d.nextMatch.pendingAiBefore === 1 ? "" : "es"} to simulate first</p>
          )}
        </div>
      ) : (
        <div className="flex flex-1 items-center gap-4 px-4 py-6 sm:px-5">
          <Crest teamId={d.season.championTeamId ?? me} size={56} />
          <p className="text-sm text-muted">Champions: <span className="font-semibold text-fg">{d.season.championTeamId ? L.teamName(d.season.championTeamId) : "to be decided"}</span></p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
        <p className="text-sm">
          <span className="font-semibold" style={{ color: teamInk(L.team(me)) }}>{L.teamShort(me)}</span>{" "}
          {row && row.played > 0
            ? <span className="text-muted">{ordinal(row.position)} · {row.points} pts · NRR {row.nrr >= 0 ? "+" : ""}{row.nrr.toFixed(3)}</span>
            : <span className="text-muted">No matches played yet</span>}
        </p>
        <LinkButton href={href} size="sm">{m ? (m.isUserMatch ? "Play match" : "Continue season") : "View season"} <ChevronRight className="h-4 w-4" /></LinkButton>
      </div>
    </section>
  );
}

function FixtureSide({ teamId, mine }: { teamId: string; mine: boolean }) {
  const L = useLeague();
  const t = L.team(teamId);
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <Crest teamId={teamId} size={64} />
      <span className="block w-full truncate font-display text-lg font-semibold leading-tight sm:text-xl" style={mine ? { color: teamInk(t) } : undefined}>{t?.name ?? teamId}</span>
      <span className={cn("text-[11px] font-medium text-muted", !mine && "invisible")} aria-hidden={!mine}>Your team</span>
    </div>
  );
}

/** Signed out, or no season running: every crest in its team colour, each one a shortcut to pick that team. */
function FranchiseWall() {
  const L = useLeague();
  return (
    <section aria-label="Franchises" className="flex flex-col rounded-md border border-line bg-card">
      <p className="border-b border-line px-4 py-3 text-sm font-semibold sm:px-5">Choose your franchise</p>
      <ul className="grid flex-1 grid-cols-5 gap-px bg-line">
        {L.teams.map((t) => (
          <li key={t.id} className="bg-card">
            <Link href={`/league/new?team=${t.id}`} title={t.name} className="group flex h-full flex-col items-center justify-center gap-1.5 px-1 py-4 transition-colors hover:bg-card-hover">
              <Crest teamId={t.id} size={44} />
              <span className="text-[11px] font-semibold tracking-wide text-muted transition-colors group-hover:text-fg">{t.short}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ teams */

export function TeamsGrid() {
  return (
    <LeagueDataProvider fallback={<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton h-64 rounded-md" />)}</div>}>
      <TeamsGridInner />
    </LeagueDataProvider>
  );
}

function TeamsGridInner() {
  const L = useLeague();
  const strengths = new Map(allStrengths(L).map((x) => [x.id, x.s]));
  return (
    // Phones: one swipeable row (snap per card). Larger screens: a grid.
    <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-5">
      {L.teams.map((t) => {
        const s = strengths.get(t.id);
        const mark = teamMark(t);
        return (
          <li key={t.id} className="w-[78%] shrink-0 snap-start sm:w-auto">
            <Link href={`/league/new?team=${t.id}`} className="group flex h-full flex-col overflow-hidden rounded-md border border-line bg-card transition-colors duration-150 hover:border-line-strong hover:bg-card-hover">
              <span className="h-1 w-full" style={{ background: mark }} aria-hidden />
              <span className="flex min-h-[4.75rem] items-center gap-3 px-4 pt-4">
                <Crest teamId={t.id} size={52} />
                <span className="min-w-0">
                  <span className="line-clamp-2 block font-display text-xl font-semibold leading-tight">{t.name}</span>
                  {t.city && <span className="block truncate text-xs text-muted">{t.city}</span>}
                </span>
              </span>
              <span className="mt-3 flex items-start gap-1.5 px-4 text-xs text-muted"><MapPin className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /><span className="line-clamp-2">{t.ground}</span></span>
              {t.style && <span className="mt-2 line-clamp-2 px-4 text-sm text-fg/80">{t.style}</span>}
              {s && (
                <span className="mt-auto grid grid-cols-3 gap-px border-t border-line bg-line pt-px [&>span]:bg-card group-hover:[&>span]:bg-card-hover">
                  {(["batting", "bowling", "fielding"] as const).map((k) => (
                    <span key={k} className="px-3 py-2.5 transition-colors duration-150">
                      <span className="block text-[11px] text-subtle">{k === "batting" ? "Bat" : k === "bowling" ? "Bowl" : "Field"}</span>
                      <span className="font-semibold tabular-nums">{s[k].toFixed(0)}</span>
                      <span className="ml-1 text-[11px] text-subtle">{ordinal(rank(L, k, t.id))}</span>
                    </span>
                  ))}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ format */

export function SeasonFormat() {
  return (
    <LeagueDataProvider fallback={<div className="skeleton h-48 rounded-md" />}>
      <SeasonFormatInner />
    </LeagueDataProvider>
  );
}

function SeasonFormatInner() {
  const L = useLeague();
  const n = L.teams.length;
  const { runLeader, wicketLeader, mvp, emerging } = L.awards;
  const steps: { title: string; who: string; note: string; final?: boolean }[] = [
    { title: "League stage", who: `${n} teams`, note: `${leagueGamesPerTeam(n, "QUICK")} games each in a quick season, ${leagueGamesPerTeam(n, "FULL")} home and away. Two points for a win by default; net run rate splits teams level on points.` },
    { title: "Qualifier 1", who: "1st v 2nd", note: "The winner goes straight to the final. The loser gets a second chance." },
    { title: "Eliminator", who: "3rd v 4th", note: "Lose and the season is over." },
    { title: "Qualifier 2", who: "Loser Q1 v winner Eliminator", note: "One more win to reach the final." },
    { title: "Final", who: "Winner Q1 v winner Q2", note: "Champions lift the trophy. A tied playoff always goes to a Super Over.", final: true },
  ];
  const awards = [
    { icon: <CapIcon colour={runLeader.colour} size={22} />, name: runLeader.name, note: "Most runs" },
    { icon: <CapIcon colour={wicketLeader.colour} size={22} />, name: wicketLeader.name, note: "Most wickets" },
    { icon: <Award className="h-[22px] w-[22px] text-accent" aria-hidden />, name: mvp.name, note: "Points for runs, boundaries, wickets, dot balls and fielding" },
    { icon: <Star className="h-[22px] w-[22px] text-info" aria-hidden />, name: emerging.name, note: "Best player aged 23 or under" },
  ];
  return (
    <div className="space-y-8">
      <ol className="grid gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((st, i) => (
          <li key={st.title} className={cn("relative bg-card p-4", st.final && "bg-accent-soft")}>
            <span className="font-display text-sm font-semibold text-subtle">{String(i + 1).padStart(2, "0")}</span>
            <h3 className={cn("mt-1 font-display text-2xl font-semibold leading-none", st.final && "text-accent")}>{st.title}</h3>
            <p className="mt-1 text-sm font-medium">{st.who}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">{st.note}</p>
          </li>
        ))}
      </ol>
      <div>
        <h3 className="font-display text-xl font-semibold">Season awards</h3>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {awards.map((a) => (
            <li key={a.name} className="flex items-start gap-3 rounded-md border border-line bg-card p-4">
              {a.icon && <span className="mt-0.5 shrink-0">{a.icon}</span>}
              <span>
                <span className="block font-semibold">{a.name}</span>
                <span className="block text-sm text-muted">{a.note}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
