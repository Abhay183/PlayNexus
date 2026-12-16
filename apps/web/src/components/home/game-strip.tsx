import type { GameCard as Game } from "@/lib/types";
import { GameCard } from "@/components/ui/game-card";
import { SectionHeader } from "@/components/ui/primitives";
import { formatNumber, timeAgo } from "@/lib/format";

/** A single row of games: swipeable on phones (scroll-snap), a 6-column row from lg up. */
export function NewGamesRow({ title, games, href }: { title: string; games: Game[]; href: string }) {
  if (!games.length) return null;
  return (
    <section className="mb-14" aria-labelledby="new-games">
      <SectionHeader id="new-games" title={title} count={games.length} href={href} />
      <ul className="no-scrollbar -mx-4 grid snap-x snap-mandatory auto-cols-[minmax(200px,62%)] grid-flow-col gap-5 overflow-x-auto scroll-px-4 px-4 sm:-mx-6 sm:auto-cols-[minmax(220px,36%)] sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid-flow-row lg:grid-cols-6 lg:overflow-visible lg:px-0">
        {games.map((g) => (
          <li key={g.slug} className="snap-start">
            <GameCard game={g} meta={`${g.category?.name ?? "Game"} · added ${timeAgo(g.createdAt)}`} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Ranked grid (most played), or an unranked grid when `ranked` is false (e.g. staff picks). */
export function GameGridSection({ id, title, subtitle, games, href, ranked }: { id: string; title: string; subtitle?: string; games: Game[]; href: string; ranked: boolean }) {
  if (!games.length) return null;
  // Fill whole rows only: 4 columns when there are 8+, otherwise 3; trim the leftovers (never below one row).
  const cols = games.length >= 8 ? 4 : 3;
  const shown = games.length > cols ? games.slice(0, games.length - (games.length % cols)) : games;
  return (
    <section className="mb-14" aria-labelledby={id}>
      <SectionHeader id={id} title={title} subtitle={subtitle} href={href} linkLabel="All games" />
      <ol className={`grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-3 ${cols === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {shown.map((g, i) => (
          <li key={g.slug} className="flex min-w-0 gap-3">
            {ranked && <span className="w-6 shrink-0 pt-1 text-right font-display text-xl font-semibold leading-none tabular-nums text-subtle" aria-label={`Rank ${i + 1}`}>{i + 1}</span>}
            <GameCard className="flex-1" game={g} aspect="4/3"
              meta={ranked ? `${formatNumber(g.playCount)} ${g.playCount === 1 ? "play" : "plays"}` : g.category?.name} />
          </li>
        ))}
      </ol>
    </section>
  );
}
