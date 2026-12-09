import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeading } from "@/components/games/game-browser";
import { Lobby } from "@/components/multiplayer/lobby";

export const metadata: Metadata = { title: "Multiplayer Lobby", description: "Play chess, cricket, penalty shootouts and board classics live against real players: quick match, public rooms and private room codes.", alternates: { canonical: "/multiplayer" } };

export default function MultiplayerPage() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Play live" title="Multiplayer Lobby" subtitle="Chess, Cricket Duel, Penalty Duel, Four in a Row and more – live against real players. Quick match, public rooms or a private code for a friend." />
      <Suspense><Lobby /></Suspense>
    </div>
  );
}
