import type { Metadata } from "next";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { GameCard, Paginated } from "@/lib/types";
import { PageHeading } from "@/components/games/game-browser";
import { LeaderboardTabs } from "./tabs";

export const revalidate = 120; // ISR – the page only lists games; the boards themselves load client-side
export const metadata: Metadata = { title: "Leaderboards", description: "Global, weekly and per-game rankings of PlayNexus players, computed from real recorded scores.", alternates: { canonical: "/leaderboards" } };

export default async function LeaderboardsPage() {
  const games = await publicGet<Paginated<GameCard>>("/games?pageSize=48&sort=az", REVALIDATE.catalogue, [TAGS.games]);
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <PageHeading eyebrow="Compete" title="Leaderboards" subtitle="Global rankings by XP, plus best scores for every game. All rankings come from recorded, server-verified results." />
      <LeaderboardTabs games={(games?.items ?? []).filter((g) => g.singlePlayer).map((g) => ({ slug: g.slug, title: g.title }))} />
    </div>
  );
}
