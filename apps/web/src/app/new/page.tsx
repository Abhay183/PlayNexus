import type { Metadata } from "next";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New Games", description: "The newest free games added to PlayNexus.", alternates: { canonical: "/new" } };

export default async function NewPage({ searchParams }: PageProps<"/new">) {
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Fresh releases" title="New Games" subtitle="The latest additions to the PlayNexus library." />
      <GameBrowser basePath="/new" searchParams={await searchParams} fixed={{ sort: "newest" }} hideSort />
    </div>
  );
}
