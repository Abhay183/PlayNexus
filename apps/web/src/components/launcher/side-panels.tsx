"use client";
import { useEffect, useState, type RefObject } from "react";
import { Crown, Gauge, Keyboard, Trophy } from "lucide-react";
import type { GameDetail } from "@/lib/types";
import { formatNumber } from "@/lib/format";
import { KeyList } from "@/components/ui/kbd";

const MIN_SIDE = 250;

/**
 * Uses the letterbox space beside tall games on wide screens: controls on the left,
 * live run info on the right. Renders nothing when there isn't room.
 */
export function SidePanels({ stageRef, aspect, game, score, best, difficulty, accent }: {
  stageRef: RefObject<HTMLDivElement | null>; aspect: number; game: GameDetail; score: number; best: number | null; difficulty: string; accent: string;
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
  const panel = "pointer-events-auto rounded-2xl border border-white/[0.08] bg-[#0d1222]/80 p-4 backdrop-blur-md animate-fade";
  return (
    <>
      <aside className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2" style={{ left: (side - w) / 2, width: w }} aria-label="Controls">
        <div className={panel}>
          <h3 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-muted"><Keyboard size={14} style={{ color: accent }} /> Controls</h3>
          <dl className="space-y-2.5 text-sm">
            {game.controls.map((c) => (
              <div key={c.action}>
                <dt className="mb-1 text-xs text-muted">{c.action}</dt>
                <dd><KeyList keys={c.keys} /></dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
      <aside className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2" style={{ right: (side - w) / 2, width: w }} aria-label="Run info">
        <div className={`${panel} space-y-3`}>
          <div className="rounded-xl p-3" style={{ background: `linear-gradient(135deg, ${accent}2a, transparent)` }}>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Score</p>
            <p key={score} className="animate-pop font-gaming text-4xl font-bold tabular-nums">{formatNumber(score)}</p>
          </div>
          <Row icon={<Trophy size={15} className="text-warning" />} label="Your best" value={best !== null ? formatNumber(best) : "—"} />
          <Row icon={<Crown size={15} className="text-cyan" />} label="Top score" value={game.stats.topScore ? `${formatNumber(game.stats.topScore.score)} · ${game.stats.topScore.username}` : "—"} />
          <Row icon={<Gauge size={15} className="text-violet-soft" />} label="Difficulty" value={difficulty} />
        </div>
      </aside>
    </>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3 text-sm">
      <span className="flex items-center gap-2 text-muted">{icon} {label}</span>
      <span className="truncate font-semibold">{value}</span>
    </div>
  );
}
