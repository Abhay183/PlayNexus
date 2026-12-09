"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, BookOpen, Clock, Maximize, Minimize, Pause, Play, RotateCcw, Smartphone, Trophy } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";
import type { FinishResult, GameDetail } from "@/lib/types";
import type { Difficulty, GameClientMeta, GameInstance, GameResult } from "@/games/types";
import { getClientMeta, getLoader } from "@/games/registry";
import { audioSettings, createSound, GAME_THEMES, music, playSfx } from "@/games/engine/sound";
import { Button, LinkButton } from "@/components/ui/button";
import { preferences } from "@/lib/preferences";
import { useEffectivePreferences } from "@/lib/preferences-hooks";
import { recentLocal } from "@/lib/preferences-recent";
import { TouchControls } from "./touch-controls";
import { SoundMenu } from "./sound-menu";
import { SidePanels } from "./side-panels";
import { Countdown, fmtTime, GameOverScreen, HowToPlay, Layer, makeConfetti, PauseScreen, StartScreen, type ConfettiPiece, type RunResult } from "./overlays";

type Phase = "loading" | "error" | "ready" | "countdown" | "playing" | "paused" | "over";

/** Turn-based / thinking games start instantly; action games get a 3-2-1 countdown. */
const NO_COUNTDOWN = new Set(["merge-2048", "minesweeper", "memory-match", "sudoku", "tic-tac-toe", "chess", "mini-golf", "chroma-clash"]);
const localBestKey = (slug: string) => `pn:best:${slug}`;

export function GameLauncher({ game }: { game: GameDetail }) {
  const meta: GameClientMeta | undefined = getClientMeta(game.moduleKey);
  const loader = getLoader(game.moduleKey);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const router = useRouter();

  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<GameInstance | null>(null);
  const moduleRef = useRef<Awaited<ReturnType<NonNullable<typeof loader>>>["default"] | null>(null);
  const sessionRef = useRef<Promise<{ id: string; seed: string | null } | null> | null>(null);
  const phaseRef = useRef<Phase>("loading");
  const countdownRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  // Rendered client-only (see launcher-client.tsx), so browser APIs are safe in initialisers.
  const [phase, setPhaseState] = useState<Phase>(loader ? "loading" : "error");
  const [score, setScore] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [count, setCount] = useState(3);
  // Signed-in players only ever see their server-verified best; guests get a browser-local best.
  const signedIn = game.viewer !== null;
  const [best, setBest] = useState<number | null>(() => {
    if (signedIn) return game.viewer?.personalBest ?? null;
    return Number(localStorage.getItem(localBestKey(game.slug))) || null;
  });
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");
  const [fullscreen, setFullscreen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const [loadError, setLoadError] = useState<string | null>(loader ? null : "This game is not available on this version of PlayNexus.");
  const [isTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const prefs = useEffectivePreferences();

  const phaseAt = useRef(0);
  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; phaseAt.current = performance.now(); setPhaseState(p); }, []);
  const theme = GAME_THEMES[game.moduleKey] ?? "arcade";

  /* ---------- module loading ---------- */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!loader) return;
    let cancelled = false;
    loader()
      .then((m) => { if (!cancelled) { moduleRef.current = m.default; setPhase("ready"); } })
      .catch(() => { if (!cancelled) { setLoadError("The game failed to load. Check your connection and try again."); setPhase("error"); } });
    return () => { cancelled = true; };
  }, [loader, attempt, setPhase]);
  const load = () => { setLoadError(null); setPhase("loading"); setAttempt((a) => a + 1); };

  useEffect(() => () => {
    instanceRef.current?.destroy(); instanceRef.current = null;
    if (countdownRef.current) window.clearInterval(countdownRef.current);
    music.stop();
  }, []);

  /* ---------- run timer (counts only while playing) ---------- */
  useEffect(() => {
    if (phase !== "playing") return;
    const id = window.setInterval(() => { elapsedRef.current += 1; setElapsed(elapsedRef.current); }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  /* ---------- sessions & results ---------- */
  const startSession = useCallback(() => {
    sessionRef.current = api<{ id: string; seed?: string }>("/sessions", { json: { gameSlug: game.slug, difficulty } })
      .then((s) => ({ id: s.id, seed: s.seed ?? null }))
      .catch(() => null);
  }, [game.slug, difficulty]);

  const onGameOver = useCallback(async (r: GameResult) => {
    music.stop();
    setPhase("over");
    recentLocal.finish(game.slug, r.score);
    const prevBest = best;
    const base = { game: r, elapsed: elapsedRef.current, prevBest };
    setResult({ ...base, server: null, error: null, submitting: true });
    const celebrate = () => { if (!preferences.effective().reducedMotion) setConfetti(makeConfetti()); window.setTimeout(() => playSfx("levelup"), 700); };
    if (!signedIn) {
      if (r.score > (prevBest ?? 0)) { localStorage.setItem(localBestKey(game.slug), String(r.score)); setBest(r.score); }
      if ((r.score > 0 && (prevBest === null || r.score > prevBest)) || r.won) celebrate();
    }
    const sid = (await sessionRef.current)?.id ?? null;
    if (!sid) { setResult({ ...base, server: null, error: "Couldn't reach the server – this run wasn't saved.", submitting: false }); return; }
    try {
      const server = await api<FinishResult>(`/sessions/${sid}/finish`, { json: { score: r.score, won: r.won, ...(r.proof !== undefined ? { proof: r.proof } : {}) } });
      setResult({ ...base, server, error: null, submitting: false });
      if (signedIn && server.accepted) {
        if (server.personalBest !== undefined) setBest(server.personalBest);
        if (server.isNewBest || r.won) celebrate();
      }
      if (server.newAchievements?.length) window.setTimeout(() => playSfx("achievement"), 1200);
      else if (server.levelUp) window.setTimeout(() => playSfx("levelup"), 1100);
      if (server.saved) {
        void qc.invalidateQueries({ queryKey: ["me"] });
        void qc.invalidateQueries({ queryKey: ["notifications"] });
        void qc.invalidateQueries({ queryKey: ["recent"] });
        router.refresh(); // re-render server-side sidebar stats (best, top players, plays)
      }
    } catch (e) {
      setResult({ ...base, server: null, error: e instanceof ApiError ? e.message : "Couldn't save this run.", submitting: false });
    }
  }, [best, game.slug, qc, router, setPhase, signedIn]);

  const gameOverRef = useRef(onGameOver);
  const pauseRef = useRef<() => void>(() => {});
  useEffect(() => { gameOverRef.current = onGameOver; }, [onGameOver]);

  /* ---------- run control ---------- */
  const goLive = useCallback((startFn: () => void) => {
    const go = () => {
      startSession();
      recentLocal.touch({ slug: game.slug, title: game.title, thumbnailUrl: game.thumbnailUrl, accentColor: game.accentColor });
      startFn();
      setPhase("playing");
      music.start(theme);
      // The countdown may have finished while the tab was in the background: don't run unattended.
      if (document.hidden) pauseRef.current();
    };
    if (NO_COUNTDOWN.has(game.moduleKey)) return go();
    setPhase("countdown");
    setCount(3);
    playSfx("countdown");
    let n = 3;
    countdownRef.current = window.setInterval(() => {
      n -= 1;
      setCount(n);
      if (n > 0) playSfx("countdown");
      else if (n === 0) playSfx("go");
      else { window.clearInterval(countdownRef.current!); countdownRef.current = null; go(); }
    }, 650);
  }, [game.moduleKey, game.slug, game.title, game.thumbnailUrl, game.accentColor, setPhase, startSession, theme]);

  /** Bring the game to the player: align it under the header, and on phones go fullscreen (landscape for wide games). */
  const enterImmersive = () => {
    const shell = shellRef.current;
    if (!shell || document.fullscreenElement) return;
    const wide = (meta?.aspect ?? 1) > 1 && !meta?.fluid;
    if (isTouch && window.innerWidth < 900) {
      shell.requestFullscreen?.()
        .then(() => (wide ? (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape") : undefined))
        .catch(() => { /* iOS Safari / denied: fall back to in-page layout */ });
      return;
    }
    const top = shell.getBoundingClientRect().top + window.scrollY - 72;
    if (Math.abs(top - window.scrollY) > 8) window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  };

  const resetRun = () => { setScore(0); setResult(null); setConfetti([]); elapsedRef.current = 0; setElapsed(0); setShowHelp(false); };

  const begin = () => {
    const mod = moduleRef.current;
    const stage = stageRef.current;
    if (!mod || !stage) return;
    instanceRef.current?.destroy();
    stage.innerHTML = "";
    resetRun();
    enterImmersive();
    try {
      // Read at creation time: quality/motion changes made mid-game apply from the next fresh start.
      const eff = preferences.effective();
      const inst = mod.create({
        container: stage,
        difficulty,
        quality: eff.quality,
        reducedMotion: eff.reducedMotion,
        sound: createSound(),
        reportScore: (s) => setScore(s),
        // Seed of the run's server session (replay-verified games deal from it); read lazily because
        // the session starts right before start()/restart() and a replay starts a new one.
        sessionSeed: () => (sessionRef.current ?? Promise.resolve(null)).then((x) => x?.seed ?? null),
        // Through a ref: the instance lives across replays, so it must always reach the latest callback.
        gameOver: (r) => void gameOverRef.current(r),
      });
      instanceRef.current = inst;
      goLive(() => inst.start());
    } catch (e) {
      console.error(e);
      setLoadError("The game crashed while starting.");
      setPhase("error");
    }
  };

  const replay = () => {
    const inst = instanceRef.current;
    if (!inst) return begin();
    inst.pause();
    resetRun();
    goLive(() => inst.restart());
  };

  const pause = useCallback(() => {
    if (phaseRef.current !== "playing") return;
    instanceRef.current?.pause();
    music.stop();
    playSfx("click");
    setPhase("paused");
  }, [setPhase]);

  const resume = useCallback(() => {
    if (phaseRef.current !== "paused") return;
    setShowHelp(false);
    instanceRef.current?.resume();
    music.start(theme);
    setPhase("playing");
  }, [setPhase, theme]);

  /* ---------- keyboard shortcuts & auto-pause ---------- */
  const actions = useRef({ begin, replay, pause, resume });
  useEffect(() => { actions.current = { begin, replay, pause, resume }; pauseRef.current = pause; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const p = phaseRef.current;
      const a = actions.current;
      // A key that finished the run (e.g. Enter on the last answer) must not also skip the results screen.
      const justEnded = p === "over" && (e.repeat || performance.now() - phaseAt.current < 800);
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (p === "playing") { e.preventDefault(); a.pause(); }
        else if (p === "paused") { e.preventDefault(); a.resume(); }
      } else if ((e.key === "m" || e.key === "M") && !e.ctrlKey && !e.metaKey) {
        audioSettings.set({ muted: !audioSettings.get().muted });
      } else if (e.key === "Enter" && (p === "ready" || (p === "over" && !justEnded)) && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLAnchorElement)) {
        e.preventDefault();
        playSfx("select");
        if (p === "ready") a.begin(); else a.replay();
      } else if ((e.key === "r" || e.key === "R") && (p === "paused" || (p === "over" && !justEnded))) {
        e.preventDefault(); playSfx("click"); a.replay();
      }
    };
    const onVis = () => { if (document.hidden) actions.current.pause(); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVis);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === shellRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = async () => {
    playSfx("click");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await shellRef.current?.requestFullscreen();
    } catch { /* not supported (e.g. iOS Safari) */ }
  };

  /* ---------- layout ---------- */
  const aspect = meta?.aspect ?? 16 / 9;
  // Explicit height (not flex-grow): fill the viewport below the header, but never taller than the
  // game's aspect needs at the current width (cqw = container width), so wide games don't letterbox.
  // Fill the viewport below the site header (~65px) and the launcher toolbar (~57px).
  const fit = "max(360px, calc(100dvh - 140px))";
  const stageHeight = aspect > 1 && !meta?.fluid ? `max(340px, min(${fit}, calc(100cqw / ${aspect})))` : fit;
  const live = phase === "playing";
  const accent = game.accentColor || "#805CFF";

  return (
    <div ref={shellRef} className={cn("@container relative flex flex-col overflow-hidden bg-[#070914]", fullscreen ? "h-screen w-screen" : "rounded-3xl border border-white/10 shadow-[0_24px_80px_-30px_rgb(0_0_0/0.9)]")}
      style={fullscreen ? undefined : { boxShadow: `0 0 0 1px ${accent}22, 0 30px 90px -40px ${accent}66` }}>
      {/* Toolbar */}
      <div className="relative z-40 flex items-center gap-1.5 border-b border-white/[0.07] bg-[#0b0f1e]/95 px-2 py-2 backdrop-blur sm:gap-2 sm:px-3">
        <Link href={`/games/${game.slug}`} onClick={() => playSfx("click")} className="launcher-btn" data-tip-align="start" data-tip="Back to game page" aria-label="Exit game"><ArrowLeft size={18} /></Link>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" width={48} height={32} unoptimized className="hidden h-8 w-12 shrink-0 rounded-md object-cover ring-1 ring-white/10 sm:block" />}
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold leading-tight sm:text-base">{game.title}</p>
            <p className="hidden truncate text-[11px] text-muted sm:block">
              {live || phase === "paused" ? <>{meta?.hasDifficulty ? `${difficultyLabel[difficulty]} · ` : ""}{phase === "paused" ? "Paused" : "Playing"}</> : game.category?.name ?? "Game"}
            </p>
          </div>
        </div>

        {/* HUD */}
        <div className="flex items-center rounded-xl border border-white/[0.07] bg-black/30 font-gaming" aria-live="polite">
          <div className="px-3 py-1 text-center">
            <p className="text-[10px] font-sans font-medium uppercase leading-none tracking-wider text-muted">Score</p>
            <b key={score} className="inline-block animate-pop text-lg leading-tight tabular-nums">{formatNumber(score)}</b>
          </div>
          <div className="hidden border-l border-white/[0.07] px-3 py-1 text-center sm:block">
            <p className="flex items-center justify-center gap-1 text-[10px] font-sans font-medium uppercase leading-none tracking-wider text-muted"><Trophy size={10} /> Best</p>
            <b className="text-lg leading-tight text-warning tabular-nums">{best !== null ? formatNumber(best) : "—"}</b>
          </div>
          <div className="hidden border-l border-white/[0.07] px-3 py-1 text-center md:block">
            <p className="flex items-center justify-center gap-1 text-[10px] font-sans font-medium uppercase leading-none tracking-wider text-muted"><Clock size={10} /> Time</p>
            <b className="text-lg leading-tight tabular-nums">{fmtTime(elapsed)}</b>
          </div>
        </div>

        <div className="flex items-center">
          {live ? (
            <button className="launcher-btn" onClick={pause} data-tip="Pause (Esc)" aria-label="Pause"><Pause size={18} /></button>
          ) : (
            <button className="launcher-btn" onClick={() => { playSfx("select"); if (phase === "paused") resume(); else if (phase === "ready") begin(); else if (phase === "over") replay(); }}
              disabled={phase === "loading" || phase === "error" || phase === "countdown"} data-tip={phase === "paused" ? "Resume (Esc)" : "Play (Enter)"} aria-label={phase === "paused" ? "Resume" : "Play"}><Play size={18} /></button>
          )}
          <button className="launcher-btn" onClick={() => { playSfx("click"); if (phase === "ready") begin(); else replay(); }}
            disabled={phase === "loading" || phase === "error" || phase === "countdown"} data-tip="Restart (R)" aria-label="Restart"><RotateCcw size={17} /></button>
          <SoundMenu />
          <button className="launcher-btn hidden sm:grid" onClick={() => { playSfx("click"); if (phaseRef.current === "playing") pause(); setShowHelp(true); }} data-tip="How to play" aria-label="How to play"><BookOpen size={18} /></button>
          <button className="launcher-btn" onClick={toggleFullscreen} data-tip-align="end" data-tip={fullscreen ? "Exit fullscreen" : "Fullscreen"} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}>{fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}</button>
        </div>
      </div>

      {/* Stage */}
      <div data-game-stage className={cn("relative w-full transition-[min-height] duration-300", fullscreen && "min-h-0 flex-1", !live && phase !== "countdown" && !fullscreen && "@max-2xl:min-h-[580px]")} style={fullscreen ? undefined : { height: stageHeight }}>
        <div className="pointer-events-none absolute inset-0" aria-hidden
          style={{ background: `radial-gradient(70% 60% at 50% 50%, ${accent}14, transparent 70%), linear-gradient(rgb(255 255 255/0.025) 1px, transparent 1px) 0 0/32px 32px, linear-gradient(90deg, rgb(255 255 255/0.025) 1px, transparent 1px) 0 0/32px 32px` }} />
        {game.thumbnailUrl && !prefs.lowBandwidth && !prefs.reducedEffects && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
            <Image src={game.thumbnailUrl} alt="" fill unoptimized className="scale-125 object-cover opacity-35 blur-3xl" />
            <div className="absolute inset-0 bg-[radial-gradient(60%_80%_at_50%_50%,transparent,#070914_95%)]" />
          </div>
        )}
        <div ref={stageRef} className="absolute inset-0" />
        {(live || phase === "paused") && aspect < 1.25 && (
          <SidePanels stageRef={stageRef} aspect={aspect} game={game} score={score} best={best} accent={accent}
            difficulty={meta?.hasDifficulty ? difficultyLabel[difficulty] : "Standard"} />
        )}
        {isTouch && live && (meta?.aspect ?? 1) > 1 && !meta?.fluid && (
          <p className="pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto hidden w-max max-w-[90%] animate-[fade_.3s_ease-out_both,fadeout_.6s_ease-in_5s_forwards] items-center gap-2 rounded-full border border-white/15 bg-black/70 px-4 py-2 text-xs font-medium backdrop-blur portrait:flex">
            <Smartphone size={14} className="rotate-90 text-cyan" /> Rotate your phone to landscape for the full view
          </p>
        )}
        {isTouch && meta && live && <TouchControls mode={meta.touchControls} />}

        {phase === "loading" && (
          <Layer>
            <div className="flex flex-col items-center gap-4 text-muted" role="status">
              <span className="relative h-14 w-14"><span className="absolute inset-0 animate-spin rounded-full border-[3px] border-violet/20 border-t-violet" /><span className="absolute inset-2 animate-spin rounded-full border-[3px] border-cyan/20 border-b-cyan [animation-direction:reverse]" /></span>
              <span className="text-sm">Loading {game.title}…</span>
            </div>
          </Layer>
        )}
        {phase === "error" && (
          <Layer>
            <div className="max-w-sm animate-zoom rounded-3xl border border-white/10 bg-[#0d1222]/90 p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 text-danger" size={36} />
              <p className="mb-5">{loadError}</p>
              <div className="flex justify-center gap-2"><Button onClick={load}>Try again</Button><LinkButton href="/games" variant="secondary">Browse games</LinkButton></div>
            </div>
          </Layer>
        )}
        {phase === "ready" && !showHelp && (
          <StartScreen game={game} best={best} difficulty={difficulty} setDifficulty={setDifficulty} hasDifficulty={!!meta?.hasDifficulty} onStart={begin} signedIn={!!me} />
        )}
        {phase === "ready" && showHelp && <HelpLayer game={game} onClose={() => setShowHelp(false)} />}
        {phase === "countdown" && <Countdown value={count} />}
        {phase === "paused" && !showHelp && <PauseScreen game={game} score={score} elapsed={elapsed} onResume={resume} onRestart={replay} exitHref={`/games/${game.slug}`} />}
        {phase === "paused" && showHelp && <HelpLayer game={game} onClose={() => setShowHelp(false)} />}
        {phase === "over" && result && <GameOverScreen game={game} result={result} best={best} signedIn={!!me} confetti={confetti} onReplay={replay} />}
      </div>
    </div>
  );
}

function HelpLayer({ game, onClose }: { game: GameDetail; onClose: () => void }) {
  return (
    <Layer>
      <div className="w-full max-w-lg animate-zoom rounded-3xl border border-white/10 bg-[#0d1222]/92 p-6 shadow-2xl">
        <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold"><BookOpen size={20} className="text-violet-soft" /> How to play {game.title}</h2>
        <HowToPlay game={game} />
        <Button className="mt-6 w-full" onClick={() => { playSfx("click"); onClose(); }} autoFocus>Got it</Button>
      </div>
    </Layer>
  );
}
