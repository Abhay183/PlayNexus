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
    game.playCount > 0 ? `${formatNumber(game.playCount)} ${game.playCount === 1 ? "play" : "plays"}` : null,
  ].filter(Boolean);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured games"
      className="mt-6 grid gap-4 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => { if (!focusInside.current) setPaused(false); }}
      onFocus={() => { focusInside.current = true; setPaused(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { focusInside.current = false; setPaused(false); } }}
    >
      {/* Feature: the artwork fills the panel; text sits on a dark gradient, so it is white in both themes. */}
      <div key={game.slug} className="relative isolate -mx-4 overflow-hidden bg-[#111214] motion-safe:animate-[hero-in_300ms_ease-out] sm:mx-0 sm:rounded-2xl" aria-live={paused ? "polite" : "off"}>
        <div className="relative aspect-[16/9] lg:aspect-auto lg:h-full lg:min-h-[27rem]" style={{ backgroundColor: `${game.accentColor}55` }}>
          {game.thumbnailUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={game.thumbnailUrl} alt="" fetchPriority={i === start ? "high" : "auto"} className="absolute inset-0 h-full w-full object-cover" />
          )}
          {/* Two shades: from the bottom (under the text) and from the left (behind the title on wide screens). */}
          <div className="absolute inset-0 hidden bg-[linear-gradient(to_top,rgb(10_10_12/0.94)_0%,rgb(10_10_12/0.6)_40%,rgb(10_10_12/0)_72%)] sm:block" aria-hidden />
          <div className="absolute inset-0 hidden bg-[linear-gradient(to_right,rgb(10_10_12/0.8)_0%,rgb(10_10_12/0.45)_45%,rgb(10_10_12/0)_75%)] sm:block" aria-hidden />
        </div>
        {/* Phones: text below the artwork. Wider screens: over it, on the shade. */}
        <div className="relative px-4 pb-6 pt-4 text-white sm:absolute sm:inset-x-0 sm:bottom-0 sm:p-8 lg:p-10">
          <p className="text-[0.8125rem] font-medium uppercase tracking-[0.12em] text-white/70">Featured today</p>
          <h1 className="mt-2 font-display text-[2.25rem] font-bold leading-[1] tracking-[-0.025em] sm:text-5xl lg:text-[3.5rem]">{game.title}</h1>
          <p className="mt-3 line-clamp-2 max-w-xl text-[0.9375rem] leading-relaxed text-white/80 sm:text-base">{game.shortDescription}</p>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <LinkButton href={`/play/${game.slug}`} size="lg" className="bg-white text-[#111214] hover:bg-white/90 active:bg-white/80"><Play size={17} fill="currentColor" aria-hidden /> Play now</LinkButton>
            <Link href={`/games/${game.slug}`} className="text-[0.9375rem] font-semibold text-white/90 underline decoration-white/35 underline-offset-4 transition-colors hover:text-white hover:decoration-white">How to play</Link>
            <p className="hidden text-sm text-white/60 sm:block">{facts.join("  ·  ")}</p>
          </div>
        </div>
      </div>

      {games.length > 1 && (
        <div role="tablist" aria-label="Choose a featured game" aria-orientation="vertical"
          className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0 lg:flex-col lg:gap-1 lg:overflow-visible"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
            else if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
          }}>
          <p className="hidden px-3 pb-1 text-[0.8125rem] font-medium text-subtle lg:block">On the shelf today</p>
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
                className={cn("relative flex w-56 shrink-0 items-center gap-3 overflow-hidden rounded-xl p-2 text-left transition-colors duration-150 lg:w-auto",
                  on ? "bg-card ring-1 ring-line" : "hover:bg-fg/[0.04]")}
              >
                {g.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.thumbnailUrl} alt="" loading="lazy" className="h-12 w-20 shrink-0 rounded-lg object-cover" />
                )}
                <span className="min-w-0">
                  <span className={cn("block truncate text-[0.9375rem] font-semibold", on ? "text-fg" : "text-fg/80")}>{g.title}</span>
                  <span className="block truncate text-xs text-muted">{g.category?.name ?? "Game"}</span>
                </span>
                {/* Progress line: fills over the interval for the active game; static when paused or reduced motion. */}
                {on && (
                  <span className="absolute inset-x-2 bottom-0 h-[2px] overflow-hidden rounded-full bg-fg/10" aria-hidden>
                    <span
                      key={`${g.slug}-${paused || reduced ? "still" : "run"}`}
                      className={cn("block h-full bg-accent", paused || reduced ? "w-full" : "w-0 animate-[hero-progress_linear_forwards]")}
                      style={paused || reduced ? undefined : { animationDuration: `${INTERVAL_MS}ms` }}
                    />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
