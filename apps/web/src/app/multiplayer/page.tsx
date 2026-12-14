import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeading } from "@/components/games/game-browser";
import { Lobby } from "@/components/multiplayer/lobby";

export const metadata: Metadata = { title: "Play Online – Multiplayer Lobby", description: "Play chess, cricket, penalty shootouts and board classics live against real players: quick match, public rooms and private room codes.", alternates: { canonical: "/multiplayer" } };

export default function MultiplayerPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <PageHeading title="Play online" subtitle="Live games against other people. Use quick match to get paired with whoever's waiting, or open a room and send a friend the code." />
      <Suspense><Lobby /></Suspense>
    </div>
  );
}
