"use client";
/**
 * End-of-over card (every engine version – pure display): this over's balls as chips, runs / wickets, score, CRR /
 * RRR, the batters, the bowler's figures, the partnership and the projected score. Continue (Enter) or auto-continue
 * after a few seconds; when the user has to pick the next bowler there is no auto-continue and the card points to
 * the picker (in the side panel / dock right next to it).
 */
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";
import { ballChip, type OverCardData } from "./derive";
import { initialsName } from "./match-ui";

const CHIP: Record<ReturnType<typeof ballChip>["tone"], string> = {
  dot: "bg-white/[0.08] text-white/60", run: "bg-white/15 text-white", four: "bg-cyan text-[#00141a]", six: "bg-warning text-[#241400]", wicket: "bg-danger text-white", extra: "bg-violet/70 text-white",
};

export interface OverCardState {
  key: string;
  team: string;
  maxOvers: number;
  superOver: number;
  data: OverCardData;
  /** The user picks the next bowler: no auto-continue. */
  needPick: boolean;
  /** Bowler of the next over when already known (AI pick). */
  nextBowler: string | null;
}

export function OverCard({ c, left, total, onContinue }: { c: OverCardState; left: number | null; total: number; onContinue: () => void }) {
  const L = useLeague();
  const d = c.data;
  const name = (id: string) => initialsName(L.player(id)?.name ?? id);
  const overNo = d.over + 1;
  const stat = (k: string, v: string, accent?: string) => (
    <div className="min-w-0 leading-tight">
      <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">{k}</div>
      <div className={cn("font-gaming text-sm font-semibold tabular-nums sm:text-base", accent ?? "text-white")}>{v}</div>
    </div>
  );
  return (
    <div className="mc-shift absolute inset-x-0 bottom-2 z-30 flex justify-center px-2 sm:bottom-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)] [@media(orientation:landscape)_and_(max-height:520px)]:bottom-1"
      role="region" aria-labelledby="over-title" data-testid="over-card">
      <div className="pn-rise w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-[#070a14]/90 text-white shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2 [@media(max-height:520px)]:py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Crest teamId={c.team} size={22} />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan">{c.superOver ? `Super over ${c.superOver}` : `Over ${overNo} of ${c.maxOvers}`}</div>
              <h2 id="over-title" className="font-display text-base font-bold leading-tight">End of over {overNo}</h2>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-gaming text-xl font-bold leading-none tabular-nums">{L.teamShort(c.team)} {d.score[0]}/{d.score[1]}</div>
            <div className="text-[11px] tabular-nums text-white/65">{d.runs} run{d.runs === 1 ? "" : "s"}{d.wickets ? ` · ${d.wickets} wkt${d.wickets === 1 ? "" : "s"}` : ""} this over</div>
          </div>
        </div>
        <div className="space-y-2 px-3 py-2 [@media(max-height:520px)]:space-y-1 [@media(max-height:520px)]:py-1.5">
          <div className="flex flex-wrap items-center gap-1" aria-label={`This over: ${d.balls.map((b) => ballChip(b).text).join(" ")}`}>
            {d.balls.map((b) => { const ch = ballChip(b); return <span key={b.n} className={cn("grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[12px] font-bold tabular-nums", CHIP[ch.tone])}>{ch.text}</span>; })}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] sm:text-[13px]">
            <div className="min-w-0 space-y-0.5">
              {d.batters.map((b) => (
                <div key={b.id} className="flex items-baseline justify-between gap-1.5">
                  <span className={cn("truncate", b.striker ? "font-semibold text-white" : "text-white/75")}>{b.striker && <span className="mr-1 text-[10px] text-warning" aria-label="on strike">▶</span>}{name(b.id)}</span>
                  <span className="shrink-0 font-gaming tabular-nums">{b.runs}<span className="text-[10px] text-white/55"> ({b.balls})</span></span>
                </div>
              ))}
            </div>
            <div className="min-w-0 space-y-0.5 border-l border-white/10 pl-3">
              {d.bowler && (
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="truncate text-white/75">{name(d.bowler.id)}</span>
                  <span className="shrink-0 font-gaming tabular-nums">{d.bowler.wickets}-{d.bowler.runs}{d.bowler.overs && <span className="text-[10px] text-white/55"> ({d.bowler.overs})</span>}</span>
                </div>
              )}
              {d.partnership && (
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="truncate text-white/60">Partnership</span>
                  <span className="shrink-0 font-gaming tabular-nums">{d.partnership.runs}<span className="text-[10px] text-white/55"> ({d.partnership.balls})</span></span>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-1 border-t border-white/10 pt-1.5">
            {stat("CRR", d.crr.toFixed(2))}
            {d.need && d.need.runs > 0 && stat("Need", `${d.need.runs} off ${d.need.balls}`, "text-cyan")}
            {d.rrr !== null && stat("RRR", d.rrr.toFixed(2), "text-cyan")}
            {d.projected !== null && stat("Projected", String(d.projected))}
            {c.nextBowler && <div className="ml-auto min-w-0 text-right leading-tight max-sm:hidden"><div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">Next over</div><div className="truncate text-[13px] font-semibold">{name(c.nextBowler)}</div></div>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-1.5">
          {c.needPick
            ? <p className="min-w-0 text-[12px] font-semibold text-cyan" data-testid="over-card-pick">Pick your bowler for over {overNo + 1}<span className="max-lg:hidden"> in the panel</span><span className="lg:hidden"> below</span><ArrowRight className="ml-1 inline h-3.5 w-3.5 align-[-2px] lg:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden" aria-hidden /></p>
            : <span className="text-[11px] text-white/55" aria-hidden>{left !== null ? `Next over in ${Math.ceil(left)}s` : ""}</span>}
          <Button size="sm" variant={c.needPick ? "secondary" : "primary"} onClick={onContinue} autoFocus={!c.needPick} data-testid="over-continue" className="max-sm:h-11">
            {c.needPick ? "Hide" : "Continue"}{!c.needPick && <Kbd className="ml-1 border-white/25 bg-white/15 text-white max-lg:hidden">Enter</Kbd>}
          </Button>
        </div>
        {left !== null && !c.needPick && (
          <div className="h-0.5 bg-white/10" aria-hidden><div className="h-full bg-cyan transition-[width] duration-200 ease-linear" style={{ width: `${Math.max(0, Math.min(1, left / total)) * 100}%` }} /></div>
        )}
      </div>
    </div>
  );
}
