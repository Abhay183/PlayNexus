import type { Metadata } from "next";
import { SeasonMatch } from "@/components/league/season-match";

export const metadata: Metadata = { title: "League match centre", robots: { index: false } };

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <SeasonMatch id={id} />
    </div>
  );
}
