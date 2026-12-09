import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Room } from "@/components/multiplayer/room";
import { TournamentRoomBanner } from "@/components/tournaments/room-banner";

export const metadata: Metadata = { title: "Multiplayer room", robots: { index: false } };

export default async function RoomPage({ params }: PageProps<"/multiplayer/room/[code]">) {
  const { code } = await params;
  const c = code.toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(c)) notFound();
  return <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6"><TournamentRoomBanner code={c} /><Room code={c} /></div>;
}
