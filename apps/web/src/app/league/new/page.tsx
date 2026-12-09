import type { Metadata } from "next";
import { NewSeasonWizard } from "@/components/league/new-season";

export const metadata: Metadata = { title: "New league season", description: "Choose a franchise, format and difficulty for a new T20 league season.", alternates: { canonical: "/league/new" } };

export default async function NewSeasonPage({ searchParams }: { searchParams: Promise<{ team?: string | string[] }> }) {
  const { team } = await searchParams;
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <NewSeasonWizard initialTeam={typeof team === "string" ? team : undefined} />
    </div>
  );
}
