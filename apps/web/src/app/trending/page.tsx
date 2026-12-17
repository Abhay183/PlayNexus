import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";
import { CatalogueTabs } from "@/components/games/catalogue-tabs";

// Dynamic because it reads searchParams; NOT force-dynamic, which would also switch off the data cache for the
// game-list fetch (every visit would then wait on the API).
export const metadata: Metadata = { title: "Trending Games", description: "The most played free games on PlayNexus over the last 7 days.", alternates: { canonical: "/trending" } };

export default async function TrendingPage({ searchParams }: PageProps<"/trending">) {
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Played this week" subtitle="Ranked by play sessions over the last seven days. Quiet weeks make for short lists." />
      <CatalogueTabs current="trending" />
      <GameBrowser basePath="/trending" searchParams={await searchParams} fixed={{ sort: "trending" }} hideSort />
    </div>
  );
}
