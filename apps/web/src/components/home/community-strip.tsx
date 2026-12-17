import Link from "next/link";
import type { Challenge, Leaderboard } from "@/lib/types";
import { formatNumber, timeAgo, formatExact } from "@/lib/format";
import { Avatar, Badge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { TierChip } from "@/components/challenges/challenge-ui";

export interface Highlights {
  achievements: { at: string; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; achievement: { name: string } }[];
  scores: { at: string; score: number; user: { username: string; profile: { displayName: string; avatarUrl: string | null } | null }; game: { slug: string; title: string } }[];
}

const colTitle = "font-display text-lg font-semibold leading-tight";

/** Today's challenge as the feature card, with this week's XP leaders and the latest scores beside it. All live API data. */
export function CommunityStrip({ challenges, leaders, highlights }: { challenges: Challenge[] | null; leaders: Leaderboard | null; highlights: Highlights | null }) {
  const [main, ...more] = challenges ?? [];
  const activity = highlights
    ? [
        ...highlights.scores.map((s) => ({ at: s.at, user: s.user, text: <>scored <b className="font-semibold tabular-nums text-fg">{formatNumber(s.score)}</b> in <Link href={`/games/${s.game.slug}`} className="text-fg underline-offset-4 hover:underline">{s.game.title}</Link></> })),
        ...highlights.achievements.map((a) => ({ at: a.at, user: a.user, text: <>unlocked <b className="font-semibold text-fg">{a.achievement.name}</b></> })),
      ].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 4)
    : [];

  return (
    <section aria-label="Today on PlayNexus" className="mb-14 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      {/* Daily challenge: the one feature card in the row, artwork bleeding to the edge. */}
      <div id="daily-challenge" className="scroll-mt-24 overflow-hidden rounded-2xl border border-line bg-card shadow-[var(--shadow-card)] lg:row-span-2">
        {main ? (
          <div className="grid h-full sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            <Link href={`/play/${main.game.slug}`} className="group relative block aspect-[16/9] overflow-hidden sm:aspect-auto sm:min-h-[19rem]" style={{ backgroundColor: `${main.game.accentColor}22` }} aria-label={`Play ${main.game.title}`}>
              {main.game.thumbnailUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={main.game.thumbnailUrl} alt="" loading="lazy" data-art-zoom className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
              )}
              <span className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent sm:bg-gradient-to-r sm:from-transparent sm:via-transparent sm:to-card/30" aria-hidden />
            </Link>
            <div className="flex flex-col p-5 sm:p-7">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-accent">Daily challenges</h2>
                <Link href="/challenges" className="text-sm font-semibold text-muted hover:text-fg">All challenges</Link>
              </div>
              <p className="mt-3"><TierChip tier={main.tier} /></p>
              <p className="mt-2 font-display text-[1.625rem] font-bold leading-[1.1] tracking-[-0.02em]">
                Score {formatExact(main.targetScore)}+ in {main.game.title}
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                <span className="tabular-nums"><b className="font-semibold text-fg">{main.xpReward} XP</b> reward</span><span aria-hidden>·</span><span>New set at midnight UTC</span>
                {main.completed && <Badge tone="success">Done</Badge>}
              </p>
              <div className="mt-5"><LinkButton href={`/play/${main.game.slug}`}>Take it on</LinkButton></div>
              {more.length > 0 && (
                <div className="mt-auto pt-6">
                  <p className="text-xs font-medium text-subtle">Also today</p>
                  <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
                    {more.map((c) => (
                      <li key={c.id}>
                        <Link href={`/play/${c.game.slug}`} className="flex items-center justify-between gap-3 py-2 hover:text-accent">
                          <span className="flex min-w-0 items-center gap-2"><TierChip tier={c.tier} className="w-[3.75rem] justify-center" /><span className="truncate">{formatExact(c.targetScore)}+ in {c.game.title}</span></span>
                          <span className="shrink-0 tabular-nums text-muted">{c.xpReward} XP</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-6">
            <h2 className="text-sm font-semibold text-accent">Daily challenge</h2>
            <p className="mt-2 text-sm text-muted">No challenge has been set for today yet.</p>
          </div>
        )}
      </div>

      {/* Weekly leaders */}
      <div className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-card)]">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={colTitle}>This week&apos;s leaders</h2>
          <Link href="/leaderboards" className="text-sm font-semibold text-muted hover:text-fg">Full table</Link>
        </div>
        <p className="mt-1.5 text-sm text-muted">XP earned since Monday.</p>
        {leaders?.items.length ? (
          <ol className="mt-3">
            {leaders.items.slice(0, 5).map((e) => (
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
          <p className="mt-3 text-sm text-muted">Nobody yet this week. Finish any game while signed in and you&apos;re on the board.</p>
        )}
      </div>

      {/* Recent activity */}
      <div className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-card)]">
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
