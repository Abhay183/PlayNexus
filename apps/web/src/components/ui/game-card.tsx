import Link from "next/link";
import type { ReactNode } from "react";
import { Play } from "lucide-react";
import type { GameCard as Game } from "@/lib/types";
import { cn } from "@/lib/format";

export type GameCardGame = Pick<Game, "slug" | "title" | "thumbnailUrl" | "accentColor"> & { category?: Game["category"] };

/** Category → colour, used only as a small dot so genres are recognisable at a glance. */
type Toy = "mint" | "sky" | "violet" | "coral" | "sun";
const TOY_BY_CATEGORY: [string, Toy][] = [
  ["cricket", "mint"], ["football", "mint"], ["basketball", "mint"], ["sport", "mint"],
  ["puzzle", "sky"], ["logic", "sky"], ["word", "sky"], ["educational", "sky"], ["brain", "sky"], ["quiz", "sky"],
  ["board", "violet"], ["strategy", "violet"], ["card", "violet"], ["classic", "violet"], ["multiplayer", "violet"],
  ["racing", "coral"], ["shooting", "coral"], ["action", "coral"], ["runner", "coral"],
];
const TOY_DOT: Record<Toy, string> = { mint: "bg-mint", sky: "bg-sky", violet: "bg-[#7c5cdc]", coral: "bg-coral", sun: "bg-sun" };
function toyOf(slug?: string): Toy {
  return (slug && TOY_BY_CATEGORY.find(([k]) => slug.includes(k))?.[1]) || "sun";
}
/** Neutral tag style for a category (kept as a function so callers don't change). */
export function toyClass(slug?: string) { void slug; return "bg-fg/[0.06] text-fg"; }
/** Solid dot colour for a category slug. */
export function toyDot(slug?: string) { return TOY_DOT[toyOf(slug)]; }

/**
 * The one game tile: the artwork (16:10 or 4:3), the title and ONE meta line underneath – no box around it.
 * The tile opens the game's page; a round Play button appears on hover/focus (always visible on touch screens)
 * and starts the game. Server-safe (no hooks). For the catalogue card with favourites use components/games/game-card.
 */
export function GameCard({ game, meta, aspect = "16/10", className, titleAs: T = "h3", eager = false, size = "md" }: {
  game: GameCardGame; meta?: ReactNode; aspect?: "16/10" | "4/3"; className?: string; titleAs?: "h2" | "h3" | "p"; eager?: boolean; size?: "sm" | "md" | "lg";
}) {
  const line = meta ?? game.category?.name;
  return (
    <article className={cn("group relative flex min-w-0 flex-col", className)}>
      <div className={cn("relative overflow-hidden rounded-[var(--radius-card)] bg-bg-2 ring-1 ring-inset ring-fg/[0.06]", aspect === "4/3" ? "aspect-[4/3]" : "aspect-[16/10]")}
        style={{ backgroundColor: `${game.accentColor}22` }}>
        {game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={game.thumbnailUrl} alt="" loading={eager ? "eager" : "lazy"} decoding="async" data-art-zoom
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
        )}
        <Link href={`/play/${game.slug}`} aria-label={`Play ${game.title}`}
          className="absolute bottom-2.5 right-2.5 z-[2] grid h-10 w-10 place-items-center rounded-full bg-accent text-accent-ink shadow-[var(--shadow-lift)] opacity-0 transition-[opacity,transform] duration-200 ease-out translate-y-1 hover:bg-accent-hover focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 pointer-coarse:translate-y-0 pointer-coarse:opacity-100">
          <Play size={15} fill="currentColor" className="translate-x-px" aria-hidden />
        </Link>
      </div>
      <div className="pt-2.5">
        <T className={cn("truncate font-display font-semibold leading-snug tracking-[-0.01em]", size === "lg" ? "text-lg" : size === "sm" ? "text-sm" : "text-[0.9375rem]")}>
          <Link href={`/games/${game.slug}`} className="outline-none decoration-fg/30 underline-offset-[3px] after:absolute after:inset-0 after:z-[1] after:rounded-[var(--radius-card)] group-hover:underline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent">
            {game.title}
          </Link>
        </T>
        {line && (
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted">
            {game.category?.slug && <span className={cn("inline-block h-1.5 w-1.5 shrink-0 rounded-full", toyDot(game.category.slug))} aria-hidden />}
            <span className="truncate">{line}</span>
          </p>
        )}
      </div>
    </article>
  );
}

export function GameCardSkeleton({ aspect = "16/10" }: { aspect?: "16/10" | "4/3" }) {
  return (
    <div aria-hidden>
      <div className={cn("skeleton rounded-[var(--radius-card)]", aspect === "4/3" ? "aspect-[4/3]" : "aspect-[16/10]")} />
      <div className="skeleton mt-3 h-4 w-2/3 rounded" />
      <div className="skeleton mt-2 h-3 w-1/3 rounded" />
    </div>
  );
}
