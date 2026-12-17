import Link from "next/link";
import type { DiscoveryData } from "@/lib/discovery";
import { activeWorlds } from "@/lib/worlds";
import { Shuffle } from "lucide-react";
import { SectionHeader } from "@/components/ui/primitives";

/** Three of the world's own game thumbnails, fanned like a stack of cartridges. */
function Stack({ thumbs }: { thumbs: string[] }) {
  return (
    <span className="relative h-12 w-[4.75rem] shrink-0" aria-hidden>
      {thumbs.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="" loading="lazy"
          className="absolute top-0 h-12 w-12 rounded-lg object-cover shadow-[0_2px_8px_rgb(0_0_0/0.35)] ring-2 ring-bg transition-transform duration-200 group-hover:-translate-y-0.5"
          style={{ left: `${i * 0.875}rem`, zIndex: thumbs.length - i, transitionDelay: `${i * 30}ms` }} />
      ))}
    </span>
  );
}

/** Worlds as an index: a small stack of the world's own games, its name, one line and the real game count. */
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
              <Stack thumbs={games.filter((g) => g.thumbnailUrl).slice(0, 3).map((g) => g.thumbnailUrl!)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-display text-lg font-semibold group-hover:text-accent">{world.name}</span>
                  <span className="shrink-0 text-sm tabular-nums text-muted">{games.length} games</span>
                </span>
                <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{world.description}</span>
              </span>
            </Link>
          </li>
        ))}
        <li className="border-b border-line">
          <Link href="/discover" className="group flex h-full items-start gap-4 py-4">
            <span className="grid h-12 w-[4.75rem] shrink-0 place-items-center rounded-lg border border-dashed border-line-strong text-muted" aria-hidden><Shuffle size={18} strokeWidth={1.75} /></span>
            <span>
              <span className="font-display text-lg font-semibold group-hover:text-accent">Can&apos;t decide?</span>
              <span className="mt-0.5 block text-sm text-muted">Answer a few questions and we&apos;ll suggest something.</span>
            </span>
          </Link>
        </li>
      </ul>
    </section>
  );
}
