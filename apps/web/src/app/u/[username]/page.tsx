import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { Award, Calendar, Gamepad2, Lock, Trophy } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatDuration, formatNumber } from "@/lib/format";
import type { LevelProgress } from "@/lib/types";
import { Avatar, Badge, Card, EmptyState, ProgressBar } from "@/components/ui/primitives";
import { CategoryIcon } from "@/components/games/category-icon";
import { ProfileActions } from "./profile-actions";

export const dynamic = "force-dynamic";

export interface Profile {
  id: string; username: string; displayName: string; avatarUrl: string | null; bio: string | null; country: string | null; role: string;
  joinedAt: string; online: boolean; isPrivate: boolean; level: LevelProgress; isSelf: boolean; restricted: boolean;
  counts: { followers: number; following: number; friends: number };
  relationship: { friend: boolean; outgoingRequestId: string | null; incomingRequestId: string | null; following: boolean; blocked: boolean } | null;
  stats?: { gamesPlayed: number; wins: number; losses: number; draws: number; playtimeSec: number; currentStreak: number; longestStreak: number };
  rank?: { rank: number | null; of: number };
  achievements?: { code: string; name: string; description: string; icon: string; unlockedAt: string }[];
  bests?: { game: { slug: string; title: string; thumbnailUrl: string | null }; best: number }[];
}

async function getProfile(username: string) {
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return null;
  const cookie = (await cookies()).toString();
  try { return await api<Profile>(`/users/${username}`, { headers: cookie ? { cookie } : undefined }); }
  catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e; }
}

export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const p = await getProfile((await params).username).catch(() => null);
  return p ? { title: `${p.displayName} (@${p.username})`, description: `${p.displayName} is level ${p.level.level} on PlayNexus.` } : { title: "Player not found" };
}

export default async function ProfilePage({ params }: PageProps<"/u/[username]">) {
  const p = await getProfile((await params).username);
  if (!p) notFound();
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <Card className="relative overflow-hidden p-6">
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-r from-violet/30 via-cyan/10 to-transparent" aria-hidden />
        <div className="relative flex flex-wrap items-end gap-5">
          <div className="relative">
            <Avatar src={p.avatarUrl} name={p.username} size={96} className="ring-4 ring-card" />
            {p.online && <span className="absolute bottom-1.5 right-1.5 h-4 w-4 rounded-full bg-success ring-4 ring-card" aria-label="Online" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-3xl font-bold">{p.displayName}</h1>
              {p.role !== "USER" && <Badge tone="cyan">Staff</Badge>}
              {p.isPrivate && <Badge><Lock size={11} /> Private</Badge>}
            </div>
            <p className="text-muted">@{p.username}{p.country ? ` · ${p.country}` : ""}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Calendar size={12} /> Joined {new Date(p.joinedAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })} · {p.counts.friends} friend{p.counts.friends === 1 ? "" : "s"} · {p.counts.followers} follower{p.counts.followers === 1 ? "" : "s"}</p>
          </div>
          <ProfileActions profile={p} />
        </div>
        {p.bio && <p className="relative mt-5 max-w-2xl whitespace-pre-line text-fg/85">{p.bio}</p>}
        <div className="relative mt-5 max-w-md">
          <div className="mb-1.5 flex justify-between text-sm"><span className="font-semibold">Level {p.level.level}</span><span className="text-muted">{formatNumber(p.level.xp)} XP</span></div>
          <ProgressBar value={p.level.progress} />
        </div>
      </Card>

      {p.restricted ? (
        <div className="mt-6"><EmptyState icon={<Lock />} title="This profile is private" description="Only friends can see this player's stats and achievements." /></div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Global rank", p.rank?.rank ? `#${p.rank.rank}` : "—"],
              ["Games played", formatNumber(p.stats?.gamesPlayed ?? 0)],
              ["Wins", formatNumber(p.stats?.wins ?? 0)],
              ["Playtime", formatDuration(p.stats?.playtimeSec ?? 0)],
            ].map(([l, v]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className="font-gaming text-2xl font-bold">{v}</p></Card>)}
          </div>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section>
              <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold"><Trophy size={19} className="text-violet-soft" /> Best scores</h2>
              {p.bests?.length ? (
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
                  {p.bests.map((b) => (
                    <li key={b.game.slug}><Link href={`/games/${b.game.slug}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={b.game.thumbnailUrl ?? ""} alt="" className="h-9 w-16 rounded object-cover" />
                      <span className="flex-1 truncate text-sm font-medium">{b.game.title}</span>
                      <span className="font-gaming text-lg font-bold text-warning">{formatNumber(b.best)}</span>
                    </Link></li>
                  ))}
                </ul>
              ) : <EmptyState icon={<Gamepad2 />} title="No scores yet" />}
            </section>
            <section>
              <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold"><Award size={19} className="text-violet-soft" /> Achievements ({p.achievements?.length ?? 0})</h2>
              {p.achievements?.length ? (
                <ul className="grid grid-cols-2 gap-2">
                  {p.achievements.map((a) => (
                    <li key={a.code} className="flex items-center gap-2.5 rounded-xl border border-warning/25 bg-warning/5 p-3" title={a.description}>
                      <span className="text-warning"><CategoryIcon name={a.icon} size={18} /></span>
                      <span className="truncate text-sm font-medium">{a.name}</span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState icon={<Award />} title="No achievements yet" />}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
