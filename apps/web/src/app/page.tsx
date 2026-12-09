import Link from "next/link";
import { Crown, Gamepad2, Sparkles, Target, TrendingUp, Users, Zap, Star, Megaphone } from "lucide-react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Challenge, HomeData, Leaderboard } from "@/lib/types";
import { formatNumber, timeAgo } from "@/lib/format";
import { GameRail } from "@/components/games/game-rail";
import { GameThumb } from "@/components/games/game-card";
import { LinkButton } from "@/components/ui/button";
import { Avatar, Badge, EmptyState, SectionHeader } from "@/components/ui/primitives";
import { ContinuePlaying, Recommended } from "@/components/home/personal-rails";
import { DailyRewardCard } from "@/components/home/daily-reward";
import { GenreTiles } from "@/components/home/genre-tiles";
import { HeroCarousel } from "@/components/home/hero-carousel";
import { ValueStrip } from "@/components/home/value-strip";
import { SportsArena } from "@/components/home/sports-arena";
import { BrainZone } from "@/components/home/brain-zone";
import { HomeWorlds } from "@/components/worlds/home-worlds";

// ISR: the HTML is identical for every visitor (personal rails/daily reward load client-side after hydration),
// so it is served from the CDN and regenerated in the background at most once a minute.
export const revalidate = 60;

interface Highlights {
  achievements: { at: string; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; achievement: { name: string } }[];
  scores: { at: string; score: number; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; game: { slug: string; title: string } }[];
}

export default async function HomePage() {
  const [home, challenges, leaders, highlights, announcements] = await Promise.all([
    publicGet<HomeData>("/games/home", REVALIDATE.live, [TAGS.games]),
    publicGet<Challenge[]>("/challenges/today", REVALIDATE.live, [TAGS.games]),
    publicGet<Leaderboard>("/leaderboards/global?period=weekly", REVALIDATE.live, [TAGS.leaderboards]),
    publicGet<Highlights>("/community/highlights", REVALIDATE.live, [TAGS.community]),
    publicGet<{ id: string; title: string; body: string }[]>("/announcements", REVALIDATE.live, [TAGS.community]),
  ]);

  if (!home) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-20 sm:px-6">
        <EmptyState icon={<Gamepad2 />} mascot="oops" title="We can't reach the game servers right now" description="Please try again in a moment." action={<LinkButton href="/">Retry</LinkButton>} />
      </div>
    );
  }

  // Hero: newest releases first, then staff picks – deduplicated, max 6.
  const seen = new Set<string>();
  const heroSlides = [...home.recentlyAdded.slice(0, 3), ...home.featured].filter((g) => !seen.has(g.slug) && seen.add(g.slug)).slice(0, 6);
  const isCricket = (g: { categories: { slug: string }[] }) => g.categories.some((c) => c.slug === "cricket");
  const sports = [...home.sports.filter(isCricket), ...home.sports.filter((g) => !isCricket(g))];

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      {announcements && announcements.length > 0 && (
        <section aria-label="Announcements" className="mt-4 space-y-2">
          {announcements.slice(0, 3).map((a) => (
            <div key={a.id} className="flex items-start gap-3 rounded-xl border border-cyan/25 bg-cyan/5 px-4 py-3 text-sm">
              <Megaphone size={18} className="mt-0.5 shrink-0 text-cyan" aria-hidden />
              <p><span className="font-semibold">{a.title}</span> <span className="whitespace-pre-line text-muted">{a.body}</span></p>
            </div>
          ))}
        </section>
      )}
      <HeroCarousel slides={heroSlides} />
      <ValueStrip totalGames={home.totalGames} />

      <div className="mb-10"><DailyRewardCard /></div>
      <ContinuePlaying />

      <GameRail title="New Releases" subtitle="Fresh from the PlayNexus studio" icon={<Sparkles size={20} />} games={home.recentlyAdded} href="/new" />
      <GameRail title="Trending Now" subtitle="Most played in the last 7 days" icon={<TrendingUp size={20} />} games={home.trending} href="/trending" />
      <SportsArena games={sports} />
      <GameRail title="Staff Picks" subtitle="Hand-picked by the PlayNexus team" icon={<Star size={20} />} games={home.featured} href="/games" />
      <HomeWorlds />
      <BrainZone games={home.puzzle} />
      <Recommended />
      <GenreTiles multiplayer={home.multiplayer} racing={home.racing} action={home.action} sports={home.sports} puzzle={home.puzzle.filter((g) => g.categories.some((c) => c.slug === "puzzle"))} />
      <GameRail title="Top Rated" subtitle="Rated by players" icon={<Star size={20} />} games={home.topRated} href="/games?sort=rating" />

      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        {/* DAILY CHALLENGES */}
        <section id="daily-challenges" className="scroll-mt-24">
          <SectionHeader title="Daily Challenges" subtitle="Hit the target score today for bonus XP · resets 00:00 UTC" icon={<Target size={20} />} />
          {challenges?.length ? (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {challenges.map((c) => (
                <Link key={c.id} href={`/play/${c.game.slug}`} className="group overflow-hidden rounded-xl border border-line bg-card transition-colors hover:border-violet/50">
                  <GameThumb game={{ ...c.game, title: c.game.title }} />
                  <div className="p-3">
                    <p className="truncate font-semibold">{c.game.title}</p>
                    <p className="text-sm text-muted">Score <span className="font-semibold text-fg">{formatNumber(c.targetScore)}</span>+</p>
                    <div className="mt-2 flex items-center justify-between">
                      <Badge tone="violet"><Zap size={11} /> +{c.xpReward} XP</Badge>
                      {c.completed && <Badge tone="success">Completed</Badge>}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState title="No challenges today" description="Check back soon." />
          )}
        </section>

        {/* LEADERBOARD */}
        <section>
          <SectionHeader title="This Week's Leaders" subtitle="XP earned since Monday" icon={<Crown size={20} />} action={<Link href="/leaderboards" className="text-sm font-medium text-violet-soft hover:text-fg">Full leaderboard</Link>} />
          {leaders?.items.length ? (
            <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {leaders.items.slice(0, 7).map((e) => (
                <li key={e.userId}>
                  <Link href={`/u/${e.username}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
                    <span className={`w-6 text-center font-gaming text-lg font-bold ${e.rank === 1 ? "text-warning" : e.rank <= 3 ? "text-cyan" : "text-muted"}`}>{e.rank}</span>
                    <Avatar src={e.avatarUrl} name={e.username} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{e.displayName}</p>
                      <p className="text-xs text-muted">Level {e.level}</p>
                    </div>
                    <span className="font-gaming text-base font-bold text-violet-soft">{formatNumber(e.value)} XP</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState mascot="cheer" tone="coral" title="The race is wide open" description="No XP earned this week yet – play any game while logged in to claim the top spot." action={<LinkButton href="/register" size="sm">Create free account</LinkButton>} />
          )}
        </section>
      </div>

      {/* COMMUNITY */}
      <section className="mt-12">
        <SectionHeader title="Community Highlights" subtitle="Live from the PlayNexus community" icon={<Users size={20} />} />
        {highlights && (highlights.achievements.length || highlights.scores.length) ? (
          <div className="grid gap-4 md:grid-cols-2">
            <ul className="space-y-2">
              {highlights.scores.map((s, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5 text-sm">
                  <Avatar src={s.user.profile?.avatarUrl} name={s.user.username} size={30} />
                  <p className="min-w-0 flex-1 truncate"><Link href={`/u/${s.user.username}`} className="font-semibold hover:text-violet-soft">{s.user.profile?.displayName ?? s.user.username}</Link> scored <b>{formatNumber(s.score)}</b> in <Link href={`/games/${s.game.slug}`} className="text-cyan hover:underline">{s.game.title}</Link></p>
                  <span className="shrink-0 text-xs text-muted">{timeAgo(s.at)}</span>
                </li>
              ))}
            </ul>
            <ul className="space-y-2">
              {highlights.achievements.map((a, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5 text-sm">
                  <Avatar src={a.user.profile?.avatarUrl} name={a.user.username} size={30} />
                  <p className="min-w-0 flex-1 truncate"><Link href={`/u/${a.user.username}`} className="font-semibold hover:text-violet-soft">{a.user.profile?.displayName ?? a.user.username}</Link> unlocked <b className="text-warning">{a.achievement.name}</b></p>
                  <span className="shrink-0 text-xs text-muted">{timeAgo(a.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState title="Nothing here yet" description="High scores and achievements from players will appear here as they happen." />
        )}
      </section>
    </div>
  );
}
