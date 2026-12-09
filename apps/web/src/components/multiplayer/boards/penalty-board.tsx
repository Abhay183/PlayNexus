"use client";
import { useEffect } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/format";
import { nameForSeat, type BoardProps } from "../types";

interface Kick { shooter: number; aim: number; dive: number; goal: boolean }
export interface PenaltyView { shooterSeat: number; goals: [number, number]; kicks: Kick[]; locked: [boolean, boolean]; suddenDeath: boolean; regulation: number }

const ZONES = ["Left", "Centre", "Right"];
const ZONE_X = [90, 200, 310]; // centre x of each zone in the 400-wide goal
const KEYS: Record<string, number> = { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 1, ArrowRight: 2 };

/** Kick-by-kick dots for one side: ✓ goal, ✗ saved, empty = still to take. */
function KickDots({ kicks, seat, slots }: { kicks: Kick[]; seat: number; slots: number }) {
  const mine = kicks.filter((k) => k.shooter === seat);
  return (
    <div className="flex gap-1.5">
      {Array.from({ length: Math.max(slots, mine.length) }, (_, i) => {
        const k = mine[i];
        return (
          <span key={i} className={cn("grid h-6 w-6 place-items-center rounded-full border text-[11px] font-bold",
            !k ? "border-dashed border-line" : k.goal ? "border-success/50 bg-success/20 text-success" : "border-danger/50 bg-danger/20 text-danger")}>
            {k ? (k.goal ? "✓" : "✕") : ""}
          </span>
        );
      })}
    </div>
  );
}

/** Penalty Duel: the goal (pick a zone), the scoreboard and the last kick replayed. */
export function PenaltyBoard({ view, mySeat, canMove, finished, players, onMove }: BoardProps<PenaltyView>) {
  const shooting = mySeat === view.shooterSeat;
  const iLocked = mySeat !== null && view.locked[mySeat];
  const last = view.kicks.at(-1);
  const slots = view.suddenDeath ? Math.ceil((view.kicks.length + 1) / 2) : view.regulation;
  const active = canMove && !iLocked && !finished;

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key in KEYS) { e.preventDefault(); onMove(KEYS[e.key]); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4">
      {/* Scoreboard */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-line bg-bg-2/70 px-4 py-3">
        {[0, 1].map((seat) => (
          <div key={seat} className={cn("min-w-0", seat === 1 && "order-3 text-right")}>
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-muted">{nameForSeat(players, seat, mySeat)}</p>
            <div className={cn("mt-1.5 flex", seat === 1 && "justify-end")}><KickDots kicks={view.kicks} seat={seat} slots={slots} /></div>
          </div>
        ))}
        <div className="order-2 text-center">
          <p className="font-gaming text-4xl font-bold tabular-nums">{view.goals[0]}<span className="mx-1.5 text-muted">–</span>{view.goals[1]}</p>
          {view.suddenDeath && <p className="text-[10px] font-bold uppercase tracking-widest text-warning">Sudden death</p>}
        </div>
      </div>

      {/* Goal */}
      <div className="relative overflow-hidden rounded-3xl border border-cyan/20 bg-[radial-gradient(120%_90%_at_50%_0%,#0d2c40_0%,#08111d_60%)] px-3 pt-4">
        <svg viewBox="0 0 400 230" className="w-full" role="group" aria-label="Goal – choose a zone">
          <defs>
            <pattern id="pd-net" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M0 0L14 14M14 0L0 14" stroke="#cfe6ff" strokeOpacity="0.18" strokeWidth="1" /></pattern>
            <linearGradient id="pd-grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#127a52" /><stop offset="1" stopColor="#0a4630" /></linearGradient>
          </defs>
          <rect x="0" y="176" width="400" height="54" fill="url(#pd-grass)" />
          <rect x="35" y="20" width="330" height="158" fill="url(#pd-net)" />
          {[0, 1, 2].map((z) => (
            <g key={z}>
              <rect
                x={35 + z * 110} y={20} width={110} height={158} role="button" tabIndex={active ? 0 : -1}
                aria-label={`${shooting ? "Aim" : "Dive"} ${ZONES[z].toLowerCase()}`}
                onClick={() => active && onMove(z)} onKeyDown={(e) => { if (active && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onMove(z); } }}
                className={cn("fill-transparent outline-none transition-colors", active && "cursor-pointer hover:fill-cyan/15 focus-visible:fill-cyan/20")}
              />
              {z > 0 && <line x1={35 + z * 110} y1={24} x2={35 + z * 110} y2={176} stroke="#00d4ff" strokeOpacity={active ? 0.35 : 0.12} strokeDasharray="5 6" pointerEvents="none" />}
              {active && <text x={ZONE_X[z]} y={108} textAnchor="middle" className="pointer-events-none fill-fg/50 font-display text-[15px] font-bold uppercase tracking-widest">{ZONES[z]}</text>}
            </g>
          ))}
          <path d="M35 180V20H365V180" fill="none" stroke="#f7f8fc" strokeWidth="7" strokeLinejoin="round" pointerEvents="none" />

          {/* Last kick replay: keeper at the dive zone, ball at the aim. */}
          {last && !active && (
            <g key={view.kicks.length} pointerEvents="none">
              <g className="animate-fade" transform={`translate(${ZONE_X[last.dive]} 128) rotate(${last.dive === 0 ? -35 : last.dive === 2 ? 35 : 0})`}>
                <rect x="-11" y="-6" width="22" height="44" rx="10" fill="#ff4d6d" />
                <circle cx="0" cy="-16" r="10" fill="#f2c9a5" />
                <path d="M-10 2 L-32 -16 M10 2 L32 -16" stroke="#ff4d6d" strokeWidth="8" strokeLinecap="round" />
                <circle cx="-34" cy="-18" r="6" fill="#ffb547" /><circle cx="34" cy="-18" r="6" fill="#ffb547" />
              </g>
              <circle className="animate-zoom" cx={ZONE_X[last.aim] + (last.goal ? 0 : 6)} cy={last.goal ? 70 : 112} r="11" fill="#fff" stroke="#1a1f33" strokeWidth="2" />
            </g>
          )}
          <ellipse cx="200" cy="214" rx="9" ry="3.5" fill="#fff" fillOpacity="0.75" />
        </svg>
        {last && !active && (
          <p key={`r${view.kicks.length}`} className={cn("animate-zoom absolute left-1/2 top-3 -translate-x-1/2 rounded-full px-4 py-1 font-display text-lg font-extrabold tracking-tight shadow-lg",
            last.goal ? "bg-success text-bg" : "bg-danger text-white")}>
            {last.goal ? "GOAL!" : "SAVED!"}
          </p>
        )}
      </div>

      {!finished && mySeat !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card/80 px-4 py-3">
          <div>
            <p className="font-display text-lg font-bold">{shooting ? "You're taking the kick" : "You're in goal"}</p>
            <p className="text-sm text-muted">{iLocked ? "Locked in – waiting for your opponent…" : shooting ? "Pick a zone to aim for. Beat the keeper's dive to score." : "Pick a zone to dive to. Match the striker's aim to save."}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted">
            {iLocked && <Lock size={14} />}
            {[0, 1].map((s) => (
              <span key={s} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-1", view.locked[s] ? "border-success/40 text-success" : "border-line")}>
                {view.locked[s] ? <Check size={12} /> : <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted" />}{s === mySeat ? "You" : "Rival"}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
