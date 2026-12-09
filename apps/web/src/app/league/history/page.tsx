import type { Metadata } from "next";
import { SeasonHistory } from "@/components/league/history";

export const metadata: Metadata = { title: "League season history", robots: { index: false } };

export default function HistoryPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <SeasonHistory />
    </div>
  );
}
