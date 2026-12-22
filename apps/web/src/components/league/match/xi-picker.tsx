"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Minus, Plus, RotateCcw } from "lucide-react";
import {
  batScore, bowlScore, isBowlingOption, MAX_OVERSEAS, MIN_BOWLING_OPTIONS, pickLeaders, suggestXI, validateXI, XI_SIZE, type Player,
} from "@/league/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { useLeague } from "../league-data";

const ROLE: Record<Player["role"], string> = { BAT: "Batter", BOWL: "Bowler", AR: "All-rounder", WK: "Keeper" };
const BOWL: Record<Player["bowl"], string> = { fast: "Fast", medium: "Medium", off: "Off-spin", leg: "Leg-spin", orthodox: "Left-arm orthodox", wrist: "Left-arm wrist", none: "" };

export function playerLine(p: Player) {
  const style = BOWL[p.bowl];
  return `${p.bat}HB${p.bowl !== "none" ? ` · ${p.arm === "L" && !style.startsWith("Left-arm") ? "L-arm " : ""}${style}` : ""} · ${p.nation}`;
}

export function Rating({ label, v }: { label: string; v: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted" title={`${label} rating ${Math.round(v)} / 100`}>
      {label}<span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-white/10"><span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${v}%` }} /></span><span className="tabular-nums text-fg/80">{Math.round(v)}</span>
    </span>
  );
}

export function PlayerRow({ p, children, index, dragProps }: { p: Player; children?: React.ReactNode; index?: number; dragProps?: React.HTMLAttributes<HTMLLIElement> }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-line bg-bg-2 px-2 py-2 sm:px-3" {...dragProps}>
      {index !== undefined && <span className="flex w-7 shrink-0 items-center text-xs font-bold tabular-nums text-muted"><GripVertical className="hidden h-3.5 w-3.5 sm:block" aria-hidden />{index + 1}</span>}
      <div className="min-w-0 flex-1 basis-52">
        <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
          {p.name}
          {p.overseas && <span className="rounded bg-info/15 px-1 text-[10px] font-bold text-info" title="Overseas player">OS</span>}
          <span className="rounded bg-white/5 px-1 text-[10px] font-semibold text-muted">{ROLE[p.role]}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="text-[11px] text-muted">{playerLine(p)}</span>
          <Rating label="Bat" v={batScore(p.r)} />
          {p.bowl !== "none" && p.role !== "WK" && <Rating label="Bowl" v={bowlScore(p.r)} />}
        </div>
      </div>
      {children && <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>}
    </li>
  );
}

/** Playing XI + batting order picker. Validation mirrors the server's validateXI exactly. */
export function XIPicker({ teamId, busy, onSubmit, leaders = false }: {
  teamId: string; busy: boolean; onSubmit: (players: string[], keeper: string, captain?: string, viceCaptain?: string) => void;
  /** Engine v3: pick a captain and vice-captain (leadership only – no rating changes). */
  leaders?: boolean;
}) {
  const L = useLeague();
  const squad = useMemo(() => L.squad(teamId), [L, teamId]);
  const initial = useMemo(() => suggestXI(L.roster.roster, teamId), [L, teamId]);
  const [xi, setXi] = useState<string[]>(initial.players);
  const [keeper, setKeeper] = useState<string>(initial.keeper);
  const [drag, setDrag] = useState<number | null>(null);
  const prefKey = `npl:leaders:${teamId}`;
  // Preferred leaders are remembered per team on this device; if the captain isn't picked, the vice-captain leads.
  const [pref, setPref] = useState<{ captain?: string; viceCaptain?: string }>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(prefKey) ?? "{}") as { captain?: string; viceCaptain?: string }; } catch { return {}; }
  });
  const bench = squad.filter((p) => !xi.includes(p.id));
  const ps = xi.map((id) => L.player(id)).filter((p): p is Player => !!p);
  const wks = ps.filter((p) => p.role === "WK");
  const effKeeper = wks.some((p) => p.id === keeper) ? keeper : wks[0]?.id;
  const error = xi.length !== XI_SIZE ? `Pick ${XI_SIZE - xi.length > 0 ? `${XI_SIZE - xi.length} more` : `${xi.length - XI_SIZE} fewer`} player${Math.abs(XI_SIZE - xi.length) === 1 ? "" : "s"}` : validateXI(L.roster.roster, teamId, xi, effKeeper);
  const overseas = ps.filter((p) => p.overseas).length;
  const options = ps.filter(isBowlingOption).length;
  const auto = xi.length >= 2 ? pickLeaders(L.roster.roster, xi) : null;
  const capIn = pref.captain && xi.includes(pref.captain) ? pref.captain : undefined;
  const vcIn = pref.viceCaptain && xi.includes(pref.viceCaptain) ? pref.viceCaptain : undefined;
  // Vice-captain takes over when the preferred captain isn't in the XI; gaps are filled with the highest-rated players.
  const captain = capIn ?? vcIn ?? auto?.captain;
  const viceCaptain = (capIn ? vcIn : undefined) ?? (auto ? (auto.captain !== captain ? auto.captain : auto.viceCaptain) : undefined);
  const vcTookOver = !!pref.captain && !capIn && !!vcIn;
  const setLead = (role: "captain" | "viceCaptain", id: string) => {
    const next = { captain, viceCaptain, [role]: id };
    if (role === "captain" && next.viceCaptain === id) next.viceCaptain = captain !== id ? captain : undefined;
    if (role === "viceCaptain" && next.captain === id) next.captain = viceCaptain !== id ? viceCaptain : undefined;
    setPref(next);
    try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { /* storage unavailable: still applies to this match */ }
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= xi.length || from === to) return;
    const next = [...xi];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setXi(next);
  };

  const checks = [
    { ok: xi.length === XI_SIZE, text: `${xi.length}/${XI_SIZE} players` },
    { ok: overseas <= MAX_OVERSEAS, text: `${overseas}/${MAX_OVERSEAS} overseas max` },
    { ok: wks.length >= 1, text: `${wks.length} keeper${wks.length === 1 ? "" : "s"} (need 1+)` },
    { ok: options >= MIN_BOWLING_OPTIONS, text: `${options} bowling options (need ${MIN_BOWLING_OPTIONS}+)` },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Playing XI & batting order</h2>
          <p className="text-sm text-muted">Tap to add or drop players; drag (or use the arrows) to set the batting order.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => { setXi(initial.players); setKeeper(initial.keeper); }}><RotateCcw className="h-4 w-4" /> Suggested XI</Button>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Team rules">
        {checks.map((c) => <li key={c.text} className={cn("rounded-md border px-2.5 py-1 text-xs font-semibold", c.ok ? "border-success/30 bg-success/10 text-success" : "border-danger/30 bg-danger/10 text-danger")}>{c.ok ? "✓" : "✕"} {c.text}</li>)}
      </ul>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <section aria-label="Batting order" className="min-w-0">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Batting order</h3>
          <ol className="space-y-1.5">
            {ps.map((p, i) => (
              <PlayerRow
                key={p.id}
                p={p}
                index={i}
                dragProps={{
                  draggable: true,
                  onDragStart: (e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; },
                  onDragOver: (e) => { e.preventDefault(); },
                  onDrop: (e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); },
                  onDragEnd: () => setDrag(null),
                  className: cn("flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border bg-bg-2 px-2 py-2 sm:px-3", drag === i ? "border-accent opacity-60" : "border-line"),
                }}
              >
                {p.role === "WK" && wks.length > 1 && (
                  <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted"><input type="radio" name="keeper" checked={effKeeper === p.id} onChange={() => setKeeper(p.id)} className="accent-[#ffb000]" /> Gloves</label>
                )}
                {p.role === "WK" && wks.length === 1 && <span className="shrink-0 rounded-md border border-warning/40 bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold text-warning" title="Keeps wicket">† Keeper</span>}
                {leaders && (
                  <span className="flex shrink-0 gap-0.5" role="group" aria-label={`Leadership for ${p.name}`}>
                    <button type="button" onClick={() => setLead("captain", p.id)} aria-pressed={captain === p.id} title="Captain" className={cn("grid h-7 w-7 place-items-center rounded-md text-[11px] font-extrabold", captain === p.id ? "bg-warning text-[#2A1A00]" : "text-muted hover:bg-white/5")}>C</button>
                    <button type="button" onClick={() => setLead("viceCaptain", p.id)} aria-pressed={viceCaptain === p.id} title="Vice-captain" className={cn("grid h-7 w-7 place-items-center rounded-md text-[10px] font-extrabold", viceCaptain === p.id ? "bg-info text-[#00222B]" : "text-muted hover:bg-white/5")}>VC</button>
                  </span>
                )}
                <div className="flex shrink-0 gap-0.5">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${p.name} up`} className="grid h-8 w-8 place-items-center rounded-md text-fg/70 hover:bg-white/5 hover:text-fg disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === xi.length - 1} aria-label={`Move ${p.name} down`} className="grid h-8 w-8 place-items-center rounded-md text-fg/70 hover:bg-white/5 hover:text-fg disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" onClick={() => setXi(xi.filter((x) => x !== p.id))} aria-label={`Drop ${p.name}`} className="grid h-8 w-8 place-items-center rounded-md text-danger/80 hover:bg-danger/10 hover:text-danger"><Minus className="h-4 w-4" /></button>
                </div>
              </PlayerRow>
            ))}
          </ol>
        </section>
        <section aria-label="Bench" className="min-w-0">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Bench ({bench.length})</h3>
          <ul className="space-y-1.5">
            {bench.map((p) => (
              <PlayerRow key={p.id} p={p}>
                <button type="button" onClick={() => setXi([...xi, p.id])} disabled={xi.length >= XI_SIZE} aria-label={`Add ${p.name}`} className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-success/40 bg-success/10 px-2.5 text-xs font-bold text-success hover:bg-success/20 disabled:border-line disabled:bg-transparent disabled:text-fg/50"><Plus className="h-4 w-4" aria-hidden />Add</button>
              </PlayerRow>
            ))}
          </ul>
        </section>
      </div>
      {leaders && (
        <p className="text-xs text-muted">
          Captain <b className="text-fg">{captain ? L.player(captain)?.name : "–"}</b> · Vice-captain <b className="text-fg">{viceCaptain ? L.player(viceCaptain)?.name : "–"}</b>.
          {vcTookOver && " Your usual captain isn't in this XI, so the vice-captain leads."} Leadership is shown on the scorecard; it doesn&apos;t change any ratings.
        </p>
      )}
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-10 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-bg/90 p-3 shadow-[var(--shadow-float)] backdrop-blur lg:bottom-2 [@media(max-height:500px)]:static">
        <p className={cn("text-sm", error ? "text-danger" : "text-success")} role={error ? "alert" : "status"}>{error ?? "Team is valid – ready to play."}</p>
        <Button size="lg" disabled={!!error || busy || (leaders && (!captain || !viceCaptain))} loading={busy} onClick={() => effKeeper && onSubmit(xi, effKeeper, leaders ? captain : undefined, leaders ? viceCaptain : undefined)}>Confirm XI</Button>
      </div>
    </div>
  );
}
