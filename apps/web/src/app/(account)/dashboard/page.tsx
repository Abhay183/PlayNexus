"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { formatDuration, formatNumber, timeAgo } from "@/lib/format";
import type { LevelProgress } from "@/lib/types";
import { Alert, EmptyState, ProgressBar, SectionHeader, Skeleton, StatBlock, StatGroup } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";
import { BarChart } from "@/components/bar-chart";
import { DailyRewardCard } from "@/components/home/daily-reward";
import { ChallengeSummaryCard } from "@/components/challenges/challenge-summary-card";
import { errorMessage } from "@/components/auth-forms";

interface Dashboard {
  level: LevelProgress;
  stats: { gamesPlayed: number; playtimeSec: number; wins: number; losses: number; draws: number; winRate: number | null; currentStreak: number; longestStreak: number };
  rank: { rank: number | null; of: number };
  favorites: number;
  achievements: { recent: { code: string; name: string; description: string; unlockedAt: string }[]; unlocked: number; total: number };
  weekly: { date: string; games: number; playtimeSec: number; wins: number; xp: number }[];
}
interface Best { game: { slug: string; title: string; thumbnailUrl: string | null }; best: number; runs: number }

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export default function DashboardPage() {
  const { data: me } = useMe();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dashboard>("/me/dashboard") });
  const { data: bests } = useQuery({ queryKey: ["bests"], queryFn: () => api<Best[]>("/me/bests") });

  if (error) return <div className="space-y-3"><Alert>{errorMessage(error)}</Alert><Button variant="secondary" onClick={() => refetch()}>Try again</Button></div>;
  if (isLoading || !data) {
    return (
      <div className="space-y-8" role="status" aria-busy="true"><span className="sr-only">Loading…</span>
        <Skeleton className="h-9 w-64" /><Skeleton className="h-24" />
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      </div>
    );
  }
  const s = data.stats;
  const weekXp = data.weekly.reduce((a, d) => a + d.xp, 0);

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[2.25rem] font-semibold leading-none">{me?.profile?.displayName ?? me?.username}</h1>
          <p className="mt-2 text-sm text-muted">Your numbers, from every game you&apos;ve finished while logged in.</p>
        </div>
        <LinkButton href="/games" variant="secondary">Find a game</LinkButton>
      </header>

      <section aria-label="Level and rank" className="grid gap-6 border-y border-line py-6 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-8">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-[4rem] font-bold leading-none tabular-nums text-accent">{data.level.level}</span>
          <span className="text-sm text-muted">level</span>
        </div>
        <div className="min-w-0">
          <p className="mb-2 flex flex-wrap justify-between gap-2 text-sm">
            <span className="font-semibold tabular-nums">{formatNumber(data.level.xp)} XP</span>
            <span className="tabular-nums text-muted">{formatNumber(data.level.nextLevelXp - data.level.xp)} to level {data.level.level + 1}</span>
          </p>
          <ProgressBar value={data.level.progress} label={`Progress to level ${data.level.level + 1}`} />
        </div>
        <div className="sm:text-right">
          <p className="text-xs font-medium uppercase tracking-wide text-subtle">Global rank</p>
          <p className="mt-1 font-display text-[2.25rem] font-semibold leading-none tabular-nums">{data.rank.rank ? `#${formatNumber(data.rank.rank)}` : "–"}</p>
          <p className="mt-1 text-xs text-muted">{data.rank.rank ? `of ${formatNumber(data.rank.of)} ranked players` : "Earn some XP to get a rank"}</p>
        </div>
      </section>

      <DailyRewardCard />
      <ChallengeSummaryCard />

      <section aria-labelledby="stats-h">
        <SectionHeader id="stats-h" title="All-time" />
        <StatGroup className="gap-y-8">
          <StatBlock label="Games played" value={formatNumber(s.gamesPlayed)} />
          <StatBlock label="Playtime" value={formatDuration(s.playtimeSec)} />
          <StatBlock label="Won / lost" value={`${s.wins} / ${s.losses}`} hint={s.draws ? `${s.draws} drawn` : undefined} />
          <StatBlock label="Win rate" value={s.winRate !== null ? `${s.winRate}%` : "–"} hint={s.winRate === null ? "Needs a game with a result" : undefined} />
          <StatBlock label="Daily streak" value={days(s.currentStreak)} hint={`Longest ${days(s.longestStreak)}`} />
          <StatBlock label="Achievements" value={`${data.achievements.unlocked}/${data.achievements.total}`} />
          <StatBlock label="Favourites" value={formatNumber(data.favorites)} />
          <StatBlock label="XP this week" value={formatNumber(weekXp)} />
        </StatGroup>
      </section>

      <section aria-labelledby="week-h" className="border-t border-line pt-8">
        <SectionHeader id="week-h" title="Last 7 days" subtitle="XP earned per day (UTC)." />
        <BarChart
          title="XP earned per day, last 7 days"
          unit=" XP"
          bars={data.weekly.map((d) => ({ key: d.date, label: new Date(`${d.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }), value: d.xp, detail: `${d.games} ${d.games === 1 ? "game" : "games"}` }))}
        />
      </section>

      <div className="grid gap-10 border-t border-line pt-8 lg:grid-cols-2">
        <section aria-labelledby="bests-h" className="min-w-0">
          <SectionHeader id="bests-h" title="Personal bests" as="h2" href="/history" linkLabel="History" />
          {bests?.length ? (
            <ol className="border-t border-line">
              {bests.slice(0, 8).map((b) => (
                <li key={b.game.slug} className="border-b border-line">
                  <Link href={`/games/${b.game.slug}`} className="group flex min-h-14 items-center gap-3 py-2">
                    {b.game.thumbnailUrl
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={b.game.thumbnailUrl} alt="" className="h-9 w-14 shrink-0 rounded object-cover" />
                      : <span className="h-9 w-14 shrink-0 rounded bg-card" aria-hidden />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium group-hover:text-accent">{b.game.title}</span>
                      <span className="block text-xs text-muted">{b.runs} {b.runs === 1 ? "run" : "runs"}</span>
                    </span>
                    <span className="font-display text-xl font-semibold tabular-nums">{formatNumber(b.best)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <EmptyState compact mascot="play" title="No scores yet" description="Finish a game while logged in and your best score shows up here." action={<LinkButton href="/games" size="sm" variant="secondary">Browse games</LinkButton>} />}
        </section>
        <section aria-labelledby="ach-h" className="min-w-0">
          <SectionHeader id="ach-h" title="Recent achievements" href="/achievements" linkLabel="All achievements" />
          {data.achievements.recent.length ? (
            <ul className="border-t border-line">
              {data.achievements.recent.map((a) => (
                <li key={a.code} className="flex items-start justify-between gap-4 border-b border-line py-3">
                  <div className="min-w-0"><p className="text-sm font-semibold">{a.name}</p><p className="text-sm text-muted">{a.description}</p></div>
                  <span className="shrink-0 text-xs text-subtle">{timeAgo(a.unlockedAt)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact title="No achievements yet" description="The first one unlocks when you finish any game while logged in." />}
        </section>
      </div>
    </div>
  );
}
