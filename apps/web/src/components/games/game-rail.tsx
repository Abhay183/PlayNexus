"use client";
import Link from "next/link";
import { useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { GameCard as Game } from "@/lib/types";
import { SectionHeader } from "@/components/ui/primitives";
import { GameCard } from "./game-card";

/** Horizontally scrolling collection with keyboard/scroll-snap support. */
export function GameRail({ title, subtitle, games, href, icon, empty }: { title: string; subtitle?: string; games: Game[]; href?: string; icon?: React.ReactNode; empty?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: "smooth" });
  if (!games.length && !empty) return null;
  return (
    <section className="mb-12" aria-label={title}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        icon={icon}
        action={
          <div className="flex items-center gap-1.5">
            {href && <Link href={href} className="mr-2 text-sm font-medium text-violet-soft hover:text-fg">View all</Link>}
            {games.length > 3 && (
              <>
                <button onClick={() => scroll(-1)} className="hidden h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-fg sm:grid" aria-label={`Scroll ${title} left`}><ChevronLeft size={16} /></button>
                <button onClick={() => scroll(1)} className="hidden h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-fg sm:grid" aria-label={`Scroll ${title} right`}><ChevronRight size={16} /></button>
              </>
            )}
          </div>
        }
      />
      {games.length ? (
        <div ref={ref} className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-4 pb-2 sm:-mx-6 sm:px-6">
          {games.map((g) => (
            <div key={g.id} className="w-[250px] shrink-0 snap-start sm:w-[270px]"><GameCard game={g} /></div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

export function GameGrid({ games }: { games: Game[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {games.map((g) => <GameCard key={g.id} game={g} />)}
    </div>
  );
}
