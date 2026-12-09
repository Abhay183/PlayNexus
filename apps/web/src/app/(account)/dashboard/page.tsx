"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Award, Clock, Flame, Gamepad2, Medal, Percent, Swords, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { formatDuration, formatNumber, timeAgo } from "@/lib/format";
import type { LevelProgress } from "@/lib/types";
import { Card, EmptyState, ProgressBar, SectionHeader } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { BarChart } from "@/components/bar-chart";
import { DailyRewardCard } from "@/components/home/daily-reward";

interface Dashboard {
  level: LevelProgress;
  stats: { gamesPlayed: number; playtimeSec: number; wins: number; losses: number; draws: number; winRate: number | null; currentStreak: number; longestStreak: number };
  rank: { rank: number | null; of: number };
  favorites: number;
  achievements: { recent: { code: string; name: string; description: string; unlockedAt: string }[]; unlocked: number; total: number };
  weekly: { date: string; games: number; playtimeSec: number; wins: number; xp: number }[];
}
interface Best { game: { slug: string; title: string; thumbnailUrl: string | null }; best: number; runs: number }

export default function DashboardPage() {
  const { data: me } = useMe();
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dashboard>("/me/dashboard") });
  const { data: bests } = useQuery({ queryKey: ["bests"], queryFn: () => api<Best[]>("/me/bests") });

  if (isLoading || !data) return <div className="grid gap-4 sm:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-24 rounded-xl" />)}</div>;
  const s = data.stats;
  const tile = (icon: React.ReactNode, label: string, value: string, sub?: string) => (
    <Card className="p-4">
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted">{icon}{label}</div>
      <p className="font-gaming text-3xl font-bold leading-none">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">Welcome back,</p>
          <h1 className="font-display text-3xl font-bold">{me?.profile?.displayName ?? me?.username}</h1>
        </div>
        <LinkButton href="/games"><Gamepad2 size={17} /> Play a game</LinkButton>
      </div>

      <Card className="overflow-hidden p-5">
        <div className="flex flex-wrap items-center gap-5">
          <div className="grid h-20 w-20 place-items-center rounded-2xl bg-gradient-to-br from-violet to-cyan font-gaming text-4xl font-bold text-white">{data.level.level}</div>
          <div className="min-w-[220px] flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Player level</p>
            <p className="font-display text-xl font-semibold">Level {data.level.level} · {formatNumber(data.level.xp)} XP</p>
            <ProgressBar value={data.level.progress} className="mt-2" />
            <p className="mt-1 text-xs text-muted">{formatNumber(data.level.nextLevelXp - data.level.xp)} XP to level {data.level.level + 1}</p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wider text-muted">Global rank</p>
            <p className="font-gaming text-3xl font-bold text-violet-soft">{data.rank.rank ? `#${data.rank.rank}` : "—"}</p>
            <p className="text-xs text-muted">{data.rank.rank ? `of ${formatNumber(data.rank.of)} ranked players` : "Earn XP to get ranked"}</p>
          </div>
        </div>
      </Card>

      <DailyRewardCard />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tile(<Gamepad2 size={13} />, "Games played", formatNumber(s.gamesPlayed))}
        {tile(<Clock size={13} />, "Playtime", formatDuration(s.playtimeSec))}
        {tile(<Trophy size={13} />, "Wins / Losses", `${s.wins} / ${s.losses}`, s.draws ? `${s.draws} draws` : undefined)}
        {tile(<Percent size={13} />, "Win rate", s.winRate !== null ? `${s.winRate}%` : "—", s.winRate === null ? "Win or lose a game to start" : undefined)}
        {tile(<Flame size={13} />, "Current streak", `${s.currentStreak}d`, `Best ${s.longestStreak}d`)}
        {tile(<Award size={13} />, "Achievements", `${data.achievements.unlocked}/${data.achievements.total}`)}
        {tile(<Medal size={13} />, "Favorites", String(data.favorites))}
        {tile(<Swords size={13} />, "XP this week", formatNumber(data.weekly.reduce((a, d) => a + d.xp, 0)))}
      </div>

      <Card className="p-5">
        <SectionHeader title="Weekly performance" subtitle="XP earned per day, last 7 days (UTC)" />
        <BarChart
          title="XP earned per day, last 7 days"
          unit=" XP"
          bars={data.weekly.map((d) => ({ key: d.date, label: new Date(`${d.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }), value: d.xp, detail: `${d.games} games` }))}
        />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <SectionHeader title="Personal bests" action={<Link href="/history" className="text-sm text-violet-soft hover:text-fg">History</Link>} />
          {bests?.length ? (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {bests.slice(0, 8).map((b) => (
                <li key={b.game.slug}>
                  <Link href={`/games/${b.game.slug}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.game.thumbnailUrl ?? ""} alt="" className="h-9 w-16 rounded object-cover" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{b.game.title}</span>
                    <span className="text-xs text-muted">{b.runs} {b.runs === 1 ? "run" : "runs"}</span>
                    <span className="w-20 text-right font-gaming text-lg font-bold text-warning">{formatNumber(b.best)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <EmptyState mascot="play" tone="cyan" title="No scores yet" description="Finish a game while logged in to record your first personal best." action={<LinkButton href="/games" size="sm">Browse games</LinkButton>} />}
        </section>
        <section>
          <SectionHeader title="Recent achievements" action={<Link href="/achievements" className="text-sm text-violet-soft hover:text-fg">All achievements</Link>} />
          {data.achievements.recent.length ? (
            <ul className="space-y-2">
              {data.achievements.recent.map((a) => (
                <li key={a.code} className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-warning/15 text-warning"><Award size={18} /></span>
                  <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{a.name}</p><p className="truncate text-xs text-muted">{a.description}</p></div>
                  <span className="text-xs text-muted">{timeAgo(a.unlockedAt)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No achievements yet" description="Your first one is a single finished game away." />}
        </section>
      </div>
    </div>
  );
}
