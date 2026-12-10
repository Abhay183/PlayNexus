"use client";
/**
 * Post-match presentation: the result hero (winner, margin, both scores, actions), per-innings top performers and the
 * Player of the Match card (its points formula behind an info button). Also the short innings summary used at the
 * innings break. Every value comes from the engine scorecard.
 */
import { useState, type ReactNode } from "react";
import { Award, Info, Trophy } from "lucide-react";
import { matchMvpPoints, type InningsCard, type Scorecard } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "../team";
import { useLeague } from "../league-data";

export const POTM_RULE = "Player of the match = most match MVP points: 1 per run, +1 per four, +2 per six, +10 for a fifty (+20 for a hundred); 25 per wicket, +1 per dot, +12 per maiden, +10 for 3+ wickets; 8 per catch, 10 per stumping, 8 per run-out. Ties go to the winning side.";

const topBats = (inn: InningsCard, n: number) => [...inn.batting].filter((b) => b.balls > 0 || b.runs > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, n);
const topBowls = (inn: InningsCard, n: number) => [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, n);

/** Short innings summary used at the innings break. */
export function InningsSummary({ inn, label }: { inn: InningsCard; label?: string }) {
  const L = useLeague();
  const b = topBats(inn, 1)[0], w = topBowls(inn, 1)[0];
  return (
    <div className="rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 font-semibold"><Crest teamId={inn.battingTeam} size={24} /><span>{label ?? L.teamName(inn.battingTeam)}</span></span>
        <span className="shrink-0 font-gaming text-2xl font-bold tabular-nums">{inn.runs}/{inn.wickets} <span className="text-sm font-medium text-muted">({inn.overs})</span></span>
      </div>
      <div className="mt-2 grid gap-1 text-xs text-muted sm:grid-cols-2">
        {b && <span>Top bat · <b className="text-fg">{b.name}</b> <span className="tabular-nums">{b.runs}{b.out ? "" : "*"} ({b.balls})</span></span>}
        {w && <span>Top bowl · <b className="text-fg">{w.name}</b> <span className="tabular-nums">{w.wickets}-{w.runs} ({w.overs})</span></span>}
      </div>
    </div>
  );
}

/** Result hero: eyebrow, winner crest + margin, both scores, the user's outcome chip and the actions. */
export function ResultCard({ card, userTeam, children, className }: { card: Scorecard; userTeam: string | null; children?: ReactNode; className?: string }) {
  const L = useLeague();
  const r = card.result;
  if (!r) return null;
  const tie = r.type === "tie" || !r.winner;
  const won = userTeam && !tie ? r.winner === userTeam : null;
  const w = tie ? undefined : L.team(r.winner);
  // "Nilambar Rhinos won by 18 runs" → headline = team, line = "Won by 18 runs".
  const name = tie ? "" : L.teamName(r.winner);
  const margin = !tie && r.text.startsWith(name) ? r.text.slice(name.length).trim().replace(/^./, (c) => c.toUpperCase()) : r.text;
  return (
    <section className={cn("relative overflow-hidden rounded-2xl border border-line bg-card/70", className)} aria-labelledby="result-title" data-testid="result-card">
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: w ? `linear-gradient(90deg, ${w.colors.primary}, ${w.colors.accent})` : "linear-gradient(90deg,#805CFF,#00D4FF)" }} aria-hidden />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_0%,rgb(255_181_71/0.10),transparent_70%)]" aria-hidden />
      <div className="relative space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Match result</span>
          {won !== null && <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-bold", won ? "border-success/40 bg-success/10 text-success" : "border-line bg-white/[0.04] text-muted")}>{won ? "Your team won" : "Your team lost"}</span>}
        </div>
        <div className="flex items-center gap-3">
          {tie ? <Trophy className="h-12 w-12 shrink-0 text-warning" aria-hidden /> : <Crest teamId={r.winner} size={56} title={L.teamName(r.winner)} />}
          <div className="min-w-0">
            <h2 id="result-title" className="font-display text-xl font-bold leading-tight sm:text-2xl" style={{ color: w ? teamInk(w) : undefined }}>{tie ? "Match tied" : L.teamName(r.winner)}</h2>
            <p className="mt-0.5 text-sm font-medium text-fg/85">{margin}</p>
          </div>
        </div>
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-bg/50">
          {card.innings.map((inn, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><Crest teamId={inn.battingTeam} size={22} /><span>{L.teamName(inn.battingTeam)}</span></span>
              <span className="shrink-0 font-gaming text-lg font-bold tabular-nums">{inn.runs}/{inn.wickets} <span className="text-xs font-medium text-muted">({inn.overs})</span></span>
            </li>
          ))}
        </ul>
        {card.superOvers.length > 0 && <p className="text-xs text-muted">Decided after {card.superOvers.length} super over{card.superOvers.length > 1 ? "s" : ""}{r.type === "boundary_count" ? " – then on the boundary count" : ""}.</p>}
        {children}
      </div>
    </section>
  );
}

export function PotmCard({ card }: { card: Scorecard }) {
  const L = useLeague();
  const [info, setInfo] = useState(false);
  const id = card.playerOfMatch;
  const p = id ? L.player(id) : null;
  if (!id || !p) return null;
  const pts = matchMvpPoints(card).get(id);
  const all = [...card.innings, ...card.superOvers];
  const bat = card.innings.map((i) => i.batting.find((b) => b.playerId === id)).find((b) => b && (b.balls > 0 || b.runs > 0));
  const bowl = card.innings.map((i) => i.bowling.find((b) => b.playerId === id)).find(Boolean);
  const field = all.reduce((n, i) => { const f = i.fielding[id]; return n + (f ? f.catches + f.stumpings + f.runOuts : 0); }, 0);
  const t = L.team(p.teamId);
  return (
    <section className="relative overflow-hidden rounded-2xl border border-violet/30 bg-[linear-gradient(135deg,rgb(128_92_255/0.16),transparent_60%)] bg-card/70 p-4" aria-labelledby="potm-title" data-testid="potm-card">
      <div className="flex items-center justify-between gap-2">
        <span id="potm-title" className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-violet-soft"><Award className="h-3.5 w-3.5" aria-hidden /> Player of the match</span>
        <div className="relative">
          <button type="button" onClick={() => setInfo((o) => !o)} aria-expanded={info} aria-controls="potm-rule" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg" aria-label="How the Player of the Match is chosen"><Info className="h-4 w-4" /></button>
          {info && <p id="potm-rule" role="note" className="absolute right-0 top-9 z-20 w-[min(20rem,80vw)] rounded-xl border border-line bg-bg-2 p-3 text-[11px] leading-relaxed text-muted shadow-2xl">{POTM_RULE}</p>}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl" style={{ background: t ? `linear-gradient(160deg, ${t.colors.primary}, ${t.colors.primary}80)` : undefined }}><Crest teamId={p.teamId} size={34} /></div>
        <div className="min-w-0">
          <div className="font-display text-lg font-bold leading-tight">{p.name}</div>
          <div className="text-xs text-muted">{L.teamName(p.teamId)}</div>
        </div>
        {pts !== undefined && <div className="ml-auto shrink-0 text-right"><div className="font-gaming text-2xl font-bold leading-none tabular-nums text-violet-soft">{pts}</div><div className="text-[10px] font-semibold uppercase tracking-wider text-muted">MVP pts</div></div>}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-bg/50 px-2 py-1.5"><dt className="text-[10px] uppercase tracking-wider text-muted">Batting</dt><dd className="font-gaming text-base font-bold tabular-nums">{bat ? `${bat.runs}${bat.out ? "" : "*"} (${bat.balls})` : "–"}</dd></div>
        <div className="rounded-lg bg-bg/50 px-2 py-1.5"><dt className="text-[10px] uppercase tracking-wider text-muted">Bowling</dt><dd className="font-gaming text-base font-bold tabular-nums">{bowl ? `${bowl.wickets}-${bowl.runs} (${bowl.overs})` : "–"}</dd></div>
        <div className="rounded-lg bg-bg/50 px-2 py-1.5"><dt className="text-[10px] uppercase tracking-wider text-muted">Fielding</dt><dd className="font-gaming text-base font-bold tabular-nums">{field}</dd></div>
      </dl>
    </section>
  );
}

/** Per-innings top batters (that side) and top bowlers (the other side). */
function InningsPerformers({ inn }: { inn: InningsCard }) {
  const L = useLeague();
  const bats = topBats(inn, 2), bowls = topBowls(inn, 2);
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card/60">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-bg/40 px-4 py-2.5">
        <span className="flex min-w-0 items-center gap-2 font-display font-bold"><Crest teamId={inn.battingTeam} size={24} /><span>{L.teamName(inn.battingTeam)}</span></span>
        <span className="shrink-0 font-gaming text-xl font-bold tabular-nums">{inn.runs}/{inn.wickets} <span className="text-xs font-medium text-muted">({inn.overs} ov)</span></span>
      </div>
      <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <div>
          <h4 className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Top batters</h4>
          <ul className="space-y-1">
            {bats.length ? bats.map((b) => (
              <li key={b.playerId} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0">{b.name}</span>
                <span className="shrink-0 tabular-nums"><b className="font-gaming text-base">{b.runs}{b.out ? "" : "*"}</b> <span className="text-xs text-muted">({b.balls}{b.fours || b.sixes ? ` · ${b.fours}×4 ${b.sixes}×6` : ""})</span></span>
              </li>
            )) : <li className="text-sm text-muted">No balls faced.</li>}
          </ul>
        </div>
        <div>
          <h4 className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Top bowlers · {L.teamShort(inn.bowlingTeam)}</h4>
          <ul className="space-y-1">
            {bowls.length ? bowls.map((b) => (
              <li key={b.playerId} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0">{b.name}</span>
                <span className="shrink-0 tabular-nums"><b className="font-gaming text-base">{b.wickets}-{b.runs}</b> <span className="text-xs text-muted">({b.overs})</span></span>
              </li>
            )) : <li className="text-sm text-muted">No overs bowled.</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Below-the-stage match summary: both innings' top performers + the PoTM card. */
export function MatchSummary({ card, withPotm = true }: { card: Scorecard; withPotm?: boolean }) {
  return (
    <div className={cn("grid gap-3", withPotm ? "xl:grid-cols-2" : "lg:grid-cols-2")} aria-label="Match summary">
      {card.innings.map((c, i) => <InningsPerformers key={i} inn={c} />)}
      {withPotm && <PotmCard card={card} />}
    </div>
  );
}
