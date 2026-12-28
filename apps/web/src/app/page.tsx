import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category, Challenge, GameCard, GameDetail, HomeData, Leaderboard } from "@/lib/types";
import type { DiscoveryData } from "@/lib/discovery";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { ContinuePlaying } from "@/components/home/personal-rails";
import { FeaturedHero } from "@/components/home/featured-hero";
import { HOME_SHOWCASE, SHOWCASE_EXCLUDE } from "@/lib/home-showcase";
import { LeagueFeature } from "@/components/home/league-feature";
import { CommunityStrip, type Highlights } from "@/components/home/community-strip";
import { PuzzleList } from "@/components/home/puzzle-list";
import { WorldsList } from "@/components/home/worlds-list";
import { GenreChips, type GenreTile } from "@/components/home/genre-chips";
import { TopCharts } from "@/components/home/top-charts";
import { Rail } from "@/components/home/rail";
import { GameCard as Tile } from "@/components/ui/game-card";

// ISR: the HTML is identical for every visitor (personal parts load client-side after hydration),
// so it is served from the CDN and regenerated in the background at most once a minute.
export const revalidate = 60;

/** Genres offered as tiles, in this order (seeded category slugs). */
const GENRES: [string, string][] = [["arcade", "Arcade"], ["puzzle", "Puzzle"], ["sports", "Sports"], ["cricket", "Cricket"], ["multiplayer", "Multiplayer"], ["board", "Board games"], ["action", "Action"], ["casual", "Casual"], ["brain", "Brain games"]];
const isCricket = (g: GameCard) => g.categories.some((c) => c.slug === "cricket");
const BRAIN = ["puzzle", "logic", "brain", "word", "educational"];
const isBrain = (g: GameCard) => g.categories.some((c) => BRAIN.includes(c.slug));

export default async function HomePage() {
  const [home, challenges, leaders, highlights, announcements, discovery, categories] = await Promise.all([
    publicGet<HomeData>("/games/home", REVALIDATE.live, [TAGS.games]),
    publicGet<Challenge[]>("/challenges/today", REVALIDATE.live, [TAGS.games]),
    publicGet<Leaderboard>("/leaderboards/global?period=weekly", REVALIDATE.live, [TAGS.leaderboards]),
    publicGet<Highlights>("/community/highlights", REVALIDATE.live, [TAGS.community]),
    publicGet<{ id: string; title: string; body: string }[]>("/announcements", REVALIDATE.live, [TAGS.community]),
    publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]),
    publicGet<Category[]>("/categories", REVALIDATE.categories, [TAGS.categories]),
  ]);

  if (!home) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <EmptyState mascot="oops" title="The game server isn't answering" description="Try again in a minute." action={<LinkButton href="/">Reload</LinkButton>} />
      </div>
    );
  }

  // The hero takes games in order, skipping duplicates and games without artwork.
  const used = new Set<string>();
  const take = (list: GameCard[], n: number, pred: (g: GameCard) => boolean = () => true) => {
    const out: GameCard[] = [];
    for (const g of list) {
      if (out.length >= n) break;
      if (used.has(g.slug) || !pred(g)) continue;
      used.add(g.slug);
      out.push(g);
    }
    return out;
  };

  // eslint-disable-next-line react-hooks/purity -- ISR render; "this week" and the daily hero order are coarse and re-evaluated every minute
  const now = Date.now();

  // Featured showcase: the editorial list first (lib/home-showcase.ts), then admin-featured games. Up to five.
  const pool = new Map([...home.featured, ...home.sports, ...home.puzzle, ...home.multiplayer, ...home.action, ...home.racing, ...home.recentlyAdded, ...home.mostPlayed, ...home.topRated].map((g) => [g.slug, g]));
  // Showcase games outside every home list (e.g. a category the home rails don't cover) are fetched by slug.
  const missing = HOME_SHOWCASE.filter((slug) => !pool.has(slug));
  const fetched = await Promise.all(missing.map((slug) => publicGet<GameDetail>(`/games/${slug}`, REVALIDATE.catalogue, [TAGS.games])));
  for (const g of fetched) if (g) pool.set(g.slug, g);
  const picked = HOME_SHOWCASE.map((slug) => pool.get(slug)).filter((g): g is GameCard => !!g);
  const heroGames = take([...picked, ...home.featured, ...home.mostPlayed], 5, (g) => !!g.thumbnailUrl && !SHOWCASE_EXCLUDE.has(g.slug));
  // A different game leads each day; the client then rotates through the rest.
  const heroStart = heroGames.length ? Math.floor(now / 86_400_000) % heroGames.length : 0;
  // Genre tiles: exact counts from the category list; artwork from a game in that genre (the most played one).
  const byPlays = [...pool.values()].sort((a, b) => b.playCount - a.playCount);
  const usedArt = new Set<string>();
  const tiles: GenreTile[] = GENRES.flatMap(([slug, label]) => {
    const cat = categories?.find((c) => c.slug === slug);
    if (!cat || cat.gameCount < 1) return [];
    // Prefer a game whose artwork no earlier tile used, so neighbouring tiles never repeat an image.
    const inGenre = byPlays.filter((g) => g.thumbnailUrl && g.categories.some((c) => c.slug === slug));
    const art = inGenre.find((g) => !usedArt.has(g.slug)) ?? inGenre[0] ?? null;
    if (art) usedArt.add(art.slug);
    return [{ slug, label, count: cat.gameCount, art: art?.thumbnailUrl ?? null, accent: art?.accentColor ?? "#333844" }];
  });

  const cricketGames = home.sports.filter(isCricket).slice(0, 3);
  const trending = (home.trending.length >= 4 ? home.trending : home.mostPlayed.length >= 4 ? home.mostPlayed : home.recentlyAdded).slice(0, 12);
  const brainAll = home.puzzle.filter(isBrain);
  const puzzles = brainAll.slice(0, 6);
  const sports = home.sports.filter((g) => !isCricket(g));
  const tileMeta = (g: GameCard) => `${g.category?.name ?? "Game"}${g.multiplayer && g.singlePlayer ? " · Solo or online" : ""}`;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      {announcements && announcements.length > 0 && (
        <section aria-label="Announcements" className="mt-4 divide-y divide-line rounded-xl border border-line border-l-[3px] border-l-accent bg-card">
          {announcements.slice(0, 3).map((a) => (
            <p key={a.id} className="px-4 py-3 text-sm"><span className="font-semibold">{a.title}</span> <span className="whitespace-pre-line text-muted">{a.body}</span></p>
          ))}
        </section>
      )}

      {heroGames.length > 0 && <FeaturedHero games={heroGames} start={heroStart} />}

      <GenreChips tiles={tiles} />
      <ContinuePlaying />

      <TopCharts popular={home.mostPlayed} newest={home.recentlyAdded} rated={home.topRated} />

      {trending.length >= 4 && (
        <Rail id="trending" title={home.trending.length >= 4 ? "Trending this week" : "Popular right now"} subtitle={<><span className="pointer-coarse:hidden">Hover a game to watch it in action.</span><span className="hidden pointer-coarse:inline">What everyone is playing right now.</span></>} href="/trending">
          {trending.map((g) => <li key={g.slug} className="snap-start"><Tile game={g} meta={tileMeta(g)} /></li>)}
        </Rail>
      )}

      <LeagueFeature cricketGames={cricketGames} />

      {home.multiplayer.length >= 3 && (
        <Rail id="online" title="Play with friends" subtitle="Quick match, a private room code, or a computer opponent." href="/multiplayer" linkLabel="Open the lobby">
          {home.multiplayer.map((g) => <li key={g.slug} className="snap-start"><Tile game={g} meta={tileMeta(g)} /></li>)}
        </Rail>
      )}

      <CommunityStrip challenges={challenges} leaders={leaders} highlights={highlights} />

      {sports.length >= 3 && (
        <Rail id="sports" title="Sports" href="/categories/sports">
          {sports.map((g) => <li key={g.slug} className="snap-start"><Tile game={g} meta={tileMeta(g)} /></li>)}
        </Rail>
      )}

      <PuzzleList games={puzzles} total={brainAll.length} />

      <WorldsList data={discovery} />
    </div>
  );
}
