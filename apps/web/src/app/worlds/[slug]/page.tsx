import { LeaguePromo } from "@/components/league/league-promo";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Challenge } from "@/lib/types";
import type { DiscoveryData, DiscoveryGame } from "@/lib/discovery";
import { activeWorlds, getWorld, MIN_WORLD_GAMES, worldGames } from "@/lib/worlds";
import { formatNumber, formatExact } from "@/lib/format";
import { GameThumb } from "@/components/games/game-card";
import { GameGrid } from "@/components/games/game-rail";
import { SectionHeader } from "@/components/ui/primitives";
import { WorldChip } from "@/components/worlds/world-portal";

// ISR: worlds are rendered on first request and then served from cache (public data only).
export const revalidate = 60;
export function generateStaticParams() { return []; }

// Explicit props type (equivalent to PageProps<"/worlds/[slug]">) so typecheck doesn't depend on generated route types.
type WorldPageProps = { params: Promise<{ slug: string }> };

const loadWorld = async (slug: string) => {
  const world = /^[a-z0-9-]{1,40}$/.test(slug) ? getWorld(slug) : null;
  if (!world) return null;
  const data = await publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]);
  return { world, data };
};

export async function generateMetadata({ params }: WorldPageProps): Promise<Metadata> {
  const { slug } = await params;
  const w = await loadWorld(slug);
  if (!w) return { title: "World not found" };
  return { title: `${w.world.name} – Nexus Worlds`, description: `${w.world.tagline}. ${w.world.description}`, alternates: { canonical: `/worlds/${slug}` } };
}

export default async function WorldPage({ params }: WorldPageProps) {
  const { slug } = await params;
  const loaded = await loadWorld(slug);
  if (!loaded) notFound();
  const { world, data } = loaded;
  if (!data) {
    // Catalogue unavailable: the error boundary shows a friendly retry.
    throw new Error("Catalogue unavailable");
  }
  const games = worldGames(world, data.games);
  if (games.length < MIN_WORLD_GAMES) notFound();

  const challenges = (await publicGet<Challenge[]>("/challenges/today", REVALIDATE.live, [TAGS.games])) ?? [];
  const slugs = new Set(games.map((g) => g.slug));
  const worldChallenges = challenges.filter((c) => slugs.has(c.game.slug));
  // Real record to beat: best score on the most-played world game that has one.
  const record = [...games].filter((g) => g.topScore).sort((a, b) => b.playCount - a.playCount || a.title.localeCompare(b.title))[0] as DiscoveryGame | undefined;
  const online = games.filter((g) => g.multiplayer).length;
  const catCounts = world.categories
    .map((c) => ({ slug: c, name: games.flatMap((g) => g.categories).find((k) => k.slug === c)?.name ?? c, n: games.filter((g) => g.categories.some((k) => k.slug === c)).length }))
    .filter((c) => c.n > 0);
  const others = activeWorlds(data.games).filter((w) => w.world.slug !== world.slug);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted">
        <Link href="/worlds" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Worlds</Link> <span aria-hidden>/</span> <span aria-current="page" className="text-fg">{world.name}</span>
      </nav>

      <header className="mb-10 mt-3 flex gap-4 border-b border-line pb-8">
        <span className="mt-2 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: world.colors.from }} aria-hidden />
        <div className="min-w-0">
          <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.022em] sm:text-[2.75rem]">{world.name}</h1>
          <p className="mt-2 max-w-2xl text-lg text-fg/90">{world.description}</p>
          <p className="mt-3 text-sm tabular-nums text-muted">
            {games.length} games{online > 0 && world.slug !== "social-arena" && <> · <Link href="/multiplayer" className="underline underline-offset-4 hover:text-accent">{online} play online</Link></>}
          </p>
          {catCounts.length > 1 && (
            <p className="mt-1 text-sm text-muted">
              Includes {catCounts.map((c, i) => <span key={c.slug}>{i > 0 && (i === catCounts.length - 1 ? " and " : ", ")}<Link href={`/categories/${c.slug}`} className="text-fg hover:text-accent">{c.name.toLowerCase()}</Link> <span className="tabular-nums">({c.n})</span></span>)}.
            </p>
          )}
        </div>
      </header>

      {world.slug === "sportsverse" && <LeaguePromo className="mb-12" />}

      {/* Only real data: today's daily challenges in this world and/or a real leaderboard record. */}
      {(worldChallenges.length > 0 || record?.topScore) && (
        <section className="mb-12" aria-labelledby="w-challenge">
          <SectionHeader id="w-challenge" title={worldChallenges.length ? "Today in this world" : "Record to beat"} subtitle={worldChallenges.length ? "Daily challenges reset at midnight UTC." : undefined} />
          <ul className="grid gap-x-8 border-t border-line md:grid-cols-2">
            {worldChallenges.map((c) => (
              <li key={c.id} className="border-b border-line">
                <Link href={`/play/${c.game.slug}`} className="group flex items-center gap-4 py-4">
                  <span className="block w-28 shrink-0 overflow-hidden rounded border border-line sm:w-36"><GameThumb game={c.game} /></span>
                  <span className="min-w-0">
                    <span className="block font-semibold group-hover:text-accent">Score {formatExact(c.targetScore)} or more in {c.game.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">Worth {c.xpReward} XP{c.completed && " · done today"}</span>
                  </span>
                </Link>
              </li>
            ))}
            {record?.topScore && (
              <li className="border-b border-line">
                <Link href={`/games/${record.slug}#leaderboard`} className="group flex items-center gap-4 py-4">
                  <span className="w-28 shrink-0 font-display text-4xl font-semibold leading-none tabular-nums text-accent sm:w-36">{formatNumber(record.topScore.score)}</span>
                  <span className="min-w-0">
                    <span className="block font-semibold group-hover:text-accent">Best score in {record.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">Held by {record.topScore.displayName}. It&apos;s the most played game here with a recorded score.</span>
                  </span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}

      <section aria-labelledby="w-games" className="mb-14">
        <SectionHeader id="w-games" title="Games" count={games.length} subtitle="The ones that define this world first, then by plays." />
        <GameGrid games={games} />
      </section>

      {others.length > 0 && (
        <section aria-labelledby="w-other">
          <SectionHeader id="w-other" title="Other worlds" href="/worlds" linkLabel="All worlds" />
          <ul className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-3">
            {others.map((o) => <li key={o.world.slug} className="border-b border-line"><WorldChip world={o.world} count={o.games.length} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
