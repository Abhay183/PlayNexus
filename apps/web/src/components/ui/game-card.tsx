import Link from "next/link";
import type { ReactNode } from "react";
import { Play, Star } from "lucide-react";
import type { GameCard as Game } from "@/lib/types";
import { cn, formatNumber } from "@/lib/format";
import { demoFor } from "@/lib/demo-videos";
import { HoverPreview } from "./hover-preview";

export type GameCardGame = Pick<Game, "slug" | "title" | "thumbnailUrl" | "accentColor"> & {
  category?: Game["category"]; moduleKey?: string; rating?: number | null; playCount?: number; multiplayer?: boolean;
};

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
 * The one game tile (store style): artwork that plays a real gameplay clip on hover, then the title and one
 * meta line (genre, or what `meta` says) with the rating on the right. The tile opens the game's page; the
 * round Play button starts the game. Server-safe: the only client part is the hover preview.
 * For the catalogue card with favourites use components/games/game-card.
 */
export function GameCard({ game, meta, aspect = "16/10", className, titleAs: T = "h3", eager = false, size = "md" }: {
  game: GameCardGame; meta?: ReactNode; aspect?: "16/10" | "4/3"; className?: string; titleAs?: "h2" | "h3" | "p"; eager?: boolean; size?: "sm" | "md" | "lg";
}) {
  const line = meta ?? game.category?.name;
  const demo = demoFor(game.moduleKey);
  return (
    <article data-preview-zone className={cn("group relative flex min-w-0 flex-col", className)}>
      <div className={cn("relative overflow-hidden rounded-[var(--radius-card)] bg-bg-2 shadow-[var(--shadow-card)] ring-1 ring-inset ring-fg/[0.07] transition-[box-shadow,transform] duration-300 ease-out group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-lift)] group-hover:ring-fg/20", aspect === "4/3" ? "aspect-[4/3]" : "aspect-[16/10]")}
        style={{ backgroundColor: `${game.accentColor}22` }}>
        {game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={game.thumbnailUrl} alt="" loading={eager ? "eager" : "lazy"} decoding="async" data-art-zoom
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]" />
        )}
        {demo && <HoverPreview src={demo.src} />}
        {game.multiplayer && (
          <span className="absolute left-2 top-2 z-[2] inline-flex items-center gap-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm"><span className="h-1.5 w-1.5 rounded-full bg-[#3ddc97]" aria-hidden />Online</span>
        )}
        <Link href={`/play/${game.slug}`} aria-label={`Play ${game.title}`}
          className="absolute bottom-2.5 right-2.5 z-[3] grid h-10 w-10 place-items-center rounded-full bg-accent text-accent-ink shadow-[var(--shadow-lift)] opacity-0 transition-[opacity,transform] duration-200 ease-out translate-y-1 hover:bg-accent-hover focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 pointer-coarse:translate-y-0 pointer-coarse:opacity-100">
          <Play size={15} fill="currentColor" className="translate-x-px" aria-hidden />
        </Link>
      </div>
      <div className="flex items-start gap-2 pt-2.5">
        <div className="min-w-0 flex-1">
          <T className={cn("truncate font-display font-semibold leading-snug tracking-[-0.01em]", size === "lg" ? "text-lg" : size === "sm" ? "text-sm" : "text-[0.9375rem]")}>
            <Link href={`/games/${game.slug}`} className="outline-none transition-colors after:absolute after:inset-0 after:z-[2] after:rounded-[var(--radius-card)] group-hover:text-accent focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent">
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
        {game.rating != null && game.rating > 0 && (
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[0.8125rem] font-semibold tabular-nums text-fg/90" aria-label={`Rated ${game.rating.toFixed(1)} out of 5`}>
            <Star size={12} fill="currentColor" className="text-sun" aria-hidden />{game.rating.toFixed(1)}
          </span>
        )}
        {(game.rating == null || game.rating <= 0) && game.playCount != null && game.playCount > 0 && !meta && (
          <span className="mt-0.5 shrink-0 text-[0.8125rem] tabular-nums text-subtle">{formatNumber(game.playCount)} {game.playCount === 1 ? "play" : "plays"}</span>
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
