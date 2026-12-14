import Link from "next/link";
import type { DiscoveryData } from "@/lib/discovery";
import { activeWorlds } from "@/lib/worlds";
import { SectionHeader } from "@/components/ui/primitives";

/** Worlds as a plain index: name, one line, real game count. No artwork, so no game appears twice on the page. */
export function WorldsList({ data }: { data: DiscoveryData | null }) {
  if (!data) return null;
  const worlds = activeWorlds(data.games);
  if (worlds.length < 2) return null;
  return (
    <section aria-labelledby="worlds" className="mb-6">
      <SectionHeader id="worlds" title="Worlds" subtitle="The catalogue grouped by mood. A game can live in more than one." href="/worlds" linkLabel="All worlds" />
      <ul className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-3">
        {worlds.map(({ world, games }) => (
          <li key={world.slug} className="border-b border-line">
            <Link href={`/worlds/${world.slug}`} className="group flex h-full items-start gap-4 py-4 sm:pr-6">
              <span className="mt-1.5 h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: world.colors.from }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-display text-xl font-semibold group-hover:text-accent">{world.name}</span>
                  <span className="shrink-0 text-sm tabular-nums text-muted">{games.length} games</span>
                </span>
                <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{world.description}</span>
              </span>
            </Link>
          </li>
        ))}
        <li className="border-b border-line">
          <Link href="/discover" className="group flex h-full items-start gap-4 py-4">
            <span className="mt-1.5 h-8 w-1 shrink-0 rounded-full bg-line-strong" aria-hidden />
            <span>
              <span className="font-display text-xl font-semibold group-hover:text-accent">Can&apos;t decide?</span>
              <span className="mt-0.5 block text-sm text-muted">Answer a few questions and we&apos;ll suggest something.</span>
            </span>
          </Link>
        </li>
      </ul>
    </section>
  );
}
