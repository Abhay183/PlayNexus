"use client";
import { bowlScore, indexRoster, maxOversPerBowler, type InningsCard, type InningsState, type MatchState } from "@/league/engine";
import { cn } from "@/lib/format";
import { bowlerBlock } from "./derive";
import { playerLine, Rating } from "./xi-picker";

/** Choose the bowler for the next over. Ineligible bowlers are shown disabled with the reason. */
export function BowlerPicker({ st, inn, card, eligible, busy, onPick }: { st: MatchState; inn: InningsState; card?: InningsCard; eligible: string[]; busy: boolean; onPick: (id: string) => void }) {
  const xi = st.xi[inn.bowlingTeam];
  const quota = inn.superOver ? 1 : maxOversPerBowler(st.config.overs);
  const list = (xi?.players ?? []).map((id) => indexRoster(st.config.roster).player(id)!).filter((p) => !!p && p.bowl !== "none" && p.role !== "WK")
    .sort((a, b) => Number(eligible.includes(b.id)) - Number(eligible.includes(a.id)) || bowlScore(b.r) - bowlScore(a.r));
  const over = Math.floor(inn.legal / 6) + 1;
  return (
    <div className="space-y-3">
      <div>
        <h2 className="font-display text-lg font-bold">{inn.superOver ? `Super Over ${inn.superOver}: pick your bowler` : `Over ${over} of ${inn.maxOvers}: pick your bowler`}</h2>
        <p className="text-xs text-muted">Each bowler can bowl {quota === 1 ? "one over" : `up to ${quota} overs`}, not two overs in a row, and the keeper can&apos;t bowl.</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 [@media(orientation:landscape)_and_(max-height:520px)]:grid-cols-1">
        {list.map((p) => {
          const why = bowlerBlock(st, inn, p.id, eligible);
          const fig = card?.bowling.find((b) => b.playerId === p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                disabled={!!why || busy}
                onClick={() => onPick(p.id)}
                className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors", why ? "cursor-not-allowed border-line bg-bg-2/40 opacity-60" : "border-line bg-bg-2/70 hover:border-violet/60 hover:bg-violet/10")}
                aria-describedby={why ? `why-${p.id}` : undefined}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{p.name}</div>
                  <div className="truncate text-[11px] text-muted">{playerLine(p)}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3"><Rating label="Bowling" v={bowlScore(p.r)} /><Rating label="Control" v={p.r.control} /></div>
                  {why && <div id={`why-${p.id}`} className="mt-0.5 text-[11px] font-medium text-warning">{why}</div>}
                </div>
                <div className="shrink-0 text-right text-xs tabular-nums text-muted">
                  {fig ? <><div className="font-semibold text-fg">{fig.overs}-{fig.maidens}-{fig.runs}-{fig.wickets}</div><div>O-M-R-W</div></> : <div>yet to bowl</div>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
