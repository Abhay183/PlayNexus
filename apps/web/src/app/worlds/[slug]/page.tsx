import { LeaguePromo } from "@/components/league/league-promo";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Crown, Gamepad2, Target, Users, Zap } from "lucide-react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Challenge } from "@/lib/types";
import type { DiscoveryData, DiscoveryGame } from "@/lib/discovery";
import { activeWorlds, getWorld, MIN_WORLD_GAMES, worldGames } from "@/lib/worlds";
import { formatNumber } from "@/lib/format";
import { GameCard, GameThumb } from "@/components/games/game-card";
import { Badge, SectionHeader } from "@/components/ui/primitives";
import { WorldArt } from "@/components/worlds/world-art";
import { PortalTilt } from "@/components/worlds/portal-tilt";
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
  const { from, accent, base } = world.colors;

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-6">
      <nav aria-label="Breadcrumb" className="mt-5 flex items-center gap-1 text-sm text-muted">
        <Link href="/worlds" className="hover:text-fg">Worlds</Link>
        <ChevronRight size={14} aria-hidden />
        <span aria-current="page" className="text-fg">{world.name}</span>
      </nav>

      {/* BANNER */}
      <PortalTilt className="relative isolate mb-10 mt-3 overflow-hidden rounded-3xl border border-white/10" style={{ backgroundColor: base }}>
        <div className="absolute inset-0 -z-10"><WorldArt world={world} /></div>
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/85 via-black/55 to-black/10" aria-hidden />
        <div className="max-w-2xl px-5 py-10 sm:px-10 sm:py-14">
          <p className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: accent }}>Nexus World</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold tracking-tight text-white sm:text-6xl">{world.name}</h1>
          <p className="mt-2 text-lg font-semibold text-white/90">{world.tagline}</p>
          <p className="mt-2 max-w-xl text-white/70">{world.description}</p>
          <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1.5 font-semibold text-white backdrop-blur"><Gamepad2 size={15} aria-hidden /> {games.length} games</span>
            {online > 0 && <Link href="/multiplayer" className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1.5 font-semibold backdrop-blur hover:bg-black/60" style={{ color: accent }}><Users size={15} aria-hidden /> {online} playable online</Link>}
          </div>
          {catCounts.length > 1 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Categories in this world">
              {catCounts.map((c) => (
                <li key={c.slug}>
                  <Link href={`/categories/${c.slug}`} className="inline-block rounded-full border border-white/20 bg-white/5 px-3 py-1 text-xs font-semibold text-white/85 hover:border-white/50 hover:text-white">
                    {c.name} <span className="text-white/55">{c.n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PortalTilt>

      {world.slug === "sportsverse" && <LeaguePromo className="mb-12" />}

      {/* FEATURED CHALLENGE – only real data: today's daily challenges in this world and/or a real leaderboard record. */}
      {(worldChallenges.length > 0 || record) && (
        <section className="mb-12" aria-label="Featured challenge">
          <SectionHeader title="Featured Challenge" subtitle={worldChallenges.length ? "Today's daily challenges in this world · resets 00:00 UTC" : "The record to beat in this world"} icon={<Target size={20} />} />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {worldChallenges.map((c) => (
              <Link key={c.id} href={`/play/${c.game.slug}`} className="group flex overflow-hidden rounded-2xl border border-white/10 bg-card transition-colors hover:border-white/30 focus-visible:outline-2 focus-visible:outline-white">
                <GameThumb game={c.game} className="w-36 shrink-0 sm:w-44" />
                <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider" style={{ color: accent }}>Daily challenge</p>
                  <p className="truncate font-display text-lg font-bold">{c.game.title}</p>
                  <p className="text-sm text-muted">Score <b className="text-fg">{formatNumber(c.targetScore)}</b>+ today</p>
                  <div className="flex gap-2"><Badge tone="violet"><Zap size={11} /> +{c.xpReward} XP</Badge>{c.completed && <Badge tone="success">Completed</Badge>}</div>
                </div>
              </Link>
            ))}
            {record?.topScore && (
              <Link href={`/games/${record.slug}`} className="group relative flex flex-col justify-center overflow-hidden rounded-2xl border border-white/10 p-5 transition-colors hover:border-white/30 focus-visible:outline-2 focus-visible:outline-white"
                style={{ background: `radial-gradient(90% 140% at 100% 0%, ${from}38, transparent 60%), #171D2E` }}>
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider" style={{ color: accent }}><Crown size={13} aria-hidden /> Record to beat</p>
                <p className="mt-1 font-gaming text-4xl font-bold text-white">{record.topScore.score.toLocaleString("en-US")}</p>
                <p className="text-sm text-muted">in <b className="text-fg">{record.title}</b> by {record.topScore.displayName}</p>
                <p className="mt-2 text-xs text-muted">Best verified score on the {record.title} leaderboard.</p>
              </Link>
            )}
          </div>
        </section>
      )}

      {/* COLLECTION */}
      <section aria-label={`${world.name} games`} className="mb-12">
        <SectionHeader title={`${world.name} Games`} subtitle="Core games first, then by real play count" icon={<Gamepad2 size={20} />} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
          {games.map((g) => <GameCard key={g.slug} game={g} />)}
        </div>
      </section>

      {others.length > 0 && (
        <section aria-label="Other worlds">
          <SectionHeader title="Other Worlds" subtitle="Keep exploring" action={<Link href="/worlds" className="text-sm font-medium text-violet-soft hover:text-fg">All worlds</Link>} />
          <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6">
            {others.map((o) => <WorldChip key={o.world.slug} world={o.world} count={o.games.length} />)}
          </div>
        </section>
      )}
    </div>
  );
}
