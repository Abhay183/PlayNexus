"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { batScore, bowlScore, type PlayerSeasonStats } from "@/league/engine";
import { cn } from "@/lib/format";
import { EmptyState, Select } from "@/components/ui/primitives";
import { Crest, TeamTag } from "./team";
import { CapIcon, capInk } from "./cap";
import { useLeague } from "./league-data";
import { playerLine } from "./match/xi-picker";

/** Minimum balls for rate leaderboards: 3 balls per over of the format (e.g. 60 balls in 20-over seasons). */
export const minBallsFor = (overs: number) => overs * 3;

interface Leader { s: PlayerSeasonStats; value: string; sub: string }

function LeaderCard({ title, rows, note, cap }: { title: string; rows: Leader[]; note?: string; cap?: { name: string; colour: string } }) {
  const L = useLeague();
  const ink = cap ? capInk(cap.colour) : undefined;
  const [first, ...rest] = rows;
  return (
    <div className={cn("relative flex flex-col overflow-hidden rounded-2xl border bg-card/70 p-4", cap ? "border-white/10" : "border-line")}
      style={cap ? { background: `radial-gradient(120% 90% at 100% 0%, ${cap.colour}33, transparent 60%), #171D2E` } : undefined}>
      <div className="flex items-start gap-2.5">
        {cap && <CapIcon colour={cap.colour} size={34} className="mt-0.5 drop-shadow-[0_4px_8px_rgba(0,0,0,0.4)]" />}
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold">{title}</h3>
          {cap ? <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: ink }}>{cap.name}</p>
            : note ? <p className="text-[11px] text-muted">{note}</p> : null}
        </div>
      </div>
      {!first ? <p className="mt-4 rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted">No qualifying players yet.</p> : (
        <>
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/[0.07] bg-black/20 p-3">
            <Crest teamId={first.s.teamId} size={30} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-display font-bold" title={first.s.name}>{first.s.name}</div>
              <div className="truncate text-[11px] text-muted">{L.teamShort(first.s.teamId)}{cap ? " · holds the cap" : " · leader"}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-gaming text-2xl font-bold leading-none tabular-nums" style={ink ? { color: ink } : undefined}>{first.value}</div>
              <div className="mt-0.5 whitespace-nowrap text-[11px] text-muted">{first.sub}</div>
            </div>
          </div>
          {rest.length > 0 && (
            <ol className="mt-2 space-y-0.5" start={2}>
              {rest.map((r, i) => (
                <li key={r.s.playerId} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <span className="w-4 text-xs font-semibold tabular-nums text-muted">{i + 2}</span>
                  <Crest teamId={r.s.teamId} size={16} />
                  <span className="min-w-0 flex-1 truncate text-sm" title={r.s.name}>{r.s.name}</span>
                  <span className="shrink-0 whitespace-nowrap text-right"><b className="font-gaming text-base tabular-nums">{r.value}</b> <span className="text-[11px] text-muted">{r.sub}</span></span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      {cap && note && <p className="mt-2 text-[11px] text-muted">{note}</p>}
    </div>
  );
}

export function Leaders({ players, overs }: { players: PlayerSeasonStats[]; overs: number }) {
  const { awards } = useLeague();
  const min = minBallsFor(overs);
  const top = (arr: PlayerSeasonStats[], f: (s: PlayerSeasonStats) => Leader) => arr.slice(0, 5).map(f);
  const runs = [...players].filter((s) => s.runs > 0).sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);
  const wkts = [...players].filter((s) => s.wickets > 0).sort((a, b) => b.wickets - a.wickets || (a.economy ?? 99) - (b.economy ?? 99));
  const sr = [...players].filter((s) => s.balls >= min).sort((a, b) => b.strikeRate - a.strikeRate);
  const econ = [...players].filter((s) => s.bowlBalls >= min && s.economy !== null).sort((a, b) => (a.economy ?? 99) - (b.economy ?? 99));
  const sixes = [...players].filter((s) => s.sixes > 0).sort((a, b) => b.sixes - a.sixes || b.runs - a.runs);
  const best = [...players].filter((s) => s.bestWickets > 0).sort((a, b) => b.bestWickets - a.bestWickets || a.bestRuns - b.bestRuns);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <LeaderCard title="Most runs" cap={awards.runLeader} rows={top(runs, (s) => ({ s, value: String(s.runs), sub: `SR ${s.strikeRate.toFixed(0)}` }))} />
      <LeaderCard title="Most wickets" cap={awards.wicketLeader} rows={top(wkts, (s) => ({ s, value: String(s.wickets), sub: `econ ${s.economy?.toFixed(2) ?? "–"}` }))} />
      <LeaderCard title="Best strike rate" note={`Min ${min} balls faced`} rows={top(sr, (s) => ({ s, value: s.strikeRate.toFixed(1), sub: `${s.runs} (${s.balls})` }))} />
      <LeaderCard title="Best economy" note={`Min ${min} balls bowled`} rows={top(econ, (s) => ({ s, value: (s.economy ?? 0).toFixed(2), sub: `${s.overs} ov` }))} />
      <LeaderCard title="Most sixes" rows={top(sixes, (s) => ({ s, value: String(s.sixes), sub: `${s.runs} runs` }))} />
      <LeaderCard title="Best bowling figures" rows={top(best, (s) => ({ s, value: s.best ?? "–", sub: `${s.wickets} wkts total` }))} />
    </div>
  );
}

type Key = "name" | "matches" | "runs" | "highScore" | "average" | "strikeRate" | "fours" | "sixes" | "wickets" | "economy" | "bestWickets" | "mvp";
const COLS: { key: Key; label: string; title: string; asc?: boolean }[] = [
  { key: "name", label: "Player", title: "Player" }, { key: "matches", label: "M", title: "Matches" }, { key: "runs", label: "Runs", title: "Runs" },
  { key: "highScore", label: "HS", title: "High score" }, { key: "average", label: "Avg", title: "Batting average" }, { key: "strikeRate", label: "SR", title: "Strike rate" },
  { key: "fours", label: "4s", title: "Fours" }, { key: "sixes", label: "6s", title: "Sixes" }, { key: "wickets", label: "Wkts", title: "Wickets" },
  { key: "economy", label: "Econ", title: "Economy rate", asc: true }, { key: "bestWickets", label: "Best", title: "Best bowling" }, { key: "mvp", label: "MVP", title: "MVP points" },
];

function cell(p: PlayerSeasonStats, k: Key): string | number {
  switch (k) {
    case "highScore": return p.innings ? `${p.highScore}${p.highScoreNotOut ? "*" : ""}` : "–";
    case "average": return p.average?.toFixed(2) ?? "–";
    case "strikeRate": return p.balls ? p.strikeRate.toFixed(1) : "–";
    case "wickets": return p.bowlBalls ? p.wickets : "–";
    case "economy": return p.economy?.toFixed(2) ?? "–";
    case "bestWickets": return p.best ?? "–";
    case "name": return p.name;
    default: return p[k];
  }
}

export function StatsTable({ players, userTeam }: { players: PlayerSeasonStats[]; userTeam: string }) {
  const L = useLeague();
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "runs", dir: -1 });
  const [team, setTeam] = useState<string>("all");
  const teams = useMemo(() => [...new Set(players.map((p) => p.teamId))].sort(), [players]);
  const rows = useMemo(() => {
    const list = players.filter((p) => team === "all" || p.teamId === team);
    const v = (p: PlayerSeasonStats) => {
      if (sort.key === "bestWickets") return p.bestWickets * 1000 - p.bestRuns;
      const x = p[sort.key];
      return x === null ? null : x;
    };
    return [...list].sort((a, b) => {
      const x = v(a), y = v(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      if (typeof x === "string" && typeof y === "string") return x.localeCompare(y) * sort.dir;
      return ((x as number) - (y as number)) * sort.dir;
    });
  }, [players, team, sort]);
  const th = "whitespace-nowrap px-2 py-2.5 text-right text-[11px] font-bold uppercase tracking-wider text-muted";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="stats-team" className="text-sm text-muted">Team</label>
        <div className="w-64"><Select id="stats-team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="all">All teams</option>
          {teams.map((t) => <option key={t} value={t}>{L.teamName(t)}{t === userTeam ? " (you)" : ""}</option>)}
        </Select></div>
        <span className="text-xs text-muted">{rows.length} players</span>
      </div>
      <div className="max-h-[640px] overflow-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Season player statistics, sortable</caption>
          <thead className="sticky top-0 z-[2] bg-bg-2 shadow-[0_1px_0_var(--color-line)]">
            <tr>
              {COLS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={c.key === "name" ? cn(th.replace("text-right", "text-left"), "sticky left-0 z-[1] bg-bg-2 px-3") : th}>
                    <button className={cn("inline-flex items-center gap-0.5 hover:text-fg", active && "text-fg")} title={c.title} onClick={() => setSort({ key: c.key, dir: active ? (sort.dir === 1 ? -1 : 1) : c.asc || c.key === "name" ? 1 : -1 })}>
                      {c.label}{active && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.playerId} className={cn("border-t border-white/[0.05] hover:bg-white/[0.03]", p.teamId === userTeam && "bg-violet/[0.08]")}>
                <td className={cn("sticky left-0 z-[1] px-3 py-2", p.teamId === userTeam ? "bg-[#1b1d3a]" : "bg-card")}><span className="flex items-center gap-2 whitespace-nowrap"><Crest teamId={p.teamId} size={16} /><span>{p.name}</span></span></td>
                {COLS.slice(1).map((c) => (
                  <td key={c.key} className={cn("whitespace-nowrap px-2 py-2 text-right tabular-nums", sort.key === c.key ? "bg-violet/[0.06] font-semibold text-fg" : (c.key === "runs" || c.key === "wickets") ? "font-semibold" : "text-fg/85")}>{cell(p, c.key)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ROLE_ORDER = [["BAT", "Batters"], ["WK", "Wicketkeepers"], ["AR", "All-rounders"], ["BOWL", "Bowlers"]] as const;

function Rating({ label, value }: { label: string; value: number }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <span className="w-8 shrink-0 text-[10px] font-bold uppercase tracking-wider text-muted">{label}</span>
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]"><span className="block h-full rounded-full bg-gradient-to-r from-violet to-cyan" style={{ width: `${Math.max(4, Math.min(100, value))}%` }} /></span>
      <b className="w-6 shrink-0 text-right font-gaming text-sm tabular-nums">{value}</b>
    </span>
  );
}

/** The user's squad grouped by role, with ratings and season stats. */
export function SquadView({ teamId, players }: { teamId: string; players: PlayerSeasonStats[] }) {
  const squad = useLeague().squad(teamId);
  const byId = new Map(players.map((p) => [p.playerId, p]));
  if (!squad.length) return <EmptyState mascot="oops" title="Squad not found" />;
  const groups = ROLE_ORDER.map(([role, title]) => ({ role, title, list: squad.filter((p) => (role === "BOWL" ? !["BAT", "WK", "AR"].includes(p.role) : p.role === role)) })).filter((g) => g.list.length);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TeamTag teamId={teamId} size={30} className="font-display text-lg font-bold" />
        <span className="text-xs text-muted">{squad.length} players · {squad.filter((p) => p.overseas).length} overseas</span>
      </div>
      {groups.map((g) => (
        <section key={g.role} aria-labelledby={`squad-${g.role}`}>
          <h3 id={`squad-${g.role}`} className="mb-2.5 flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">{g.title}<span className="tabular-nums">{g.list.length}</span><span aria-hidden className="h-px flex-1 bg-line" /></h3>
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {g.list.map((p) => {
              const st = byId.get(p.id);
              const bowls = p.bowl !== "none" && p.role !== "WK";
              return (
                <div key={p.id} className="flex flex-col gap-2.5 rounded-xl border border-line bg-card/60 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5"><span className="truncate font-semibold" title={p.name}>{p.name}</span>{p.overseas && <span className="shrink-0 rounded bg-cyan/15 px-1.5 py-px text-[10px] font-bold leading-4 text-cyan" title="Overseas player">OS</span>}</div>
                      <div className="truncate text-[11px] text-muted">{playerLine(p)}</div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted">Age {p.age}</span>
                  </div>
                  <div className="flex gap-3">
                    <Rating label="Bat" value={Math.round(batScore(p.r))} />
                    {bowls ? <Rating label="Bowl" value={Math.round(bowlScore(p.r))} /> : <Rating label="Fld" value={p.r.field} />}
                  </div>
                  <div className="border-t border-white/[0.06] pt-2 text-xs">
                    {st ? (
                      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted">
                        <span><b className="font-gaming text-sm tabular-nums text-fg">{st.matches}</b> M</span>
                        {st.innings > 0 && <span><b className="font-gaming text-sm tabular-nums text-fg">{st.runs}</b> run{st.runs === 1 ? "" : "s"} · SR {st.strikeRate.toFixed(0)}</span>}
                        {st.bowlBalls > 0 && <span><b className="font-gaming text-sm tabular-nums text-fg">{st.wickets}</b> wkt{st.wickets === 1 ? "" : "s"} · econ {st.economy?.toFixed(2)}</span>}
                        {st.potm > 0 && <span className="text-warning">{st.potm}× POTM</span>}
                      </span>
                    ) : <span className="text-muted">Hasn&apos;t played yet</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
