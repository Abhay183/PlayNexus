import Link from "next/link";
import type { ReactNode } from "react";
import { Play } from "lucide-react";
import type { GameCard as Game } from "@/lib/types";
import { cn } from "@/lib/format";

export type GameCardGame = Pick<Game, "slug" | "title" | "thumbnailUrl" | "accentColor"> & { category?: Game["category"] };

/**
 * The one game tile: artwork (16:10 or 4:3), title, ONE meta line. The card opens the game's page;
 * a Play button (amber) appears on hover/focus – always visible on touch screens – and starts the game.
 * Server-safe (no hooks). For the catalogue card with favourites use components/games/game-card.
 */
export function GameCard({ game, meta, aspect = "16/10", className, titleAs: T = "h3", eager = false, size = "md" }: {
  game: GameCardGame; meta?: ReactNode; aspect?: "16/10" | "4/3"; className?: string; titleAs?: "h2" | "h3" | "p"; eager?: boolean; size?: "sm" | "md" | "lg";
}) {
  const line = meta ?? game.category?.name;
  return (
    <article className={cn("group relative flex min-w-0 flex-col", className)}>
      <div className={cn("relative overflow-hidden rounded-md border border-line bg-card transition-colors duration-150 group-hover:border-line-strong", aspect === "4/3" ? "aspect-[4/3]" : "aspect-[16/10]")}
        style={{ backgroundColor: `${game.accentColor}1f` }}>
        {game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={game.thumbnailUrl} alt="" loading={eager ? "eager" : "lazy"} decoding="async" data-art-zoom
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]" />
        )}
        <Link href={`/play/${game.slug}`} aria-label={`Play ${game.title}`}
          className="absolute bottom-2 right-2 z-[2] inline-flex h-9 items-center gap-1.5 rounded bg-accent px-3 text-sm font-semibold text-accent-ink opacity-0 transition-opacity duration-150 ease-out hover:bg-[#ffc233] focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:h-10 pointer-coarse:opacity-100 pointer-coarse:px-2.5">
          <Play size={14} fill="currentColor" aria-hidden /><span className="pointer-coarse:sr-only">Play</span>
        </Link>
      </div>
      <T className={cn("mt-2 truncate font-semibold leading-snug", size === "lg" ? "text-lg" : size === "sm" ? "text-sm" : "text-[0.9375rem]")}>
        <Link href={`/games/${game.slug}`} className="outline-none after:absolute after:inset-0 after:z-[1] after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent hover:text-accent">
          {game.title}
        </Link>
      </T>
      {line && <p className="truncate text-xs text-muted">{line}</p>}
    </article>
  );
}

export function GameCardSkeleton({ aspect = "16/10" }: { aspect?: "16/10" | "4/3" }) {
  return (
    <div aria-hidden>
      <div className={cn("skeleton rounded-md", aspect === "4/3" ? "aspect-[4/3]" : "aspect-[16/10]")} />
      <div className="skeleton mt-2 h-4 w-2/3 rounded" />
      <div className="skeleton mt-1.5 h-3 w-1/3 rounded" />
    </div>
  );
}
