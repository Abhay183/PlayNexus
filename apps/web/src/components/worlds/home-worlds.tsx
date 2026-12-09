import Link from "next/link";
import { Orbit } from "lucide-react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { DiscoveryData } from "@/lib/discovery";
import { activeWorlds } from "@/lib/worlds";
import { SectionHeader } from "@/components/ui/primitives";
import { WorldChip } from "./world-portal";

/** Compact "Explore Worlds" strip for the home page. Renders nothing if the catalogue can't be loaded. */
export async function HomeWorlds() {
  const data = await publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]);
  if (!data) return null;
  const worlds = activeWorlds(data.games);
  if (worlds.length < 2) return null;
  return (
    <section className="mb-12" aria-label="Explore Nexus Worlds">
      <SectionHeader
        title="Explore Nexus Worlds"
        subtitle="Themed universes of games – pick a vibe and dive in"
        icon={<Orbit size={20} />}
        action={<Link href="/worlds" className="shrink-0 text-sm font-medium text-violet-soft hover:text-fg">All worlds</Link>}
      />
      <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {worlds.map(({ world, games }) => <WorldChip key={world.slug} world={world} count={games.length} />)}
        <Link href="/discover" className="flex h-32 w-[210px] shrink-0 snap-start flex-col justify-center rounded-2xl border border-dashed border-white/15 p-4 text-sm text-muted transition-colors hover:border-violet/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-violet sm:h-36 sm:w-[230px]">
          <span className="font-display text-base font-bold text-fg">Not sure what to play?</span>
          <span className="mt-1">Answer a few quick questions and get matched →</span>
        </Link>
      </div>
    </section>
  );
}
