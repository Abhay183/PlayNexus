import type { Metadata } from "next";
import { Exhibition } from "@/components/league/exhibition";

export const metadata: Metadata = {
  title: "T20 exhibition match",
  description: "Play a single T20 match against the AI in the PlayNexus T20 league. Runs in your browser; nothing is saved.",
  alternates: { canonical: "/league/exhibition" },
};

export default function ExhibitionPage() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <Exhibition />
    </div>
  );
}
