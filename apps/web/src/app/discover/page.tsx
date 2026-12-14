import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading } from "@/components/games/game-browser";
import { DiscoverClient } from "@/components/discover/discover-client";

export const metadata: Metadata = {
  title: "Find a Game for Right Now",
  description: "Tell PlayNexus your mood, time and device and get a ranked list of games, each with the reason it was picked – plus shelves for quick games, beginners and older devices.",
  alternates: { canonical: "/discover" },
};

export default function DiscoverPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Find me a game" subtitle={<>A few questions, then every game ranked for you with the reason it fits. Or browse by mood in <Link href="/worlds" className="font-medium text-fg underline underline-offset-4 hover:text-accent">Worlds</Link>.</>} />
      <DiscoverClient />
    </div>
  );
}
