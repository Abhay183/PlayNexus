"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, BookOpen, Maximize, Minimize, Pause, Play, RotateCcw, RotateCwSquare, Smartphone } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useGameViewer, useMe } from "@/lib/hooks";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";
import type { FinishResult, GameDetail } from "@/lib/types";
import type { Difficulty, GameClientMeta, GameInstance, GameResult } from "@/games/types";
import { getClientMeta, getLoader } from "@/games/registry";
import { audioSettings, createSound, GAME_THEMES, music, playSfx } from "@/games/engine/sound";
import { Button, LinkButton } from "@/components/ui/button";
import { preferences } from "@/lib/preferences";
import { recentLocal } from "@/lib/preferences-recent";
import { TouchControls } from "./touch-controls";
import { SoundMenu } from "./sound-menu";
import { SidePanels } from "./side-panels";
import { Countdown, fmtTime, GameOverScreen, HowToPlay, Layer, makeConfetti, PauseScreen, StartScreen, type ConfettiPiece, type RunResult } from "./overlays";

type Phase = "loading" | "error" | "ready" | "countdown" | "playing" | "paused" | "over";

/** Turn-based / thinking games start instantly; action games get a 3-2-1 countdown. */
const NO_COUNTDOWN = new Set(["merge-2048", "minesweeper", "memory-match", "sudoku", "tic-tac-toe", "chess", "mini-golf", "chroma-clash"]);
const localBestKey = (slug: string) => `pn:best:${slug}`;

/**
 * Full screen has two implementations:
 *  - "native": the element Fullscreen API (desktop, Android, iPad).
 *  - "css": an immersive fallback for browsers without element fullscreen (iPhone Safari) or when the
 *    request is refused – the shell is pinned over the page (fixed, 100dvh), site chrome is hidden and
 *    the page stops scrolling. Esc, the exit button and the browser's back gesture leave it.
 */
type FsMode = "off" | "native" | "css";
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => void };
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: "landscape") => Promise<void>; unlock?: () => void };
const fsElement = () => document.fullscreenElement ?? (document as FsDocument).webkitFullscreenElement ?? null;
const TURN_KEY = "pn.game.turnView";
/**
 * Rotated full screen (see `turned`): the shell's inner layer is laid out landscape (viewport height × width) and
 * turned 90°. It is an inner layer because browsers force `transform: none` on the element that is in full screen.
 */
const TURNED_STYLE = {
  position: "absolute", top: 0, left: 0, width: "100dvh", height: "100vw", transform: "translateX(100vw) rotate(90deg)", transformOrigin: "top left",
  paddingTop: 0, paddingBottom: 0, paddingLeft: "env(safe-area-inset-top)", paddingRight: "env(safe-area-inset-bottom)",
} as const;
const IMMERSIVE_CSS = `html[data-game-immersive],html[data-game-immersive] body{overflow:hidden!important;overscroll-behavior:none}
html[data-game-immersive] body>:is(header,footer,nav,a[href="#main"]){display:none!important}`;

/** Toolbar icon button: 44px touch target on phones, 40px with a pointer. */
const TBTN = "launcher-btn max-sm:!h-11 max-sm:!w-11";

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
  // The page is cached for everyone, so the viewer's best arrives from the client (useGameViewer).
  const signedIn = !!me;
  const { data: viewer } = useGameViewer(game.slug);
  // Seed from the viewer data when it is already cached at mount; the key check below only catches later changes.
  const [best, setBest] = useState<number | null>(() => (me ? viewer?.personalBest ?? null : Number(localStorage.getItem(localBestKey(game.slug))) || null));
  const viewerKey = me ? `${me.id}:${viewer === undefined ? "loading" : viewer?.personalBest ?? "none"}` : "guest";
  const [seenViewerKey, setSeenViewerKey] = useState(viewerKey);
  if (viewerKey !== seenViewerKey) {
    setSeenViewerKey(viewerKey);
    if (me && viewer !== undefined) setBest(viewer?.personalBest ?? null);
    else if (!me) setBest(Number(localStorage.getItem(localBestKey(game.slug))) || null);
  }
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");
  const [fsMode, setFsModeState] = useState<FsMode>("off");
  const fsRef = useRef<FsMode>("off");
  const setFsMode = useCallback((m: FsMode) => { fsRef.current = m; setFsModeState(m); }, []);
  const fullscreen = fsMode !== "off";
  const [showHelp, setShowHelp] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const [loadError, setLoadError] = useState<string | null>(loader ? null : "This game is not available on this version of PlayNexus.");
  const [isTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);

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
        void qc.invalidateQueries({ queryKey: ["game", game.slug, "viewer"] });
        if (server.challengeCompleted) void qc.invalidateQueries({ queryKey: ["challenges"] });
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

  const wide = (meta?.aspect ?? 1) > 1 && !meta?.fluid;

  /*
   * Landscape games on a phone held upright: in full screen the whole launcher (toolbar, stage, touch controls,
   * overlays) turns 90° so the game fills the screen with the phone held sideways – this works with the phone's
   * rotation lock on and on iPhones, where pages can't lock the orientation. When the browser really turns to
   * landscape the view is upright again. The player can switch it off (remembered on this device).
   */
  const [portrait, setPortrait] = useState(() => window.matchMedia("(orientation: portrait)").matches);
  useEffect(() => {
    const q = window.matchMedia("(orientation: portrait)");
    const on = () => setPortrait(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  const [turnPref, setTurnPref] = useState(() => { try { return localStorage.getItem(TURN_KEY) !== "0"; } catch { return true; } });
  const canTurn = isTouch && !!meta && !meta.fluid && meta.aspect >= 1.4 && portrait;
  const turned = canTurn && fullscreen && turnPref;
  const toggleTurn = () => {
    playSfx("click");
    setTurnPref((v) => { try { localStorage.setItem(TURN_KEY, v ? "0" : "1"); } catch { /* not remembered */ } return !v; });
  };

  const lockLandscape = useCallback(() => {
    if (!isTouch || !wide) return;
    const o = screen.orientation as LockableOrientation | undefined;
    try { o?.lock?.("landscape").catch(() => { /* not allowed (desktop, iOS) */ }); } catch { /* not supported */ }
  }, [isTouch, wide]);

  /** Enter full screen: the real API when the browser has it, else the CSS immersive mode. Call from a user gesture. */
  const enterFullscreen = useCallback(() => {
    const shell = shellRef.current as FsElement | null;
    if (!shell || fsRef.current !== "off") return;
    const d = document as FsDocument;
    const enabled = d.fullscreenEnabled ?? d.webkitFullscreenEnabled ?? false;
    if (enabled && shell.requestFullscreen) {
      shell.requestFullscreen({ navigationUI: "hide" }).then(lockLandscape, () => { if (fsRef.current === "off") setFsMode("css"); });
      return;
    }
    if (enabled && shell.webkitRequestFullscreen) {
      try { shell.webkitRequestFullscreen(); return; } catch { /* fall through */ }
    }
    setFsMode("css");
  }, [lockLandscape, setFsMode]);

  const exitFullscreen = useCallback(() => {
    if (fsRef.current === "native") {
      const d = document as FsDocument;
      if (d.exitFullscreen) d.exitFullscreen().catch(() => {});
      else d.webkitExitFullscreen?.();
    } else if (fsRef.current === "css") {
      setFsMode("off");
      pauseRef.current();
      // Drop the history entry pushed on entry, so Back afterwards leaves the page as expected.
      if ((window.history.state as { pnImmersive?: boolean } | null)?.pnImmersive) window.history.back();
    }
  }, [setFsMode]);

  /** Bring the game to the player: phones/tablets go full screen, desktops scroll the game under the header. */
  const enterImmersive = () => {
    const shell = shellRef.current;
    if (!shell || fsRef.current !== "off") return;
    if (isTouch && window.innerWidth < 900) return enterFullscreen();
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
  const actions = useRef({ begin, replay, pause, resume, exitFullscreen });
  useEffect(() => { actions.current = { begin, replay, pause, resume, exitFullscreen }; pauseRef.current = pause; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const p = phaseRef.current;
      const a = actions.current;
      // A key that finished the run (e.g. Enter on the last answer) must not also skip the results screen.
      const justEnded = p === "over" && (e.repeat || performance.now() - phaseAt.current < 800);
      if (e.key === "Escape" && fsRef.current === "css") {
        // Same as the browser's own full screen: Esc leaves it (and pauses a running game).
        e.preventDefault(); a.exitFullscreen();
      } else if (e.key === "Escape" || e.key === "p" || e.key === "P") {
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
    const onFs = () => {
      if (shellRef.current && fsElement() === shellRef.current) return setFsMode("native");
      if (fsRef.current !== "native") return;
      setFsMode("off");
      try { (screen.orientation as LockableOrientation | undefined)?.unlock?.(); } catch { /* not supported */ }
      pauseRef.current(); // the layout just jumped under the player: don't keep the run going unattended
    };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => { document.removeEventListener("fullscreenchange", onFs); document.removeEventListener("webkitfullscreenchange", onFs); };
  }, [setFsMode]);

  /* CSS immersive mode: lock page scroll, hide site chrome, and let Back (or an edge swipe) leave it. */
  useEffect(() => {
    if (fsMode !== "css") return;
    const root = document.documentElement;
    root.dataset.gameImmersive = "";
    if (!(window.history.state as { pnImmersive?: boolean } | null)?.pnImmersive) window.history.pushState({ pnImmersive: true }, "");
    const onPop = () => { if (fsRef.current === "css") { setFsMode("off"); pauseRef.current(); } };
    window.addEventListener("popstate", onPop);
    return () => { delete root.dataset.gameImmersive; window.removeEventListener("popstate", onPop); };
  }, [fsMode, setFsMode]);

  const toggleFullscreen = () => {
    playSfx("click");
    if (fsRef.current === "off") enterFullscreen(); else exitFullscreen();
  };

  /* ---------- layout ---------- */
  const aspect = meta?.aspect ?? 16 / 9;
  // In the page: fill the viewport below the site header (~65px) and the launcher toolbar (~57px), but
  // never taller than a fixed-aspect game needs at the current width (cqw = container width), so wide
  // games don't sit in a tall letterbox. Full screen: the stage takes whatever the toolbar leaves.
  const fit = "max(360px, calc(100dvh - 140px))";
  const stageHeight = wide ? `max(340px, min(${fit}, calc(100cqw / ${aspect})))` : fit;
  const live = phase === "playing";

  return (
    <div ref={shellRef} data-fullscreen={fsMode} style={turned ? { padding: 0 } : undefined} className={cn("theme-dark @container flex flex-col overflow-hidden bg-[#0c0d0f]",
      fullscreen
        ? "fixed inset-0 z-[1000] h-dvh w-full pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
        : "relative rounded-2xl border border-line shadow-[var(--shadow-lift)]")}>
      {fsMode === "css" && <style>{IMMERSIVE_CSS}</style>}
      <div data-stage-rotated={turned ? "" : undefined} style={turned ? TURNED_STYLE : undefined} className={turned ? "@container flex flex-col overflow-hidden" : "contents"}>
      {/* Toolbar */}
      <div className="relative z-40 flex items-center gap-1 border-b border-line bg-bg-2 px-1.5 py-1.5 sm:gap-2 sm:px-3 [@media(max-height:500px)]:py-1">
        <Link href={`/games/${game.slug}`} onClick={() => playSfx("click")} className={TBTN} data-tip-align="start" data-tip="Back to game page" aria-label="Exit game"><ArrowLeft size={18} strokeWidth={1.75} /></Link>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" width={48} height={30} unoptimized className="hidden h-[30px] w-12 shrink-0 rounded-md object-cover sm:block" />}
          <div className="min-w-0">
            {/* spans, not <p>: the global `p { text-wrap: pretty }` would override truncate's nowrap */}
            <span className="block truncate font-display text-base font-semibold leading-tight sm:text-lg">{game.title}</span>
            <span className="truncate text-xs text-muted max-sm:!hidden sm:block">
              {live || phase === "paused" ? <>{meta?.hasDifficulty ? `${difficultyLabel[difficulty]} · ` : ""}{phase === "paused" ? "Paused" : "Playing"}</> : game.category?.name ?? "Game"}
            </span>
          </div>
        </div>

        {/* HUD */}
        <dl className="flex items-stretch divide-x divide-line rounded-lg border border-line bg-bg" aria-live="polite">
          <HudCell label="Score"><span key={score} className="inline-block animate-pop">{formatNumber(score)}</span></HudCell>
          <HudCell label="Best" className="hidden sm:block" tone="text-accent">{best !== null ? formatNumber(best) : "–"}</HudCell>
          <HudCell label="Time" className="hidden md:block">{fmtTime(elapsed)}</HudCell>
        </dl>

        <div className="flex items-center">
          {live ? (
            <button className={TBTN} onClick={pause} data-tip="Pause (P)" aria-label="Pause"><Pause size={18} strokeWidth={1.75} /></button>
          ) : (
            <button className={TBTN} onClick={() => { playSfx("select"); if (phase === "paused") resume(); else if (phase === "ready") begin(); else if (phase === "over") replay(); }}
              disabled={phase === "loading" || phase === "error" || phase === "countdown"} data-tip={phase === "paused" ? "Resume (P)" : "Play (Enter)"} aria-label={phase === "paused" ? "Resume" : "Play"}><Play size={18} strokeWidth={1.75} /></button>
          )}
          <button className={cn(TBTN, "max-[359px]:!hidden")} onClick={() => { playSfx("click"); if (phase === "ready") begin(); else replay(); }}
            disabled={phase === "loading" || phase === "error" || phase === "countdown"} data-tip="Restart (R)" aria-label="Restart"><RotateCcw size={17} strokeWidth={1.75} /></button>
          <SoundMenu />
          {canTurn && fullscreen && (
            <button className={cn(TBTN, turned && "!text-accent")} onClick={toggleTurn} aria-pressed={turned}
              data-tip={turned ? "Upright view" : "Sideways view"} aria-label={turned ? "Show the game upright" : "Turn the game sideways to fill the screen"}>
              <RotateCwSquare size={18} strokeWidth={1.75} />
            </button>
          )}
          <button className={cn(TBTN, "max-sm:!hidden")} onClick={() => { playSfx("click"); if (phaseRef.current === "playing") pause(); setShowHelp(true); }} data-tip="How to play" aria-label="How to play"><BookOpen size={18} strokeWidth={1.75} /></button>
          <button className={cn(TBTN, fullscreen && "!text-accent")} onClick={toggleFullscreen} data-tip-align="end" data-tip={fullscreen ? "Exit full screen (Esc)" : "Full screen"} aria-label={fullscreen ? "Exit full screen" : "Full screen"} aria-pressed={fullscreen}>
            {fullscreen ? <Minimize size={18} strokeWidth={1.75} /> : <Maximize size={18} strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {/* Stage */}
      <div data-game-stage className={cn("relative w-full", fullscreen && "min-h-0 flex-1", !live && phase !== "countdown" && !fullscreen && "@max-2xl:min-h-[580px]")} style={fullscreen ? undefined : { height: stageHeight }}>
        <div ref={stageRef} className="absolute inset-0" />
        {(live || phase === "paused") && aspect < 1.25 && (
          <SidePanels stageRef={stageRef} aspect={aspect} game={game} score={score} best={best}
            difficulty={meta?.hasDifficulty ? difficultyLabel[difficulty] : "Standard"} />
        )}
        {isTouch && live && wide && !turned && (
          <p className="pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto hidden w-max max-w-[90%] animate-[fade_.16s_ease-out_both,fadeout_.4s_ease-in_6s_forwards] items-center gap-2 rounded border border-line-strong bg-bg/90 px-3 py-2 text-sm portrait:flex">
            <Smartphone size={16} strokeWidth={1.75} className="rotate-90 text-accent" /> Turn your phone sideways for a bigger view
          </p>
        )}
        {isTouch && meta && live && <TouchControls mode={meta.touchControls} />}

        {phase === "loading" && (
          <Layer>
            <div className="flex flex-col items-center gap-3 text-muted" role="status">
              <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-line-strong border-t-accent" />
              <span className="text-sm">Loading {game.title}…</span>
            </div>
          </Layer>
        )}
        {phase === "error" && (
          <Layer>
            <div className="max-w-sm animate-zoom rounded-md border border-line bg-card p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 text-danger" size={28} strokeWidth={1.75} />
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
    </div>
  );
}

function HudCell({ label, children, className, tone }: { label: string; children: React.ReactNode; className?: string; tone?: string }) {
  return (
    <div className={cn("min-w-[3.5rem] px-2.5 py-0.5 text-center sm:px-3", className)}>
      <dt className="text-[10px] font-semibold uppercase leading-none tracking-wide text-muted">{label}</dt>
      <dd className={cn("font-display text-lg font-semibold leading-tight tabular-nums", tone)}>{children}</dd>
    </div>
  );
}

function HelpLayer({ game, onClose }: { game: GameDetail; onClose: () => void }) {
  return (
    <Layer>
      <div className="flex max-h-[min(42rem,calc(100dvh-2rem))] w-full max-w-lg animate-zoom flex-col rounded-md border border-line bg-card p-5 shadow-float sm:p-6">
        <h2 className="mb-4 font-display text-2xl font-semibold">How to play {game.title}</h2>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain border-b border-line px-1 pb-4 scrollbar-thin"><HowToPlay game={game} /></div>
        <Button className="mt-4 w-full" onClick={() => { playSfx("click"); onClose(); }} autoFocus>Got it</Button>
      </div>
    </Layer>
  );
}
