import type { Metadata } from "next";
import { PageHeading } from "@/components/games/game-browser";
import { PreferencesPanel } from "@/components/preferences/preferences-panel";

export const metadata: Metadata = {
  title: "Preferences",
  description: "Comfort settings for this device: performance mode, reduced motion and effects, audio mix, text size and touch controls. No account needed.",
  alternates: { canonical: "/preferences" },
};

export default function PreferencesPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6">
      <PageHeading eyebrow="Comfort" title="Preferences" subtitle="Make PlayNexus run and feel right on this device. Works without an account." />
      <PreferencesPanel />
    </div>
  );
}
