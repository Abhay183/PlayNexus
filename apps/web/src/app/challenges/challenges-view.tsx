"use client";
import Link from "next/link";
import { Check, Flame, Play } from "lucide-react";
import type { Challenge, ChallengeSummary } from "@/lib/types";
import { cn, formatNumber, formatExact } from "@/lib/format";
import { useChallengeSummary, useMe, useTodaysChallenges } from "@/lib/hooks";
import { useMounted } from "@/components/games/use-viewer";
import { LinkButton } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/primitives";
import { TierChip, tierOf, useCountdown, useLocalTime } from "@/components/challenges/challenge-ui";

const SHORT_DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

export function ChallengesView({ initial }: { initial: Challenge[] | null }) {
  const mounted = useMounted();
  const { data: me, isLoading: meLoading } = useMe();
  const { data: live } = useTodaysChallenges();
  const { data: summary, isLoading: summaryLoading } = useChallengeSummary();
  const challenges = live ?? initial ?? [];
  const resetsAt = challenges[0]?.resetsAt ?? summary?.resetsAt;
  const countdown = useCountdown(resetsAt);
  const localReset = useLocalTime(resetsAt);
  const done = challenges.filter((c) => c.completed).length;
  const signedIn = mounted && !!me;

  if (!challenges.length) {
    return <EmptyState mascot="sleep" title="No challenges today" description="There are no games that can host a challenge right now. Check back tomorrow." action={<LinkButton href="/games" variant="secondary">Browse games</LinkButton>} />;
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
      <div className="min-w-0">
        {/* Reset clock + today's progress */}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Today</h2>
            <p className="mt-0.5 text-sm text-muted">
              {done === challenges.length && signedIn ? "All done. Come back tomorrow for three new ones." : `${done} of ${challenges.length} done`}
            </p>
          </div>
          <p className="text-sm text-muted" aria-live="off">
            New challenges in <span className="font-semibold tabular-nums text-fg">{countdown ?? "--:--:--"}</span>
            {localReset && <span className="hidden sm:inline"> · {localReset} your time</span>}
          </p>
        </div>

        <ol className="space-y-3">
          {challenges.map((c) => <ChallengeRow key={c.id} c={c} signedIn={signedIn} />)}
        </ol>

        <SweepBar done={done} total={challenges.length} bonus={summary?.today.sweepBonus ?? 150} claimed={!!summary?.today.sweepClaimed} />

        <section aria-labelledby="rules" className="mt-12">
          <h2 id="rules" className="font-display text-xl font-semibold">How it works</h2>
          <dl className="mt-4 grid gap-x-8 gap-y-5 text-sm sm:grid-cols-2">
            {[
              ["One run counts", "Reach the target in a single finished run while signed in. Any difficulty setting counts."],
              ["Targets come from real play", "Each target is set from scores recorded on that game over the last 30 days, so Hard really is hard."],
              ["Three new games every day", "Challenges change at midnight UTC and never repeat the previous day's games."],
              ["Streaks", "Finish at least one challenge a day to keep your streak. Miss a whole day and it starts again."],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="font-semibold">{k}</dt>
                <dd className="mt-1 leading-relaxed text-muted">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label="Your challenge streak">
        {!mounted || meLoading || (me && summaryLoading) ? (
          <div className="rounded-2xl border border-line bg-card p-5"><Skeleton className="h-10 w-32" /><Skeleton className="mt-4 h-16 w-full" /></div>
        ) : signedIn && summary ? (
          <StreakCard s={summary} />
        ) : (
          <div className="rounded-2xl border border-line bg-card p-5">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-accent-soft text-accent" aria-hidden><Flame size={20} /></span>
            <h2 className="mt-3 font-display text-lg font-semibold">Keep a streak going</h2>
            <p className="mt-1 text-sm text-muted">Challenges, streaks and the XP they earn are saved to your account. Guests can still play the games.</p>
            <div className="mt-4 flex gap-2">
              <LinkButton href="/register?next=/challenges" size="sm">Sign up</LinkButton>
              <LinkButton href="/login?next=/challenges" size="sm" variant="secondary">Log in</LinkButton>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function ChallengeRow({ c, signedIn }: { c: Challenge; signedIn: boolean }) {
  const t = tierOf(c.tier);
  return (
    <li className={cn("group relative overflow-hidden rounded-2xl border bg-card transition-colors", c.completed ? "border-success/35" : "border-line hover:border-line-strong")}>
      <span className={cn("absolute inset-y-0 left-0 w-1", t.bar)} aria-hidden />
      <div className="flex flex-col gap-4 p-3 pl-4 sm:flex-row sm:items-center sm:gap-5">
        <Link href={`/play/${c.game.slug}`} className="relative block aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-bg-2 ring-1 ring-line sm:w-48" tabIndex={-1} aria-hidden>
          {c.game.thumbnailUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.game.thumbnailUrl} alt="" className={cn("h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]", c.completed && "opacity-60")} />
          )}
          {c.completed && <span className="absolute inset-0 grid place-items-center"><span className="grid h-10 w-10 place-items-center rounded-full bg-success text-bg"><Check size={22} strokeWidth={3} /></span></span>}
        </Link>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm">
            <TierChip tier={c.tier} />
            <span className="font-semibold tabular-nums text-fg">+{c.xpReward} XP</span>
          </p>
          <h3 className="mt-2 font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.015em]">
            Score {formatExact(c.targetScore)}+ in <Link href={`/games/${c.game.slug}`} className="hover:text-accent">{c.game.title}</Link>
          </h3>
          <p className="mt-1 text-sm text-muted">
            {c.completed ? "Completed today." : signedIn ? "In one run. Your result is checked when the run ends." : "In one run. Log in first so the result counts."}
          </p>
        </div>
        <div className="shrink-0 sm:pr-2">
          {c.completed
            ? <LinkButton href={`/play/${c.game.slug}`} variant="secondary" className="w-full sm:w-auto">Play again</LinkButton>
            : <LinkButton href={`/play/${c.game.slug}`} className="w-full sm:w-auto"><Play size={16} fill="currentColor" aria-hidden /> Play</LinkButton>}
        </div>
      </div>
    </li>
  );
}

function SweepBar({ done, total, bonus, claimed }: { done: number; total: number; bonus: number; claimed: boolean }) {
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">{claimed ? "Clean sweep" : "Clear all three"}</p>
        <p className="text-sm text-muted">{claimed ? `You earned the +${bonus} XP bonus today.` : `Finish every challenge today for a +${bonus} XP bonus.`}</p>
      </div>
      <div className="flex items-center gap-1.5" role="img" aria-label={`${done} of ${total} challenges done`}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn("h-2 w-10 rounded-full", i < done ? "bg-accent" : "bg-fg/[0.1]")} />
        ))}
      </div>
    </div>
  );
}

function StreakCard({ s }: { s: ChallengeSummary }) {
  const lastIdx = s.history.length - 1;
  return (
    <>
      <div className="rounded-2xl border border-line bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">Challenge streak</p>
            <p className="mt-1 flex items-baseline gap-2">
              <span className={cn("font-display text-5xl font-bold leading-none tabular-nums", s.streak > 0 ? "text-fg" : "text-subtle")}>{s.streak}</span>
              <span className="text-muted">{s.streak === 1 ? "day" : "days"}</span>
            </p>
          </div>
          <span className={cn("grid h-11 w-11 place-items-center rounded-full", s.streak > 0 ? "bg-accent-soft text-accent" : "bg-fg/[0.06] text-subtle")} aria-hidden>
            <Flame size={22} fill={s.streak > 0 ? "currentColor" : "none"} />
          </span>
        </div>
        <p className={cn("mt-3 text-sm", s.streakAtRisk && s.today.completed === 0 ? "font-medium text-warning" : "text-muted")}>
          {s.today.completed > 0 ? "Today counts. See you tomorrow."
            : s.streakAtRisk ? "Finish one challenge today to keep it going."
            : s.bestStreak > 0 ? "Finish a challenge today to start a new streak." : "Finish a challenge today to start your first streak."}
        </p>

        {/* Last 14 days */}
        <div className="mt-5">
          <div className="grid grid-cols-14 gap-1" role="list" aria-label="Last 14 days">
            {s.history.map((d, i) => {
              const full = d.total > 0 && d.completed >= d.total;
              return (
                <span key={d.date} role="listitem" title={`${SHORT_DATE.format(new Date(d.date))}: ${d.completed} of ${d.total || 3}`}
                  className={cn("aspect-square rounded-[4px]",
                    full ? "bg-accent" : d.completed > 0 ? "bg-accent/45" : "bg-fg/[0.08]",
                    i === lastIdx && "ring-2 ring-fg/40 ring-offset-2 ring-offset-card")}>
                  <span className="sr-only">{SHORT_DATE.format(new Date(d.date))}: {d.completed} of {d.total} done</span>
                </span>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-subtle">
            <span>{SHORT_DATE.format(new Date(s.history[0].date))}</span><span>Today</span>
          </div>
          <div className="mt-3 flex items-center gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-accent/45" />Some</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-accent" />All three</span>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2">
        {([["Best streak", `${s.bestStreak}`], ["Completed", formatNumber(s.totalCompleted)], ["XP earned", formatNumber(s.xpEarned)]] as const).map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-card px-3 py-3">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="mt-1 font-display text-xl font-bold tabular-nums leading-none">{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
