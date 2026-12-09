"use client";
import dynamic from "next/dynamic";
import type { GameDetail } from "@/lib/types";

/** The launcher depends on browser-only APIs (canvas, WebAudio, localStorage), so it never renders on the server. */
const GameLauncher = dynamic(() => import("./game-launcher").then((m) => m.GameLauncher), {
  ssr: false,
  loading: () => <div className="skeleton w-full rounded-3xl" style={{ height: "max(417px, calc(100dvh - 83px))" }} />,
});

export function LauncherClient({ game }: { game: GameDetail }) {
  return <GameLauncher game={game} />;
}
