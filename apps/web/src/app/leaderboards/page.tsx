import type { Metadata } from "next";
import { tryApi } from "@/lib/api";
import type { GameCard, Paginated } from "@/lib/types";
import { PageHeading } from "@/components/games/game-browser";
import { LeaderboardTabs } from "./tabs";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Leaderboards", description: "Global, weekly and per-game rankings of PlayNexus players, computed from real recorded scores.", alternates: { canonical: "/leaderboards" } };

export default async function LeaderboardsPage() {
  const games = await tryApi<Paginated<GameCard>>("/games?pageSize=48&sort=az", 60);
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <PageHeading eyebrow="Compete" title="Leaderboards" subtitle="Global rankings by XP, plus best scores for every game. All rankings come from recorded, server-verified results." />
      <LeaderboardTabs games={(games?.items ?? []).filter((g) => g.singlePlayer).map((g) => ({ slug: g.slug, title: g.title }))} />
    </div>
  );
}
