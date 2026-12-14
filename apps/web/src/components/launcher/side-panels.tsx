"use client";
import { useEffect, useState, type RefObject } from "react";
import type { GameDetail } from "@/lib/types";
import { formatNumber } from "@/lib/format";
import { KeyList } from "@/components/ui/kbd";
import { ControlsTable } from "@/components/games/game-guide";
import { guideFor } from "@/lib/game-guides";

const MIN_SIDE = 250;

/**
 * Uses the letterbox space beside tall games on wide screens: controls on the left,
 * live run info on the right. Renders nothing when there isn't room.
 */
export function SidePanels({ stageRef, aspect, game, score, best, difficulty }: {
  stageRef: RefObject<HTMLDivElement | null>; aspect: number; game: GameDetail; score: number; best: number | null; difficulty: string;
}) {
  const [side, setSide] = useState(0);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setSide(Math.floor((width - height * aspect) / 2));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageRef, aspect]);
  if (side < MIN_SIDE) return null;
  const w = Math.min(side - 48, 320);
  const guide = guideFor(game.slug);
  const panel = "pointer-events-auto rounded-md border border-line bg-card p-4 animate-fade";
  return (
    <>
      <aside className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2" style={{ left: (side - w) / 2, width: w }} aria-label="Controls">
        <div className={panel}>
          <h3 className="mb-3 font-display text-lg font-semibold">Controls</h3>
          {guide ? <div className="max-h-[60vh] overflow-y-auto"><ControlsTable controls={guide.controls} compact /></div> : (
            <dl className="space-y-2.5 text-sm">
              {game.controls.map((c) => (
                <div key={c.action}>
                  <dt className="mb-1 text-xs text-muted">{c.action}</dt>
                  <dd><KeyList keys={c.keys} /></dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </aside>
      <aside className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2" style={{ right: (side - w) / 2, width: w }} aria-label="Run info">
        <div className={`${panel} space-y-3`}>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Score</p>
            <p key={score} className="animate-pop font-display text-5xl font-bold leading-none text-accent tabular-nums">{formatNumber(score)}</p>
          </div>
          <Row label="Your best" value={best !== null ? formatNumber(best) : "–"} />
          <Row label="Top score" value={game.stats.topScore ? `${formatNumber(game.stats.topScore.score)} · ${game.stats.topScore.username}` : "–"} />
          <Row label="Difficulty" value={difficulty} />
        </div>
      </aside>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line pt-3 text-sm">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="truncate font-semibold tabular-nums">{value}</span>
    </div>
  );
}
