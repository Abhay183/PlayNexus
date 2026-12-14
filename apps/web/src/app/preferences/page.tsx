import type { Metadata } from "next";
import { PreferencesPanel } from "@/components/preferences/preferences-panel";

export const metadata: Metadata = {
  title: "Preferences",
  description: "Comfort settings for this device: performance mode, reduced motion and effects, sound, text size and touch controls. No account needed.",
  alternates: { canonical: "/preferences" },
};

export default function PreferencesPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 sm:px-6 lg:pt-12">
      <header className="mb-8">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">Preferences</h1>
        <p className="mt-3 max-w-2xl text-muted">How PlayNexus runs on this device. Changes save as you make them, stay on this device only, and don&apos;t need an account.</p>
      </header>
      <PreferencesPanel />
    </div>
  );
}
