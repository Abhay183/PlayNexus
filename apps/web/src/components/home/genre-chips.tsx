import Link from "next/link";
import { Brain, Gamepad2, Grid3x3, Puzzle, Smile, Trophy, Users, Zap } from "lucide-react";

/** Quick ways into the catalogue. Slugs are the seeded category slugs; each links to its category page. */
const GENRES = [
  { slug: "arcade", label: "Arcade", Icon: Gamepad2 },
  { slug: "puzzle", label: "Puzzle", Icon: Puzzle },
  { slug: "sports", label: "Sports", Icon: Trophy },
  { slug: "cricket", label: "Cricket", Icon: CricketBat },
  { slug: "brain", label: "Brain games", Icon: Brain },
  { slug: "board", label: "Board games", Icon: Grid3x3 },
  { slug: "multiplayer", label: "Multiplayer", Icon: Users },
  { slug: "action", label: "Action", Icon: Zap },
  { slug: "casual", label: "Casual", Icon: Smile },
] as const;

export function GenreChips() {
  return (
    <nav aria-label="Browse by genre" className="mb-14 mt-8">
      <ul className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:px-0">
        {GENRES.map(({ slug, label, Icon }) => (
          <li key={slug} className="shrink-0">
            <Link href={`/categories/${slug}`}
              className="group inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-card px-3.5 text-sm font-medium text-fg/85 transition-colors duration-150 hover:border-line-strong hover:text-fg">
              <span className="text-subtle transition-colors group-hover:text-accent" aria-hidden><Icon size={16} strokeWidth={1.9} /></span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Lucide has no cricket bat; a small matching-weight one. */
function CricketBat({ size = 16, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M14.5 4.5 19.5 9.5 10 19a2.1 2.1 0 0 1-3 0l-2-2a2.1 2.1 0 0 1 0-3Z" />
      <path d="m17 7 3.5-3.5" />
      <circle cx="18" cy="18" r="2.2" />
    </svg>
  );
}
