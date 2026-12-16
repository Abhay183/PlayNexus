import Link from "next/link";
import type { Challenge, Leaderboard } from "@/lib/types";
import { formatNumber, timeAgo } from "@/lib/format";
import { Avatar, Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";

export interface Highlights {
  achievements: { at: string; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; achievement: { name: string } }[];
  scores: { at: string; score: number; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; game: { slug: string; title: string } }[];
}

const colTitle = "font-display text-2xl font-semibold leading-none";

/** Three columns: today's challenge, this week's XP leaders, latest scores and unlocks. All live API data. */
export function CommunityStrip({ challenges, leaders, highlights }: { challenges: Challenge[] | null; leaders: Leaderboard | null; highlights: Highlights | null }) {
  const [main, ...more] = challenges ?? [];
  const activity = highlights
    ? [
        ...highlights.scores.map((s) => ({ at: s.at, user: s.user, text: <>scored <b className="font-semibold tabular-nums text-fg">{formatNumber(s.score)}</b> in <Link href={`/games/${s.game.slug}`} className="text-fg underline-offset-4 hover:underline">{s.game.title}</Link></> })),
        ...highlights.achievements.map((a) => ({ at: a.at, user: a.user, text: <>unlocked <b className="font-semibold text-fg">{a.achievement.name}</b></> })),
      ].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 6)
    : [];

  return (
    <section aria-label="Today on PlayNexus" className="mb-14 grid gap-4 lg:grid-cols-3">
      {/* Daily challenge */}
      <div id="daily-challenge" className="scroll-mt-24 rounded-[var(--radius-card)] border border-line bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className={colTitle}>Daily challenge</h2>
        {main ? (
          <>
            <Link href={`/play/${main.game.slug}`} className="group mt-4 block">
              <div className="aspect-[16/9] overflow-hidden rounded-xl" style={{ backgroundColor: `${main.game.accentColor}22` }}>
                {main.game.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={main.game.thumbnailUrl} alt="" loading="lazy" data-art-zoom className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]" />
                )}
              </div>
              <p className="mt-3 text-lg font-semibold leading-snug group-hover:text-accent">
                Score {formatNumber(main.targetScore)} or more in {main.game.title}
              </p>
            </Link>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
              <span className="tabular-nums">Worth {main.xpReward} XP</span> · <span>Resets at midnight UTC</span>
              {main.completed && <Badge tone="success">Done</Badge>}
            </p>
            {more.length > 0 && (
              <ul className="mt-4 space-y-1 text-sm">
                {more.map((c) => (
                  <li key={c.id}><Link href={`/play/${c.game.slug}`} className="hover:text-accent">Also: {formatNumber(c.targetScore)}+ in {c.game.title}</Link> <span className="text-muted">· {c.xpReward} XP</span></li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="mt-4 text-sm text-muted">No challenge has been set for today yet.</p>
        )}
      </div>

      {/* Weekly leaders */}
      <div className="rounded-[var(--radius-card)] border border-line bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={colTitle}>This week&apos;s leaders</h2>
          <Link href="/leaderboards" className="text-sm font-semibold text-accent hover:underline">Full table</Link>
        </div>
        <p className="mt-1.5 text-sm text-muted">XP earned since Monday.</p>
        {leaders?.items.length ? (
          <ol className="mt-3">
            {leaders.items.slice(0, 6).map((e) => (
              <li key={e.userId} className="border-t border-line first:border-t-0">
                <Link href={`/u/${e.username}`} className="group flex items-center gap-3 py-2">
                  <span className={`w-5 text-right font-display text-xl font-semibold tabular-nums ${e.rank === 1 ? "text-accent" : "text-subtle"}`}>{e.rank}</span>
                  <Avatar src={e.avatarUrl} name={e.username} size={28} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium group-hover:text-accent">{e.displayName}</span>
                  <span className="text-sm font-semibold tabular-nums">{formatNumber(e.value)}<span className="ml-1 text-xs font-normal text-muted">XP</span></span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState compact mascot="cheer" className="mt-4 border-0 bg-bg" title="Nobody on the board yet"
            description="Play any game while signed in to get on this week's board."
            action={<LinkButton href="/games" size="sm" variant="secondary">Pick a game</LinkButton>} />
        )}
      </div>

      {/* Recent activity */}
      <div className="rounded-[var(--radius-card)] border border-line bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className={colTitle}>Recent activity</h2>
        {activity.length ? (
          <ul className="mt-4">
            {activity.map((a, i) => (
              <li key={i} className="flex items-start gap-3 border-t border-line py-2.5 text-sm first:border-t-0 first:pt-0">
                <Avatar src={a.user.profile?.avatarUrl} name={a.user.username} size={28} />
                <p className="min-w-0 flex-1 text-muted">
                  <Link href={`/u/${a.user.username}`} className="font-semibold text-fg hover:text-accent">{a.user.profile?.displayName ?? a.user.username}</Link> {a.text}
                  <span className="block text-xs text-subtle">{timeAgo(a.at)}</span>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted">Nothing yet today. New high scores and achievements will show up here.</p>
        )}
      </div>
    </section>
  );
}
