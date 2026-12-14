import type { ReactNode } from "react";
import type { GameCard as Game } from "@/lib/types";
import { SectionHeader } from "@/components/ui/primitives";
import { GameCard } from "./game-card";

/**
 * A titled row of games: swipeable on phones and tablets (scroll-snap), a single row of five on wide screens.
 * `icon` is accepted for older call sites and ignored.
 */
export function GameRail({ title, subtitle, games, href, linkLabel, empty, id }: {
  title: string; subtitle?: ReactNode; games: Game[]; href?: string; linkLabel?: string; icon?: ReactNode; empty?: string; id?: string;
}) {
  if (!games.length && !empty) return null;
  const hid = id ?? `rail-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section className="mb-12" aria-labelledby={hid}>
      <SectionHeader id={hid} title={title} subtitle={subtitle} href={href} linkLabel={linkLabel} />
      {games.length ? (
        <ul className="no-scrollbar -mx-4 grid snap-x snap-mandatory auto-cols-[minmax(180px,58%)] grid-flow-col gap-4 overflow-x-auto scroll-px-4 px-4 pb-1 sm:-mx-6 sm:auto-cols-[minmax(200px,34%)] sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid-flow-row lg:grid-cols-5 lg:overflow-visible lg:px-0">
          {games.map((g) => <li key={g.id} className="min-w-0 snap-start lg:[&:nth-child(n+6)]:hidden"><GameCard game={g} /></li>)}
        </ul>
      ) : (
        <p className="border-t border-line py-5 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

export function GameGrid({ games }: { games: Game[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {games.map((g) => <li key={g.id} className="min-w-0"><GameCard game={g} /></li>)}
    </ul>
  );
}
