import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading } from "@/components/games/game-browser";

export const metadata: Metadata = { title: "Help Center", alternates: { canonical: "/help" } };

const FAQ: [string, React.ReactNode][] = [
  ["Do I need an account to play?", "No. Every single-player game can be played as a guest. An account lets you save scores, earn XP and achievements, keep favorites and appear on leaderboards."],
  ["Why wasn't my score recorded?", "Scores are checked by our servers. Runs that are extremely short, or whose score isn't plausible for the time played, are not recorded. Scores also only save when you are logged in."],
  ["How does XP work?", "You earn XP for finishing games (more for longer runs and wins), daily login rewards, daily challenges and achievements. XP from game runs is capped per day to keep things fair."],
  ["How do levels work?", "Reaching level L needs 50 × L × (L − 1) total XP: level 2 at 100 XP, level 3 at 300, level 5 at 1,000, level 10 at 4,500."],
  ["When do daily challenges reset?", "Every day at 00:00 UTC. Each challenge can be completed once per day."],
  ["How do I play on my phone?", "Games adapt to your screen. Most support tapping or swiping directly on the game, and games that need arrow keys show on-screen buttons on touch devices. Rotate to landscape for wide games."],
  ["I forgot my password", <>Use <Link href="/forgot-password" className="text-violet-soft underline">Forgot password</Link> to get a reset link by email.</>],
  ["How do I make my profile private?", <>Go to <Link href="/settings" className="text-violet-soft underline">Settings</Link> → Privacy. Private profiles hide stats and achievements from everyone except friends.</>],
  ["A game is broken – how do I report it?", "Open the game's page and use “Report a problem” at the bottom. Our moderators review every report."],
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-6">
      <PageHeading eyebrow="Support" title="Help Center" subtitle="Answers to the most common questions." />
      <div className="space-y-3">
        {FAQ.map(([q, a]) => (
          <details key={q} className="group rounded-xl border border-line bg-card px-5 py-4 open:border-violet/40">
            <summary className="cursor-pointer list-none font-semibold marker:hidden">{q}</summary>
            <div className="mt-2 text-sm leading-relaxed text-muted">{a}</div>
          </details>
        ))}
      </div>
      <p className="mt-8 text-sm text-muted">Still stuck? <Link href="/contact" className="text-violet-soft underline">Contact us</Link>.</p>
    </div>
  );
}
