import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Help", alternates: { canonical: "/help" } };

const link = "font-medium text-fg underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent";

const GROUPS: { id: string; title: string; items: [string, ReactNode][] }[] = [
  {
    id: "playing", title: "Playing",
    items: [
      ["Do I need an account to play?", "No. Every single-player game works as a guest. An account lets you save scores, earn XP and achievements, keep favourites and appear on leaderboards."],
      ["How do I play on my phone?", "Games adapt to your screen. Most let you tap or swipe on the game itself, and games that need arrow keys show on-screen buttons on touch devices. Turn your phone sideways for wide games."],
      ["A game is broken. How do I report it?", "Log in, open the game's page and use “Report a problem”. Moderators review every report."],
    ],
  },
  {
    id: "scores", title: "Scores, XP and levels",
    items: [
      ["Why wasn't my score recorded?", "Our servers check every score. Runs that are very short, or whose score isn't plausible for the time played, aren't recorded. Scores also only save when you're logged in."],
      ["How does XP work?", "You earn XP for finishing games (more for longer runs and wins), daily login rewards, daily challenges and achievements. XP from game runs is capped per day to keep things fair."],
      ["How do levels work?", <>Reaching level L takes 50 × L × (L − 1) XP in total: level 2 at 100 XP, level 3 at 300, level 5 at 1,000 and level 10 at 4,500.</>],
      ["When do daily challenges reset?", "Every day at 00:00 UTC. You can complete each challenge once a day."],
    ],
  },
  {
    id: "account", title: "Your account",
    items: [
      ["I forgot my password", <>Use <Link href="/forgot-password" className={link}>Forgot password</Link> and we&apos;ll email you a reset link.</>],
      ["How do I make my profile private?", <>Go to <Link href="/settings" className={link}>Settings</Link> and turn on Private profile. Private profiles hide stats and achievements from everyone except your friends.</>],
      ["Can I change how the site runs on my device?", <>Yes. <Link href="/preferences" className={link}>Preferences</Link> has performance, motion, sound, text size and touch control settings. They&apos;re saved on the device and don&apos;t need an account.</>],
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 lg:pt-12">
      <header className="max-w-2xl border-b border-line pb-8">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">Help</h1>
        <p className="mt-3 text-muted">Answers to common questions. If yours isn&apos;t here, <Link href="/contact" className={link}>get in touch</Link>.</p>
      </header>
      <div className="grid gap-10 pt-8 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Help topics" className="hidden md:block">
          <ul className="sticky top-24 space-y-2 text-sm">
            {GROUPS.map((g) => <li key={g.id}><a href={`#${g.id}`} className="text-muted transition-colors hover:text-accent">{g.title}</a></li>)}
          </ul>
        </nav>
        <div className="min-w-0 max-w-2xl space-y-10">
          {GROUPS.map((g) => (
            <section key={g.id} id={g.id} aria-labelledby={`${g.id}-h`} className="scroll-mt-24">
              <h2 id={`${g.id}-h`} className="mb-3 font-display text-[1.75rem] font-semibold leading-none">{g.title}</h2>
              <div className="border-t border-line">
                {g.items.map(([q, a]) => (
                  <details key={q} className="group border-b border-line">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium transition-colors hover:text-accent [&::-webkit-details-marker]:hidden">
                      {q}
                      <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center text-lg leading-none text-subtle transition-transform duration-150 group-open:rotate-45">+</span>
                    </summary>
                    <div className="pb-4 pr-8 text-sm leading-relaxed text-muted">{a}</div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
