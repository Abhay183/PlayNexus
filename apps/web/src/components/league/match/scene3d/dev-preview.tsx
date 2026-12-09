"use client";
/**
 * Dev-only workbench for the 3D cricket scene (/league/dev-scene): plays real engine-generated balls of
 * every kind, AI-style (standalone) or user-style (delivery → swing → resolve), with camera / quality /
 * sky pickers, slow-motion replays, skip, and live frame statistics. Not linked from the site.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_LEAGUE } from "@/league/engine";
import type { CameraChoice, CricketScene, OverlayKind, OverlayPayload, SceneQuality, SceneStats, TimeOfDay } from "./index";
import { isWebGLAvailable, loadCricketScene } from "./index";
import type { SampleBall } from "./samples";

const CAMS: CameraChoice[] = ["auto", "broadcast", "bowler", "batter", "ball", "boundary", "wicket", "celebration", "pavilion", "overview", "side", "spider"];

/** Canvas aspect presets for checking the camera framing (auto = the responsive default). */
const ASPECTS = { auto: null, "16:9": "16 / 9", "16:10": "16 / 10", "4:3": "4 / 3", "phone 390×844": "390 / 844", "phone 844×390": "844 / 390" } as const;

declare global { interface Window { __pnScene?: CricketScene; __pnSamples?: SampleBall[]; __pnOverlays?: string[] } }

export function DevScenePreview() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<CricketScene | null>(null);
  const [samples, setSamples] = useState<SampleBall[] | null>(null);
  const [quality, setQuality] = useState<SceneQuality>("high");
  const [tod, setTod] = useState<TimeOfDay>("night");
  const [cam, setCam] = useState<CameraChoice>("auto");
  const [reduced, setReduced] = useState(false);
  const [aspect, setAspect] = useState<keyof typeof ASPECTS>("auto");
  const [banner, setBanner] = useState<string | null>(null);
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string>("");

  // Real engine events (fixed seeds) – computed once, off the first paint.
  useEffect(() => {
    const id = window.setTimeout(() => {
      void import("./samples").then((m) => {
        const s = m.findSamples(100);
        window.__pnSamples = s;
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

  useEffect(() => { sceneRef.current?.setQuality(quality); }, [quality]);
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
    if (asUser) {
      const t = await sc.playDelivery(s.event.delivery);
      const input = s.event.input && "shot" in s.event.input ? s.event.input : { shot: "drive" as const, direction: "straight" as const };
      window.setTimeout(() => sc.swing(input.shot, input.direction), Math.max(0, t.arriveAt - performance.now() - 280));
      await new Promise((r) => window.setTimeout(r, Math.max(0, t.arriveAt - performance.now() + 220)));
      await sc.resolve(s.event, { next: s.next ?? undefined });
    } else {
      await sc.playEventStandalone(s.event, { next: s.next ?? undefined });
    }
    if (s.next) sc.setMatchContext(s.next);
    setBusy(false);
  }, []);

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
        <label className="flex items-center gap-1"><input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> Reduced motion</label>
        <button type="button" onClick={() => void replay(0.5)} className="rounded-lg border border-line bg-card px-3 py-1">Replay ½×</button>
        <button type="button" onClick={() => void replay(0.25)} className="rounded-lg border border-line bg-card px-3 py-1">Replay ¼×</button>
        <button type="button" onClick={() => sceneRef.current?.skip()} className="rounded-lg border border-line bg-card px-3 py-1">Skip</button>
        <button type="button" data-testid="trophy" onClick={() => { const sc = sceneRef.current; const k = samples?.[0]?.ctx.teams?.batting; if (sc && k) sc.presentTrophy({ kit: k, playerIds: samples![0].ctx.fielders.map((f) => f.id) }); }} className="rounded-lg border border-line bg-card px-3 py-1">Trophy</button>
        <button type="button" onClick={() => sceneRef.current?.endTrophy()} className="rounded-lg border border-line bg-card px-3 py-1">End trophy</button>
        <span className="text-muted">{busy ? `Playing: ${last}` : last ? `Last: ${last}` : ""}</span>
      </div>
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
