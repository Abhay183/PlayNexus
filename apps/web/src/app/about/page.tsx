import type { Metadata } from "next";
import { PageHeading } from "@/components/games/game-browser";
import { LinkButton } from "@/components/ui/button";

export const metadata: Metadata = { title: "About PlayNexus", alternates: { canonical: "/about" } };

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-6">
      <PageHeading eyebrow="About us" title="Play More. Compete Harder. Become Legendary." />
      <div className="space-y-5 leading-relaxed text-fg/85">
        <p>PlayNexus is a free-to-play browser gaming platform. Every game runs instantly in your browser – no downloads, no installs and no pay-to-win.</p>
        <p>Every game in our library is an original work built for PlayNexus with procedurally drawn art and synthesised sound, so it loads fast even on slow connections and low-end devices.</p>
        <p>Create a free account to save your scores, earn XP, unlock achievements and climb the leaderboards. Rankings are calculated only from results our servers have recorded and checked – we never display made-up player counts or ratings.</p>
        <p>PlayNexus is built entirely with free and open-source technology.</p>
      </div>
      <div className="mt-8 flex gap-3"><LinkButton href="/games">Start playing</LinkButton><LinkButton href="/contact" variant="secondary">Contact us</LinkButton></div>
    </div>
  );
}
