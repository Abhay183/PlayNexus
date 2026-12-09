import type { Metadata } from "next";
import { TournamentDashboard } from "@/components/league/tournament/tournament-dashboard";

export const metadata: Metadata = { title: "Custom tournament", robots: { index: false } };

export default async function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <TournamentDashboard id={id} />
    </div>
  );
}
