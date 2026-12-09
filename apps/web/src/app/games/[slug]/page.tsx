import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gamepad2, Heart, Keyboard, Monitor, Play, Smartphone, Star, Trophy, Users } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { bailOutOfStaticOnOutage, publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { GameCard, GameDetail } from "@/lib/types";
import { difficultyLabel, formatNumber, siteUrl } from "@/lib/format";
import { LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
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

  const stat = (icon: React.ReactNode, label: string, value: string) => (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="mb-1 flex items-center gap-1.5 text-xs text-muted">{icon}{label}</div>
      <p className="font-gaming text-2xl font-bold">{value}</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 pt-6 sm:px-6">
      {/* JSON-LD is built from our own DB values; escape "<" to avoid breaking out of the script tag. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav className="mb-4 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/games" className="hover:text-fg">Games</Link>
        {g.category && <> / <Link href={`/categories/${g.category.slug}`} className="hover:text-fg">{g.category.name}</Link></>}
        {" / "}<span className="text-fg">{g.title}</span>
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div>
          <Link href={`/play/${g.slug}`} className="group relative block overflow-hidden rounded-2xl border border-line" aria-label={`Play ${g.title}`}>
            <GameThumb game={g} />
            <div className="absolute inset-0 grid place-items-center bg-bg/30 transition-colors group-hover:bg-bg/10">
              <span className="grid h-20 w-20 place-items-center rounded-full bg-violet text-white shadow-[0_0_40px_rgb(128_92_255/0.7)] transition-transform group-hover:scale-110"><Play size={34} fill="currentColor" className="ml-1" /></span>
            </div>
          </Link>
        </div>

        <div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {g.categories.map((c) => <Link key={c.slug} href={`/categories/${c.slug}`}><Badge tone="violet">{c.name}</Badge></Link>)}
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{g.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted">
            {g.rating !== null ? (
              <span className="flex items-center gap-1 text-warning"><Star size={15} fill="currentColor" /> {g.rating.toFixed(1)} <span className="text-muted">({g.ratingCount})</span></span>
            ) : <span>Not rated yet</span>}
            <span>·</span><span>Difficulty: {difficultyLabel[g.difficulty]}</span>
            {g.multiplayer && <><span>·</span><span className="flex items-center gap-1 text-cyan"><Users size={14} /> Multiplayer</span></>}
          </div>
          <p className="mt-4 leading-relaxed text-fg/85">{g.description}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            {g.singlePlayer && <LinkButton href={`/play/${g.slug}`} size="lg"><Play size={18} fill="currentColor" /> Play now</LinkButton>}
            {g.multiplayer && <LinkButton href={`/multiplayer?game=${g.slug}`} size="lg" variant={g.singlePlayer ? "outline" : "primary"}><Users size={18} /> Play online</LinkButton>}
            <FavoriteToggle slug={g.slug} />
            <ShareButton title={g.title} />
          </div>
          <PersonalBest slug={g.slug} />
          <div className="mt-6 flex flex-wrap gap-4 text-sm text-muted">
            <span className="flex items-center gap-1.5"><Monitor size={15} /> Desktop</span>
            {g.supportsTouch && <span className="flex items-center gap-1.5"><Smartphone size={15} /> Mobile & tablet</span>}
            {g.supportsKeyboard && <span className="flex items-center gap-1.5"><Keyboard size={15} /> Keyboard</span>}
          </div>
        </div>
      </div>

      <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat(<Gamepad2 size={13} />, "Plays", formatNumber(g.stats.plays))}
        {stat(<Users size={13} />, "Registered players", formatNumber(g.stats.uniquePlayers))}
        {stat(<Heart size={13} />, "Favorites", formatNumber(g.stats.favorites))}
        {stat(<Trophy size={13} />, "Top score", g.stats.topScore ? formatNumber(g.stats.topScore.score) : "—")}
      </div>

      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          <section>
            <h2 className="mb-3 font-display text-xl font-bold">How to play</h2>
            <p className="leading-relaxed text-fg/85">{g.instructions}</p>
            {g.controls.length > 0 && (
              <dl className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
                {g.controls.map((c) => (
                  <div key={c.action} className="flex justify-between gap-4 px-4 py-2.5 text-sm"><dt className="text-muted">{c.action}</dt><dd className="text-right font-medium">{c.keys}</dd></div>
                ))}
              </dl>
            )}
          </section>
          <Reviews slug={g.slug} />
          <ReportGame slug={g.slug} />
        </div>
        <section id="leaderboard" className="scroll-mt-24">
          <h2 className="mb-3 font-display text-xl font-bold">Leaderboard</h2>
          <LeaderboardTable source={g.slug} compact />
        </section>
      </div>

      <div className="mt-14"><GameRail title="Similar games" games={similar} /></div>
    </div>
  );
}
