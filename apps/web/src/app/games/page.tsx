import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";
import { CatalogueTabs } from "@/components/games/catalogue-tabs";

// Dynamic because it reads searchParams; NOT force-dynamic, which would also switch off the data cache for the
// game-list fetch (every visit would then wait on the API).
export const metadata: Metadata = {
  title: "All Free Online Games",
  description: "Browse every free game on PlayNexus. Search, filter by category, difficulty and multiplayer, and sort by plays, rating or release date.",
  alternates: { canonical: "/games" },
};

export default async function ExplorePage({ searchParams }: PageProps<"/games">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim().slice(0, 80) : undefined;
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title={q ? <>Results for &ldquo;{q}&rdquo;</> : "All games"} subtitle={q ? undefined : "Everything we've made so far. They all run in the browser, on a phone or a desktop."} />
      <CatalogueTabs current="all" />
      <GameBrowser basePath="/games" searchParams={sp} />
    </div>
  );
}
