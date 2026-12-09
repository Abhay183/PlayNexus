import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Explore Free Online Games",
  description: "Browse every free game on PlayNexus. Search, filter by category, difficulty and multiplayer, and sort by popularity, rating or release date.",
  alternates: { canonical: "/games" },
};

export default async function ExplorePage({ searchParams }: PageProps<"/games">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Game library" title={q ? `Results for “${q}”` : "Explore Games"} subtitle="Every game is free and runs right in your browser – no downloads, no installs." />
      <GameBrowser basePath="/games" searchParams={sp} />
    </div>
  );
}
