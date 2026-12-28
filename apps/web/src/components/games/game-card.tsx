"use client";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import type { GameCard as Game } from "@/lib/types";
import { cn, formatNumber } from "@/lib/format";
import { useFavorite, useFavoriteSlugs } from "@/lib/hooks";
import { GameCard as BaseCard, GameCardSkeleton as BaseSkeleton } from "@/components/ui/game-card";
import { useViewer } from "./use-viewer";

/** Plain artwork box (16:10) for places that need the picture without the card. */
export function GameThumb({ game, className, eager = false }: { game: Pick<Game, "thumbnailUrl" | "title" | "accentColor">; className?: string; eager?: boolean }) {
  return (
    <div className={cn("relative aspect-[16/10] overflow-hidden bg-card", className)} style={{ backgroundColor: `${game.accentColor}1f` }}>
      {game.thumbnailUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={game.thumbnailUrl} alt={`${game.title} artwork`} loading={eager ? "eager" : "lazy"} decoding="async" data-art-zoom
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]" />
      )}
    </div>
  );
}

/** Heart toggle drawn over a card's artwork. Signed-out players are sent to log in. */
/** `onDark`: translucent style for use over artwork (e.g. the home billboard). */
export function FavoriteButton({ slug, title, className, onDark = false }: { slug: string; title?: string; className?: string; onDark?: boolean }) {
  const { me, loading } = useViewer();
  const { data: favs } = useFavoriteSlugs(!!me);
  const fav = useFavorite(slug);
  const router = useRouter();
  const on = favs?.has(slug) ?? false;
  const name = title ? ` ${title}` : "";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (loading) return; // auth state not known yet; don't bounce a signed-in user to /login
        if (!me) return router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        fav.mutate(!on);
      }}
      disabled={fav.isPending}
      aria-pressed={on}
      aria-label={on ? `Remove${name} from favourites` : `Save${name} to favourites`}
      className={cn("grid h-9 w-9 place-items-center rounded-full transition-[color,opacity,background-color] duration-150 pointer-coarse:h-11 pointer-coarse:w-11",
        onDark ? "border border-white/20 bg-white/10 backdrop-blur-sm hover:bg-white/15" : "bg-white/95 shadow-[var(--shadow-card)] hover:bg-white",
        on ? "text-[#ff5a4a]" : onDark ? "text-white" : "text-[#15161a]/70 hover:text-[#15161a]", className)}
    >
      <Heart size={16} fill={on ? "currentColor" : "none"} aria-hidden />
    </button>
  );
}

/** Catalogue card: the kit GameCard plus a favourite toggle. One meta line: category, then plays when there are any. */
export function GameCard({ game, size = "md", meta, aspect }: { game: Game; size?: "md" | "lg"; meta?: string; aspect?: "16/10" | "4/3" }) {
  const line = meta ?? [game.category?.name ?? "Game", game.multiplayer ? "online" : null, game.playCount > 0 ? `${formatNumber(game.playCount)} ${game.playCount === 1 ? "play" : "plays"}` : null].filter(Boolean).join(" · ");
  return (
    <div className={cn("group/fav relative min-w-0", size === "lg" ? "w-[280px] sm:w-[320px]" : "w-full")}>
      <BaseCard game={game} meta={line} aspect={aspect} />
      <FavoriteButton slug={game.slug} title={game.title}
        className="absolute right-2 top-2 z-[3] pointer-fine:opacity-0 pointer-fine:focus-visible:opacity-100 pointer-fine:aria-pressed:opacity-100 pointer-fine:group-hover/fav:opacity-100
          pointer-coarse:h-8 pointer-coarse:w-8 pointer-coarse:border pointer-coarse:border-white/15 pointer-coarse:bg-black/50 pointer-coarse:shadow-none pointer-coarse:backdrop-blur-sm pointer-coarse:not-aria-pressed:text-white
          before:absolute before:-inset-2 before:content-['']" />
    </div>
  );
}

export function GameCardSkeleton() {
  return <BaseSkeleton />;
}
