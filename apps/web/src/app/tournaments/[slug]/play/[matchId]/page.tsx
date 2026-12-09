import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayRedirect } from "@/components/tournaments/play-redirect";

export const metadata: Metadata = { title: "Joining tournament match", robots: { index: false } };

export default async function PlayMatchPage({ params }: { params: Promise<{ slug: string; matchId: string }> }) {
  const { slug, matchId } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug) || !/^[a-z0-9]{10,40}$/.test(matchId)) notFound();
  return <div className="mx-auto max-w-xl px-4 py-16"><PlayRedirect slug={slug} matchId={matchId} /></div>;
}
