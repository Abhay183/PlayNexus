"use client";
import { formatNumber } from "@/lib/format";
import { useGameViewer } from "@/lib/hooks";

/** "Your best: N" for the signed-in player. Rendered after hydration so the surrounding page stays cacheable. */
export function PersonalBest({ slug }: { slug: string }) {
  const { data: viewer } = useGameViewer(slug);
  if (viewer?.personalBest == null) return null;
  return <p className="mt-4 text-sm text-muted">Your best: <b className="text-warning">{formatNumber(viewer.personalBest)}</b></p>;
}
