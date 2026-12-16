import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Play, Star, Users } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { bailOutOfStaticOnOutage, publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { GameCard, GameDetail } from "@/lib/types";
import { difficultyLabel, formatNumber, siteUrl } from "@/lib/format";
import { LinkButton } from "@/components/ui/button";
import { StatBlock, StatGroup } from "@/components/ui/primitives";
import { ControlsTable, GameGuideFull, PlainControls } from "@/components/games/game-guide";
import { guideFor } from "@/lib/game-guides";
import { GameThumb } from "@/components/games/game-card";
import { toyClass } from "@/components/ui/game-card";
import { GameDemo } from "@/components/games/game-demo";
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
    ["Price", "Free, in your browser"],
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
      {/* JSON-LD is built from our own DB values; escape "<" to avoid breaking out of the script tag. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav className="mb-4 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Games</Link>
        {g.category && <> <span aria-hidden>/</span> <Link href={`/categories/${g.category.slug}`} className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">{g.category.name}</Link></>}
        {" "}<span aria-hidden>/</span> <span aria-current="page" className="text-fg">{g.title}</span>
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 pb-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-10">
        {demo ? <GameDemo demo={demo} slug={g.slug} title={g.title} /> : (
          <Link href={`/play/${g.slug}`} className="group relative block overflow-hidden rounded-2xl border border-line bg-card" aria-label={`Play ${g.title}`}>
            <GameThumb game={g} eager />
            <span className="absolute bottom-3 left-3 grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-ink transition-transform duration-150 group-hover:scale-110" aria-hidden>
              <Play size={18} fill="currentColor" />
            </span>
          </Link>
        )}

        <div className="min-w-0 lg:pt-2">
          <p className="flex flex-wrap gap-1.5">
            {g.categories.map((c) => <Link key={c.slug} href={`/categories/${c.slug}`} className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors hover:bg-fg/[0.1] ${toyClass(c.slug)}`}>{c.name}</Link>)}
          </p>
          <h1 className="mt-3 font-display text-[2.5rem] font-bold leading-[1.02] tracking-[-0.03em] sm:text-5xl">{g.title}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {g.rating !== null
              ? <span className="inline-flex items-center gap-1 text-fg"><Star size={14} className="text-accent" fill="currentColor" aria-hidden /> <span className="tabular-nums">{g.rating.toFixed(1)}</span> <span className="text-muted">from {g.ratingCount} {g.ratingCount === 1 ? "rating" : "ratings"}</span></span>
              : <span>No ratings yet</span>}
            <span aria-hidden>·</span><span>{difficultyLabel[g.difficulty]}</span>
            {g.multiplayer && <><span aria-hidden>·</span><span>Plays online</span></>}
          </p>
          <p className="mt-4 text-[1.0625rem] leading-relaxed text-fg/90">{g.shortDescription}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            {g.singlePlayer && <LinkButton href={`/play/${g.slug}`} size="lg"><Play size={18} fill="currentColor" aria-hidden /> Play</LinkButton>}
            {g.multiplayer && <LinkButton href={`/multiplayer?game=${g.slug}`} size="lg" variant={g.singlePlayer ? "secondary" : "primary"}><Users size={18} aria-hidden /> Play online</LinkButton>}
            <FavoriteToggle slug={g.slug} />
            <ShareButton title={g.title} />
          </div>
          <PersonalBest slug={g.slug} />
        </div>
      </div>

      {s.plays > 0 && (
        <StatGroup className="mb-2 rounded-[var(--radius-card)] border border-line bg-card px-6 py-6 shadow-[var(--shadow-card)]">
          <StatBlock label="Plays" value={formatNumber(s.plays)} />
          <StatBlock label="Signed-in players" value={formatNumber(s.uniquePlayers)} />
          <StatBlock label="Saved by" value={formatNumber(s.favorites)} />
          <StatBlock label="Top score" value={s.topScore ? formatNumber(s.topScore.score) : "–"} hint={s.topScore ? `by ${s.topScore.username}` : undefined} accent={!!s.topScore} />
        </StatGroup>
      )}

      <nav aria-label="On this page" className="sticky top-16 z-10 -mx-4 overflow-x-auto border-y border-line bg-bg/95 px-4 backdrop-blur-sm sm:mx-0 sm:px-0">
        <ul className="flex gap-6 whitespace-nowrap text-sm">
          {[["about", "About"], ["how-to-play", "How to play"], ["controls", "Controls"], ["leaderboard", "Leaderboard"], ["reviews-section", "Reviews"]].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center text-muted transition-colors hover:text-fg">{label}</a></li>
          ))}
        </ul>
      </nav>

      <div className="space-y-14 pt-10">
        <section id="about" aria-labelledby="about-h" className="scroll-mt-32">
          <h2 id="about-h" className={H2}>About this game</h2>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <p className="max-w-prose leading-relaxed text-fg/90">{g.description}</p>
            <dl className="h-fit divide-y divide-line rounded-md border border-line bg-card text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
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

        <div className="grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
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

      {similar.length > 0 && <div className="mt-14"><GameRail title="If you like this one" games={similar.filter((x) => x.slug !== g.slug)} /></div>}
    </div>
  );
}
