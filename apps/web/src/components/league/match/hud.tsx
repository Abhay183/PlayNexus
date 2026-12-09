"use client";
import { oversString, type BallEvent, type Conditions, type InningsCard, type InningsState } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "../team";
import { useLeague } from "../league-data";
import { ConditionsChip } from "./controls-v3";
import { ballChip, chaseInfo, CHIP_TONE } from "./derive";

export function Scoreboard({ inn, userTeam, overs, conditions }: { inn: InningsState; userTeam: string | null; overs: number; conditions?: Conditions | null }) {
  const L = useLeague();
  const chase = chaseInfo(inn);
  const crr = inn.legal ? (inn.runs * 6) / inn.legal : 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-line bg-[linear-gradient(90deg,rgb(128_92_255/0.18),transparent_55%)] bg-bg-2/90 px-3 py-2 sm:px-4" aria-live="polite">
      <div className="flex min-w-0 items-center gap-2.5">
        <Crest teamId={inn.battingTeam} size={30} />
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-gaming text-sm font-bold tracking-wider" style={{ color: teamInk(L.team(inn.battingTeam)) }}>{L.teamShort(inn.battingTeam)}</span>
            <span className="font-gaming text-3xl font-bold leading-none tabular-nums">{inn.runs}/{inn.wickets}</span>
            <span className="text-sm tabular-nums text-muted">({oversString(inn.legal)}/{inn.maxOvers})</span>
          </div>
          <div className="flex flex-wrap gap-x-2 text-[11px] text-muted">
            {inn.superOver ? <span className="font-semibold text-warning">SUPER OVER {inn.superOver}</span> : <span>{userTeam === inn.battingTeam ? "You're batting" : userTeam ? "You're bowling" : `${overs}-over match`}</span>}
            {inn.freeHit && <span className="rounded bg-warning/20 px-1 font-bold text-warning">FREE HIT</span>}
            {conditions && <ConditionsChip c={conditions} inn={inn} />}
          </div>
        </div>
      </div>
      <dl className="flex gap-4 text-right text-xs">
        <div><dt className="text-muted">CRR</dt><dd className="font-gaming text-lg font-bold tabular-nums">{crr.toFixed(2)}</dd></div>
        {chase && (
          <>
            <div><dt className="text-muted">Target</dt><dd className="font-gaming text-lg font-bold tabular-nums">{inn.target}</dd></div>
            <div><dt className="text-muted">RRR</dt><dd className="font-gaming text-lg font-bold tabular-nums">{chase.rrr !== null && chase.need > 0 ? chase.rrr.toFixed(2) : "–"}</dd></div>
          </>
        )}
      </dl>
      {chase && chase.need > 0 && (
        <p className="w-full text-xs font-semibold text-cyan">Need {chase.need} run{chase.need === 1 ? "" : "s"} from {chase.left} ball{chase.left === 1 ? "" : "s"}</p>
      )}
    </div>
  );
}

export function BattersBowler({ inn, card }: { inn: InningsState; card?: InningsCard }) {
  const L = useLeague();
  const line = (id: string) => card?.batting.find((b) => b.playerId === id);
  const bowl = inn.bowler ? card?.bowling.find((b) => b.playerId === inn.bowler) : null;
  const part = card?.partnerships.at(-1);
  const bat = (id: string, striker: boolean) => {
    const p = L.player(id);
    const l = line(id);
    return (
      <div className={cn("flex items-center justify-between gap-2 rounded-lg px-2 py-1", striker && "bg-white/[0.05]")}>
        <span className="truncate text-sm">{striker && <span className="mr-1 text-warning" aria-label="on strike">●</span>}{p?.name ?? id} <span className="text-[10px] text-muted">{p?.bat}HB</span></span>
        <span className="shrink-0 font-gaming text-base font-bold tabular-nums">{l?.runs ?? 0}<span className="text-xs font-medium text-muted"> ({l?.balls ?? 0})</span></span>
      </div>
    );
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-line bg-bg-2/60 p-1.5">
        {inn.striker && bat(inn.striker, true)}
        {inn.nonStriker && bat(inn.nonStriker, false)}
        {part && part.unbroken && <p className="px-2 pt-0.5 text-[11px] text-muted">Partnership {part.runs} ({part.balls})</p>}
      </div>
      <div className="rounded-xl border border-line bg-bg-2/60 p-1.5">
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <span className="truncate text-sm">{inn.bowler ? L.player(inn.bowler)?.name : <span className="text-muted">Bowler to be chosen</span>}</span>
          {bowl && <span className="shrink-0 font-gaming text-base font-bold tabular-nums">{bowl.wickets}-{bowl.runs}<span className="text-xs font-medium text-muted"> ({bowl.overs})</span></span>}
        </div>
        <ThisOver inn={inn} />
      </div>
    </div>
  );
}

export function ThisOver({ inn }: { inn: InningsState }) {
  const lastBall = inn.balls.at(-1);
  // Show the over in progress; between overs, the one just completed.
  const overIdx = inn.legal % 6 === 0 && inn.bowler === null && lastBall ? lastBall.over : Math.floor(inn.legal / 6);
  const balls = inn.balls.filter((b) => b.over === overIdx);
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-2 py-1" aria-label={`Over ${overIdx + 1}: ${balls.map((b) => ballChip(b).text).join(" ") || "no balls yet"}`}>
      <span className="shrink-0 text-[11px] text-muted">Ov {overIdx + 1}</span>
      {balls.map((b) => { const c = ballChip(b); return <span key={b.n} className={cn("grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1 text-[11px] font-bold", CHIP_TONE[c.tone])}>{c.text}</span>; })}
      {Array.from({ length: Math.max(0, 6 - balls.filter((b) => b.legal).length) }, (_, i) => <span key={`e${i}`} className="h-6 w-6 shrink-0 rounded-full border border-dashed border-white/10" aria-hidden />)}
    </div>
  );
}

export interface FeedItem { e: BallEvent; inn: number; superOver: number; team: string }

export function feedOf(innings: InningsState[]): FeedItem[] {
  return innings.flatMap((inn) => inn.balls.map((e) => ({ e, inn: inn.index, superOver: inn.superOver, team: inn.battingTeam })));
}

/** Ball-by-ball commentary, newest first, with innings headers. */
export function Commentary({ items, max = 80 }: { items: FeedItem[]; max?: number }) {
  const L = useLeague();
  if (!items.length) return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full border border-line bg-bg/60 text-muted" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8}><circle cx="12" cy="12" r="8" /><path d="M7 7c3 2 3 8 0 10M17 7c-3 2-3 8 0 10" /></svg>
      </span>
      <p className="text-sm font-semibold text-fg/90">No balls bowled yet</p>
      <p className="text-xs text-muted">Ball-by-ball commentary appears here from the first delivery.</p>
    </div>
  );
  const list = items.slice(-max).reverse();
  return (
    <ol className="space-y-1" aria-label="Ball-by-ball commentary">
      {list.map(({ e, inn, superOver, team }, i) => {
        const c = ballChip(e);
        const header = i === 0 || list[i - 1].inn !== inn;
        const big = c.tone === "wicket" || c.tone === "four" || c.tone === "six";
        return (
          <li key={`${inn}-${e.n}`}>
            {header && (
              <div className="sticky top-0 z-[1] mb-1 mt-2 flex items-center gap-2 bg-card/95 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted backdrop-blur first:mt-0">
                <Crest teamId={team} size={16} />{superOver ? `Super Over ${superOver} · ` : ""}{L.teamShort(team)} batting
              </div>
            )}
            <div className={cn("flex items-start gap-3 rounded-lg border-l-2 px-2.5 py-2 text-sm", c.tone === "wicket" ? "border-danger bg-danger/[0.07]" : c.tone === "six" ? "border-warning bg-warning/[0.05]" : c.tone === "four" ? "border-cyan bg-cyan/[0.05]" : "border-transparent")}>
              <span className="w-8 shrink-0 pt-0.5 text-right font-gaming text-[13px] font-semibold tabular-nums text-muted">{e.label}</span>
              <span className={cn("grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1 text-[11px] font-bold", CHIP_TONE[c.tone])}>{c.text}</span>
              <span className={cn("min-w-0 leading-relaxed", big ? "font-semibold text-fg" : "text-fg/85")}>{e.commentary}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
