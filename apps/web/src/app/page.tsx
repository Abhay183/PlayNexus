import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Challenge, GameCard, GameDetail, HomeData, Leaderboard } from "@/lib/types";
import type { DiscoveryData } from "@/lib/discovery";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { ContinuePlaying } from "@/components/home/personal-rails";
import { FeaturedHero } from "@/components/home/featured-hero";
import { HOME_SHOWCASE, SHOWCASE_EXCLUDE } from "@/lib/home-showcase";
import { GameGridSection, NewGamesRow } from "@/components/home/game-strip";
import { LeagueFeature } from "@/components/home/league-feature";
import { CommunityStrip, type Highlights } from "@/components/home/community-strip";
import { PuzzleList } from "@/components/home/puzzle-list";
import { WorldsList } from "@/components/home/worlds-list";

// ISR: the HTML is identical for every visitor (personal parts load client-side after hydration),
// so it is served from the CDN and regenerated in the background at most once a minute.
export const revalidate = 60;

const WEEK = 7 * 86_400_000;
const isCricket = (g: GameCard) => g.categories.some((c) => c.slug === "cricket");
const BRAIN = ["puzzle", "logic", "brain", "word", "educational"];
const isBrain = (g: GameCard) => g.categories.some((c) => BRAIN.includes(c.slug));

export default async function HomePage() {
  const [home, challenges, leaders, highlights, announcements, discovery] = await Promise.all([
    publicGet<HomeData>("/games/home", REVALIDATE.live, [TAGS.games]),
    publicGet<Challenge[]>("/challenges/today", REVALIDATE.live, [TAGS.games]),
    publicGet<Leaderboard>("/leaderboards/global?period=weekly", REVALIDATE.live, [TAGS.leaderboards]),
    publicGet<Highlights>("/community/highlights", REVALIDATE.live, [TAGS.community]),
    publicGet<{ id: string; title: string; body: string }[]>("/announcements", REVALIDATE.live, [TAGS.community]),
    publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]),
  ]);

  if (!home) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <EmptyState mascot="oops" title="We can't reach the game server" description="That's on us, not you. Give it a minute and reload." action={<LinkButton href="/">Reload</LinkButton>} />
      </div>
    );
  }

  // Each game appears at most once on the page: sections claim games in order, later ones skip claimed slugs.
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
  // The daily challenge shows its game's artwork, so it claims that game too.
  for (const c of challenges ?? []) used.add(c.game.slug);

  const recent = home.recentlyAdded.filter((g) => !used.has(g.slug));
  const thisWeek = recent.filter((g) => now - new Date(g.createdAt).getTime() < WEEK);
  const newTitle = thisWeek.length >= 3 ? "New this week" : "Recently added";
  const newGames = take(thisWeek.length >= 3 ? thisWeek : recent, 6);

  const cricketGames = take(home.sports, 3, isCricket);

  const ranked = home.mostPlayed.filter((g) => !used.has(g.slug)).length >= 4;
  const gridGames = ranked ? take(home.mostPlayed, 8) : take([...home.featured, ...home.topRated, ...home.multiplayer, ...home.action, ...home.sports], 8);

  const brainAll = home.puzzle.filter(isBrain);
  const puzzles = take(brainAll, 6);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      {announcements && announcements.length > 0 && (
        <section aria-label="Announcements" className="mt-4 divide-y divide-line rounded-md border border-line border-l-[3px] border-l-accent bg-bg-2">
          {announcements.slice(0, 3).map((a) => (
            <p key={a.id} className="px-4 py-3 text-sm"><span className="font-semibold">{a.title}</span> <span className="whitespace-pre-line text-muted">{a.body}</span></p>
          ))}
        </section>
      )}

      {heroGames.length > 0 && <FeaturedHero games={heroGames} start={heroStart} />}

      <div className="mt-10" />
      <ContinuePlaying />

      <NewGamesRow title={newTitle} games={newGames} href="/new" />

      <LeagueFeature cricketGames={cricketGames} />

      <GameGridSection id="grid-games" ranked={ranked} games={gridGames} href="/games"
        title={ranked ? "Most played" : "Picked by us"}
        subtitle={ranked ? "All-time plays across every player." : "Not enough plays yet to rank anything, so here are the ones we'd start with."} />

      <CommunityStrip challenges={challenges} leaders={leaders} highlights={highlights} />

      <PuzzleList games={puzzles} total={brainAll.length} />

      <WorldsList data={discovery} />
    </div>
  );
}
