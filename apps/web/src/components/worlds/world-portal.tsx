import Link from "next/link";
import type { WorldDef } from "@/lib/worlds";
import type { DiscoveryGame } from "@/lib/discovery";

/**
 * One world on /worlds: name, what's in it, real counts, and artwork from a few of its games.
 * `preview` is chosen by the page so a game never appears twice on it.
 */
export function WorldRow({ world, games, preview, headingLevel: H = "h2" }: { world: WorldDef; games: DiscoveryGame[]; preview: DiscoveryGame[]; headingLevel?: "h2" | "h3" }) {
  const online = games.filter((g) => g.multiplayer).length;
  return (
    <article className="group relative grid gap-5 border-t border-line py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:gap-10">
      <div className="flex min-w-0 gap-4">
        <span className="mt-1.5 h-10 w-1 shrink-0 rounded-full" style={{ backgroundColor: world.colors.from }} aria-hidden />
        <div className="min-w-0">
          <H className="font-display text-[2rem] font-semibold leading-none">
            {/* Stretched link: the whole row opens the world; it is the row's only tab stop. */}
            <Link href={`/worlds/${world.slug}`} className="outline-none after:absolute after:inset-0 after:z-[1] after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent group-hover:text-accent">
              {world.name}
            </Link>
          </H>
          <p className="mt-2 max-w-md text-muted">{world.description}</p>
          <p className="mt-3 text-sm tabular-nums text-subtle">
            {games.length} games{online > 0 && world.slug !== "social-arena" ? ` · ${online} play online` : ""}
          </p>
        </div>
      </div>
      {preview.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:gap-3" aria-label={`Some games in ${world.name}`}>
          {preview.map((g) => (
            <li key={g.slug} className="min-w-0">
              <span className="block aspect-[16/10] overflow-hidden rounded border border-line" style={{ backgroundColor: `${g.accentColor}1f` }}>
                {g.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.thumbnailUrl} alt="" loading="lazy" decoding="async" data-art-zoom className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]" />
                )}
              </span>
              <span className="mt-1.5 block truncate text-xs text-muted">{g.title}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** Text-only link to a world (used for "other worlds" lists). */
export function WorldChip({ world, count }: { world: WorldDef; count: number }) {
  return (
    <Link href={`/worlds/${world.slug}`} className="group flex h-full items-start gap-3 py-3.5 pr-4">
      <span className="mt-1 h-6 w-1 shrink-0 rounded-full" style={{ backgroundColor: world.colors.from }} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-display text-xl font-semibold group-hover:text-accent">{world.name}</span>
          <span className="shrink-0 text-sm tabular-nums text-muted">{count} games</span>
        </span>
        <span className="mt-0.5 line-clamp-1 block text-sm text-muted">{world.tagline}</span>
      </span>
    </Link>
  );
}
