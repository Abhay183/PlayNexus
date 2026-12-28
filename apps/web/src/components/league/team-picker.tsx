"use client";
import { batScore, bowlScore, isPace, isSpin, suggestXI, type Player, type Team } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest, teamInk } from "./team";
import { useLeague, type LeagueView } from "./league-data";

export interface SquadStrength { batting: number; bowling: number; fielding: number; pace: number; spin: number; overseas: number; avgAge: number }

/** Strengths computed from the real squad ratings (suggested XI: top-7 batting, top-5 bowling options). */
export function squadStrength(L: LeagueView, teamId: string): SquadStrength {
  const squad = L.squad(teamId);
  const xi = suggestXI(L.roster.roster, teamId).players.map((id) => L.player(id)).filter((p): p is Player => !!p);
  const bat = xi.map((p) => batScore(p.r)).sort((a, b) => b - a).slice(0, 7);
  const bowl = xi.filter((p) => p.bowl !== "none" && p.role !== "WK").map((p) => bowlScore(p.r)).sort((a, b) => b - a).slice(0, 5);
  const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  return {
    batting: avg(bat), bowling: avg(bowl), fielding: avg(xi.map((p) => p.r.field)),
    pace: squad.filter((p) => isPace(p) && p.role !== "WK").length, spin: squad.filter((p) => isSpin(p) && p.role !== "WK").length,
    overseas: squad.filter((p) => p.overseas).length, avgAge: avg(squad.map((p) => p.age)),
  };
}

/** Strengths of every team in a dataset (cached per dataset view). */
const ALL = new WeakMap<LeagueView, { id: string; s: SquadStrength }[]>();
export function allStrengths(L: LeagueView) {
  let a = ALL.get(L);
  if (!a) { a = L.teams.map((t) => ({ id: t.id, s: squadStrength(L, t.id) })); ALL.set(L, a); }
  return a;
}
export function rank(L: LeagueView, key: "batting" | "bowling" | "fielding", teamId: string) {
  return [...allStrengths(L)].sort((a, b) => b.s[key] - a.s[key]).findIndex((x) => x.id === teamId) + 1;
}

export function StrengthBars({ teamId }: { teamId: string }) {
  const L = useLeague();
  const s = allStrengths(L).find((x) => x.id === teamId)?.s ?? squadStrength(L, teamId);
  const rows = [["Batting", "batting"], ["Bowling", "bowling"], ["Fielding", "fielding"]] as const;
  return (
    <div className="space-y-1.5">
      {rows.map(([label, k]) => (
        <div key={k} className="flex items-center gap-2 text-xs">
          <span className="w-16 shrink-0 text-muted">{label}</span>
          <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-fg/10"><span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${s[k]}%`, background: teamInk(L.team(teamId)) }} /></span>
          <span className="w-9 shrink-0 text-right tabular-nums">{s[k].toFixed(0)}</span>
          <span className="w-11 shrink-0 text-right text-muted" title={`Rank ${rank(L, k, teamId)} of ${L.teams.length}`}>#{rank(L, k, teamId)}/{L.teams.length}</span>
        </div>
      ))}
      <p className="pt-1 text-xs text-muted">{s.pace} pace · {s.spin} spin options · {s.overseas} overseas · avg age {s.avgAge.toFixed(1)}</p>
    </div>
  );
}

export function TeamCard({ team, selected, onSelect, disabled, compact }: { team: Team; selected: boolean; onSelect: () => void; disabled?: boolean; compact?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn("group relative flex w-full flex-col overflow-hidden rounded-md border border-l-[3px] p-3 text-left transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-40", selected ? "border-accent bg-accent-soft" : "border-line bg-card hover:border-line-strong hover:bg-card-hover")}
      style={{ borderLeftColor: team.colors.primary }}
    >
      <div className="flex items-center gap-3">
        <Crest teamId={team.id} size={compact ? 34 : 46} />
        <div className="min-w-0">
          {/* Compact (phones): two-word names wrap instead of being cut off; the motto makes room for them. */}
          <div className={cn("font-display font-semibold leading-tight", compact ? "line-clamp-2 text-[0.9375rem] sm:truncate sm:text-lg" : "truncate text-lg")}>{team.name}</div>
          <div className={cn("truncate text-xs italic text-muted", compact && "max-sm:hidden")}>“{team.motto}”</div>
        </div>
      </div>
      {!compact && (
        <>
          <p className="mt-2 text-xs text-fg/80">{team.style}</p>
          <p className="mt-1 text-xs text-muted">Home: {team.ground}</p>
          <div className="mt-3"><StrengthBars teamId={team.id} /></div>
        </>
      )}
    </button>
  );
}

export function TeamPicker({ value, onChange, exclude, compact, label }: { value: string; onChange: (id: string) => void; exclude?: string; compact?: boolean; label: string }) {
  const L = useLeague();
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-3", compact ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-2 xl:grid-cols-3")}>
      {L.teams.map((t) => <TeamCard key={t.id} team={t} selected={value === t.id} disabled={t.id === exclude} onSelect={() => onChange(t.id)} compact={compact} />)}
    </div>
  );
}
