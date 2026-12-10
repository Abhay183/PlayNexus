"use client";
/**
 * League data (teams, players, league + award names) for the UI. Nothing is read from module-level
 * engine data: pages wrap their content in <LeagueDataProvider>, which loads either
 *  - the currently PUBLISHED dataset (hub, new-season wizard, exhibition) from GET /league/meta, or
 *  - a specific version by id (a season / match uses the version it was created with).
 */
import { createContext, useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { datasetRoster, indexRoster, type DatasetAwards, type LeagueDataset, type LeagueInfo, type Player, type RosterIndex, type Team } from "@/league/engine";
import { leagueApi, type PublicDataset } from "@/lib/league-api";
import { EmptyState } from "@/components/ui/primitives";

export interface LeagueView {
  datasetId: string;
  version: number;
  league: LeagueInfo;
  awards: DatasetAwards;
  teams: Team[];
  data: LeagueDataset;
  roster: RosterIndex;
  team(id: string): Team | undefined;
  player(id: string): Player | undefined;
  squad(teamId: string): Player[];
  teamName(id: string): string;
  teamShort(id: string): string;
}

export function makeLeagueView(ds: Pick<PublicDataset, "id" | "version" | "data">): LeagueView {
  const roster = indexRoster(datasetRoster(ds.data));
  return {
    datasetId: ds.id, version: ds.version, league: ds.data.league, awards: ds.data.awards, teams: ds.data.teams, data: ds.data, roster,
    team: roster.team, player: roster.player, squad: roster.squad,
    teamName: (id) => roster.team(id)?.name ?? id,
    teamShort: (id) => roster.team(id)?.short ?? id.slice(0, 3).toUpperCase(),
  };
}

const Ctx = createContext<LeagueView | null>(null);

export function usePublishedDataset(enabled = true) {
  return useQuery({ queryKey: ["league", "meta"], queryFn: leagueApi.meta, staleTime: 60_000, select: (m) => m.dataset, enabled });
}

/** Query key of a dataset version (immutable) – also filled by responses that embed one, e.g. the match page's first load. */
export const datasetKey = (id: string | null | undefined) => ["league", "dataset", id] as const;

export function useDatasetById(id: string | null | undefined) {
  return useQuery({ queryKey: datasetKey(id), queryFn: () => leagueApi.dataset(id!), enabled: !!id, staleTime: Infinity, gcTime: 30 * 60_000 });
}

/** Provides a dataset to everything below. `datasetId` = a specific version; omit for the published one. */
export function LeagueDataProvider({ datasetId, children, fallback }: { datasetId?: string | null; children: React.ReactNode; fallback?: React.ReactNode }) {
  // Only the query that is used runs: a page showing a specific version doesn't also download the published one.
  const published = usePublishedDataset(!datasetId);
  const byId = useDatasetById(datasetId);
  const q = datasetId ? byId : published;
  const view = useMemo(() => (q.data ? makeLeagueView(q.data) : null), [q.data]);
  if (view) return <Ctx.Provider value={view}>{children}</Ctx.Provider>;
  if (q.isError) return <EmptyState mascot="oops" title="We can't load the league data right now" description="Please try again in a moment." />;
  return <>{fallback ?? <div className="skeleton h-64 rounded-2xl" aria-busy="true" aria-label="Loading league" />}</>;
}

/** Provide an already-loaded view (e.g. the admin draft preview). */
export function LeagueViewProvider({ view, children }: { view: LeagueView; children: React.ReactNode }) {
  return <Ctx.Provider value={view}>{children}</Ctx.Provider>;
}

/** The dataset in scope. Must be used under a LeagueDataProvider / LeagueViewProvider. */
export function useLeague(): LeagueView {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLeague() outside <LeagueDataProvider>");
  return v;
}

/** Same as useLeague but null outside a provider (for components that also render standalone). */
export function useMaybeLeague(): LeagueView | null {
  return useContext(Ctx);
}
