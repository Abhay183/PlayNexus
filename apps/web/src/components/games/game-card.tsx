"use client";
import Link from "next/link";
import { Heart, Play, Star, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import type { GameCard as Game } from "@/lib/types";
import { cn, formatNumber } from "@/lib/format";
import { useFavorite, useFavoriteSlugs, useMe } from "@/lib/hooks";

export function GameThumb({ game, className }: { game: Pick<Game, "thumbnailUrl" | "title" | "accentColor">; className?: string }) {
  return (
    <div className={cn("relative aspect-[16/10] overflow-hidden bg-bg-2", className)} style={{ backgroundColor: `${game.accentColor}22` }}>
      {game.thumbnailUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={game.thumbnailUrl} alt={`${game.title} artwork`} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.07]" />
      )}
    </div>
  );
}

export function FavoriteButton({ slug, className }: { slug: string; className?: string }) {
  const { data: me, isLoading: meLoading } = useMe();
  const { data: favs } = useFavoriteSlugs(!!me);
  const fav = useFavorite(slug);
  const router = useRouter();
  const on = favs?.has(slug) ?? false;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (meLoading) return; // auth state not known yet; don't bounce a signed-in user to /login
        if (!me) return router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        fav.mutate(!on);
      }}
      disabled={fav.isPending}
      aria-pressed={on}
      aria-label={on ? "Remove from favorites" : "Add to favorites"}
      className={cn("grid h-8 w-8 place-items-center rounded-full bg-bg/70 backdrop-blur transition-colors hover:bg-bg", on ? "text-danger" : "text-fg/80 hover:text-fg", className)}
    >
      <Heart size={15} fill={on ? "currentColor" : "none"} />
    </button>
  );
}

const DIFF_DOT = { EASY: "bg-success", NORMAL: "bg-warning", HARD: "bg-danger" } as const;

export function GameCard({ game, size = "md" }: { game: Game; size?: "md" | "lg" }) {
  const accent = game.accentColor || "#805CFF";
  return (
    <article
      className={cn("group relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-card/80 transition-all duration-300 ease-out hover:-translate-y-1.5 hover:border-white/15 hover:bg-card focus-within:border-white/20", size === "lg" ? "w-[300px] sm:w-[340px]" : "w-full")}
      style={{ ["--accent" as string]: accent }}
    >
      {/* Accent glow on hover */}
      <div className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ boxShadow: `0 18px 44px -14px ${accent}88, inset 0 0 0 1px ${accent}55` }} aria-hidden />
      <Link href={`/games/${game.slug}`} className="absolute inset-0 z-[1] rounded-2xl" aria-label={`${game.title} – details`} />
      <div className="relative">
        <GameThumb game={game} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/10 opacity-70 transition-opacity duration-300 group-hover:opacity-90" />
        <div className="absolute left-2.5 top-2.5 z-[2] flex gap-1.5">
          {game.multiplayer && <span className="inline-flex items-center gap-1 rounded-full bg-cyan px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-bg shadow"><Users size={11} /> Online</span>}
          {game.featured && <span className="rounded-full bg-violet px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow">Featured</span>}
        </div>
        <FavoriteButton slug={game.slug} className="absolute right-2.5 top-2.5 z-[2] opacity-90 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 sm:aria-pressed:opacity-100" />
        <Link
          href={`/play/${game.slug}`}
          className="absolute left-1/2 top-1/2 z-[2] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 scale-75 place-items-center rounded-full bg-white/15 text-white opacity-0 shadow-xl ring-1 ring-white/30 backdrop-blur-md transition-all duration-300 hover:scale-110 hover:bg-white/25 group-hover:scale-100 group-hover:opacity-100 focus-visible:scale-100 focus-visible:opacity-100"
          aria-label={`Play ${game.title} now`}
        >
          <Play size={22} fill="currentColor" className="ml-0.5" />
        </Link>
      </div>
      <div className="flex flex-1 flex-col gap-1 px-3.5 pb-3.5 pt-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 font-display text-[15px] font-semibold tracking-tight">{game.title}</h3>
          {game.rating !== null && (
            <span className="flex shrink-0 items-center gap-0.5 pt-0.5 text-xs font-semibold text-warning" title={`${game.rating} from ${game.ratingCount} ratings`}>
              <Star size={12} fill="currentColor" /> {game.rating.toFixed(1)}
            </span>
          )}
        </div>
        <p className="line-clamp-1 text-xs text-muted">{game.shortDescription}</p>
        <div className="mt-auto flex items-center gap-2 pt-2 text-[11px] text-muted">
          <span className="flex items-center gap-1.5 truncate"><span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DIFF_DOT[game.difficulty])} title={`Difficulty: ${game.difficulty.toLowerCase()}`} />{game.category?.name ?? "Game"}</span>
          {game.playCount > 0 && <span className="ml-auto flex shrink-0 items-center gap-1"><Play size={10} fill="currentColor" /> {formatNumber(game.playCount)}</span>}
        </div>
      </div>
    </article>
  );
}

export function GameCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-card">
      <div className="skeleton aspect-[16/10]" />
      <div className="space-y-2 p-3.5">
        <div className="skeleton h-4 w-2/3 rounded" />
        <div className="skeleton h-3 w-full rounded" />
        <div className="skeleton h-3 w-1/2 rounded" />
      </div>
    </div>
  );
}
