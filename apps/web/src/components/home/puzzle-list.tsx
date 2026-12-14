import Link from "next/link";
import type { GameCard } from "@/lib/types";
import { Mascot } from "@/components/ui/mascot";
import { SectionHeader } from "@/components/ui/primitives";

/** Dense two-column list of puzzle, word and quiz games, with Nexo (who has always lived in this section). */
export function PuzzleList({ games, total }: { games: GameCard[]; total: number }) {
  if (games.length < 3) return null;
  return (
    <section aria-labelledby="puzzles" className="mb-14 grid gap-8 lg:grid-cols-[minmax(0,1fr)_220px] lg:items-start">
      <div className="min-w-0">
        <SectionHeader id="puzzles" title="Puzzles, quizzes and word games" subtitle="For when you want to think instead of dodge." count={total} href="/categories/puzzle" linkLabel="All puzzles" />
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {games.map((g) => (
            <li key={g.slug} className="border-t border-line">
              <Link href={`/games/${g.slug}`} className="group flex items-center gap-4 py-3">
                <span className="block h-14 w-[88px] shrink-0 overflow-hidden rounded" style={{ backgroundColor: `${g.accentColor}22` }}>
                  {g.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold group-hover:text-accent">{g.title}</span>
                  <span className="line-clamp-1 text-sm text-muted">{g.shortDescription}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <figure className="hidden lg:block">
        <Mascot pose="play" size={150} float={false} className="mx-auto" />
        <figcaption className="mt-3 text-center text-sm text-muted">Nexo&apos;s pick: anything here, with the sound off.</figcaption>
      </figure>
    </section>
  );
}
