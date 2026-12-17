import Link from "next/link";

export interface GenreTile { slug: string; label: string; count: number; art: string | null; accent: string }

/**
 * "Browse by genre": artwork tiles, one per genre, each showing a real game from it and how many games it
 * has. Built from the catalogue on the server (see app/page.tsx); genres without games are left out.
 */
export function GenreChips({ tiles }: { tiles: GenreTile[] }) {
  if (tiles.length < 3) return null;
  return (
    <nav aria-label="Browse by genre" className="mb-16 mt-10">
      <ul className="no-scrollbar -mx-4 grid auto-cols-[minmax(9.5rem,42%)] grid-flow-col gap-3 overflow-x-auto px-4 sm:-mx-6 sm:auto-cols-[minmax(10rem,24%)] sm:px-6 lg:mx-0 lg:grid-flow-row lg:grid-cols-6 lg:overflow-visible lg:px-0">
        {tiles.slice(0, 6).map((t) => (
          <li key={t.slug}>
            <Link href={`/categories/${t.slug}`}
              className="group relative isolate block aspect-[5/3] overflow-hidden rounded-xl bg-[#0b0c10] ring-1 ring-inset ring-white/[0.06]"
              style={{ backgroundColor: `${t.accent}55` }}>
              {t.art && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.art} alt="" loading="lazy" data-art-zoom className="absolute inset-0 -z-10 h-full w-full object-cover opacity-80 transition-[transform,opacity] duration-500 group-hover:scale-105 group-hover:opacity-100" />
              )}
              <span className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgb(8_9_12/0.92),rgb(8_9_12/0.25)_70%)]" aria-hidden />
              <span className="absolute inset-x-3 bottom-2.5 text-white">
                <span className="block font-display text-[1.0625rem] font-semibold leading-tight">{t.label}</span>
                <span className="block text-xs text-white/70">{t.count} {t.count === 1 ? "game" : "games"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
