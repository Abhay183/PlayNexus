"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Info, Play, Star, Users } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";
import { demoFor } from "@/lib/demo-videos";
import { LinkButton } from "@/components/ui/button";
import { FavoriteButton } from "@/components/games/game-card";

const INTERVAL_MS = 9000;

/** Autoplaying video is a desktop, full-motion, normal-bandwidth treat; everyone else gets the still artwork. */
function videoAllowed() {
  const h = document.documentElement.dataset;
  if (h.motion === "reduce" || h.bandwidth === "low") return false;
  if (h.motion !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !c?.saveData && window.matchMedia("(min-width: 768px)").matches;
}

/**
 * Store billboard: the featured game fills the stage, playing its real gameplay clip behind the title, with
 * the queue of other featured games alongside. The server picks the list and the starting game (it changes
 * daily); the client moves on every few seconds. Rotation pauses while the pointer or keyboard focus is
 * inside, while the tab is hidden, and never runs for people who prefer reduced motion.
 * Every fact shown comes from the game record.
 */
export function FeaturedHero({ games, start = 0 }: { games: GameCard[]; start?: number }) {
  const [i, setI] = useState(start % Math.max(1, games.length));
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [video, setVideo] = useState(false);
  const [videoReady, setVideoReady] = useState<string | null>(null);
  const focusInside = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => { setReduced(mq.matches); setVideo(videoAllowed()); };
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
  const demo = video ? demoFor(game.moduleKey) : null;
  const facts = [
    game.category?.name,
    difficultyLabel[game.difficulty],
    game.multiplayer && game.singlePlayer ? "Solo or online" : game.multiplayer ? "Online multiplayer" : "Single player",
  ].filter(Boolean);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured games"
      className="relative mt-4 lg:mt-6"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => { if (!focusInside.current) setPaused(false); }}
      onFocus={() => { focusInside.current = true; setPaused(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { focusInside.current = false; setPaused(false); } }}
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_17.5rem] lg:gap-4">
        {/* Stage. Text sits on a dark shade over the artwork, so it is white in both themes. */}
        <div className="relative isolate -mx-4 overflow-hidden bg-[#08090c] sm:mx-0 sm:rounded-2xl sm:ring-1 sm:ring-white/[0.06]" aria-live={paused ? "polite" : "off"}>
          <div key={game.slug} className="relative aspect-[16/9] motion-safe:animate-[hero-in_400ms_ease-out] lg:aspect-auto lg:h-[30rem]" style={{ backgroundColor: `${game.accentColor}40` }}>
            {game.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={game.thumbnailUrl} alt="" fetchPriority={i === start ? "high" : "auto"}
                className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-700", videoReady === game.slug && "opacity-0")} />
            )}
            {demo && (
              <video key={demo.src} src={demo.src} muted loop playsInline autoPlay preload="metadata" aria-hidden
                onPlaying={() => setVideoReady(game.slug)}
                className={cn("absolute inset-0 h-full w-full origin-top scale-[1.14] object-cover object-top transition-opacity duration-700", videoReady === game.slug ? "opacity-100" : "opacity-0")} />
            )}
            <div className="absolute inset-0 hidden bg-[linear-gradient(to_top,rgb(8_9_12/0.96)_0%,rgb(8_9_12/0.55)_42%,rgb(8_9_12/0)_70%)] sm:block" aria-hidden />
            <div className="absolute inset-0 hidden bg-[linear-gradient(to_right,rgb(8_9_12/0.88)_0%,rgb(8_9_12/0.5)_42%,rgb(8_9_12/0)_72%)] sm:block" aria-hidden />
          </div>

          {/* Phones: text under the artwork. Wider screens: over it. */}
          <div className="relative px-4 pb-6 pt-4 text-white sm:absolute sm:inset-x-0 sm:bottom-0 sm:max-w-2xl sm:p-8 lg:p-11">
            <p><span className="inline-flex rounded-md bg-white/[0.12] px-2 py-0.5 text-xs font-semibold text-white/90 backdrop-blur-sm">Featured</span></p>
            <h1 className="mt-3 font-display text-[2.25rem] font-bold leading-[0.98] tracking-[-0.03em] sm:text-5xl lg:text-[3.5rem]">{game.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/75">
              {game.rating != null && game.rating > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-white"><Star size={14} fill="currentColor" className="text-[#f2b72e]" aria-hidden />{game.rating.toFixed(1)}</span>
              )}
              {game.playCount > 0 && <span className="inline-flex items-center gap-1"><Users size={14} aria-hidden />{formatNumber(game.playCount)} {game.playCount === 1 ? "play" : "plays"}</span>}
              {facts.map((f) => <span key={f} className="before:mr-3 before:text-white/35 before:content-['·'] first:before:hidden">{f}</span>)}
            </div>
            <p className="mt-4 line-clamp-2 max-w-xl text-[0.9375rem] leading-relaxed text-white/80 sm:text-base">{game.shortDescription}</p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <LinkButton href={`/play/${game.slug}`} size="lg" className="bg-accent px-7 text-accent-ink hover:bg-accent-hover"><Play size={17} fill="currentColor" aria-hidden /> Play now</LinkButton>
              <LinkButton href={`/games/${game.slug}`} size="lg" variant="secondary" className="border-white/20 bg-white/10 text-white backdrop-blur-sm hover:border-white/35 hover:bg-white/15"><Info size={17} aria-hidden /> Details</LinkButton>
              <FavoriteButton slug={game.slug} title={game.title} onDark className="h-12 w-12 rounded-lg pointer-coarse:h-12 pointer-coarse:w-12" />
            </div>
          </div>

          {/* Progress for the current slide (static when paused or reduced motion). */}
          {games.length > 1 && (
            <span className="absolute inset-x-0 bottom-0 hidden h-[3px] bg-white/10 sm:block" aria-hidden>
              <span key={`${game.slug}-${paused || reduced ? "still" : "run"}`}
                className={cn("block h-full bg-accent", paused || reduced ? "w-full opacity-60" : "w-0 animate-[hero-progress_linear_forwards]")}
                style={paused || reduced ? undefined : { animationDuration: `${INTERVAL_MS}ms` }} />
            </span>
          )}
        </div>

        {games.length > 1 && (
          <div role="tablist" aria-label="Choose a featured game" aria-orientation="vertical"
            className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0 lg:flex-col lg:gap-1.5 lg:overflow-visible"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
              else if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
            }}>
            {games.map((g, n) => {
              const on = n === i;
              return (
                <button key={g.slug} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => go(n)}
                  className={cn("group relative flex w-60 shrink-0 items-center gap-3 overflow-hidden rounded-xl p-2 text-left transition-colors duration-200 lg:w-auto lg:flex-1",
                    on ? "bg-card-hover ring-1 ring-line-strong" : "hover:bg-card")}>
                  {g.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.thumbnailUrl} alt="" loading="lazy" className={cn("h-14 w-[5.5rem] shrink-0 rounded-lg object-cover transition-opacity", on ? "opacity-100" : "opacity-70 group-hover:opacity-100")} />
                  )}
                  <span className="min-w-0">
                    <span className={cn("block truncate text-[0.9375rem] font-semibold", on ? "text-fg" : "text-fg/75")}>{g.title}</span>
                    <span className="block truncate text-xs text-muted">{g.category?.name ?? "Game"}</span>
                  </span>
                  {on && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-accent" aria-hidden />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
