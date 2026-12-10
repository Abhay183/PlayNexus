"use client";
/**
 * Cricket Duel – 3D broadcast stage (presentation only).
 *
 * The server decides every ball (shot vs read). This stage replays the revealed result in the league's
 * procedural stadium: the batting player's cricketer faces the bowling player's cricketer, and each revealed
 * ball is turned into a scene BallEvent that matches it exactly (runs, boundary or wicket – never a different
 * outcome). The shot / read picker and scorecards stay in the board below; this only adds the broadcast view
 * plus a clear whose-turn strip (who bats, who bowls, who has locked in).
 *
 * Lazily loaded by the board, three.js only via loadCricketScene(). No WebGL / failed load / context lost →
 * the stage removes itself and the board keeps its original 2D layout.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/format";
import type { BallEvent, BatInput, Delivery, DismissalKind } from "@/league/engine";
import { isWebGLAvailable, loadCricketScene, qualityFromDocument, type CricketScene, type Kit, type MatchContext, type OverlayKind, type SceneFielder } from "@/components/league/match/scene3d";
import { MatchAudio } from "@/components/league/match/match-audio";
import { nameForSeat, type Player } from "@/components/multiplayer/types";

/** Fictional seat kits (no real teams). */
export const DUEL_KITS: [Kit, Kit] = [
  { primary: "#0F766E", secondary: "#F0FDFA", accent: "#2DD4BF", short: "TEA", name: "Teal Strikers" },
  { primary: "#9F1239", secondary: "#FFF1F2", accent: "#FB7185", short: "CRM", name: "Crimson Comets" },
];

export interface DuelBall { runs: number; wicket: boolean; shot: number; read: number; batter: number; innings: number; ball: number }
export interface DuelViewLite {
  innings: 0 | 1;
  battingSeat: number;
  runs: [number, number];
  wickets: [number, number];
  balls: [number, number];
  target: number | null;
  locked: [boolean, boolean];
  lastBall: DuelBall | null;
  maxBalls: number;
}

interface Props {
  view: DuelViewLite; players: Player[]; mySeat: number | null; finished: boolean; canMove: boolean;
  /** Told when the 3D stage is up (true) or gone for good (false), so the board can arrange around it. */
  onReady?: (on: boolean) => void;
  /** Shown over the lower part of the stage on short landscape screens (phones on their side): the shot picker, so stage and picker fit without scrolling. */
  overlay?: ReactNode;
}

const FIELD_NAMES = ["Slip", "Point", "Cover", "Mid-off", "Mid-on", "Midwicket", "Square leg", "Fine leg", "Third man"];

/** Shot (runs picked) → how it is played and where it goes. */
const SHOT_PLAN: Record<number, { input: BatInput; region: string; length: Delivery["length"]; line: Delivery["line"] }> = {
  1: { input: { shot: "ground", direction: "off", timing: 0 }, region: "cover", length: "good", line: "off" },
  2: { input: { shot: "drive", direction: "straight", timing: 0 }, region: "long-off", length: "full", line: "middle" },
  3: { input: { shot: "cut", direction: "off", timing: 0 }, region: "deep point", length: "short", line: "off" },
  4: { input: { shot: "pull", direction: "leg", timing: 0 }, region: "deep midwicket", length: "short", line: "middle" },
  6: { input: { shot: "loft", direction: "straight", timing: 0 }, region: "long-on", length: "full", line: "middle" },
};
/** A correct read: how the wicket falls for each shot (always a wicket, as the server decided). */
const WICKET_FOR: Record<number, DismissalKind> = { 1: "bowled", 2: "lbw", 3: "caught", 4: "caught", 6: "caught" };

const seatId = (seat: number) => `seat${seat}`;

function contextFor(batSeat: number, players: Player[], mySeat: number | null, score: string): MatchContext {
  const bowlSeat = 1 - batSeat;
  const fielders: SceneFielder[] = FIELD_NAMES.map((n, i) => ({ id: `f${i}`, name: n, role: "BOWL" }));
  return {
    striker: { id: seatId(batSeat), name: nameForSeat(players, batSeat, mySeat), hand: "R", role: "BAT" },
    nonStriker: { id: `ns${batSeat}`, name: "Partner", hand: "R", role: "BAT" },
    bowler: { id: seatId(bowlSeat), name: nameForSeat(players, bowlSeat, mySeat), role: "BOWL", bowl: "fast", arm: "R" },
    keeper: { id: "wk", name: "Keeper", role: "WK" },
    fielders,
    bowlerType: "pace",
    handedness: "R",
    field: "balanced",
    teams: { batting: DUEL_KITS[batSeat], bowling: DUEL_KITS[bowlSeat] },
    scoreText: score,
  };
}

/** The revealed ball as a scene event with exactly the same outcome. */
export function eventFor(b: DuelBall, score: [number, number]): BallEvent {
  const plan = SHOT_PLAN[b.shot] ?? SHOT_PLAN[1];
  const kind = b.wicket ? WICKET_FOR[b.shot] ?? "bowled" : null;
  const straight = kind === "bowled" || kind === "lbw";
  const length: Delivery["length"] = straight ? "full" : plan.length;
  const line: Delivery["line"] = straight ? "middle" : plan.line;
  const speed = 132 + ((b.ball * 7 + b.innings * 3) % 13);
  const delivery: Delivery = { kind: "good_length", aim: line === "down-leg" ? "leg" : line, line, length, speed, quality: 0.85, extra: null, label: `${length} ball, ${speed} km/h` };
  const runs = b.wicket ? 0 : b.runs;
  const bat = seatId(b.batter), bowl = seatId(1 - b.batter);
  return {
    n: b.ball, over: Math.floor(b.ball / 6), label: `${Math.floor(b.ball / 6)}.${(b.ball % 6) + 1}`,
    bowler: bowl, striker: bat, nonStriker: `ns${b.batter}`,
    mode: "AI", delivery, input: kind === "bowled" || kind === "lbw" ? { shot: "drive", direction: "straight", timing: 120 } : plan.input,
    timingQuality: b.wicket ? 0.3 : 0.85, contact: kind === "bowled" || kind === "lbw" ? 0 : 0.8,
    runs, extras: null, total: runs, legal: true, freeHit: false, freeHitSaved: false,
    boundary: runs === 4 || runs === 6 ? runs : null,
    wicket: kind ? { kind, batter: bat, bowler: bowl, fielder: kind === "caught" ? (b.shot === 3 ? "wk" : null) : null } : null,
    region: kind === "bowled" || kind === "lbw" ? null : plan.region,
    commentary: "", score, field: "balanced",
  };
}

const STING: Partial<Record<OverlayKind, { text: string; cls: string }>> = {
  FOUR: { text: "FOUR!", cls: "from-cyan/90 to-sky-600/90" },
  SIX: { text: "SIX!", cls: "from-violet/90 to-fuchsia-600/90" },
  WICKET: { text: "WICKET!", cls: "from-danger/90 to-rose-700/90" },
};

interface Replay { ball: DuelBall; score: [number, number]; nextSeat: number }

export default function DuelStage({ view, players, mySeat, finished, canMove, onReady, overlay }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const scene = useRef<CricketScene | null>(null);
  const [state, setState] = useState<"loading" | "3d" | "off">(() => (typeof window !== "undefined" && !isWebGLAvailable() ? "off" : "loading"));
  const [sting, setSting] = useState<{ kind: OverlayKind; key: number } | null>(null);
  const [audio] = useState(() => new MatchAudio());
  const shown = useRef<string | null>(null);
  const latest = useRef({ view, players, mySeat });
  useEffect(() => { latest.current = { view, players, mySeat }; });

  const scoreLine = (v: DuelViewLite, seat: number) => `${DUEL_KITS[seat].short} ${v.runs[seat]}/${v.wickets[seat]} · ${Math.floor(v.balls[seat] / 6)}.${v.balls[seat] % 6} OV${v.target !== null ? ` · TARGET ${v.target}` : ""}`;

  useEffect(() => () => audio.dispose(), [audio]);
  useEffect(() => { onReady?.(state === "3d"); }, [state, onReady]);

  // Scene lifecycle (created once).
  useEffect(() => {
    if (state === "off" || !wrap.current) return;
    let alive = true;
    const c = document.createElement("canvas");
    c.className = "absolute inset-0 block h-full w-full";
    c.setAttribute("aria-hidden", "true");
    c.dataset.duel3d = "";
    wrap.current.prepend(c);
    const reduced = document.documentElement.getAttribute("data-motion") === "reduce";
    loadCricketScene().then((Scene) => {
      if (!alive) return;
      const { view: v, players: ps, mySeat: me } = latest.current;
      try {
        const s = new Scene(c, {
          quality: qualityFromDocument(), reducedMotion: reduced,
          reducedEffects: document.documentElement.getAttribute("data-effects") === "reduced",
          teams: { batting: DUEL_KITS[v.battingSeat], bowling: DUEL_KITS[1 - v.battingSeat] },
          conditions: { night: true, pitch: "flat", weather: "clear" },
          leagueName: "Cricket Duel Night Series", leagueShort: "DUEL",
          onCue: (k, x) => audio.cue(k, x),
          onOverlay: (k) => { if (STING[k]) setSting({ kind: k, key: Date.now() }); },
          onContextLost: () => { if (!alive) return; scene.current?.destroy(); scene.current = null; c.remove(); setState("off"); },
        });
        scene.current = s;
        s.setMatchContext(contextFor(v.battingSeat, ps, me, scoreLine(v, v.battingSeat)));
        // A ball revealed before the stage was up is not replayed.
        shown.current = v.lastBall ? `${v.lastBall.innings}-${v.lastBall.ball}` : null;
        setState("3d");
      } catch {
        c.remove();
        setState("off");
      }
    }).catch(() => { if (alive) { c.remove(); setState("off"); } });
    const onVis = () => { const s = scene.current; if (!s) return; if (document.hidden) s.pause(); else s.resume(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      scene.current?.destroy();
      scene.current = null;
      c.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Play each newly revealed ball. A replay is never cut mid-animation: balls revealed while one is playing
  // wait their turn; if several pile up (both players pick instantly) only the newest is kept – the skipped
  // ones are still on the scorecard. Between balls the scene idles on the side that bats next.
  const playing = useRef(false);
  const waiting = useRef<Replay | null>(null);
  const idleContext = () => {
    const s = scene.current;
    const { view: v, players: ps, mySeat: me } = latest.current;
    if (s) s.setMatchContext(contextFor(v.battingSeat, ps, me, scoreLine(v, v.battingSeat)));
  };
  const playNext = () => {
    const s = scene.current, r = waiting.current;
    if (!s || !r) { playing.current = false; idleContext(); return; }
    waiting.current = null;
    playing.current = true;
    const { players: ps, mySeat: me, view: v } = latest.current;
    s.setMatchContext(contextFor(r.ball.batter, ps, me, scoreLine(v, r.ball.batter)));
    void s.playEventStandalone(eventFor(r.ball, r.score), { next: contextFor(r.nextSeat, ps, me, scoreLine(v, r.nextSeat)) })
      .catch(() => {})
      .finally(() => { if (scene.current === s) playNext(); });
  };
  const lb = view.lastBall;
  const lbKey = lb ? `${lb.innings}-${lb.ball}` : null;
  useEffect(() => {
    const s = scene.current;
    if (state !== "3d" || !s) return;
    const v = latest.current.view;
    if (lb && lbKey !== shown.current) {
      shown.current = lbKey;
      waiting.current = { ball: lb, score: [v.runs[lb.batter], v.wickets[lb.batter]], nextSeat: v.battingSeat };
      if (!playing.current) playNext();
    } else if (!lb && !playing.current) idleContext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, lbKey]);

  useEffect(() => {
    if (!sting) return;
    const t = setTimeout(() => setSting(null), 1800);
    return () => clearTimeout(t);
  }, [sting]);

  if (state === "off") return null;

  const bat = view.battingSeat, bowl = 1 - bat;
  const batting = mySeat === bat;
  const iLocked = mySeat !== null && view.locked[mySeat];
  const rival = mySeat === null ? null : 1 - mySeat;
  const ballNo = Math.min(view.maxBalls, view.balls[bat] + 1);
  const turnText = finished ? "Match over"
    : mySeat === null ? `${nameForSeat(players, bat, mySeat)} bats · ${nameForSeat(players, bowl, mySeat)} bowls`
    : iLocked ? (rival !== null && view.locked[rival] ? "Both locked – revealing…" : "Locked in – waiting for your rival")
    : canMove ? (batting ? "Your turn: pick your shot" : "Your turn: read the batter") : "Waiting…";

  return (
    <div
      ref={wrap}
      data-testid="duel-stage"
      data-state={state}
      onPointerDown={() => audio.wake()}
      className="relative isolate w-full overflow-hidden rounded-3xl border border-success/25 bg-[#070b14] aspect-[4/3] sm:aspect-video [@media(max-height:520px)]:aspect-auto [@media(max-height:520px)]:h-[max(230px,calc(100svh-8.5rem))]"
    >
      {state === "loading" && <div className="absolute inset-0 grid place-items-center text-sm text-muted">Setting up the stadium…</div>}

      {/* Whose turn: who bats / who bowls, lock state of both players. */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
        <div className="flex flex-col gap-1">
          {[bat, bowl].map((seat) => (
            <div key={seat} className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/55 px-2.5 py-1 text-xs backdrop-blur-sm sm:text-sm">
              <span className="h-3 w-3 rounded-full" style={{ background: DUEL_KITS[seat].primary, boxShadow: `0 0 0 2px ${DUEL_KITS[seat].accent}` }} />
              <span className={cn("font-bold uppercase tracking-wider", seat === bat ? "text-success" : "text-warning")}>{seat === bat ? "Bat" : "Bowl"}</span>
              <span className="max-w-[9rem] truncate font-semibold text-white">{nameForSeat(players, seat, mySeat)}</span>
              {!finished && (view.locked[seat]
                ? <span className="inline-flex items-center gap-0.5 text-success"><Check size={12} /><span className="hidden sm:inline">Locked</span></span>
                : <span className="inline-flex items-center gap-1 text-white/60"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white/60" /><span className="hidden sm:inline">Picking</span></span>)}
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-white/10 bg-black/55 px-2.5 py-1 text-right text-xs text-white backdrop-blur-sm sm:text-sm">
          <p className="font-gaming text-lg font-bold leading-tight tabular-nums sm:text-2xl">{view.runs[bat]}<span className="text-white/60">/{view.wickets[bat]}</span></p>
          <p className="text-white/70">Inns {view.innings + 1} · ball {ballNo}/{view.maxBalls}</p>
        </div>
      </div>

      <div className={cn("pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center px-2 sm:bottom-3", !!overlay && "[@media(max-height:520px)_and_(orientation:landscape)]:hidden")}>
        <p
          role="status"
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-sm sm:text-sm",
            !finished && canMove && !iLocked ? "border-success/60 bg-success/25 text-white" : "border-white/15 bg-black/60 text-white/85",
          )}
        >
          {iLocked && <Lock size={13} />}{turnText}
        </p>
      </div>

      {overlay && <div className="absolute inset-x-0 bottom-0 z-20 hidden [@media(max-height:520px)_and_(orientation:landscape)]:block">{overlay}</div>}

      {sting && STING[sting.kind] && (
        <div key={sting.key} className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-center">
          <span className={cn("animate-zoom rounded-2xl bg-gradient-to-r px-6 py-2 font-display text-3xl font-extrabold tracking-tight text-white shadow-2xl sm:text-5xl", STING[sting.kind]!.cls)}>
            {STING[sting.kind]!.text}
          </span>
        </div>
      )}
    </div>
  );
}
