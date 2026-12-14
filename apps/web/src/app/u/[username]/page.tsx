import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { api, ApiError } from "@/lib/api";
import { formatDuration, formatNumber } from "@/lib/format";
import type { LevelProgress } from "@/lib/types";
import { Avatar, Badge, EmptyState, ProgressBar, SectionHeader, StatBlock, StatGroup } from "@/components/ui/primitives";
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
  const joined = new Date(p.joinedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
      <header className="flex flex-col gap-6 border-b border-line pb-8 sm:flex-row sm:items-end">
        <div className="relative w-fit shrink-0">
          <Avatar src={p.avatarUrl} name={p.username} size={96} />
          {p.online && <span className="absolute bottom-1.5 right-1.5 h-4 w-4 rounded-full border-[3px] border-bg bg-success" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">{p.displayName}</h1>
            {p.role !== "USER" && <Badge tone="info">Staff</Badge>}
            {p.isPrivate && <Badge>Private</Badge>}
          </div>
          <p className="mt-2 text-muted">
            @{p.username}{p.country ? ` · ${p.country}` : ""}{p.online ? <> · <span className="text-success">online</span></> : null}
          </p>
          <p className="mt-1 text-sm text-subtle">
            Joined {joined} · {plural(p.counts.friends, "friend", "friends")} · {plural(p.counts.followers, "follower", "followers")}
          </p>
        </div>
        <ProfileActions profile={p} />
      </header>

      <div className="grid gap-6 border-b border-line py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-10">
        <p className="flex items-baseline gap-2">
          <span className="font-display text-[3rem] font-bold leading-none tabular-nums text-accent">{p.level.level}</span>
          <span className="text-sm text-muted">level · {formatNumber(p.level.xp)} XP</span>
        </p>
        <div className="max-w-md">
          <ProgressBar value={p.level.progress} label={`Progress to level ${p.level.level + 1}`} />
          <p className="mt-1.5 text-xs tabular-nums text-muted">{formatNumber(Math.max(0, p.level.nextLevelXp - p.level.xp))} XP to level {p.level.level + 1}</p>
        </div>
        {p.bio && <p className="max-w-2xl whitespace-pre-line text-fg/90 sm:col-span-2">{p.bio}</p>}
      </div>

      {p.restricted ? (
        <div className="mt-8"><EmptyState mascot="sleep" title="This profile is private" description="Only their friends can see stats, scores and achievements." /></div>
      ) : (
        <>
          <section aria-label="Stats" className="border-b border-line py-8">
            <StatGroup>
              <StatBlock label="Global rank" value={p.rank?.rank ? `#${formatNumber(p.rank.rank)}` : "–"} hint={p.rank?.rank ? `of ${formatNumber(p.rank.of)}` : "Not ranked yet"} />
              <StatBlock label="Games played" value={formatNumber(p.stats?.gamesPlayed ?? 0)} />
              <StatBlock label="Wins" value={formatNumber(p.stats?.wins ?? 0)} />
              <StatBlock label="Playtime" value={formatDuration(p.stats?.playtimeSec ?? 0)} />
            </StatGroup>
          </section>
          <div className="grid gap-10 pt-8 lg:grid-cols-2">
            <section aria-labelledby="p-bests" className="min-w-0">
              <SectionHeader id="p-bests" title="Best scores" count={p.bests?.length || undefined} />
              {p.bests?.length ? (
                <ol className="border-t border-line">
                  {p.bests.map((b) => (
                    <li key={b.game.slug} className="border-b border-line">
                      <Link href={`/games/${b.game.slug}`} className="group flex min-h-14 items-center gap-3 py-2">
                        {b.game.thumbnailUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={b.game.thumbnailUrl} alt="" className="h-9 w-14 shrink-0 rounded object-cover" />
                          : <span className="h-9 w-14 shrink-0 rounded bg-card" aria-hidden />}
                        <span className="min-w-0 flex-1 truncate text-sm font-medium group-hover:text-accent">{b.game.title}</span>
                        <span className="font-display text-xl font-semibold tabular-nums">{formatNumber(b.best)}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : <p className="border-y border-line py-5 text-sm text-muted">No recorded scores yet.</p>}
            </section>
            <section aria-labelledby="p-ach" className="min-w-0">
              <SectionHeader id="p-ach" title="Achievements" count={p.achievements?.length || undefined} />
              {p.achievements?.length ? (
                <ul className="grid border-t border-line sm:grid-cols-2 sm:gap-x-6">
                  {p.achievements.map((a) => (
                    <li key={a.code} className="border-b border-line py-2.5">
                      <p className="text-sm font-medium">{a.name}</p>
                      <p className="text-xs text-muted">{a.description}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="border-y border-line py-5 text-sm text-muted">None unlocked yet.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
