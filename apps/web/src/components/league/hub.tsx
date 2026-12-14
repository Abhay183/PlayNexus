"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ArrowDown, ChevronRight, History, LogIn, Play, Plus } from "lucide-react";
import { DIFFICULTY_LABEL, leagueApi, type SeasonListItem } from "@/lib/league-api";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { ProgressLine } from "./ui/primitives";
import { cn } from "@/lib/format";
import { Table, Td, Th } from "@/components/ui/table";
import { Crest, ordinal, teamInk } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";
import { allStrengths, rank } from "./team-picker";
import { useMeReady } from "./use-me-ready";

export const MAX_ACTIVE = 3;

export function useSeasons(enabled: boolean) {
  return useQuery({ queryKey: ["league", "seasons"], queryFn: leagueApi.seasons, enabled, staleTime: 10_000 });
}

function SeasonRow({ s }: { s: SeasonListItem }) {
  return (
    <LeagueDataProvider datasetId={s.datasetId} fallback={<li className="py-3"><div className="skeleton h-12 rounded" /></li>}>
      <SeasonRowInner s={s} />
    </LeagueDataProvider>
  );
}

function SeasonRowInner({ s }: { s: SeasonListItem }) {
  const L = useLeague();
  return (
    <li className="border-t border-line first:border-t-0">
      <Link href={`/league/season/${s.id}`} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-3 transition-colors duration-150 hover:bg-card-hover sm:grid-cols-[auto_minmax(0,1fr)_minmax(10rem,16rem)_auto] sm:px-4">
        <Crest teamId={s.teamId} size={40} />
        <span className="min-w-0">
          <span className="block truncate font-semibold" style={{ color: teamInk(L.team(s.teamId)) }}>{L.teamName(s.teamId)}</span>
          <span className="block truncate text-xs text-muted">{s.overs} overs · {s.length === "QUICK" ? "Quick" : "Full"} season · {DIFFICULTY_LABEL[s.difficulty]}</span>
        </span>
        <span className="col-span-3 col-start-1 row-start-2 sm:col-span-1 sm:col-start-3 sm:row-start-1"><ProgressLine done={s.matchesCompleted} total={s.matchesTotal} label="fixtures" /></span>
        <ChevronRight className="col-start-3 row-start-1 h-5 w-5 text-subtle transition-colors group-hover:text-fg sm:col-start-4" aria-hidden />
      </Link>
    </li>
  );
}

export function MySeasons() {
  const { me: meData, pending: mePending } = useMeReady();
  const seasons = useSeasons(!!meData);
  if (mePending || (meData && seasons.isLoading)) {
    return <div className="space-y-2">{Array.from({ length: 2 }, (_, i) => <div key={i} className="skeleton h-16 rounded-md" />)}</div>;
  }
  if (!meData) {
    return (
      <EmptyState
        compact
        mascot="wave"
        title="Sign in to run a season"
        description="Seasons, fixtures and stats are saved to your account. A one-off exhibition match works without one."
        action={<div className="flex flex-wrap justify-center gap-2"><LinkButton href="/login?next=/league"><LogIn className="h-4 w-4" /> Log in</LinkButton><LinkButton href="/league/exhibition" variant="secondary">Play an exhibition</LinkButton></div>}
      />
    );
  }
  if (seasons.isError) return <EmptyState mascot="oops" title="We can't load your seasons right now" description="Give it a minute and reload." />;
  const active = (seasons.data ?? []).filter((s) => s.status === "ACTIVE");
  const completed = (seasons.data ?? []).filter((s) => s.status === "COMPLETED").length;
  return (
    <div className="space-y-3">
      {active.length ? (
        <ul className="rounded-md border border-line bg-card">{active.map((s) => <SeasonRow key={s.id} s={s} />)}</ul>
      ) : (
        <EmptyState compact mascot="play" title="No season in progress" description="Pick a franchise and a match length, then play it out to the final." action={<LinkButton href="/league/new"><Plus className="h-4 w-4" /> Start a season</LinkButton>} />
      )}
      <p className="text-xs text-muted">
        {active.length}/{MAX_ACTIVE} active seasons.{" "}
        {completed > 0 && <Link href="/league/history" className="font-medium text-fg underline underline-offset-4 hover:text-accent">{completed} completed season{completed === 1 ? "" : "s"} in your history</Link>}
      </p>
    </div>
  );
}

export function HubActions() {
  const { me: meData, pending: mePending } = useMeReady();
  const seasons = useSeasons(!!meData);
  const full = (seasons.data ?? []).filter((s) => s.status === "ACTIVE").length >= MAX_ACTIVE;
  if (mePending) return <div className="mt-6 flex gap-3" aria-hidden><div className="skeleton h-11 w-40 rounded" /><div className="skeleton h-11 w-48 rounded" /></div>;
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      {meData ? (
        full ? <span className="inline-flex min-h-11 items-center rounded border border-line px-4 text-sm text-muted">You have 3 seasons going. Finish or abandon one to start another.</span>
          : <LinkButton href="/league/new" size="lg">Start a season</LinkButton>
      ) : (
        <LinkButton href="/login?next=/league/new" size="lg"><LogIn className="h-5 w-5" /> Log in to start a season</LinkButton>
      )}
      <LinkButton href="/league/exhibition" size="lg" variant="secondary"><Play className="h-5 w-5" /> One-off match</LinkButton>
      {meData && <LinkButton href="/league/history" size="lg" variant="ghost"><History className="h-5 w-5" /> Past seasons</LinkButton>}
    </div>
  );
}

export function FranchiseGallery() {
  return (
    <LeagueDataProvider fallback={<div className="skeleton h-96 rounded-md" aria-busy="true" />}>
      <FranchiseTable />
    </LeagueDataProvider>
  );
}

type SortKey = "name" | "batting" | "bowling" | "fielding";

/** Every franchise with its computed squad strengths. Sortable by rating; the team column stays put on phones. */
function FranchiseTable() {
  const L = useLeague();
  const [sort, setSort] = useState<SortKey>("name");
  const rows = useMemo(() => {
    const all = allStrengths(L).map((x) => ({ team: L.team(x.id)!, s: x.s })).filter((r) => r.team);
    return sort === "name" ? all : [...all].sort((a, b) => b.s[sort] - a.s[sort]);
  }, [L, sort]);
  const n = L.teams.length;
  const head = (k: SortKey, label: string) => (
    <Th numeric aria-sort={sort === k ? "descending" : "none"} className="p-0">
      <button type="button" onClick={() => setSort(sort === k ? "name" : k)} className={cn("inline-flex min-h-10 w-full items-center justify-end gap-1 px-3 uppercase tracking-wide transition-colors hover:text-fg", sort === k && "text-accent")}>
        {label}{sort === k && <ArrowDown className="h-3 w-3" aria-hidden />}
      </button>
    </Th>
  );
  return (
    <Table caption="Franchises and their squad strengths">
      <thead>
        <tr>
          <Th className="sticky left-0 z-[1]">Team</Th>
          <Th className="hidden md:table-cell">Plays like</Th>
          {head("batting", "Bat")}{head("bowling", "Bowl")}{head("fielding", "Field")}
          <Th numeric className="hidden lg:table-cell"><abbr title="Pace bowlers / spin options" className="no-underline">Pace / spin</abbr></Th>
          <Th numeric className="hidden lg:table-cell"><abbr title="Overseas players in the squad" className="no-underline">Overseas</abbr></Th>
          <Th className="relative"><span className="sr-only">Pick</span></Th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ team: t, s }) => (
          <tr key={t.id}>
            <Td className="sticky left-0 z-[1] bg-bg">
              <span className="flex items-center gap-3">
                <Crest teamId={t.id} size={32} />
                <span className="min-w-0">
                  <span className="block whitespace-nowrap font-semibold">{t.name}</span>
                  <span className="block whitespace-nowrap text-xs text-muted">{t.ground}</span>
                </span>
              </span>
            </Td>
            <Td className="hidden max-w-xs text-muted md:table-cell">{t.style}</Td>
            {(["batting", "bowling", "fielding"] as const).map((k) => (
              <Td key={k} numeric>
                <span className="font-semibold text-fg">{s[k].toFixed(0)}</span>
                <span className="ml-1.5 text-xs text-subtle" title={`Rank ${rank(L, k, t.id)} of ${n}`}>{ordinal(rank(L, k, t.id))}</span>
              </Td>
            ))}
            <Td numeric className="hidden text-muted lg:table-cell">{s.pace} / {s.spin}</Td>
            <Td numeric className="hidden text-muted lg:table-cell">{s.overseas}</Td>
            <Td className="text-right">
              <Link href={`/league/new?team=${t.id}`} className="inline-flex min-h-10 items-center whitespace-nowrap rounded px-2 text-sm font-medium text-muted transition-colors hover:text-accent">Pick <ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
