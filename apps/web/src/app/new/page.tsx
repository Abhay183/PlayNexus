import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";
import { CatalogueTabs } from "@/components/games/catalogue-tabs";

// Dynamic because it reads searchParams; NOT force-dynamic, which would also switch off the data cache for the
// game-list fetch (every visit would then wait on the API).
export const metadata: Metadata = { title: "New Games", description: "The newest free games added to PlayNexus.", alternates: { canonical: "/new" } };

export default async function NewPage({ searchParams }: PageProps<"/new">) {
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Newest games" subtitle="Most recent first." />
      <CatalogueTabs current="new" />
      <GameBrowser basePath="/new" searchParams={await searchParams} fixed={{ sort: "newest" }} hideSort />
    </div>
  );
}
