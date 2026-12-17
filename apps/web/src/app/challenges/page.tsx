import type { Metadata } from "next";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Challenge } from "@/lib/types";
import { PageHeading } from "@/components/games/game-browser";
import { ChallengesView } from "./challenges-view";

// ISR: the day's three challenges are the same for everyone; completion and streaks load client-side per player.
export const revalidate = 60;
export const metadata: Metadata = {
  title: "Daily challenges",
  description: "Three new score challenges every day – easy, medium and hard – with XP rewards and a daily streak.",
  alternates: { canonical: "/challenges" },
};

export default async function ChallengesPage() {
  const initial = await publicGet<Challenge[]>("/challenges/today", REVALIDATE.live, [TAGS.games]);
  return (
    <div className="mx-auto max-w-7xl px-4 pb-14 sm:px-6 lg:px-8">
      <PageHeading title="Daily challenges" subtitle="Three score targets a day: one easy, one medium, one hard. Clear at least one to keep your streak going." />
      <ChallengesView initial={initial} />
    </div>
  );
}
