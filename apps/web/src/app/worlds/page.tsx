import type { Metadata } from "next";
import Link from "next/link";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { DiscoveryData, DiscoveryGame } from "@/lib/discovery";
import { activeWorlds } from "@/lib/worlds";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { PageHeading } from "@/components/games/game-browser";
import { WorldRow } from "@/components/worlds/world-portal";

export const revalidate = 120; // ISR – public discovery metadata only
export const metadata: Metadata = {
  title: "Worlds – Games Grouped by Mood",
  description: "PlayNexus games grouped by mood: Mindscape, Sportsverse, Arcade Galaxy, Social Arena and more. Every world is built from real games you can play free.",
  alternates: { canonical: "/worlds" },
};

export default async function WorldsPage() {
  const data = await publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]);
  const worlds = data ? activeWorlds(data.games) : [];
  // Three artwork previews per world, never repeating a game on the page (games can belong to several worlds).
  // Small worlds pick first so each still gets its own artwork.
  const used = new Set<string>();
  const previews: DiscoveryGame[][] = worlds.map(() => []);
  const order = worlds.map((_, i) => i).sort((a, b) => worlds[a].games.length - worlds[b].games.length);
  for (const i of order) {
    for (const g of worlds[i].games) {
      if (previews[i].length >= 3) break;
      if (!g.thumbnailUrl || used.has(g.slug)) continue;
      used.add(g.slug);
      previews[i].push(g);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Worlds" subtitle={<>The catalogue grouped by mood rather than genre. A game can live in more than one.{worlds.length > 0 && <> {worlds.length} worlds, {data!.games.length} games.</>}</>}
        action={<LinkButton href="/discover" variant="secondary">Help me pick a game</LinkButton>} />

      {worlds.length === 0 ? (
        <EmptyState mascot="oops" title="We can't load the worlds" description="The game catalogue didn't load. Give it a minute and reload." action={<LinkButton href="/worlds" variant="secondary">Reload</LinkButton>} />
      ) : (
        <ul className="border-b border-line">
          {worlds.map(({ world, games }, i) => <li key={world.slug}><WorldRow world={world} games={games} preview={previews[i]} /></li>)}
        </ul>
      )}

      <p className="mt-8 text-sm text-muted">
        Prefer a plain list? See <Link href="/games" className="font-medium text-fg underline underline-offset-4 hover:text-accent">all games</Link> or <Link href="/categories" className="font-medium text-fg underline underline-offset-4 hover:text-accent">categories</Link>.
      </p>
    </div>
  );
}
