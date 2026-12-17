"use client";
import Link from "next/link";
import { Check, Flame } from "lucide-react";
import { cn } from "@/lib/format";
import { useChallengeSummary, useTodaysChallenges } from "@/lib/hooks";
import { TierChip, useCountdown } from "./challenge-ui";

/** Dashboard strip: challenge streak, today's three challenges as ticks, and a way into /challenges. */
export function ChallengeSummaryCard() {
  const { data: s } = useChallengeSummary();
  const { data: list } = useTodaysChallenges();
  const countdown = useCountdown(s?.resetsAt);
  if (!s || !list?.length) return null;
  return (
    <section aria-labelledby="ch-h" className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:items-center sm:gap-8">
      <div className="flex items-center gap-4">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", s.streak > 0 ? "bg-accent-soft text-accent" : "bg-fg/[0.06] text-subtle")} aria-hidden>
          <Flame size={24} fill={s.streak > 0 ? "currentColor" : "none"} />
        </span>
        <div>
          <h2 id="ch-h" className="text-sm text-muted">Challenge streak</h2>
          <p className="font-display text-2xl font-bold tabular-nums leading-tight">{s.streak} {s.streak === 1 ? "day" : "days"}</p>
        </div>
      </div>
      <ul className="flex min-w-0 flex-1 flex-wrap gap-2">
        {list.map((c) => (
          <li key={c.id}>
            <Link href={`/play/${c.game.slug}`} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors", c.completed ? "border-success/35 text-muted" : "border-line hover:border-line-strong")}>
              {c.completed ? <Check size={15} strokeWidth={3} className="text-success" aria-label="Done" /> : <TierChip tier={c.tier} />}
              <span className="max-w-[10rem] truncate">{c.game.title}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 items-center gap-4 text-sm">
        <span className="text-muted">{s.today.completed}/{s.today.total} today{countdown ? <> · resets in <span className="tabular-nums">{countdown}</span></> : null}</span>
        <Link href="/challenges" className="font-semibold text-fg hover:text-accent">View</Link>
      </div>
    </section>
  );
}
