import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import type { TournamentDetail } from "@/lib/tournaments";
import { EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { TournamentDetailView } from "@/components/tournaments/tournament-detail";

export const dynamic = "force-dynamic";

async function load(slug: string): Promise<TournamentDetail | null | "missing"> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return "missing";
  try {
    return await api<TournamentDetail>(`/tournaments/${slug}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return "missing";
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const t = await load(slug);
  if (!t || t === "missing") return { title: "Tournament" };
  return { title: t.title, description: t.description.slice(0, 160), alternates: { canonical: `/tournaments/${t.slug}` } };
}

export default async function TournamentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await load(slug);
  if (t === "missing") notFound();
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      {t ? <TournamentDetailView initial={t} /> : (
        <div className="py-10"><EmptyState mascot="oops" title="We can't load this tournament right now" description="Please try again in a moment." action={<LinkButton href={`/tournaments/${slug}`}>Retry</LinkButton>} /></div>
      )}
    </div>
  );
}
