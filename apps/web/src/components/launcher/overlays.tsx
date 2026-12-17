"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Award, BookOpen, Check, Flame, Play, RotateCcw, Target, Trophy } from "lucide-react";
import { cn, difficultyLabel, formatNumber, formatExact } from "@/lib/format";
import type { FinishResult, GameDetail } from "@/lib/types";
import type { Difficulty, GameResult } from "@/games/types";
import { playSfx } from "@/games/engine/sound";
import { Kbd, KeyList } from "@/components/ui/kbd";
import { GameGuideCompact } from "@/components/games/game-guide";
import { guideFor } from "@/lib/game-guides";
import { demoFor } from "@/lib/demo-videos";
import { useTodaysChallenges } from "@/lib/hooks";
import { TierChip, tierOf } from "@/components/challenges/challenge-ui";

const sfx = (fn: () => void, effect: "click" | "select" = "click") => () => { playSfx(effect); fn(); };
export const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

const DIFF_HINT: Record<Difficulty, string> = { EASY: "Relaxed pace", NORMAL: "The intended challenge", HARD: "For experts" };

/** Full-bleed layer that centres its content and scrolls (instead of clipping) when the stage is short. */
export function Layer({ children, className, dim = true }: { children: React.ReactNode; className?: string; dim?: boolean }) {
  return (
    <div className={cn("absolute inset-0 z-30 overflow-y-auto overscroll-contain", dim && "bg-[#07080a]/80 backdrop-blur-[3px]", className)}>
      <div className="flex min-h-full items-center justify-center p-4 sm:p-6">{children}</div>
    </div>
  );
}

/** The game's own artwork behind the start screen, dimmed by a black legibility scrim. */
function Backdrop({ src }: { src: string | null }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden data-decorative-media>
      {src && <Image src={src} alt="" fill unoptimized className="scale-110 object-cover opacity-45 blur-2xl" />}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(7_8_10/0.35),rgb(7_8_10/0.92))]" />
    </div>
  );
}

const noopSubscribe = () => () => {};
function motionAllowed() {
  const h = document.documentElement.dataset;
  const reduce = h.motion === "reduce" || (h.motion !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  return !reduce && h.bandwidth !== "low";
}

/** Today's challenge for this game, if it has one: tier, target, reward and whether this player has done it. */
function TodaysChallenge({ slug, signedIn }: { slug: string; signedIn: boolean }) {
  const { data } = useTodaysChallenges();
  const c = data?.find((x) => x.game.slug === slug);
  if (!c) return null;
  return (
    <div className={cn("mt-4 flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm", c.completed ? "border-success/35 bg-success/[0.06]" : "border-line bg-bg")}>
      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", c.completed ? "bg-success text-bg" : "bg-accent-soft text-accent")} aria-hidden>
        {c.completed ? <Check size={16} strokeWidth={3} /> : <Target size={16} strokeWidth={2} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="font-semibold">Today&apos;s challenge</span><TierChip tier={c.tier} /></span>
        <span className="block text-muted">
          {c.completed ? `Done. +${c.xpReward} XP earned.` : <>Score <b className="font-semibold tabular-nums text-fg">{formatExact(c.targetScore)}</b> in one run for +{c.xpReward} XP{signedIn ? "" : " (log in to count it)"}</>}
        </span>
      </span>
    </div>
  );
}

/** Loops the game's real gameplay clip in the start screen's art panel (full motion + normal bandwidth only). */
function StartPreview({ moduleKey }: { moduleKey: string }) {
  const demo = demoFor(moduleKey);
  const ok = useSyncExternalStore(noopSubscribe, motionAllowed, () => false);
  const [ready, setReady] = useState(false);
  if (!demo || !ok) return null;
  return (
    <video src={demo.src} muted loop playsInline autoPlay preload="metadata" aria-hidden onPlaying={() => setReady(true)}
      className={cn("absolute inset-0 h-full w-full origin-top scale-[1.14] object-cover object-top transition-opacity duration-500", ready ? "opacity-100" : "opacity-0")} />
  );
}

export function HowToPlay({ game }: { game: GameDetail }) {
  const guide = guideFor(game.slug);
  if (guide) return <GameGuideCompact guide={guide} />;
  return (
    <div className="space-y-4 text-left">
      <p className="text-sm leading-relaxed text-fg/80">{game.instructions}</p>
      {game.controls.length > 0 && (
        <dl className="divide-y divide-line overflow-hidden rounded-md border border-line">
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
  return (
    <>
      <Backdrop src={game.thumbnailUrl} />
      <Layer dim={false}>
        <div className="relative grid w-full max-w-4xl animate-rise overflow-hidden rounded-2xl bg-card/95 shadow-[var(--shadow-float)] ring-1 ring-white/10 backdrop-blur @[100rem]:max-w-5xl @[100rem]:min-h-[30rem] @3xl:grid-cols-[1.05fr_1fr]">
          {/* Art: the game's real gameplay clip when there is one (still artwork otherwise). */}
          <div className="relative hidden overflow-hidden bg-black @3xl:block">
            {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" fill unoptimized className="object-cover" />}
            <StartPreview moduleKey={game.moduleKey} />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 to-transparent" />
            <div className="absolute bottom-4 left-4 flex flex-wrap gap-1.5">
              {game.multiplayer && <span className="rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white backdrop-blur-sm">Also online</span>}
              {game.featured && <span className="rounded-md bg-accent px-2 py-1 text-xs font-semibold text-accent-ink">Featured</span>}
            </div>
          </div>
          {/* Info */}
          <div className="p-6 sm:p-8 [@media(max-height:500px)]:p-4">
            <p className="flex flex-wrap gap-1.5">{game.categories.slice(0, 3).map((c) => <span key={c.slug} className="rounded-md bg-fg/[0.07] px-2 py-0.5 text-xs font-medium text-muted">{c.name}</span>)}</p>
            <h2 className="mt-3 font-display text-4xl font-bold leading-[0.95] tracking-[-0.025em] sm:text-5xl">{game.title}</h2>
            {!help ? (
              <>
                <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted">{game.shortDescription}</p>
                <TodaysChallenge slug={game.slug} signedIn={signedIn} />
                <dl className="mt-5 grid grid-cols-3 gap-2">
                  <Stat label="Your best" value={best !== null ? formatNumber(best) : "–"} tone="text-accent" />
                  <Stat label="Top score" value={game.stats.topScore ? formatNumber(game.stats.topScore.score) : "–"} />
                  <Stat label="Plays" value={formatNumber(game.stats.plays)} />
                </dl>
                {hasDifficulty && (
                  <fieldset className="mt-5">
                    <legend className="mb-2 flex w-full justify-between text-sm"><span className="font-semibold">Difficulty</span><span className="text-muted">{DIFF_HINT[difficulty]}</span></legend>
                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-bg p-1">
                      {(["EASY", "NORMAL", "HARD"] as const).map((d) => (
                        <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => { playSfx("move"); setDifficulty(d); }}
                          className={cn("flex min-h-10 items-center justify-center rounded-lg text-sm font-semibold transition-colors duration-150",
                            difficulty === d ? "bg-card-hover text-fg shadow-[var(--shadow-card)] ring-1 ring-line-strong" : "text-muted hover:text-fg")}>
                          {difficultyLabel[d]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            ) : (
              <div className="mt-4 max-h-[42dvh] overflow-y-auto overscroll-contain border-b border-line pb-4 pr-1 scrollbar-thin"><HowToPlay game={game} /></div>
            )}
            <button onClick={sfx(onStart, "select")}
              className="mt-6 flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-accent py-3 font-display text-xl font-bold text-accent-ink shadow-[0_10px_30px_-10px_var(--color-accent)] transition-[background-color,transform] duration-150 hover:bg-accent-hover active:translate-y-px [@media(max-height:500px)]:mt-4">
              <Play size={20} fill="currentColor" strokeWidth={1.75} /> Play
              <Kbd className="hidden border-black/25 bg-black/10 text-accent-ink [@media(hover:hover)]:inline-flex">Enter</Kbd>
            </button>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
              <button onClick={sfx(() => setHelp((h) => !h))} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-fg underline-offset-4 hover:underline">
                <BookOpen size={16} strokeWidth={1.75} /> {help ? "Back to overview" : "How to play"}
              </button>
              {!signedIn && <span className="text-muted"><Link href={`/login?next=/play/${game.slug}`} className="font-semibold text-accent hover:underline">Log in</Link> to save scores and XP</span>}
            </div>
          </div>
        </div>
      </Layer>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-bg px-3 py-3 ring-1 ring-inset ring-line">
      <dt className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-subtle">{label}</dt>
      <dd className={cn("mt-1.5 truncate font-display text-2xl font-bold leading-none tabular-nums", tone)}>{value}</dd>
    </div>
  );
}

export function Countdown({ value }: { value: number }) {
  return (
    <Layer className="bg-[#0b0b0b]/50">
      <span key={value} className={cn("animate-count select-none font-display font-bold leading-none tabular-nums", value === 0 ? "text-8xl text-accent sm:text-9xl" : "text-9xl")} aria-live="assertive">
        {value === 0 ? "Go" : value}
      </span>
    </Layer>
  );
}

export function PauseScreen({ game, score, elapsed, onResume, onRestart, exitHref }: { game: GameDetail; score: number; elapsed: number; onResume: () => void; onRestart: () => void; exitHref: string }) {
  const [help, setHelp] = useState(false);
  return (
    <Layer>
      <div className="w-full max-w-md animate-zoom rounded-2xl bg-card p-6 shadow-[var(--shadow-float)] ring-1 ring-white/10 sm:p-7">
        <p className="text-sm text-muted">{game.title}</p>
        <div className="mt-1 flex items-end justify-between gap-4">
          <h2 className="font-display text-5xl font-bold leading-none">Paused</h2>
          <p className="text-right text-sm text-muted">Score <b className="font-display text-xl text-fg tabular-nums">{formatNumber(score)}</b><span className="mx-2 text-subtle">·</span>Time <b className="font-display text-xl text-fg tabular-nums">{fmtTime(elapsed)}</b></p>
        </div>
        {help ? (
          <div className="mt-5"><div className="max-h-[50dvh] overflow-y-auto pr-1 scrollbar-thin"><HowToPlay game={game} /></div><button onClick={sfx(() => setHelp(false))} className="mt-4 min-h-11 text-sm font-medium text-fg underline-offset-4 hover:underline">Back</button></div>
        ) : (
          <div className="mt-5 space-y-2">
            <MenuButton primary onClick={sfx(onResume, "select")} autoFocus icon={<Play size={18} fill="currentColor" strokeWidth={1.75} />} label="Resume" hint="P" />
            <MenuButton onClick={sfx(onRestart)} icon={<RotateCcw size={18} strokeWidth={1.75} />} label="Restart" hint="R" />
            <MenuButton onClick={sfx(() => setHelp(true))} icon={<BookOpen size={18} strokeWidth={1.75} />} label="How to play" />
            <Link href={exitHref} onClick={() => playSfx("click")} className="flex h-12 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold text-muted transition-colors hover:bg-card-hover hover:text-fg">
              <ArrowLeft size={18} strokeWidth={1.75} /> Leave game
            </Link>
          </div>
        )}
      </div>
    </Layer>
  );
}

function MenuButton({ icon, label, hint, primary, ...rest }: { icon: React.ReactNode; label: string; hint?: string; primary?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={cn("flex h-12 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold transition-colors duration-150",
      primary ? "bg-accent text-accent-ink hover:bg-accent-hover" : "border border-line hover:border-line-strong hover:bg-card-hover")}>
      {icon}<span className="flex-1 text-left">{label}</span>{hint && <Kbd className={cn("hidden [@media(hover:hover)]:inline-flex", primary && "border-black/25 bg-black/10 text-accent-ink")}>{hint}</Kbd>}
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
  const colors = ["#ffb000", "#f2efe9", "#3dbb78", "#6ea8ff", "#ff5a4e"];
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
  const title = won === true ? "You won" : won === false ? "You lost" : newBest ? "New personal best" : "Game over";
  return (
    <Layer>
      {confetti.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {confetti.map((c) => (
            <span key={c.id} className="confetti-piece" style={{ left: `${c.left}%`, background: c.color, ["--dx" as string]: `${c.dx}px`, ["--dy" as string]: `${c.dy}px`, ["--rot" as string]: `${c.rot}deg`, ["--delay" as string]: `${c.delay}s`, ["--dur" as string]: `${c.dur}s` }} />
          ))}
        </div>
      )}
      <div className="relative w-full max-w-lg animate-zoom overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-float)] ring-1 ring-white/10">
        {/* Result banner, tinted by the outcome. */}
        <div className={cn("relative px-6 pb-6 pt-6 sm:px-8 sm:pt-7 [@media(max-height:500px)]:p-4",
          won === true || newBest ? "bg-[linear-gradient(160deg,color-mix(in_srgb,var(--color-accent)_24%,transparent),transparent_70%)]"
            : won === false ? "bg-[linear-gradient(160deg,color-mix(in_srgb,var(--color-danger)_20%,transparent),transparent_70%)]"
            : "bg-[linear-gradient(160deg,rgb(255_255_255/0.06),transparent_70%)]")}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{game.title}</p>
          <h2 className={cn("mt-2 font-display text-4xl font-bold leading-none tracking-[-0.02em] sm:text-[2.75rem]", won === true || newBest ? "text-accent" : won === false ? "text-danger" : "text-fg")}>{title}</h2>
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.1em] text-subtle">Final score</p>
          <p className="mt-1 font-display text-7xl font-bold leading-none tabular-nums tracking-[-0.03em] sm:text-8xl">{formatNumber(shown)}</p>
        </div>
        <div className="px-6 pb-6 sm:px-8 sm:pb-8 [@media(max-height:500px)]:p-4">

          {result.game.breakdown && result.game.breakdown.length > 0 && (
            <dl className="space-y-1 rounded-xl bg-bg px-4 py-3 text-left text-sm ring-1 ring-inset ring-line">
              {result.game.breakdown.map((b, i) => (
                <div key={i} className="flex items-baseline justify-between gap-3">
                  <dt className="min-w-0 truncate text-muted">{b.label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{b.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <dl className="mt-4 grid grid-cols-3 gap-2">
            <Stat label="Best" value={best !== null ? formatNumber(best) : "–"} tone="text-accent" />
            <Stat label="Time" value={fmtTime(result.elapsed)} />
            <Stat label="XP earned" value={s?.saved ? `+${s.xpGained ?? 0}` : "–"} />
          </dl>

          <div className="mt-4 space-y-2 text-sm empty:hidden" aria-live="polite">
            {result.submitting && <p className="flex items-center gap-2 text-muted"><span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-accent" /> Saving your run…</p>}
            {result.error && <p className="rounded-xl border border-warning/40 px-3 py-2.5 text-warning">{result.error}</p>}
            {s && !s.accepted && <p className="rounded-xl border border-warning/40 px-3 py-2.5 text-warning">{REJECT_MESSAGES[s.reason ?? ""] ?? "This run wasn't recorded."}</p>}
            {s?.accepted && s.saved && (
              <>
                {s.isNewBest && <Ribbon tone="accent" icon={<Trophy size={16} strokeWidth={1.75} />}>New personal best</Ribbon>}
                {s.levelUp && <Ribbon tone="success">You reached level {s.levelUp}</Ribbon>}
                {s.challengeCompleted && (
                  <Ribbon tone="info" icon={<Target size={16} strokeWidth={1.75} />}>
                    {tierOf(s.challengeCompleted.tier).label} challenge done · +{s.challengeCompleted.xpReward} XP
                    {s.challengeCompleted.streak ? <span className="font-normal opacity-80"> · {s.challengeCompleted.streak}-day streak</span> : null}
                  </Ribbon>
                )}
                {s.challengeCompleted?.sweepBonus ? <Ribbon tone="accent" icon={<Flame size={16} strokeWidth={1.75} />}>All three cleared today · +{s.challengeCompleted.sweepBonus} XP bonus</Ribbon> : null}
                {s.challengeCompleted && !s.challengeCompleted.sweepBonus && (s.challengeCompleted.remaining ?? 0) > 0 && (
                  <p className="text-left text-sm text-muted">{s.challengeCompleted.remaining} more {s.challengeCompleted.remaining === 1 ? "challenge" : "challenges"} today. <Link href="/challenges" className="font-semibold text-fg underline-offset-4 hover:underline">See them</Link></p>
                )}
                {s.newAchievements?.map((a, i) => (
                  <div key={a.code} className="flex animate-rise items-center gap-3 rounded-xl border border-line bg-accent-soft px-3 py-2.5 text-left" style={{ animationDelay: `${0.2 + i * 0.1}s` }}>
                    <Award size={18} strokeWidth={1.75} className="shrink-0 text-accent" />
                    <span><span className="block text-xs text-muted">Achievement unlocked</span><b>{a.name}</b></span>
                  </div>
                ))}
                {s.xpCapped && <p className="text-xs text-muted">Daily XP cap from games reached – your score still counts.</p>}
              </>
            )}
            {s?.accepted && !s.saved && !signedIn && (
              <p className="rounded-xl border border-line px-3 py-2.5 text-left text-muted"><Link href={`/register?next=/play/${game.slug}`} className="font-semibold text-accent hover:underline">Sign up</Link> to save scores, earn XP and appear on the leaderboards.</p>
            )}
          </div>

          <div className="mt-5 grid grid-cols-[1.4fr_1fr] gap-2 [@media(max-height:500px)]:mt-4">
            <button onClick={sfx(onReplay, "select")} autoFocus className="flex h-12 items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-accent-ink transition-colors duration-150 hover:bg-accent-hover">
              <RotateCcw size={18} strokeWidth={1.75} /> Play again <Kbd className="hidden border-black/25 bg-black/10 text-accent-ink [@media(hover:hover)]:inline-flex">Enter</Kbd>
            </button>
            <Link href={`/games/${game.slug}#leaderboard`} onClick={() => playSfx("click")} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-line font-semibold transition-colors duration-150 hover:border-line-strong hover:bg-card-hover">
              <Trophy size={17} strokeWidth={1.75} /> Leaderboard
            </Link>
          </div>
        </div>
      </div>
    </Layer>
  );
}

function Ribbon({ tone, icon, children }: { tone: "accent" | "success" | "info"; icon?: React.ReactNode; children: React.ReactNode }) {
  const t = { accent: "border-accent/40 text-accent", success: "border-success/40 text-success", info: "border-info/40 text-info" }[tone];
  return <p className={cn("flex animate-rise items-center gap-2 rounded-xl border px-3 py-2.5 font-semibold", t)}>{icon}{children}</p>;
}
