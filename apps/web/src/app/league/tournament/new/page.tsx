import type { Metadata } from "next";
import { NewTournamentWizard } from "@/components/league/tournament/new-tournament";

export const metadata: Metadata = { title: "New custom tournament", description: "Create a custom T20 tournament: pick the teams, the format and the overs.", robots: { index: false } };

export default function NewTournamentPage() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <NewTournamentWizard />
    </div>
  );
}
