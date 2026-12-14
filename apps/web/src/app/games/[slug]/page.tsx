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
import { KeyList } from "@/components/ui/kbd";
import { GameThumb } from "@/components/games/game-card";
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
  const modes = [g.singlePlayer && "Single player", g.multiplayer && "Online multiplayer"].filter(Boolean).join(" and ");
  const inputs = [g.supportsKeyboard && "keyboard", g.supportsTouch && "touch screens"].filter(Boolean).join(" and ");

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
      {/* JSON-LD is built from our own DB values; escape "<" to avoid breaking out of the script tag. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav className="mb-4 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Games</Link>
        {g.category && <> <span aria-hidden>/</span> <Link href={`/categories/${g.category.slug}`} className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">{g.category.name}</Link></>}
        {" "}<span aria-hidden>/</span> <span aria-current="page" className="text-fg">{g.title}</span>
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 border-b border-line pb-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-10">
        <Link href={`/play/${g.slug}`} className="group relative block overflow-hidden rounded-md border border-line transition-colors duration-150 hover:border-line-strong" aria-label={`Play ${g.title}`}>
          <GameThumb game={g} eager />
          <span className="absolute bottom-3 left-3 grid h-11 w-11 place-items-center rounded bg-black/70 text-fg transition-colors duration-150 group-hover:bg-accent group-hover:text-accent-ink" aria-hidden>
            <Play size={18} fill="currentColor" />
          </span>
        </Link>

        <div className="min-w-0 lg:pt-2">
          <p className="text-sm text-muted">
            {g.categories.map((c, i) => <span key={c.slug}>{i > 0 && ", "}<Link href={`/categories/${c.slug}`} className="hover:text-accent">{c.name}</Link></span>)}
          </p>
          <h1 className="mt-1 font-display text-[2.5rem] font-bold leading-[1.02] sm:text-5xl">{g.title}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {g.rating !== null
              ? <span className="inline-flex items-center gap-1 text-fg"><Star size={14} className="text-accent" fill="currentColor" aria-hidden /> <span className="tabular-nums">{g.rating.toFixed(1)}</span> <span className="text-muted">from {g.ratingCount} {g.ratingCount === 1 ? "rating" : "ratings"}</span></span>
              : <span>No ratings yet</span>}
            <span aria-hidden>·</span><span>{difficultyLabel[g.difficulty]}</span>
            {g.multiplayer && <><span aria-hidden>·</span><span>Plays online</span></>}
          </p>
          <p className="mt-4 leading-relaxed text-fg/90">{g.description}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            {g.singlePlayer && <LinkButton href={`/play/${g.slug}`} size="lg"><Play size={18} fill="currentColor" aria-hidden /> Play</LinkButton>}
            {g.multiplayer && <LinkButton href={`/multiplayer?game=${g.slug}`} size="lg" variant={g.singlePlayer ? "secondary" : "primary"}><Users size={18} aria-hidden /> Play online</LinkButton>}
            <FavoriteToggle slug={g.slug} />
            <ShareButton title={g.title} />
          </div>
          <PersonalBest slug={g.slug} />
          <p className="mt-5 text-sm text-muted">{modes}.{inputs && ` Works with ${inputs}.`}</p>
        </div>
      </div>

      {s.plays > 0 ? (
        <StatGroup className="border-b border-line py-8">
          <StatBlock label="Plays" value={formatNumber(s.plays)} />
          <StatBlock label="Signed-in players" value={formatNumber(s.uniquePlayers)} />
          <StatBlock label="Saved by" value={formatNumber(s.favorites)} />
          <StatBlock label="Top score" value={s.topScore ? formatNumber(s.topScore.score) : "–"} hint={s.topScore ? `by ${s.topScore.username}` : undefined} accent={!!s.topScore} />
        </StatGroup>
      ) : (
        <p className="border-b border-line py-6 text-sm text-muted">Nobody has played this one yet, so there are no numbers to show.</p>
      )}

      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-10">
        <div className="min-w-0 space-y-12">
          <section aria-labelledby="how-to-play">
            <h2 id="how-to-play" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">How to play</h2>
            <p className="leading-relaxed text-fg/90">{g.instructions}</p>
            {g.controls.length > 0 && (
              <dl className="mt-5 border-t border-line">
                {g.controls.map((c) => (
                  <div key={c.action} className="flex items-center justify-between gap-4 border-b border-line py-2.5 text-sm">
                    <dt className="text-muted">{c.action}</dt>
                    <dd className="text-right"><KeyList keys={c.keys} /></dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          <Reviews slug={g.slug} />
          <ReportGame slug={g.slug} />
        </div>
        <section id="leaderboard" aria-labelledby="lb-h" className="min-w-0 scroll-mt-24">
          <h2 id="lb-h" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">Leaderboard</h2>
          <LeaderboardTable source={g.slug} compact />
        </section>
      </div>

      {similar.length > 0 && <div className="mt-14"><GameRail title="If you like this one" games={similar.filter((x) => x.slug !== g.slug)} /></div>}
    </div>
  );
}
