import type { Metadata } from "next";
import type { ComponentType } from "react";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "3D scene preview (dev)", robots: { index: false, follow: false } };

// The preview is only ever imported in development: NODE_ENV is inlined at build time, so the production build
// drops this dead branch and the workbench never ships.
const loadPreview: (() => Promise<{ DevScenePreview: ComponentType }>) | null =
  process.env.NODE_ENV === "production" ? null : () => import("@/components/league/match/scene3d/dev-preview");

/** Development-only workbench for the 3D match renderer. 404 in production builds. */
export default async function DevScenePage() {
  if (!loadPreview) notFound();
  const { DevScenePreview } = await loadPreview();
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <DevScenePreview />
    </div>
  );
}
