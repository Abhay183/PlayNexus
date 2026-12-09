import type { Metadata } from "next";
import { SeasonDashboard } from "@/components/league/season-dashboard";

export const metadata: Metadata = { title: "League season", robots: { index: false } };

export default async function SeasonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <SeasonDashboard id={id} />
    </div>
  );
}
