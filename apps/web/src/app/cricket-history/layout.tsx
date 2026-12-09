import type { Metadata } from "next";
import { AttributionFooter } from "@/components/cricket-history/ui";
import type { Overview } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

export const metadata: Metadata = {
  title: { default: "IPL history (Cricsheet data)", template: "%s · IPL history · PlayNexus" },
  description: "Historical IPL seasons, scorecards, players and records computed from Cricsheet ball-by-ball data (ODC-By 1.0). Not affiliated with the IPL or BCCI.",
};

/** Every historical page carries the Cricsheet attribution and the non-affiliation note. */
export default async function HistoryLayout({ children }: { children: React.ReactNode }) {
  const o = await histGet<Overview>("/overview").catch(() => null);
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pb-10 sm:px-6">
      {children}
      <AttributionFooter source={o?.source ?? null} />
    </div>
  );
}
