import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trending Games", description: "The most played free games on PlayNexus over the last 7 days.", alternates: { canonical: "/trending" } };

export default async function TrendingPage({ searchParams }: PageProps<"/trending">) {
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Hot right now" title="Trending Games" subtitle="Ranked by real play sessions in the last 7 days." />
      <GameBrowser basePath="/trending" searchParams={await searchParams} fixed={{ sort: "trending" }} hideSort />
    </div>
  );
}
