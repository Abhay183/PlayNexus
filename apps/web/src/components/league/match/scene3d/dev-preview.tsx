"use client";
/**
 * Dev-only workbench for the 3D cricket scene (/league/dev-scene): plays real engine-generated balls of
 * every kind, AI-style (standalone) or user-style (delivery → swing → resolve), with camera / quality /
 * sky pickers, slow-motion replays, skip, and live frame statistics. Not linked from the site.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_LEAGUE } from "@/league/engine";
import type { Footwork, RunCall, Weather } from "../../../../league/engine/types";
import type { CameraChoice, CricketScene, MatchContext, OverlayKind, OverlayPayload, PresentResult, PresentTeam, SceneQuality, SceneStats, TimeOfDay } from "./index";
import { isWebGLAvailable, loadCricketScene } from "./index";
import type { SampleBall } from "./samples";

const CAMS: CameraChoice[] = ["auto", "broadcast", "bowler", "batter", "ball", "boundary", "wicket", "celebration", "pavilion", "overview", "side", "spider"];

/** Canvas aspect presets for checking the camera framing (auto = the responsive default). */
/** HUD mock heights (fraction of the stage) per layout – what the match UI passes to setSafeArea. */
const HUDS = { none: { top: 0, bottom: 0 }, desktop: { top: 0.08, bottom: 0.14 }, phone: { top: 0.08, bottom: 0.25 }, landscape: { top: 0.1, bottom: 0.28 } } as const;

const ASPECTS = { auto: null, "16:9": "16 / 9", "16:10": "16 / 10", "4:3": "4 / 3", "phone 390×844": "390 / 844", "phone 844×390": "844 / 390" } as const;

declare global { interface Window { __pnScene?: CricketScene; __pnSamples?: SampleBall[]; __pnV5?: SampleBall[]; __pnPlayV5?: (key: string, mode: "ball" | "moment" | "both") => Promise<void>; __pnOverlays?: string[]; __pnPresent?: (kind: string) => Promise<PresentResult | null>; __pnEvents?: string[] } }

/** Both sides of a sample context as PresentTeams (real dataset names / kits). */
function sidesOf(ctx: MatchContext): { bat: PresentTeam; bowl: PresentTeam } {
  return {
    bat: { kit: ctx.teams!.batting, players: [ctx.striker, ctx.nonStriker] },
    bowl: { kit: ctx.teams!.bowling, players: [ctx.bowler, ...ctx.fielders, ctx.keeper], keeperId: ctx.keeper.id, captainId: ctx.bowler.id },
  };
}

export function DevScenePreview() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<CricketScene | null>(null);
  const [samples, setSamples] = useState<SampleBall[] | null>(null);
  const [quality, setQuality] = useState<SceneQuality>("high");
  const [tod, setTod] = useState<TimeOfDay>("night");
  const [weather, setWeather] = useState<Weather>("clear");
  const [hud, setHud] = useState<keyof typeof HUDS>("desktop");
  const [autoQ, setAutoQ] = useState(false);
  const [presenting, setPresenting] = useState<string | null>(null);
  const [cam, setCam] = useState<CameraChoice>("auto");
  const [reduced, setReduced] = useState(false);
  const [aspect, setAspect] = useState<keyof typeof ASPECTS>("auto");
  const [banner, setBanner] = useState<string | null>(null);
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string>("");
  const [legacy, setLegacy] = useState(false);
  const [hatTrick, setHatTrick] = useState(false);
  const [lastWicket, setLastWicket] = useState(false);
  const [v5, setV5] = useState<SampleBall[]>([]);
  // v5 batting inputs applied to the sample balls (a variant of the real event: the engine result is kept).
  const [foot, setFoot] = useState<Footwork>("stay");
  const [runCall, setRunCall] = useState<RunCall>("normal");

  // Real engine events (fixed seeds) – computed once, off the first paint.
  useEffect(() => {
    const id = window.setTimeout(() => {
      void import("./samples").then((m) => {
        const s = m.findSamples(100, undefined, true);
        window.__pnSamples = s;
        const v = m.findV5Samples(40);
        window.__pnV5 = v;
        setV5(v);
        setSamples(s);
      });
    }, 30);
    return () => window.clearTimeout(id);
  }, []);

  // (Re)create the scene when the sky or initial quality changes.
  useEffect(() => {
    if (!wrap.current || !samples) return;
    if (!isWebGLAvailable()) { queueMicrotask(() => setError("WebGL is not available in this browser.")); return; }
    let alive = true;
    const c = document.createElement("canvas");
    c.className = "block h-full w-full touch-manipulation select-none";
    wrap.current.appendChild(c);
    canvasRef.current = c;
    const first = samples[0];
    void loadCricketScene().then((Scene) => {
      if (!alive) return;
      const s = new Scene(c, {
        quality, reducedMotion: reduced, teams: first.ctx.teams!, leagueName: DEFAULT_LEAGUE.name, leagueShort: DEFAULT_LEAGUE.shortName,
        conditions: { pitch: "dry", weather: tod === "day" ? "clear" : "clear", night: tod === "night", timeOfDay: tod },
        safeArea: HUDS.desktop,
        onPresentation: (e) => { (window.__pnEvents ??= []).push(`${e.kind}:${e.phase}`); setPresenting(e.phase === "exit" ? null : `${e.kind} (${e.phase}${e.hudHidden ? ", HUD hidden" : ""})`); },
        onQualityChange: (q, why) => { (window.__pnEvents ??= []).push(`quality:${q}:${why}`); if (why === "auto") setQuality(q); },
        onOverlay: (k: OverlayKind, p: OverlayPayload) => {
          const txt = k === "NEW_BATTER" ? `NEW BATTER · ${p.player?.name ?? ""}` : k === "WICKET" ? `WICKET · ${p.dismissal?.replace("_", " ")} · ${p.batter?.name ?? ""}` : k === "RUNS" ? `${p.runs} RUN${p.runs === 1 ? "" : "S"}` : k === "REPLAY" ? (p.on ? "REPLAY" : "") : k.replace("_", " ");
          (window.__pnOverlays ??= []).push(k);
          if (txt && !p.skipped) { setBanner(txt); window.setTimeout(() => setBanner((b) => (b === txt ? null : b)), 1600); }
        },
      });
      s.setMatchContext(first.ctx);
      sceneRef.current = s;
      if (process.env.NODE_ENV !== "production") window.__pnScene = s;
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to start the 3D scene"));
    return () => {
      alive = false;
      sceneRef.current?.destroy();
      sceneRef.current = null;
      c.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quality / reduced motion are applied live below
  }, [samples, tod]);

  useEffect(() => { const sc = sceneRef.current; if (sc && !sc.isAutoQuality()) sc.setQuality(quality); }, [quality]);
  useEffect(() => { sceneRef.current?.setAutoQuality(autoQ); }, [autoQ]);
  useEffect(() => { sceneRef.current?.setSafeArea(HUDS[hud]); }, [hud, samples, tod]);
  useEffect(() => { sceneRef.current?.setConditions({ weather }); }, [weather, samples, tod]);
  useEffect(() => { sceneRef.current?.setReducedMotion(reduced); }, [reduced]);
  useEffect(() => { sceneRef.current?.setCamera(cam); }, [cam]);
  useEffect(() => {
    const id = window.setInterval(() => { if (sceneRef.current) setStats(sceneRef.current.getStats()); }, 500);
    return () => window.clearInterval(id);
  }, []);
  // Any key / tap skips the running sequence.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === " ") sceneRef.current?.skip(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const play = useCallback(async (s: SampleBall, asUser: boolean) => {
    const sc = sceneRef.current; if (!sc) return;
    setBusy(true); setLast(s.label); setBanner(null);
    sc.setMatchContext(s.ctx);
    // "Legacy" strips the engine's fielding play so the renderer derives one (as for v1–v3 events).
    let event = s.event;
    if (legacy) { const { fielding: _drop, ...rest } = s.event; void _drop; event = rest as typeof s.event; }
    if (foot !== "stay" || runCall !== "normal") event = { ...event, foot, run: runCall };
    const opts = { next: s.next ?? undefined, hatTrick, lastWicket };
    if (asUser) {
      const t = await sc.playDelivery(s.event.delivery, { foot });
      const input = s.event.input && "shot" in s.event.input ? s.event.input : { shot: "drive" as const, direction: "straight" as const };
      window.setTimeout(() => sc.swing(input.shot, input.direction), Math.max(0, t.arriveAt - performance.now() - 280));
      await new Promise((r) => window.setTimeout(r, Math.max(0, t.arriveAt - performance.now() + 220)));
      await sc.resolve(event, opts);
    } else {
      await sc.playEventStandalone(event, opts);
    }
    if (s.next) sc.setMatchContext(s.next);
    setBusy(false);
  }, [legacy, hatTrick, lastWicket, foot, runCall]);

  /** v5: a real reviewed / appealed / end-of-over ball, then (or only) its moment. */
  const playV5 = useCallback(async (key: string, mode: "ball" | "moment" | "both") => {
    const sc = sceneRef.current; const s = v5.find((x) => x.key === key); if (!sc || !s) return;
    setBusy(true); setLast(`${s.label} (${mode})`); setBanner(null);
    sc.setMatchContext(s.ctx);
    const next = s.next ?? undefined;
    if (mode !== "moment") await sc.playEventStandalone(s.event, { next });
    if (mode !== "ball") {
      const rv = s.event.review;
      if (rv?.kind === "third_umpire") await sc.thirdUmpire(rv, s.event, { context: s.ctx, next });
      else if (rv?.kind === "drs") await sc.drsReview(rv, s.event, { context: s.ctx, next });
      else if (key === "v5-over-end" && next) await sc.overChange({ over: s.event.over + 1, nextBowler: next.bowler, context: next });
    }
    if (next && mode !== "ball") { sc.endPresentation(); sc.setMatchContext(next); }
    setBusy(false);
  }, [v5]);
  useEffect(() => { window.__pnPlayV5 = playV5; }, [playV5]);

  /** Plays one presentation moment with real sample players (dev only). */
  const present = useCallback(async (kind: string): Promise<PresentResult | null> => {
    const sc = sceneRef.current; const S = samples; if (!sc || !S) return null;
    const ctx = S[0].ctx, { bat, bowl } = sidesOf(ctx);
    setLast(kind);
    switch (kind) {
      case "prematch": return sc.showPreMatch({ context: { teams: ctx.teams, striker: ctx.striker, nonStriker: ctx.nonStriker, keeper: ctx.keeper, fielders: ctx.fielders } });
      case "toss": return sc.presentToss({ callerTeam: { ...bat, captainId: ctx.striker.id }, otherTeam: bowl, call: "heads", result: "tails", winnerChoice: "bowl" });
      case "toss-bat": return sc.presentToss({ callerTeam: { ...bat, captainId: ctx.striker.id }, otherTeam: bowl, call: "tails", result: "tails", winnerChoice: "bat" });
      case "walkout": return sc.presentWalkout({ battingTeam: bat, bowlingTeam: bowl, context: ctx });
      case "innings": return sc.presentInningsBreak({ battingTeam: bat, bowlingTeam: bowl, context: ctx, scoreText: `${ctx.teams?.batting.short ?? "BAT"} 168/6 (20)`, targetText: "TARGET 169" });
      case "win-bat": return sc.presentMatchWin({ winner: "batting", context: ctx, resultText: `${ctx.teams?.batting.short ?? "BAT"} WON BY 4 WICKETS` });
      case "win-bowl": return sc.presentMatchWin({ winner: "bowling", context: ctx, resultText: `${ctx.teams?.bowling.short ?? "BOWL"} WON BY 12 RUNS` });
      case "trophy": return sc.presentTrophy({ kit: ctx.teams!.bowling, playerIds: [ctx.bowler.id, ...ctx.fielders.map((f) => f.id), ctx.keeper.id], captainId: ctx.bowler.id, teamName: ctx.teams?.bowling.name });
      case "bowler-pick": sc.setPartialContext({ bowler: undefined, striker: ctx.striker }); return null;
      default: return null;
    }
  }, [samples]);
  useEffect(() => { window.__pnPresent = present; }, [present]);

  const replay = useCallback(async (speed: number) => {
    const sc = sceneRef.current; if (!sc) return;
    setBusy(true);
    await sc.replay(sc.lastSequence(), { speed });
    setBusy(false);
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold">3D match scene – dev preview</h1>
        <p className="text-sm text-muted">Real engine balls (fixed seeds). Procedural three.js renderer. Space / Esc / tap the scene to skip a sequence.</p>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
        <div ref={wrap} data-testid="scene-wrap" className={ASPECTS[aspect] ? "mx-auto max-h-[78vh] max-w-full" : "aspect-video w-full max-h-[78vh] [@media(orientation:portrait)]:aspect-[9/14]"} style={ASPECTS[aspect] ? { aspectRatio: ASPECTS[aspect], height: "min(78vh, 900px)" } : undefined} onPointerDown={() => sceneRef.current?.skip()} />
        {HUDS[hud].bottom > 0 && (
          <div data-testid="hud-mock" className="pointer-events-none absolute inset-x-2 bottom-2 rounded-lg border border-white/20 bg-black/55 px-3 text-[11px] text-white/70" style={{ height: `calc(${HUDS[hud].bottom * 100}% - 8px)` }}>
            HUD mock ({hud}) – bottom {Math.round(HUDS[hud].bottom * 100)}%{presenting ? ` · ${presenting}` : ""}
          </div>
        )}
        {banner && <div data-testid="overlay-banner" className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded-xl bg-black/70 px-5 py-2 font-display text-xl font-bold tracking-wide text-white">{banner}</div>}
        {!samples && !error && <div className="absolute inset-0 grid place-items-center text-sm text-muted">Simulating sample matches…</div>}
        {error && <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-danger">{error}</div>}
        {stats && process.env.NODE_ENV !== "production" && (
          <div data-testid="scene-stats" className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/60 px-2 py-1 font-mono text-[11px] text-white/90">
            {stats.quality} · {stats.fps.toFixed(0)} fps · cpu {stats.avgMs.toFixed(2)} ms (p95 {stats.p95Ms.toFixed(2)}) · {stats.drawCalls} draws · {(stats.triangles / 1000).toFixed(0)}k tris
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1">Camera
          <select value={cam} onChange={(e) => setCam(e.target.value as CameraChoice)} className="rounded-lg border border-line bg-card px-2 py-1">{CAMS.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1">Quality
          <select value={quality} onChange={(e) => setQuality(e.target.value as SceneQuality)} className="rounded-lg border border-line bg-card px-2 py-1">{(["high", "medium", "low"] as const).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1">Sky
          <select value={tod} onChange={(e) => setTod(e.target.value as TimeOfDay)} className="rounded-lg border border-line bg-card px-2 py-1">{(["day", "dusk", "night"] as const).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1">Aspect
          <select value={aspect} onChange={(e) => setAspect(e.target.value as keyof typeof ASPECTS)} className="rounded-lg border border-line bg-card px-2 py-1">{Object.keys(ASPECTS).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1">Weather
          <select value={weather} onChange={(e) => setWeather(e.target.value as Weather)} className="rounded-lg border border-line bg-card px-2 py-1">{(["clear", "overcast", "humid"] as const).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1">HUD
          <select value={hud} onChange={(e) => setHud(e.target.value as keyof typeof HUDS)} className="rounded-lg border border-line bg-card px-2 py-1">{Object.keys(HUDS).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={autoQ} onChange={(e) => setAutoQ(e.target.checked)} /> Auto quality</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> Reduced motion</label>
        <label className="flex items-center gap-1" title="Strip BallEvent.fielding so the renderer derives the play (v1–v3 events)"><input type="checkbox" data-testid="opt-legacy" checked={legacy} onChange={(e) => setLegacy(e.target.checked)} /> Legacy event</label>
        <label className="flex items-center gap-1"><input type="checkbox" data-testid="opt-hattrick" checked={hatTrick} onChange={(e) => setHatTrick(e.target.checked)} /> Hat-trick</label>
        <label className="flex items-center gap-1"><input type="checkbox" data-testid="opt-lastwicket" checked={lastWicket} onChange={(e) => setLastWicket(e.target.checked)} /> Last wicket</label>
        <label className="flex items-center gap-1" title="v5 footwork applied to the sample balls (variant of the real event)">Footwork
          <select data-testid="opt-foot" value={foot} onChange={(e) => setFoot(e.target.value as Footwork)} className="rounded-lg border border-line bg-card px-2 py-1">{(["stay", "advance", "back", "across"] as const).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="flex items-center gap-1" title="v5 running call applied to the sample balls (variant of the real event)">Run call
          <select data-testid="opt-run" value={runCall} onChange={(e) => setRunCall(e.target.value as RunCall)} className="rounded-lg border border-line bg-card px-2 py-1">{(["normal", "none", "push"] as const).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <button type="button" onClick={() => void replay(0.5)} className="rounded-lg border border-line bg-card px-3 py-1">Replay ½×</button>
        <button type="button" onClick={() => void replay(0.25)} className="rounded-lg border border-line bg-card px-3 py-1">Replay ¼×</button>
        <button type="button" onClick={() => sceneRef.current?.skip()} className="rounded-lg border border-line bg-card px-3 py-1">Skip</button>
        <span className="text-muted">{busy ? `Playing: ${last}` : last ? `Last: ${last}` : ""}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Moments</span>
        {([["prematch", "Pre-match"], ["toss", "Toss (bowl)"], ["toss-bat", "Toss (bat)"], ["walkout", "Walk-out"], ["innings", "Innings break"], ["win-bat", "Win (chase)"], ["win-bowl", "Win (defend)"], ["trophy", "Trophy"], ["bowler-pick", "Bowler pick (partial ctx)"]] as const).map(([k, l]) => (
          <button key={k} type="button" data-testid={`moment-${k}`} onClick={() => void present(k)} className="rounded-lg border border-line bg-card px-3 py-1">{l}</button>
        ))}
        <button type="button" data-testid="moment-end" onClick={() => sceneRef.current?.endPresentation()} className="rounded-lg border border-line bg-card px-3 py-1">End moment</button>
      </div>
      {v5.length > 0 && (
        <div className="space-y-2 text-sm">
          <span className="font-semibold">Engine v5 moments (real events)</span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {v5.map((s) => (
              <div key={s.key} className="rounded-xl border border-line bg-card p-2">
                <div className="font-semibold">{s.label}</div>
                <div className="truncate text-xs text-muted" title={s.event.commentary}>{s.event.label} · {s.event.commentary}</div>
                <div className="mt-1 flex gap-2">
                  <button type="button" data-testid={`v5-both-${s.key}`} onClick={() => void playV5(s.key, "both")} className="rounded-lg bg-violet/80 px-2 py-0.5 text-white">Ball + moment</button>
                  <button type="button" data-testid={`v5-ball-${s.key}`} onClick={() => void playV5(s.key, "ball")} className="rounded-lg border border-line px-2 py-0.5">Ball</button>
                  {(s.event.review || s.key === "v5-over-end") && <button type="button" data-testid={`v5-moment-${s.key}`} onClick={() => void playV5(s.key, "moment")} className="rounded-lg border border-line px-2 py-0.5">Moment</button>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {(samples ?? []).map((s) => (
          <div key={s.key} className="rounded-xl border border-line bg-card p-2 text-sm">
            <div className="font-semibold">{s.label}</div>
            <div className="truncate text-xs text-muted" title={s.event.commentary}>{s.event.label} · {s.event.commentary}</div>
            <div className="mt-1 flex gap-2">
              <button type="button" data-testid={`play-${s.key}`} onClick={() => void play(s, false)} className="rounded-lg bg-violet/80 px-2 py-0.5 text-white">AI ball</button>
              <button type="button" data-testid={`user-${s.key}`} onClick={() => void play(s, true)} className="rounded-lg border border-line px-2 py-0.5">As user</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
