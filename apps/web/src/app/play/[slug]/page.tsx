import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { api, ApiError } from "@/lib/api";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { GameCard, GameDetail, Leaderboard } from "@/lib/types";
import { LauncherClient } from "@/components/launcher/launcher-client";
import { PlaySidebar } from "./sidebar";

export const dynamic = "force-dynamic";

// Full-screen games draw edge to edge on notched phones; the launcher pads itself with the safe-area
// insets (env(safe-area-inset-*) is only non-zero with viewport-fit=cover).
export const viewport: Viewport = { viewportFit: "cover" };

async function getGame(slug: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const cookie = (await cookies()).toString();
  try {
    return await api<GameDetail>(`/games/${slug}`, { headers: cookie ? { cookie } : undefined });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: PageProps<"/play/[slug]">): Promise<Metadata> {
  const g = await getGame((await params).slug).catch(() => null);
  return g ? { title: `Play ${g.title}`, description: g.shortDescription, alternates: { canonical: `/games/${g.slug}` } } : { title: "Game not found" };
}

export default async function PlayPage({ params }: PageProps<"/play/[slug]">) {
  const g = await getGame((await params).slug);
  if (!g) notFound();
  // Online-only games have no single-player mode: send players to the lobby.
  if (!g.singlePlayer) redirect(`/multiplayer?game=${g.slug}`);
  const [board, similar] = await Promise.all([
    publicGet<Leaderboard>(`/leaderboards/games/${g.slug}?period=all&page=1`, 30, [TAGS.leaderboards]),
    publicGet<GameCard[]>(`/games/${g.slug}/similar`, REVALIDATE.catalogue, [TAGS.games]),
  ]);
  return (
    <div className="mx-auto max-w-[1920px] py-2 pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.5rem,env(safe-area-inset-left))] sm:py-3 sm:pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1rem,env(safe-area-inset-left))]">
      {/* The game gets the full width and viewport height; details sit below it. */}
      <LauncherClient game={g} />
      <div className="mt-5"><PlaySidebar game={g} board={board} similar={similar ?? []} /></div>
    </div>
  );
}
