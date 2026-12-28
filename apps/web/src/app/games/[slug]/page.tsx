import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Play, Star, Users } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { bailOutOfStaticOnOutage, publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { GameCard, GameDetail } from "@/lib/types";
import { difficultyLabel, formatNumber, siteUrl } from "@/lib/format";
import { LinkButton } from "@/components/ui/button";
import { ControlsTable, GameGuideFull, PlainControls } from "@/components/games/game-guide";
import { guideFor } from "@/lib/game-guides";
import { GameThumb } from "@/components/games/game-card";
import { toyClass } from "@/components/ui/game-card";
import { GameDemo } from "@/components/games/game-demo";
import { StickyPlayBar } from "@/components/games/sticky-play-bar";
import { demoFor } from "@/lib/demo-videos";
import { GameRail } from "@/components/games/game-rail";
import { FavoriteToggle, ReportGame, ShareButton } from "@/components/games/game-actions";
import { PersonalBest } from "@/components/games/personal-best";
import { Reviews } from "@/components/games/reviews";
import { LeaderboardTable } from "@/components/leaderboard-table";

// ISR: rendered on first request per game, then served from cache. The request is anonymous (no cookie), so
// `viewer` is always null here – the player's own best score is loaded client-side by <PersonalBest />.
export const revalidate = 120;
export function generateStaticParams() { return []; }

async function getGame(slug: string): Promise<GameDetail | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  try {
    return await api<GameDetail>(`/games/${slug}`, { revalidate: REVALIDATE.catalogue, tags: [TAGS.games] });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    await bailOutOfStaticOnOutage();
    throw e;
  }
}

export async function generateMetadata({ params }: PageProps<"/games/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const g = await getGame(slug).catch(() => null);
  if (!g) return { title: "Game not found" };
  return {
    title: `${g.title} – Play Free Online`,
    description: g.shortDescription,
    alternates: { canonical: `/games/${g.slug}` },
    openGraph: { title: `${g.title} | PlayNexus`, description: g.shortDescription, url: `/games/${g.slug}`, type: "website" },
  };
}

const H2 = "mb-4 font-display text-[1.75rem] font-semibold leading-none";

export default async function GameDetailPage({ params }: PageProps<"/games/[slug]">) {
  const { slug } = await params;
  const g = await getGame(slug);
  if (!g) notFound();
  const similar = (await publicGet<GameCard[]>(`/games/${slug}/similar`, REVALIDATE.catalogue, [TAGS.games])) ?? [];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: g.title,
    description: g.description,
    url: `${siteUrl()}/games/${g.slug}`,
    image: g.thumbnailUrl ? `${siteUrl()}${g.thumbnailUrl}` : undefined,
    genre: g.categories.map((c) => c.name),
    playMode: g.multiplayer ? ["SinglePlayer", "MultiPlayer"] : "SinglePlayer",
    gamePlatform: "Web browser",
    applicationCategory: "Game",
    offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
    ...(g.rating !== null ? { aggregateRating: { "@type": "AggregateRating", ratingValue: g.rating, ratingCount: g.ratingCount, bestRating: 5, worstRating: 1 } } : {}),
  };

  const s = g.stats;
  const demo = demoFor(g.moduleKey);
  const modes = [g.singlePlayer && "Single player", g.multiplayer && "Online multiplayer"].filter(Boolean).join(" and ");
  const inputs = [g.supportsKeyboard && "keyboard", g.supportsTouch && "touch screens"].filter(Boolean).join(" and ");
  const guide = guideFor(g.slug);
  const facts: [string, string][] = [
    ["Genre", g.categories.map((c) => c.name).join(", ") || "–"],
    ["Difficulty", difficultyLabel[g.difficulty]],
    ["Players", modes || "–"],
    ["Works with", inputs ? inputs[0].toUpperCase() + inputs.slice(1) : "–"],
     ];

  return (
    <div className="relative">
      {/* Store-page backdrop: the game's own art, heavily blurred, fading into the page. Decorative only. */}
      {g.thumbnailUrl && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[34rem] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={g.thumbnailUrl} alt="" className="h-full w-full scale-110 object-cover opacity-25 blur-3xl" />
          <div className="absolute inset-0 bg-gradient-to-b from-bg/40 via-bg/80 to-bg" />
        </div>
      )}
    <div className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
      {/* JSON-LD is built from our own DB values; escape "<" to avoid breaking out of the script tag. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav className="mb-5 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Games</Link>
        {g.category && <> <span aria-hidden>/</span> <Link href={`/categories/${g.category.slug}`} className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">{g.category.name}</Link></>}
        {" "}<span aria-hidden>/</span> <span aria-current="page" className="text-fg">{g.title}</span>
      </nav>

      <header className="mb-6">
        <h1 className="font-display text-[2.125rem] font-bold leading-[1.05] tracking-[-0.025em] sm:text-[2.75rem]">{g.title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
          {g.rating !== null
            ? <span className="inline-flex items-center gap-1 text-fg"><Star size={14} className="text-sun" fill="currentColor" aria-hidden /> <span className="font-semibold tabular-nums">{g.rating.toFixed(1)}</span> <span className="text-muted">({g.ratingCount} {g.ratingCount === 1 ? "rating" : "ratings"})</span></span>
            : <span>No ratings yet</span>}
          {s.plays > 0 && <><span aria-hidden>·</span><span><span className="tabular-nums text-fg">{formatNumber(s.plays)}</span> {s.plays === 1 ? "play" : "plays"}</span></>}
          <span aria-hidden>·</span>
          {g.categories.map((c) => <Link key={c.slug} href={`/categories/${c.slug}`} className={`rounded-md px-2 py-0.5 text-xs font-semibold transition-colors hover:bg-fg/[0.1] ${toyClass(c.slug)}`}>{c.name}</Link>)}
        </p>
      </header>

      <StickyPlayBar watchId="game-actions" slug={g.slug} title={g.title} thumbnailUrl={g.thumbnailUrl} singlePlayer={g.singlePlayer} multiplayer={g.multiplayer} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-10">
        <div className="min-w-0">
          {demo ? <GameDemo demo={demo} slug={g.slug} title={g.title} /> : (
            <Link href={`/play/${g.slug}`} className="group relative block overflow-hidden rounded-2xl border border-line bg-card" aria-label={`Play ${g.title}`}>
              <GameThumb game={g} eager />
              <span className="absolute bottom-3 left-3 grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-ink transition-transform duration-150 group-hover:scale-110" aria-hidden>
                <Play size={18} fill="currentColor" />
              </span>
            </Link>
          )}

          {/* Small screens: the buy box sits beside the page on desktop only, so its actions come here. */}
          <div id="game-actions" className="mt-4 grid grid-cols-2 gap-2 lg:hidden">
            {g.singlePlayer && !demo && <LinkButton href={`/play/${g.slug}`} size="lg" className="col-span-2 w-full"><Play size={18} fill="currentColor" aria-hidden /> Play now</LinkButton>}
            {g.multiplayer && <LinkButton href={`/multiplayer?game=${g.slug}`} size="lg" className="col-span-2 w-full" variant={g.singlePlayer ? "secondary" : "primary"}><Users size={18} aria-hidden /> Play online</LinkButton>}
            <FavoriteToggle slug={g.slug} />
            <ShareButton title={g.title} />
            <div className="col-span-2"><PersonalBest slug={g.slug} /></div>
          </div>

      <nav aria-label="On this page" className="sticky top-16 z-10 -mx-4 mt-8 overflow-x-auto border-b border-line bg-bg/95 px-4 backdrop-blur-sm sm:mx-0 sm:px-0">
        <ul className="flex gap-6 whitespace-nowrap text-sm">
          {[["about", "About"], ["how-to-play", "How to play"], ["controls", "Controls"], ["leaderboard", "Leaderboard"], ["reviews-section", "Reviews"]].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center text-muted transition-colors hover:text-fg">{label}</a></li>
          ))}
        </ul>
      </nav>

      <div className="space-y-14 pt-10">
        <section id="about" aria-labelledby="about-h" className="scroll-mt-32">
          <h2 id="about-h" className={H2}>About this game</h2>
          <p className="max-w-prose text-[1.0625rem] leading-relaxed text-fg/90">{g.shortDescription}</p>
          <p className="mt-4 max-w-prose leading-relaxed text-muted">{g.description}</p>
        </section>

        <section id="how-to-play" aria-labelledby="how-h" className="scroll-mt-32">
          <h2 id="how-h" className={H2}>How to play</h2>
          {guide ? <GameGuideFull guide={guide} /> : <p className="max-w-prose leading-relaxed text-fg/90">{g.instructions}</p>}
        </section>

        {(guide?.controls.length || g.controls.length > 0) && (
          <section id="controls" aria-labelledby="controls-h" className="scroll-mt-32">
            <h2 id="controls-h" className={H2}>Controls</h2>
            <p className="-mt-2 mb-4 text-sm text-muted">{inputs ? `Works with ${inputs}.` : null}{g.singlePlayer ? " On phones, Play opens the game full screen." : ""}</p>
            {guide ? <ControlsTable controls={guide.controls} /> : <PlainControls controls={g.controls} />}
          </section>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-14">
          <section id="leaderboard" aria-labelledby="lb-h" className="min-w-0 scroll-mt-32">
            <h2 id="lb-h" className={H2}>Leaderboard</h2>
            <LeaderboardTable source={g.slug} compact />
          </section>
          <div id="reviews-section" className="min-w-0 scroll-mt-32 space-y-12">
            <Reviews slug={g.slug} />
            <ReportGame slug={g.slug} />
          </div>
        </div>
      </div>

        </div>

        {/* Buy box: everything needed to start playing, kept in view while the page scrolls. */}
        <aside className="hidden lg:col-start-2 lg:row-start-1 lg:block" aria-label="Play this game">
          <div className="space-y-4 lg:sticky lg:top-20">
            <div className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-card)]">
              <p className="text-sm font-semibold text-mint">Free · plays in your browser</p>
              <div className="mt-3 grid gap-2">
                {g.singlePlayer && <LinkButton href={`/play/${g.slug}`} size="lg" className="w-full"><Play size={18} fill="currentColor" aria-hidden /> Play now</LinkButton>}
                {g.multiplayer && <LinkButton href={`/multiplayer?game=${g.slug}`} size="lg" className="w-full" variant={g.singlePlayer ? "secondary" : "primary"}><Users size={18} aria-hidden /> Play online</LinkButton>}
              </div>
              <div className="mt-2 flex flex-wrap gap-2 [&>*]:flex-1">
                <FavoriteToggle slug={g.slug} />
                <ShareButton title={g.title} />
              </div>
              <PersonalBest slug={g.slug} />
            </div>

            {s.plays > 0 && (
              <dl className="grid grid-cols-2 gap-2">
                {([
                  ["Plays", formatNumber(s.plays), undefined],
                  ["Players", formatNumber(s.uniquePlayers), "signed in"],
                  ["Saved by", formatNumber(s.favorites), undefined],
                  ["Top score", s.topScore ? formatNumber(s.topScore.score) : "–", s.topScore ? `by ${s.topScore.username}` : undefined],
                ] as [string, string, string | undefined][]).map(([k, v, hint]) => (
                  <div key={k} className="rounded-xl border border-line bg-card px-3.5 py-3">
                    <dt className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-subtle">{k}</dt>
                    <dd className="mt-1 font-display text-xl font-bold tabular-nums leading-none">{v}</dd>
                    {hint && <dd className="mt-1 truncate text-xs text-muted">{hint}</dd>}
                  </div>
                ))}
              </dl>
            )}

            <dl className="divide-y divide-line rounded-2xl border border-line bg-card text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>

      {similar.length > 0 && <div className="mt-14"><GameRail title="If you like this one" games={similar.filter((x) => x.slug !== g.slug)} /></div>}
    </div>
    </div>
  );
}
