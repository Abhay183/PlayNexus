"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Award, BookOpen, Clock, Crown, Flame, Gauge, Play, RotateCcw, Sparkles, Star, Trophy, Users, Zap } from "lucide-react";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";
import type { FinishResult, GameDetail } from "@/lib/types";
import type { Difficulty, GameResult } from "@/games/types";
import { playSfx } from "@/games/engine/sound";
import { Kbd, KeyList } from "@/components/ui/kbd";

const sfx = (fn: () => void, effect: "click" | "select" = "click") => () => { playSfx(effect); fn(); };
export const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

const DIFF_HINT: Record<Difficulty, string> = { EASY: "Relaxed pace", NORMAL: "The intended challenge", HARD: "For experts" };

/** Full-bleed layer that centres its content and scrolls (instead of clipping) when the stage is short. */
export function Layer({ children, className, dim = true }: { children: React.ReactNode; className?: string; dim?: boolean }) {
  return (
    <div className={cn("absolute inset-0 z-30 overflow-y-auto overscroll-contain", dim && "bg-[#05060c]/75 backdrop-blur-md", className)}>
      <div className="flex min-h-full items-center justify-center p-4 sm:p-6">{children}</div>
    </div>
  );
}

function Backdrop({ src, accent }: { src: string | null; accent: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {src && <Image src={src} alt="" fill unoptimized className="scale-125 object-cover opacity-35 blur-2xl" />}
      <div className="absolute inset-0" style={{ background: `radial-gradient(60% 70% at 50% 40%, ${accent}33, transparent 70%)` }} />
      <div className="absolute inset-0 bg-gradient-to-b from-[#05060c]/40 via-[#05060c]/70 to-[#05060c]" />
    </div>
  );
}

export function HowToPlay({ game }: { game: GameDetail }) {
  return (
    <div className="space-y-4 text-left">
      <p className="text-sm leading-relaxed text-fg/80">{game.instructions}</p>
      {game.controls.length > 0 && (
        <dl className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10 bg-black/20">
          {game.controls.map((c) => (
            <div key={c.action} className="flex items-center justify-between gap-4 px-3 py-2.5">
              <dt className="text-sm text-muted">{c.action}</dt>
              <dd><KeyList keys={c.keys} /></dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function StartScreen({ game, best, difficulty, setDifficulty, hasDifficulty, onStart, signedIn }: {
  game: GameDetail; best: number | null; difficulty: Difficulty; setDifficulty: (d: Difficulty) => void; hasDifficulty: boolean; onStart: () => void; signedIn: boolean;
}) {
  const [help, setHelp] = useState(false);
  const accent = game.accentColor || "#805CFF";
  return (
    <>
      <Backdrop src={game.thumbnailUrl} accent={accent} />
      <Layer dim={false}>
        <div className="relative grid w-full max-w-4xl animate-rise overflow-hidden rounded-3xl @[100rem]:max-w-5xl @[100rem]:min-h-[30rem] border border-white/10 bg-[#0d1222]/80 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)] backdrop-blur-xl @3xl:grid-cols-[1.05fr_1fr]">
          {/* Art */}
          <div className="relative hidden @3xl:block">
            {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" fill unoptimized className="object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#0d1222]" />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0d1222]/90 to-transparent" />
            <div className="absolute bottom-4 left-4 flex flex-wrap gap-1.5">
              {game.multiplayer && <span className="rounded-full bg-cyan/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-cyan backdrop-blur">Online multiplayer</span>}
              {game.featured && <span className="rounded-full bg-violet/30 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white backdrop-blur">Featured</span>}
            </div>
          </div>
          {/* Info */}
          <div className="p-5 sm:p-7">
            <div className="flex flex-wrap gap-1.5">
              {game.categories.slice(0, 3).map((c) => <span key={c.slug} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-muted">{c.name}</span>)}
            </div>
            <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{game.title}</h2>
            {!help ? (
              <>
                <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted">{game.shortDescription}</p>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  <Stat icon={<Trophy size={14} />} label="Your best" value={best !== null ? formatNumber(best) : "—"} tone="text-warning" />
                  <Stat icon={<Crown size={14} />} label="Top score" value={game.stats.topScore ? formatNumber(game.stats.topScore.score) : "—"} />
                  <Stat icon={<Users size={14} />} label="Plays" value={formatNumber(game.stats.plays)} />
                </div>
                {hasDifficulty && (
                  <fieldset className="mt-5">
                    <legend className="mb-2 flex w-full justify-between text-[11px] font-semibold uppercase tracking-wider text-muted"><span>Difficulty</span><span className="normal-case tracking-normal">{DIFF_HINT[difficulty]}</span></legend>
                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/25 p-1">
                      {(["EASY", "NORMAL", "HARD"] as const).map((d) => (
                        <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => { playSfx("move"); setDifficulty(d); }}
                          className={cn("flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition-all",
                            difficulty === d ? "bg-violet text-white shadow-[0_4px_16px_-4px_rgb(128_92_255/0.8)]" : "text-muted hover:bg-white/5 hover:text-fg")}>
                          {d === "EASY" ? <Gauge size={14} /> : d === "NORMAL" ? <Zap size={14} /> : <Flame size={14} />}{difficultyLabel[d]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            ) : (
              <div className="mt-4 max-h-[42vh] overflow-y-auto pr-1 scrollbar-thin"><HowToPlay game={game} /></div>
            )}
            <button onClick={sfx(onStart, "select")}
              className="group mt-6 flex w-full items-center justify-center gap-3 rounded-2xl py-4 font-display text-lg font-bold text-white shadow-[0_12px_32px_-10px_rgb(128_92_255/0.9)] transition-transform hover:scale-[1.015] active:scale-[0.99] animate-glow"
              style={{ background: "linear-gradient(135deg, #805CFF 0%, #6a46f5 50%, #00b8e6 130%)" }}>
              <Play size={20} fill="currentColor" className="transition-transform group-hover:scale-110" /> Play now
              <Kbd className="border-white/30 bg-white/15 text-white">Enter</Kbd>
            </button>
            <div className="mt-3 flex items-center justify-between text-xs">
              <button onClick={sfx(() => setHelp((h) => !h))} className="inline-flex items-center gap-1.5 font-medium text-violet-soft hover:text-fg">
                <BookOpen size={14} /> {help ? "Back to overview" : "How to play"}
              </button>
              {!signedIn && <span className="text-muted"><Link href={`/login?next=/play/${game.slug}`} className="font-semibold text-violet-soft hover:underline">Log in</Link> to save scores &amp; XP</span>}
            </div>
          </div>
        </div>
      </Layer>
    </>
  );
}

function Stat({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
      <p className="flex items-center gap-1 text-[11px] text-muted">{icon}{label}</p>
      <p className={cn("mt-0.5 font-gaming text-xl font-bold leading-none", tone)}>{value}</p>
    </div>
  );
}

export function Countdown({ value }: { value: number }) {
  return (
    <Layer className="bg-[#05060c]/45 backdrop-blur-[2px]">
      <span key={value} className={cn("animate-count select-none font-gaming font-bold leading-none drop-shadow-[0_0_30px_rgb(128_92_255/0.8)]", value === 0 ? "text-7xl text-cyan sm:text-8xl" : "text-8xl sm:text-9xl")} aria-live="assertive">
        {value === 0 ? "GO!" : value}
      </span>
    </Layer>
  );
}

export function PauseScreen({ game, score, elapsed, onResume, onRestart, exitHref }: { game: GameDetail; score: number; elapsed: number; onResume: () => void; onRestart: () => void; exitHref: string }) {
  const [help, setHelp] = useState(false);
  return (
    <Layer>
      <div className="w-full max-w-md animate-zoom rounded-3xl border border-white/10 bg-[#0d1222]/90 p-6 text-center shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-muted">{game.title}</p>
        <h2 className="mt-1 font-gaming text-5xl font-bold uppercase tracking-wider">Paused</h2>
        <div className="mx-auto mt-4 flex w-fit gap-6 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-2.5 text-sm">
          <span><span className="text-muted">Score </span><b className="font-gaming text-lg">{formatNumber(score)}</b></span>
          <span><span className="text-muted">Time </span><b className="font-gaming text-lg">{fmtTime(elapsed)}</b></span>
        </div>
        {help ? (
          <div className="mt-5"><HowToPlay game={game} /><button onClick={sfx(() => setHelp(false))} className="mt-4 text-sm font-medium text-violet-soft hover:text-fg">Back</button></div>
        ) : (
          <div className="mt-6 space-y-2">
            <MenuButton primary onClick={sfx(onResume, "select")} autoFocus icon={<Play size={18} fill="currentColor" />} label="Resume" hint="Esc" />
            <MenuButton onClick={sfx(onRestart)} icon={<RotateCcw size={18} />} label="Restart" hint="R" />
            <MenuButton onClick={sfx(() => setHelp(true))} icon={<BookOpen size={18} />} label="How to play" />
            <Link href={exitHref} onClick={() => playSfx("click")} className="flex h-12 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold text-muted transition-colors hover:bg-white/5 hover:text-fg">
              <ArrowLeft size={18} /> Exit to game page
            </Link>
          </div>
        )}
      </div>
    </Layer>
  );
}

function MenuButton({ icon, label, hint, primary, ...rest }: { icon: React.ReactNode; label: string; hint?: string; primary?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={cn("flex h-12 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold transition-all active:scale-[0.99]",
      primary ? "bg-violet text-white shadow-[0_8px_24px_-8px_rgb(128_92_255/0.9)] hover:bg-violet-soft" : "border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]")}>
      {icon}<span className="flex-1 text-left">{label}</span>{hint && <Kbd className={primary ? "border-white/30 bg-white/15 text-white" : ""}>{hint}</Kbd>}
    </button>
  );
}

const REJECT_MESSAGES: Record<string, string> = {
  too_fast: "That run was too short to be recorded.",
  score_rate_implausible: "This score couldn't be verified, so it wasn't recorded.",
  above_max_score: "This score couldn't be verified, so it wasn't recorded.",
  session_expired: "This session expired before it was submitted.",
  invalid_score: "The score was invalid.",
  replay_missing: "This round couldn't be verified, so it wasn't recorded.",
  replay_malformed: "This round couldn't be verified, so it wasn't recorded.",
  replay_illegal: "This round couldn't be verified, so it wasn't recorded.",
  replay_incomplete: "This round couldn't be verified, so it wasn't recorded.",
  replay_mismatch: "This score didn't match the verified replay, so it wasn't recorded.",
};

export interface RunResult { game: GameResult; server: FinishResult | null; error: string | null; submitting: boolean; elapsed: number; prevBest: number | null }
export interface ConfettiPiece { id: number; left: number; color: string; dx: number; dy: number; rot: number; delay: number; dur: number }

export function makeConfetti(n = 70): ConfettiPiece[] {
  const colors = ["#805CFF", "#00D4FF", "#22C98A", "#FFB547", "#FF4D6D", "#F7F8FC"];
  return Array.from({ length: n }, (_, i) => ({
    id: i, left: Math.random() * 100, color: colors[i % colors.length], dx: (Math.random() - 0.5) * 240,
    dy: 300 + Math.random() * 300, rot: (Math.random() - 0.5) * 1440, delay: Math.random() * 0.5, dur: 1.4 + Math.random() * 1.2,
  }));
}

/** Animates a number from 0 to `to` (ease-out), restarting whenever `to` changes. */
function useCountUp(to: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setV(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

export function GameOverScreen({ game, result, best, signedIn, confetti, onReplay }: {
  game: GameDetail; result: RunResult; best: number | null; signedIn: boolean; confetti: ConfettiPiece[]; onReplay: () => void;
}) {
  const s = result.server;
  const shown = useCountUp(result.game.score);
  const won = result.game.won;
  // Signed in: only a server-accepted personal best counts. Guests: compared with the browser-local best.
  const newBest = signedIn
    ? Boolean(s?.accepted && s.isNewBest)
    : result.game.score > 0 && (result.prevBest === null || result.game.score > result.prevBest);
  const title = won === true ? "Victory!" : won === false ? "Defeat" : newBest ? "Personal best!" : "Game over";
  return (
    <Layer>
      {confetti.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {confetti.map((c) => (
            <span key={c.id} className="confetti-piece" style={{ left: `${c.left}%`, background: c.color, ["--dx" as string]: `${c.dx}px`, ["--dy" as string]: `${c.dy}px`, ["--rot" as string]: `${c.rot}deg`, ["--delay" as string]: `${c.delay}s`, ["--dur" as string]: `${c.dur}s` }} />
          ))}
        </div>
      )}
      <div className="relative w-full max-w-lg animate-zoom overflow-hidden rounded-3xl border border-white/10 bg-[#0d1222]/92 text-center shadow-2xl">
        <div className="absolute inset-x-0 top-0 h-32 opacity-60" style={{ background: `radial-gradient(60% 100% at 50% 0%, ${won === false ? "#FF4D6D55" : newBest || won ? "#FFB54755" : "#805CFF55"}, transparent)` }} />
        <div className="relative p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-muted">{game.title}</p>
          <h2 className={cn("mt-1 font-gaming text-4xl font-bold uppercase tracking-wide sm:text-5xl", won === true || newBest ? "text-warning" : won === false ? "text-danger" : "text-fg")}>{title}</h2>
          <p className="mt-4 font-gaming text-7xl font-bold leading-none text-gradient tabular-nums">{formatNumber(shown)}</p>
          <p className="mt-1 text-xs uppercase tracking-widest text-muted">Final score</p>

          {result.game.breakdown && result.game.breakdown.length > 0 && (
            <dl className="mx-auto mt-4 max-w-sm space-y-1 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-left text-sm">
              {result.game.breakdown.map((b, i) => (
                <div key={i} className="flex items-baseline justify-between gap-3">
                  <dt className="min-w-0 truncate text-muted">{b.label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{b.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-6 grid grid-cols-3 gap-2">
            <Stat icon={<Trophy size={14} />} label="Best" value={best !== null ? formatNumber(best) : "—"} tone="text-warning" />
            <Stat icon={<Clock size={14} />} label="Time" value={fmtTime(result.elapsed)} />
            <Stat icon={<Zap size={14} />} label="XP earned" value={s?.saved ? `+${s.xpGained ?? 0}` : "—"} tone="text-violet-soft" />
          </div>

          <div className="mt-5 space-y-2 text-sm" aria-live="polite">
            {result.submitting && <p className="flex items-center justify-center gap-2 text-muted"><span className="h-4 w-4 animate-spin rounded-full border-2 border-violet border-t-transparent" /> Saving your run…</p>}
            {result.error && <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-warning">{result.error}</p>}
            {s && !s.accepted && <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-warning">{REJECT_MESSAGES[s.reason ?? ""] ?? "This run wasn't recorded."}</p>}
            {s?.accepted && s.saved && (
              <>
                {s.isNewBest && <Ribbon tone="warning" icon={<Star size={15} fill="currentColor" />}>New personal best!</Ribbon>}
                {s.levelUp && <Ribbon tone="success" icon={<Sparkles size={15} />}>Level up! You reached level {s.levelUp}</Ribbon>}
                {s.challengeCompleted && <Ribbon tone="cyan" icon={<Zap size={15} />}>Daily challenge complete · +{s.challengeCompleted.xpReward} XP</Ribbon>}
                {s.newAchievements?.map((a, i) => (
                  <div key={a.code} className="flex animate-rise items-center gap-3 rounded-xl border border-warning/30 bg-gradient-to-r from-warning/15 to-transparent px-3 py-2.5 text-left" style={{ animationDelay: `${0.3 + i * 0.15}s` }}>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-warning/20 text-warning"><Award size={18} /></span>
                    <span><span className="block text-[11px] uppercase tracking-wider text-warning/80">Achievement unlocked</span><b>{a.name}</b></span>
                  </div>
                ))}
                {s.xpCapped && <p className="text-xs text-muted">Daily XP cap from games reached – your score still counts.</p>}
              </>
            )}
            {s?.accepted && !s.saved && !signedIn && (
              <p className="rounded-xl border border-violet/30 bg-violet/10 px-3 py-2.5 text-fg/90"><Link href={`/register?next=/play/${game.slug}`} className="font-semibold text-violet-soft hover:underline">Create a free account</Link> to save scores, earn XP and climb the leaderboards.</p>
            )}
          </div>

          <div className="mt-6 grid grid-cols-[1.4fr_1fr] gap-2">
            <button onClick={sfx(onReplay, "select")} autoFocus className="flex h-12 items-center justify-center gap-2 rounded-xl bg-violet font-semibold text-white shadow-[0_8px_24px_-8px_rgb(128_92_255/0.9)] transition-all hover:bg-violet-soft active:scale-[0.99]">
              <RotateCcw size={18} /> Play again <Kbd className="border-white/30 bg-white/15 text-white">Enter</Kbd>
            </button>
            <Link href={`/games/${game.slug}#leaderboard`} onClick={() => playSfx("click")} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] font-semibold transition-colors hover:bg-white/[0.08]">
              <Trophy size={18} /> Rankings
            </Link>
          </div>
        </div>
      </div>
    </Layer>
  );
}

function Ribbon({ tone, icon, children }: { tone: "warning" | "success" | "cyan"; icon: React.ReactNode; children: React.ReactNode }) {
  const t = { warning: "border-warning/30 bg-warning/10 text-warning", success: "border-success/30 bg-success/10 text-success", cyan: "border-cyan/30 bg-cyan/10 text-cyan" }[tone];
  return <p className={cn("flex animate-rise items-center justify-center gap-2 rounded-xl border px-3 py-2 font-semibold", t)}>{icon}{children}</p>;
}
