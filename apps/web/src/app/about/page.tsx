import type { Metadata } from "next";
import { LinkButton } from "@/components/ui/button";

export const metadata: Metadata = { title: "About PlayNexus", alternates: { canonical: "/about" } };

const POINTS: [string, string][] = [
  ["No downloads", "Every game runs in your browser. Nothing to install, nothing to pay for, and no pay-to-win."],
  ["Made here", "Every game is an original built for PlayNexus. The art is drawn by code and the sound is synthesised, so games load quickly on slow connections and older devices."],
  ["Honest numbers", "Rankings only use results our servers have recorded and checked. We don't show made-up player counts or ratings."],
  ["Open tools", "PlayNexus is built entirely with free and open-source software."],
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 lg:pt-12">
      <header className="max-w-2xl">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">About PlayNexus</h1>
        <p className="mt-4 text-lg leading-relaxed text-fg/90">
          PlayNexus is a free site of browser games. Open one and you&apos;re playing a few seconds later.
          Make an account if you want your scores saved, XP and achievements, and a place on the leaderboards.
        </p>
      </header>
      <dl className="mt-10 grid border-t border-line sm:grid-cols-2 sm:gap-x-10">
        {POINTS.map(([t, d]) => (
          <div key={t} className="border-b border-line py-5">
            <dt className="font-display text-[1.375rem] font-semibold leading-tight">{t}</dt>
            <dd className="mt-1.5 text-muted">{d}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-8 flex flex-wrap gap-3">
        <LinkButton href="/games">Browse games</LinkButton>
        <LinkButton href="/contact" variant="secondary">Contact us</LinkButton>
      </div>
    </div>
  );
}
