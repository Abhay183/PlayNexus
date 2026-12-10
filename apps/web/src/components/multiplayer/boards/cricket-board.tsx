"use client";
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/format";
import { nameForSeat, type BoardProps } from "../types";

interface Ball { runs: number; wicket: boolean; shot: number; read: number; batter: number; innings: number; ball: number }
export interface CricketView {
  innings: 0 | 1;
  battingSeat: number;
  firstBat: number;
  runs: [number, number];
  wickets: [number, number];
  balls: [number, number];
  target: number | null;
  locked: [boolean, boolean];
  log: [string[], string[]];
  lastBall: Ball | null;
  maxBalls: number;
  maxWickets: number;
  shots: number[];
}

/** 3D broadcast stage (three.js chunk loaded on demand; renders nothing without WebGL). */
const DuelStage = lazy(() => import("@/games/cricket3d/duel-stage"));

/** A failed 3D chunk download must never take the board down: render nothing and keep the 2D layout. */
class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const SHOT_LABEL: Record<number, string> = { 1: "Single", 2: "Two", 3: "Three", 4: "Four", 6: "Six" };
const SHOT_HINT: Record<number, string> = { 1: "Push into the gap", 2: "Drive and run hard", 3: "Cut past point", 4: "Pull to the rope", 6: "Go big" };

const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

function BallChip({ v }: { v: string }) {
  return (
    <span className={cn(
      "grid h-8 w-8 place-items-center rounded-full border font-gaming text-sm font-bold",
      v === "W" ? "border-danger/50 bg-danger/20 text-danger" : v === "6" ? "border-violet/50 bg-violet/25 text-violet-soft" : v === "4" ? "border-cyan/50 bg-cyan/15 text-cyan" : "border-line bg-bg-2 text-fg/80",
    )}>{v}</span>
  );
}

/** Cricket Duel: scoreboard, last-ball reveal and the secret shot / read picker. */
export function CricketBoard({ view, mySeat, canMove, finished, players, onMove }: BoardProps<CricketView>) {
  const bat = view.battingSeat;
  const batting = mySeat === bat;
  const iLocked = mySeat !== null && view.locked[mySeat];
  const thisInnings = view.log[view.innings] ?? [];
  const overStart = Math.floor(Math.max(0, thisInnings.length - 1) / 6) * 6;
  const thisOver = thisInnings.slice(overStart, overStart + 6);
  const lb = view.lastBall;
  const need = view.target !== null ? view.target - view.runs[bat] : null;
  const ballsLeft = view.maxBalls - view.balls[bat];
  const [stage3d, setStage3d] = useState(false);

  useEffect(() => {
    if (!canMove || iLocked) return;
    const onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (view.shots.includes(n)) onMove(n); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const scoreCard = (seat: number) => {
    const active = seat === bat && !finished;
    const yetToBat = view.innings === 0 && seat !== view.firstBat;
    return (
      <div className={cn("rounded-2xl border p-4 transition-colors", active ? "border-success/50 bg-success/[0.07]" : "border-line bg-bg-2/60")}>
        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted">
          <span className="truncate">{nameForSeat(players, seat, mySeat)}</span>
          {active && <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] text-success">Batting</span>}
        </div>
        <p className="mt-1 font-gaming text-4xl font-bold tabular-nums">
          {yetToBat ? <span className="text-2xl text-muted">Yet to bat</span> : <>{view.runs[seat]}<span className="text-muted">/{view.wickets[seat]}</span></>}
        </p>
        {!yetToBat && <p className="text-xs text-muted">{overs(view.balls[seat])} / {overs(view.maxBalls)} overs</p>}
      </div>
    );
  };

  const reveal = lb && (
    <div key={`${lb.innings}-${lb.ball}`} className="animate-zoom flex items-center justify-center gap-4 rounded-2xl border border-line bg-bg-2/70 px-4 py-3 text-sm">
      <span className="text-muted">Shot <b className="font-gaming text-lg text-fg">{lb.shot}</b></span>
      <span className="text-muted">Read <b className="font-gaming text-lg text-fg">{lb.read}</b></span>
      <span className={cn("font-display text-xl font-extrabold tracking-tight", lb.wicket ? "text-danger" : lb.runs === 6 ? "text-violet-soft" : lb.runs === 4 ? "text-cyan" : "text-success")}>
        {lb.wicket ? "WICKET!" : lb.runs === 6 ? "SIX!" : lb.runs === 4 ? "FOUR!" : `${lb.runs} run${lb.runs > 1 ? "s" : ""}`}
      </span>
    </div>
  );

  const scoreboard = (
      <div className="relative overflow-hidden rounded-3xl border border-success/20 bg-[radial-gradient(120%_80%_at_50%_0%,#16324a_0%,#0b1220_55%,#071510_100%)] p-4 sm:p-5">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-[radial-gradient(60%_100%_at_50%_100%,rgb(34_201_138/.25),transparent)]" />
        <div className="relative grid grid-cols-2 gap-3">{scoreCard(view.firstBat)}{scoreCard(1 - view.firstBat)}</div>
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5" aria-label="This over">
            {Array.from({ length: 6 }, (_, i) => thisOver[i] ? <BallChip key={i} v={thisOver[i]} /> : <span key={i} className="h-8 w-8 rounded-full border border-dashed border-line" />)}
          </div>
          <p className="text-sm text-fg/85">
            {view.innings === 0 ? <>Innings 1 · setting a target</>
              : need !== null && need > 0 ? <>Need <b className="text-warning">{need}</b> from <b>{ballsLeft}</b> ball{ballsLeft === 1 ? "" : "s"}</>
              : <>Target <b>{view.target}</b></>}
          </p>
        </div>
      </div>
  );

  const picker = !finished && mySeat !== null && (
        <div className="rounded-3xl border border-line bg-card/80 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="font-display text-lg font-bold">{batting ? "Pick your shot" : "Read the batter"}</p>
              <p className="text-sm text-muted">{batting ? "Choose your runs. If the bowler reads it, you're out." : "Guess the shot they'll play. A correct read takes a wicket."}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted">
              {[0, 1].map((s) => (
                <span key={s} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-1", view.locked[s] ? "border-success/40 text-success" : "border-line")}>
                  {view.locked[s] ? <Check size={12} /> : <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted" />}{s === mySeat ? "You" : "Rival"}
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {view.shots.map((n) => (
              <button key={n} type="button" disabled={!canMove || iLocked} onClick={() => onMove(n)}
                className={cn(
                  "group flex flex-col items-center rounded-2xl border border-line bg-bg-2 px-1 py-3 transition-all",
                  canMove && !iLocked && "hover:-translate-y-0.5 hover:border-success/60 hover:bg-success/10",
                  (!canMove || iLocked) && "opacity-50",
                )}>
                <span className={cn("font-gaming text-3xl font-bold", n === 6 ? "text-violet-soft" : n === 4 ? "text-cyan" : "text-fg")}>{n}</span>
                <span className="text-xs font-semibold">{SHOT_LABEL[n]}</span>
                <span className="mt-0.5 hidden text-center text-[10px] leading-tight text-muted sm:block">{batting ? SHOT_HINT[n] : `Expect a ${SHOT_LABEL[n].toLowerCase()}`}</span>
              </button>
            ))}
          </div>
          {iLocked && <p className="mt-3 flex items-center justify-center gap-2 text-sm text-muted"><Lock size={14} /> Locked in – waiting for your rival…</p>}
        </div>
  );

  // Phones on their side: a compact, translucent picker over the lower stage (stage + picker fit on screen).
  const overlayPicker = !finished && mySeat !== null && (
    <div className="m-2 rounded-2xl border border-white/10 bg-black/60 p-2 backdrop-blur-sm">
      <p className="mb-1.5 flex items-center justify-between gap-2 px-1 text-xs font-semibold text-white">
        <span>{batting ? "Pick your shot" : "Read the batter"}</span>
        <span className="inline-flex items-center gap-1 text-white/75">{iLocked ? <><Lock size={12} /> Locked – waiting for your rival</> : canMove ? "Your turn" : "Waiting…"}</span>
      </p>
      <div className="grid grid-cols-5 gap-1.5">
        {view.shots.map((n) => (
          <button key={n} type="button" disabled={!canMove || iLocked} onClick={() => onMove(n)}
            className={cn("flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-bg-2/80 transition-colors", canMove && !iLocked ? "hover:border-success/60 hover:bg-success/20" : "opacity-50")}>
            <span className={cn("font-gaming text-xl font-bold", n === 6 ? "text-violet-soft" : n === 4 ? "text-cyan" : "text-white")}>{n}</span>
            <span className="text-xs font-semibold text-white/85">{SHOT_LABEL[n]}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[960px] space-y-4">
      <StageBoundary>
        <Suspense fallback={null}>
          <DuelStage view={view} players={players} mySeat={mySeat} finished={finished} canMove={canMove} onReady={setStage3d} overlay={overlayPicker} />
        </Suspense>
      </StageBoundary>
      <div className="mx-auto w-full max-w-[640px] space-y-4">
        {/* With the 3D stage the picker sits right under it (no scrolling between watching and picking). */}
        {stage3d
          ? <><div className="[@media(max-height:520px)_and_(orientation:landscape)]:hidden">{picker}</div>{reveal}{scoreboard}</>
          : <>{scoreboard}{reveal}{picker}</>}
      </div>
    </div>
  );
}

/** Ball-by-ball log for the side panel. */
export function CricketLog({ view, players, mySeat }: { view: CricketView; players: BoardProps<CricketView>["players"]; mySeat: number | null }) {
  return (
    <div className="space-y-3">
      {[0, 1].map((inn) => {
        const balls = view.log[inn] ?? [];
        const seat = inn === 0 ? view.firstBat : 1 - view.firstBat;
        return (
          <div key={inn}>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Innings {inn + 1} · {nameForSeat(players, seat, mySeat)}</p>
            {balls.length ? <div className="flex flex-wrap gap-1">{balls.map((b, i) => <BallChip key={i} v={b} />)}</div> : <p className="text-sm text-muted">Not started</p>}
          </div>
        );
      })}
    </div>
  );
}
