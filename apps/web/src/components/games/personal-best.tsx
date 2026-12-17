"use client";
import { formatNumber } from "@/lib/format";
import { useGameViewer } from "@/lib/hooks";
import { useMounted } from "./use-viewer";

/** "Your best: N" for the signed-in player. Rendered after hydration so the surrounding page stays cacheable. */
export function PersonalBest({ slug }: { slug: string }) {
  const mounted = useMounted();
  const { data: viewer } = useGameViewer(slug);
  if (!mounted || viewer?.personalBest == null) return null;
  return <p className="mt-4 text-sm text-muted">Your best: <b className="font-semibold tabular-nums text-accent">{formatNumber(viewer.personalBest)}</b></p>;
}

/** Just the number (or "–"), for stat grids. */
export function PersonalBestValue({ slug }: { slug: string }) {
  const mounted = useMounted();
  const { data: viewer } = useGameViewer(slug);
  return <>{mounted && viewer?.personalBest != null ? formatNumber(viewer.personalBest) : "–"}</>;
}
