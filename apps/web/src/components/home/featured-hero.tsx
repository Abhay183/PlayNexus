"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";
import { LinkButton } from "@/components/ui/button";

const INTERVAL_MS = 7000;

/**
 * Featured games, one at a time. The server picks the list and the starting game (it changes daily);
 * the client moves to the next game every few seconds. Rotation pauses while the pointer or keyboard
 * focus is inside, while the tab is hidden, and never runs for people who prefer reduced motion.
 * Every fact shown comes from the game record.
 */
export function FeaturedHero({ games, start = 0 }: { games: GameCard[]; start?: number }) {
  const [i, setI] = useState(start % Math.max(1, games.length));
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const focusInside = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (games.length < 2 || paused || reduced) return;
    const t = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % games.length); }, INTERVAL_MS);
    return () => window.clearInterval(t);
  }, [games.length, paused, reduced, i]);

  const go = useCallback((n: number) => setI(((n % games.length) + games.length) % games.length), [games.length]);
  const game = games[i];
  if (!game) return null;
  const facts = [
    game.category?.name,
    difficultyLabel[game.difficulty],
    game.multiplayer && game.singlePlayer ? "Solo or online" : game.multiplayer ? "Online multiplayer" : "Single player",
    game.playCount > 0 ? `${formatNumber(game.playCount)} plays` : null,
  ].filter(Boolean);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured games"
      className="border-b border-line pb-8 pt-6 lg:pb-10 lg:pt-10"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => { if (!focusInside.current) setPaused(false); }}
      onFocus={() => { focusInside.current = true; setPaused(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { focusInside.current = false; setPaused(false); } }}
    >
      <div key={game.slug} className="grid gap-6 motion-safe:animate-[hero-in_300ms_ease-out] md:grid-cols-[1.45fr_1fr] md:items-center md:gap-10" aria-live={paused ? "polite" : "off"}>
        <Link href={`/play/${game.slug}`} tabIndex={-1} aria-hidden className="group relative -mx-4 block overflow-hidden sm:mx-0 sm:rounded-md sm:border sm:border-line" style={{ backgroundColor: `${game.accentColor}22` }}>
          <div className="aspect-[16/10]">
            {game.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={game.thumbnailUrl} alt="" fetchPriority={i === start ? "high" : "auto"} data-art-zoom className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]" />
            )}
          </div>
        </Link>
        <div className="min-w-0 md:pb-1">
          <p className="text-sm font-semibold text-accent">Featured</p>
          <h1 className="mt-2 font-display text-[3rem] font-bold leading-[0.95] sm:text-[4rem]">{game.title}</h1>
          <p className="mt-4 max-w-prose text-[1.0625rem] leading-relaxed text-fg/85">{game.shortDescription}</p>
          <p className="mt-4 text-sm text-muted">{facts.join(" · ")}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <LinkButton href={`/play/${game.slug}`} size="lg"><Play size={18} fill="currentColor" aria-hidden /> Play</LinkButton>
            <LinkButton href={`/games/${game.slug}`} size="lg" variant="secondary">About this game</LinkButton>
          </div>
        </div>
      </div>

      {games.length > 1 && (
        <div role="tablist" aria-label="Choose a featured game" className="mt-4 grid gap-2 sm:mt-6" style={{ gridTemplateColumns: `repeat(${games.length}, minmax(0, 1fr))` }}
          onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); } }}>
          {games.map((g, n) => {
            const on = n === i;
            return (
              <button
                key={g.slug}
                type="button"
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => go(n)}
                className={cn("group relative min-h-11 overflow-hidden text-left transition-colors duration-150 sm:rounded sm:border", on ? "sm:border-line-strong sm:bg-card" : "sm:border-line sm:bg-bg-2 sm:hover:bg-card")}
              >
                <span className="hidden items-center gap-3 px-3 py-2 sm:flex">
                  {g.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.thumbnailUrl} alt="" loading="lazy" className="hidden h-8 w-12 shrink-0 rounded-sm object-cover sm:block" />
                  )}
                  <span className={cn("truncate text-sm font-semibold", on ? "text-fg" : "text-muted group-hover:text-fg")}>{g.title}</span>
                </span>
                <span className="sr-only sm:hidden">{g.title}</span>
                {/* Progress line: fills over the interval for the active game; static when paused or reduced motion. */}
                <span className="absolute inset-x-0 bottom-4 h-1 rounded-full bg-line sm:bottom-0 sm:h-0.5 sm:rounded-none" aria-hidden>
                  {on && (
                    <span
                      key={`${g.slug}-${paused || reduced ? "still" : "run"}`}
                      className={cn("block h-full bg-accent", paused || reduced ? "w-full" : "w-0 animate-[hero-progress_linear_forwards]")}
                      style={paused || reduced ? undefined : { animationDuration: `${INTERVAL_MS}ms` }}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
