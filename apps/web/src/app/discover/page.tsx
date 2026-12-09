import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading } from "@/components/games/game-browser";
import { DiscoverClient } from "@/components/discover/discover-client";

export const metadata: Metadata = {
  title: "Discover – Find the Right Game for Right Now",
  description: "Tell us your mood, time and device and PlayNexus picks games for you with clear reasons – plus quick-game, beginner and low-end-device shelves.",
  alternates: { canonical: "/discover" },
};

export default function DiscoverPage() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-6">
      <PageHeading eyebrow="Smart discovery" title="Find your next game" subtitle="A few quick taps and we'll rank every game for your mood, time and device – with the reasons behind each pick." />
      <p className="-mt-5 mb-6 text-sm text-muted">Or explore by theme in <Link href="/worlds" className="font-medium text-violet-soft hover:text-fg">Nexus Worlds</Link>.</p>
      <DiscoverClient />
    </div>
  );
}
