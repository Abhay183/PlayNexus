"use client";
/**
 * Match centre – shared by season / tournament matches (RemoteDriver, server-authoritative) and guest exhibitions
 * (LocalDriver). Everything is driven from `state.pending` (see LEAGUE_CONTRACT §2.1).
 *
 * Broadcast layout: the 3D stage (match-stage.tsx – three.js, lazily loaded; 2D pitch scene as the fallback) is the
 * hero with a TV score bar, event banners, NEW BATTER / PLAYER OF THE MATCH cards, replays, camera / quality /
 * audio pickers and pause. Controls are docked beside (desktop) / below (phone portrait) / over (phone landscape).
 *
 * Ball flow (batting): "Face the ball" → stage.face(delivery) runs up and bowls the ball the engine already
 * generated; it resolves on the release frame with the arrival time → the swing press is timed against it
 * (timing = press − arrival, negative = early) → the input is sent → stage.resolve(event) continues the very same
 * ball into its decided outcome → the new state is committed.
 * Bowling: plan + accuracy meter → sent → stage.play(event) shows the whole decided ball → committed.
 * AI balls (simulate): a ticker, or 3D highlights of wickets / boundaries when chosen (skippable).
 *
 * Every ball runs through one explicit delivery state machine (state/delivery-machine.ts) with a client delivery
 * id: buttons, keys (auto-repeat ignored), taps, the late-swing timer, scene promises and retries are all guarded
 * transitions, so a delivery is run up and submitted exactly once. Any input during an outcome sequence only
 * skips it (never a new ball). Replays are purely visual: they never call the driver.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Info, Keyboard, ListOrdered, MessageSquareText, PanelBottomOpen, Pause, Play, RefreshCw, Repeat2, Settings2, ShieldCheck, SkipForward, Target, Video, WifiOff, X, FastForward } from "lucide-react";
import {
  buildScorecard, FIELD_PRESETS, FIXED_DIRECTION, isSpin, LEGACY_SHOTS, TIMING_CLAMP_MS, type BallEvent, type Conditions, type DeliveryKind, type Difficulty, type Direction,
  type Delivery, type FieldPreset, type InputLine, type MatchAction, type MatchState, type Shot,
} from "@/league/engine";
import { useEffectivePreferences, usePreferences } from "@/lib/preferences-hooks";
import { MATCH_CAMERAS, preferences, type MatchCamera, type MatchQuality } from "@/lib/preferences";
import { cn } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { RunChart } from "../run-chart";
import { ScorecardView } from "../scorecard";
import { Crest, teamMark } from "../team";
import { BowlerPicker } from "./bowler-picker";
import { EventBanner, PlayerCardView, ScoreBar, SpeedGun, TimingChip, type Banner, type BannerTone, type PlayerCard } from "./broadcast-hud";
import { BatControls, BowlControls, directionOrder, lineOrder, SHOTS, type BatPhase } from "./controls";
import { BatControlsV3, BowlControlsV3, ConditionsCard, FieldPanel, fieldNow, SHOTS_V3, TimingGuide, type BowlPick } from "./controls-v3";
import { ballHeadline, cardFor, currentInnings, timingFeedback, type TimingFeedback } from "./derive";
import { DriverError, type ActResult, type MatchDriver } from "./driver";
import { debugDeliveryStart, debugLog } from "./state/debug";
import { batPhaseOf, DeliveryMachine, INITIAL_DELIVERY, TimerBag, type DeliveryState } from "./state/delivery-machine";
import { Commentary, feedOf } from "./hud";
import { MatchAudio } from "./match-audio";
import { MatchStage, type StageHandle, type StageMode } from "./match-stage";
import { inningsOf, milestonesBetween, sceneHints, type Milestone } from "./milestones";
import { InningsSummary, MatchSummary, PotmCard, ResultCard } from "./result-panel";
import { MatchHeaderBar, type HeaderInfo, type MatchStatus } from "./match-header";
import { BroadcastKeyframes, ChoiceMenu, IconButton, initialsName, KeyRow, MatchDialog } from "./match-ui";
import { kitOf, sceneContextFor, teamsFor, type CameraMode, type MatchContext, type OverlayKind, type OverlayPayload, type SceneTeams } from "./scene3d";
import { leagueSfx } from "./sfx";
import { TossCallPanel, TossResultPanel } from "./toss-panel";
import { XIPicker } from "./xi-picker";
import { useLeague } from "../league-data";
import { DIFFICULTY_LABEL } from "@/lib/league-api";

type Interlude = { kind: "break" | "super"; from: number } | null;
const CAM_LABEL: Record<MatchCamera, string> = { auto: "Director (auto)", broadcast: "Broadcast", bowler: "Bowler end", batter: "Batter close-up", ball: "Ball tracking", boundary: "Boundary", overview: "Overview (top-down)", side: "Side-on", spider: "Spider cam (aerial)" };
const REPLAY_CAMS: { id: CameraMode | "auto"; label: string }[] = [{ id: "auto", label: "Director" }, { id: "broadcast", label: "Broadcast" }, { id: "batter", label: "Batter" }, { id: "ball", label: "Ball" }, { id: "wicket", label: "Stumps" }, { id: "side", label: "Side-on" }, { id: "spider", label: "Spider cam" }, { id: "overview", label: "Overview" }];
const DISMISS: Record<string, string> = { bowled: "Bowled", caught: "Caught", lbw: "LBW", run_out: "Run out", stumped: "Stumped", hit_wicket: "Hit wicket" };
/** Landscape phones (classes written out in full so Tailwind sees them): `[@media(orientation:landscape)_and_(max-height:520px)]:` – the stage fills the screen, controls float over it. */

export interface MatchCentreProps {
  driver: MatchDriver;
  initial: MatchState | null;
  /** Needed when `initial` is null (a season match that hasn't started). `final`: a season / tournament final (trophy presentation). */
  meta: { home: string; away: string; userTeam: string; overs: number; difficulty: Difficulty; engineVersion?: number; conditions?: Conditions | null; final?: boolean };
  onStateChange?: (st: MatchState) => void;
  /** Rendered in the result card when the match is over (e.g. "Back to season"). */
  doneActions?: ReactNode;
  /** Header bar extras: back link, stage text, badge, actions. */
  headerInfo?: HeaderInfo;
}

let bannerSeq = 0;

/** Worth a replay: wickets, boundaries, the last ball of an innings / the match. */
const notable = (e: BallEvent, after: MatchState) => !!(e.wicket && !e.freeHitSaved) || e.boundary !== null || after.phase === "DONE" || (inningsOf(after, e)?.inn !== currentInnings(after));

export function MatchCentre({ driver, initial, meta, onStateChange, doneActions, headerInfo }: MatchCentreProps) {
  const L = useLeague();
  const fx = useEffectivePreferences();
  const prefs = usePreferences();
  const [st, setSt] = useState<MatchState | null>(initial);
  const truth = useRef<MatchState | null>(initial);
  const [error, setError] = useState<{ err: DriverError; retry?: () => void } | null>(null);
  const [tossAck, setTossAck] = useState(() => !!initial && (initial.phase === "PLAY" || initial.phase === "DONE"));
  const [shot, setShot] = useState<Shot>("ground");
  const [dir, setDir] = useState<Direction>("straight");
  const [deliveryPick, setDelivery] = useState<DeliveryKind | null>(null);
  const [line, setLine] = useState<InputLine>("off");
  const [bowlPick, setBowlPick] = useState<BowlPick>({ length: "good", pace: "stock", variation: "none", line: "off" });
  const [guide, setGuide] = useState<{ releaseAt: number; arriveAt: number } | null>(null);
  const [interlude, setInterlude] = useState<Interlude>(null);
  const [tab, setTab] = useState<"commentary" | "scorecard" | "chart" | "field">("commentary");
  const [confirmSim, setConfirmSim] = useState<null | "innings" | "match">(null);
  const [simming, setSimming] = useState<{ ball: number; of: number; highlight?: string } | null>(null);
  // Broadcast presentation.
  const [queue, setQueue] = useState<Banner[]>([]);
  const [card, setCard] = useState<PlayerCard | null>(null);
  const [timingChip, setTimingChip] = useState<(TimingFeedback & { id: number }) | null>(null);
  const [liveText, setLiveText] = useState("");
  const [stageMode, setStageMode] = useState<StageMode>("loading");
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [replayable, setReplayable] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(0.5);
  const [replayCam, setReplayCam] = useState<CameraMode | "auto">("auto");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Speed-gun graphic of the ball in play (shown from the release frame). */
  const [gun, setGun] = useState<(Delivery & { id: number }) | null>(null);
  const ballDel = useRef<Delivery | null>(null);
  const replayRestart = useRef<{ speed: number; cam: CameraMode | "auto" } | null>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const stage = useRef<StageHandle>(null);
  const pausedRef = useRef(false);
  const replayingRef = useRef(false);
  const skipGuard = useRef(0);
  const skipAll = useRef(false);
  const trophyShown = useRef(false);
  /** Timestamps of the delivery being faced, tagged with its delivery id (Infinity until the release frame). */
  const arrive = useRef<{ id: string; releaseAt: number; arriveAt: number } | null>(null);
  const lateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swingRef = useRef<(o?: { id?: string; late?: boolean }) => void>(() => {});
  const [audio] = useState(() => new MatchAudio());
  useEffect(() => () => audio.dispose(), [audio]);
  useEffect(() => { audio.setLevels({ crowd: prefs.matchCrowd, effects: prefs.matchEffects, commentary: prefs.matchCommentary, speech: prefs.matchSpeech }); }, [audio, prefs.matchCrowd, prefs.matchEffects, prefs.matchCommentary, prefs.matchSpeech]);

  // One explicit delivery state machine (state/delivery-machine.ts) instead of scattered busy/phase flags. The
  // machine is read synchronously by every handler; `dl` is its last rendered snapshot.
  const [machine] = useState(() => new DeliveryMachine());
  const [timers] = useState(() => new TimerBag());
  const [dl, setDl] = useState<DeliveryState>(INITIAL_DELIVERY);
  useEffect(() => {
    machine.revive();
    timers.revive();
    const off = machine.subscribe(setDl);
    return () => { off(); machine.dispose(); timers.dispose(); };
  }, [machine, timers]);
  const busy = dl.phase === "SUBMITTING";
  const batPhase: BatPhase = batPhaseOf(dl);
  const metering = dl.phase === "METER";
  const bowlSent = dl.kind === "bowl" && dl.phase !== "METER" && dl.phase !== "READY";
  const animating = dl.phase === "OUTCOME_ANIMATION" || dl.phase === "DELIVERY_COMPLETE";

  const userTeam = meta.userTeam;
  const difficulty = st?.config.difficulty ?? meta.difficulty;
  /** Engine v3+: new shots, bowling plans, field settings, conditions, captains. */
  const v3 = (st?.v ?? meta.engineVersion ?? 2) >= 3;
  const conditions = st?.config.conditions ?? meta.conditions ?? null;
  const pending = st?.pending ?? (st ? null : ({ kind: "TOSS" } as const));
  const inn = st ? currentInnings(st) : null;
  const scard = useMemo(() => (st && st.innings.length ? buildScorecard(st) : null), [st]);
  const innCard = scard && inn ? cardFor(scard, inn) : undefined;
  const feed = useMemo(() => (st ? feedOf(st.innings) : []), [st]);
  const ballOptions = pending?.kind === "BOWL" ? pending.options : null;
  const delivery: DeliveryKind | null = ballOptions ? (deliveryPick && ballOptions.includes(deliveryPick) ? deliveryPick : ballOptions[0]) : null;
  // v3 plan, kept valid for the current bowler (a spinner can't bowl a bouncer, finger spinners have no wrong'un).
  const bowlPending = st?.pending?.kind === "BOWL" ? st.pending : null;
  const plan = useMemo((): BowlPick | null => (bowlPending?.lengths ? {
    ...bowlPick,
    length: bowlPending.lengths.includes(bowlPick.length) ? bowlPick.length : "good",
    pace: bowlPending.paces?.includes(bowlPick.pace) ? bowlPick.pace : "stock",
    variation: bowlPending.variations?.includes(bowlPick.variation) ? bowlPick.variation : "none",
  } : null), [bowlPending, bowlPick]);
  const shotOk: Shot = v3 || LEGACY_SHOTS.includes(shot) ? shot : "ground";

  /* ------------------------------------------------------------ broadcast presentation */

  const banner = queue[0] ?? null;
  const pushBanner = useCallback((tone: BannerTone, title: string, detail?: string, ms = 2000, team?: string) => {
    const b: Banner = { id: ++bannerSeq, tone, title, detail, ms: fx.reducedMotion ? Math.max(ms, 1600) : ms, team };
    setQueue((q) => (q.length > 4 ? [...q.slice(0, 1), ...q.slice(-3), b] : [...q, b]));
    setLiveText(detail ? `${title}. ${detail}` : title);
  }, [fx.reducedMotion]);
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setQueue((q) => q.slice(1)), banner.ms);
    return () => window.clearTimeout(t);
  }, [banner]);
  useEffect(() => {
    if (!card) return;
    const t = window.setTimeout(() => setCard(null), card.kind === "POTM" ? 7000 : 3200);
    return () => window.clearTimeout(t);
  }, [card]);
  useEffect(() => {
    if (!timingChip) return;
    const t = window.setTimeout(() => setTimingChip(null), 2400);
    return () => window.clearTimeout(t);
  }, [timingChip]);
  useEffect(() => {
    if (!gun) return;
    const t = window.setTimeout(() => setGun(null), 3600);
    return () => window.clearTimeout(t);
  }, [gun]);
  /** Shows the speed gun for the ball now in play (3D: on the scene's release cue; 2D: on the release timer). */
  const showGun = useCallback(() => { const d = ballDel.current; if (d) setGun({ ...d, id: ++bannerSeq }); }, []);

  const playerName = useCallback((id: string) => L.player(id)?.name ?? id, [L]);

  /** Scene overlay hooks → banners / cards (3D). */
  const onOverlay = useCallback((k: OverlayKind, p: OverlayPayload) => {
    const s = truth.current;
    const cur = s ? currentInnings(s) : null;
    // Overlays that skip() jumped over: drop transient stings (the score bug already shows the runs); keep a
    // wicket very briefly so a dismissal is never silent; the NEW BATTER card is dropped.
    if (p.skipped) {
      if (k === "WICKET") pushBanner("wicket", `${DISMISS[p.dismissal ?? "bowled"] ?? "Out"}`, p.batter?.name, 900, cur?.bowlingTeam);
      else if (k === "REPLAY" && !p.on) { replayingRef.current = false; setReplaying(false); }
      return;
    }
    switch (k) {
      case "FOUR": pushBanner("four", "FOUR", undefined, 1700, cur?.battingTeam); break;
      case "SIX": pushBanner("six", "SIX", undefined, 1900, cur?.battingTeam); break;
      case "WICKET": {
        const b = p.batter?.name ?? "", bw = p.bowler?.name, f = p.fielder?.name;
        const how = p.dismissal === "caught" ? (f && f !== bw ? `c ${f} b ${bw}` : `c & b ${bw}`) : p.dismissal === "lbw" ? `lbw b ${bw}` : p.dismissal === "stumped" ? `st ${f ?? ""} b ${bw}` : p.dismissal === "run_out" ? `run out${f ? ` (${f})` : ""}` : p.dismissal === "hit_wicket" ? `hit wicket b ${bw}` : `b ${bw}`;
        pushBanner("wicket", `${DISMISS[p.dismissal ?? "bowled"] ?? "Out"}`, `${b} ${how}`, 2400, cur?.bowlingTeam);
        break;
      }
      case "WIDE": pushBanner("extra", "WIDE", p.runs && p.runs > 1 ? `${p.runs} wides` : undefined, 1500); break;
      case "NO_BALL": pushBanner("extra", "NO BALL", undefined, 1500); break;
      case "FREE_HIT": pushBanner("extra", "FREE HIT", "Next ball: the batter can only be run out", 1800); break;
      case "BYES": pushBanner("extra", `${p.runs ?? 1} BYE${(p.runs ?? 1) > 1 ? "S" : ""}`, undefined, 1500); break;
      case "LEG_BYES": pushBanner("extra", `${p.runs ?? 1} LEG BYE${(p.runs ?? 1) > 1 ? "S" : ""}`, undefined, 1500); break;
      case "NEW_BATTER": if (p.player && cur) setCard({ kind: "NEW_BATTER", playerId: p.player.id, team: cur.battingTeam, id: ++bannerSeq }); break;
      case "REPLAY": if (!p.on) { replayingRef.current = false; setReplaying(false); } break;
      default: break;
    }
  }, [pushBanner]);

  /** 2D fallback: banners from the decided event (the 2D scene has no overlay hooks). */
  const bannersFor2D = useCallback((e: BallEvent, after: MatchState) => {
    const h = ballHeadline(e);
    const bi = inningsOf(after, e)?.inn;
    if (h.tone === "wicket") pushBanner("wicket", DISMISS[e.wicket!.kind] ?? "Out", `${playerName(e.wicket!.batter)} – ${e.commentary}`, 2400, bi?.bowlingTeam);
    else if (h.tone === "six") pushBanner("six", "SIX", undefined, 1900, bi?.battingTeam);
    else if (h.tone === "four") pushBanner("four", "FOUR", undefined, 1700, bi?.battingTeam);
    else if (h.tone === "extra") pushBanner("extra", h.text.toUpperCase());
    if (e.wicket && !e.freeHitSaved) {
      const ai = currentInnings(after);
      if (ai && after.phase === "PLAY" && ai.striker && ai.striker !== e.striker && ai.striker !== e.nonStriker) setCard({ kind: "NEW_BATTER", playerId: ai.striker, team: ai.battingTeam, id: ++bannerSeq });
      else if (ai && after.phase === "PLAY" && ai.nonStriker && ai.nonStriker !== e.striker && ai.nonStriker !== e.nonStriker) setCard({ kind: "NEW_BATTER", playerId: ai.nonStriker, team: ai.battingTeam, id: ++bannerSeq });
    }
  }, [pushBanner, playerName]);

  const showMilestones = useCallback((ms: Milestone[]) => {
    for (const m of ms) {
      // PoTM: the post-match summary shows the card; the innings-break dialog shows the break (TARGET follows on resume).
      if (m.kind === "POTM" || m.kind === "INNINGS_BREAK") { audio.say(m.detail ? `${m.title}. ${m.detail}` : m.title, { interrupt: false }); continue; }
      const tone: BannerTone = m.kind === "MATCH_RESULT" ? "result" : m.kind === "TARGET" ? "info" : "milestone";
      pushBanner(tone, m.title, m.detail, m.kind === "MATCH_RESULT" ? 4200 : 2600, m.kind === "MATCH_RESULT" ? (m.team ?? truth.current?.result?.winner ?? undefined) : m.team);
      audio.say(m.detail ? `${m.title}. ${m.detail}` : m.title, { interrupt: false });
    }
  }, [audio, pushBanner]);

  /* ------------------------------------------------------------ state plumbing */

  const commit = useCallback((next: MatchState, events: BallEvent[] = []) => {
    const prev = truth.current;
    truth.current = next;
    setSt(next);
    onStateChange?.(next);
    if (prev && next.phase !== "DONE" && next.innings.length > prev.innings.length && prev.innings.length > 0) {
      const sup = next.innings[next.innings.length - 1].superOver > 0;
      setInterlude({ kind: sup ? "super" : "break", from: prev.innings.length - 1 });
    }
    if (prev) showMilestones(milestonesBetween(prev, next, { player: (id) => L.player(id)?.name ?? id, team: (id) => L.teamName(id) }, events));
    if (next.phase === "DONE" && prev?.phase !== "DONE" && next.result) {
      if (next.result.winner === userTeam) { leagueSfx.win(); audio.win(); } else leagueSfx.lose();
    }
  }, [onStateChange, userTeam, showMilestones, L, audio]);

  /** Abandons a delivery that hasn't been sent yet (tab hidden, unmount, pause): timers off, scene back to idle. */
  const cancelUnsent = useCallback(() => {
    if (!machine.send({ type: "CANCEL" })) return;
    timers.clear(lateTimer.current);
    lateTimer.current = null;
    arrive.current = null;
    setGuide(null);
    stage.current?.stop();
    debugLog("cancel unsent delivery");
  }, [machine, timers]);

  /** Scene context of a ball (3D) + the 2D camera end / colours. */
  const pushContext = useCallback((s: MatchState, ctx: MatchContext | null) => {
    const i = currentInnings(s);
    if (!i) return;
    const p = s.pending;
    const bt = L.team(i.battingTeam), bw = L.team(i.bowlingTeam);
    const strikerHand = L.player(ctx?.striker.id ?? i.striker)?.bat ?? "R";
    const view = p?.kind === "BAT" || (i.battingTeam === userTeam && p?.kind !== "BOWL") ? "bat" : "bowl";
    const scoreText = `${L.teamShort(i.battingTeam)} ${i.runs}/${i.wickets} · ${Math.floor(i.legal / 6)}.${i.legal % 6} ov`;
    stage.current?.setContext(ctx ? { ...ctx, scoreText } : null, {
      view, hand: strikerHand,
      colors: { bat: teamMark(bt), batTrim: bt?.colors.accent ?? "#22D3EE", bowl: teamMark(bw), bowlTrim: bw?.colors.accent ?? "#22D3EE", crowdA: teamMark(L.team(s.config.home)), crowdB: teamMark(L.team(s.config.away)) },
    });
  }, [L, userTeam]);

  /** Context for the next ball after `e` (new batter walking in), when the same innings continues. */
  const nextCtx = useCallback((after: MatchState, e: BallEvent): MatchContext | undefined => {
    const f = inningsOf(after, e);
    const cur = currentInnings(after);
    if (!f || !cur || after.phase !== "PLAY" || f.inn !== cur) return undefined;
    return sceneContextFor(after, cur) ?? undefined;
  }, []);

  /** AI balls after a decision (simulate): a ticker, or skippable 3D highlights. */
  const fastForward = useCallback(async (events: BallEvent[], after: MatchState, id: string): Promise<boolean> => {
    if (events.length < 1) return machine.isActive(id);
    const total = events.length;
    const st3 = stage.current?.mode() === "3d";
    skipAll.current = false;
    if (st3 && prefs.matchSimHighlights && !fx.reducedMotion) {
      const picks = events.map((e, i) => ({ e, i })).filter(({ e, i }) => (e.wicket && !e.freeHitSaved) || e.boundary === 6 || i === total - 1).slice(-8);
      for (const { e, i } of picks) {
        if (!machine.isActive(id) || skipAll.current) break;
        const f = inningsOf(after, e);
        const ctx = f ? sceneContextFor(after, f.inn, e) : null;
        if (!ctx) continue;
        setSimming({ ball: i + 1, of: total, highlight: `${e.label} · ${ballHeadline(e).text}` });
        ballDel.current = e.delivery;
        pushContext(after, ctx);
        await stage.current?.play(e, { ai: true });
      }
      setSimming(null);
      return machine.isActive(id);
    }
    const stride = Math.max(1, Math.ceil(total / 60));
    const step = fx.reducedMotion ? 0 : Math.max(8, Math.min(45, 1600 / total));
    for (let i = 0; i < total; i += stride) {
      if (!machine.isActive(id) || skipAll.current) break;
      setSimming({ ball: i + 1, of: total });
      if (step) await timers.wait(step * stride);
    }
    setSimming(null);
    return machine.isActive(id);
  }, [fx.reducedMotion, machine, timers, prefs.matchSimHighlights, pushContext]);

  const retryRef = useRef<(a: MatchAction) => void>(() => {});
  /** Sends one action for delivery `id` (which must be SUBMITTING). Null on failure – the machine is back to READY. */
  const run = useCallback(async (action: MatchAction, id: string): Promise<ActResult | null> => {
    setError(null);
    try {
      const r = await driver.act(action);
      return machine.isActive(id) ? r : null;
    } catch (e) {
      const err = e instanceof DriverError ? e : new DriverError("Something went wrong – try again.", "server");
      if (!machine.isActive(id)) return null;
      if (err.kind === "conflict" && err.state) {
        // The server had already moved on (e.g. this ball was applied from another tab): adopt its state.
        machine.send({ type: "RESYNC" });
        arrive.current = null;
        setGuide(null);
        stage.current?.stop();
        commit(err.state);
        setError({ err });
        return null;
      }
      machine.send({ type: "SUBMIT_FAIL", id });
      setError({ err, retry: err.kind === "rejected" || err.kind === "conflict" ? undefined : () => retryRef.current(action) });
      leagueSfx.error();
      return null;
    }
  }, [driver, machine, commit]);

  /** Any non-interactive action (toss, XI, bowler, field, simulate, retry of a failed ball): one request, then commit. */
  const simple = useCallback(async (action: MatchAction) => {
    const id = machine.newId("a");
    if (!machine.send({ type: "BEGIN", id })) return;
    debugDeliveryStart(id, action.type);
    const r = await run(action, id);
    if (!r || !machine.send({ type: "SUBMIT_OK", id })) return;
    if (r.events.length > 1 && !(await fastForward(r.events, r.state, id))) return;
    if (!machine.send({ type: "ANIM_DONE", id })) return;
    commit(r.state, r.events);
    machine.send({ type: "COMMITTED", id });
  }, [machine, run, commit, fastForward]);
  useEffect(() => { retryRef.current = (a) => { void simple(a); }; }, [simple]);

  /* ------------------------------------------------------------ scene context per ball */

  useEffect(() => {
    if (!st || !inn || st.phase !== "PLAY") return;
    pushContext(st, sceneContextFor(st, inn));
  }, [st, inn, pushContext, stageMode]);

  /** After the server answered: play the user's ball through to its decided outcome, AI balls, commit, READY. */
  const finishDelivery = useCallback(async (r: ActResult, id: string, how: "resolve" | "play", timing: (e: BallEvent) => TimingFeedback | undefined) => {
    if (!machine.send({ type: "SUBMIT_OK", id })) return;
    const ball = r.events[0];
    if (ball) {
      const tf = timing(ball);
      if (tf) setTimingChip({ ...tf, id: ++bannerSeq });
      const hints = sceneHints(r.state, ball);
      const opts = { next: nextCtx(r.state, ball), ...hints };
      const two = stage.current?.mode() !== "3d";
      ballDel.current = ball.delivery;
      if (two) timers.set(() => audio.ball(ball), how === "play" ? 900 : 250);
      if (two && how === "play") timers.set(showGun, 700);
      await (how === "resolve" ? stage.current?.resolve(ball, opts) : stage.current?.play(ball, opts));
      if (!machine.isActive(id)) return;
      if (two) bannersFor2D(ball, r.state);
      audio.say(ball.commentary);
    }
    if (r.events.length > 1 && !(await fastForward(r.events.slice(1), r.state, id))) return;
    if (!machine.send({ type: "ANIM_DONE", id })) return;
    commit(r.state, r.events);
    if (ball) setReplayable(stage.current?.mode() === "3d" && !!stage.current?.canReplay() && notable(ball, r.state));
    machine.send({ type: "COMMITTED", id });
  }, [machine, timers, audio, nextCtx, bannersFor2D, fastForward, commit, showGun]);

  /* ------------------------------------------------------------ batting */

  const face = useCallback(() => {
    const s = truth.current;
    if (!s || s.pending?.kind !== "BAT" || pausedRef.current || replayingRef.current) return;
    const sg = stage.current;
    if (!sg || sg.mode() === "loading") return;
    const id = machine.newId("bat");
    if (!machine.send({ type: "FACE", id })) return; // a delivery is already active: ignore
    debugDeliveryStart(id, "bat");
    setError(null);
    setReplayable(false);
    setCard(null);
    setQueue([]);
    audio.wake();
    const d = s.pending.delivery;
    ballDel.current = d;
    setGun(null);
    arrive.current = { id, releaseAt: Number.POSITIVE_INFINITY, arriveAt: Number.POSITIVE_INFINITY };
    sg.face(d).then((t) => {
      if (!machine.isActive(id) || arrive.current?.id !== id) return;
      arrive.current = { id, ...t };
      const now = performance.now();
      if (s.config.difficulty === "BEGINNER" && d.extra !== "wd" && batPhaseOf(machine.state) === "incoming") setGuide(t);
      timers.set(() => { if (machine.send({ type: "RELEASED", id }) && sg.mode() === "2d") { leagueSfx.release(); showGun(); } }, t.releaseAt - now);
      timers.clear(lateTimer.current);
      // Never pressed: swing automatically at the latest allowed moment (same path as a manual swing; first one wins).
      lateTimer.current = timers.set(() => swingRef.current({ id, late: true }), t.arriveAt - now + TIMING_CLAMP_MS);
    }, () => cancelUnsent());
  }, [machine, timers, audio, cancelUnsent, showGun]);

  const swing = useCallback(async (o: { id?: string; late?: boolean } = {}) => {
    const s = truth.current;
    const a = arrive.current;
    const cur = machine.state;
    const id = cur.id;
    if (!s || s.pending?.kind !== "BAT" || !id || cur.kind !== "bat" || !a || a.id !== id) return;
    if (o.id !== undefined && o.id !== id) return; // a timer of an earlier delivery
    if (pausedRef.current && !o.late) return;
    const now = performance.now();
    const raw = now < a.releaseAt ? -TIMING_CLAMP_MS : now - a.arriveAt;
    const timing = Math.max(-TIMING_CLAMP_MS, Math.min(TIMING_CLAMP_MS, Math.round(raw)));
    if (!machine.send({ type: "SWING", id, timing, late: !!o.late })) return; // already swung
    timers.clear(lateTimer.current);
    lateTimer.current = null;
    const direction = FIXED_DIRECTION[shotOk] ?? dir;
    setGuide(null);
    stage.current?.swing(shotOk, direction);
    if (!machine.send({ type: "SUBMIT", id })) return;
    const r = await run({ type: "BAT", input: { shot: shotOk, direction, timing } }, id);
    if (!r) { if (machine.state.phase === "READY") stage.current?.stop(); return; }
    const v = truth.current?.v ?? 2;
    await finishDelivery(r, id, "resolve", (e) => (e.delivery.extra === "wd" ? undefined : timingFeedback(timing, difficulty, v)));
  }, [machine, timers, shotOk, dir, run, finishDelivery, difficulty]);
  useEffect(() => { swingRef.current = (o) => { void swing(o); }; }, [swing]);

  /* ------------------------------------------------------------ bowling */

  const startBowl = useCallback(() => {
    if (truth.current?.pending?.kind !== "BOWL" || pausedRef.current || replayingRef.current || stage.current?.mode() === "loading") return;
    const id = machine.newId("bowl");
    if (!machine.send({ type: "START_BOWL", id })) return;
    debugDeliveryStart(id, "bowl");
    setError(null);
    setReplayable(false);
    setCard(null);
    setQueue([]);
    audio.wake();
  }, [machine, audio]);

  const lockBowl = useCallback(async (accuracy: number) => {
    const s = truth.current;
    const cur = machine.state;
    const id = cur.id;
    if (!s || s.pending?.kind !== "BOWL" || !delivery || !id || cur.kind !== "bowl") return;
    if (!machine.send({ type: "LOCK", id, accuracy })) return; // the meter was already locked
    const aim: InputLine = delivery === "wide_yorker" ? "wide-off" : line;
    const r = await run(plan
      ? { type: "BOWL", input: { length: plan.length, line: plan.line, pace: plan.pace, variation: plan.variation, accuracy } }
      : { type: "BOWL", input: { delivery, line: aim, accuracy } }, id);
    if (!r) return;
    await finishDelivery(r, id, "play", () => undefined);
  }, [machine, delivery, line, plan, run, finishDelivery]);

  /* ------------------------------------------------------------ field (v3) */

  const setField = useCallback((preset: FieldPreset) => {
    const s = truth.current;
    const p = s?.pending;
    if (!s || !p || (p.kind !== "BOWLER" && p.kind !== "BOWL") || machine.state.phase !== "READY") return;
    if ((currentInnings(s)?.field ?? "balanced") === preset) return;
    leagueSfx.select();
    void simple({ type: "FIELD", preset });
  }, [machine, simple]);

  /* ------------------------------------------------------------ skip / replay / pause / camera */

  /** Skips the running outcome sequence, replay or highlights. Never starts a ball. */
  const skip = useCallback(() => {
    skipGuard.current = performance.now() + 650;
    if (simming) skipAll.current = true;
    stage.current?.skip();
  }, [simming]);

  const startReplay = useCallback(async (speed = replaySpeed, cam = replayCam) => {
    const sg = stage.current;
    if (!sg || !replayable || machine.state.phase !== "READY" || replayingRef.current || pausedRef.current) return;
    replayingRef.current = true;
    setReplaying(true);
    setLiveText(`Replay, ${speed === 1 ? "full" : speed === 0.5 ? "half" : "quarter"} speed`);
    let s0 = speed, c0 = cam;
    // Changing the speed / camera during a replay restarts it with the new choice (purely visual, never scores).
    for (let i = 0; i < 6; i++) {
      replayRestart.current = null;
      await sg.replay(s0, c0 === "auto" ? undefined : c0);
      const r = replayRestart.current as { speed: number; cam: CameraMode | "auto" } | null;
      if (!r || pausedRef.current) break;
      s0 = r.speed; c0 = r.cam;
    }
    replayRestart.current = null;
    replayingRef.current = false;
    setReplaying(false);
  }, [replayable, replaySpeed, replayCam, machine]);
  const changeReplay = useCallback((speed: number, cam: CameraMode | "auto") => {
    setReplaySpeed(speed);
    setReplayCam(cam);
    if (replayingRef.current) { replayRestart.current = { speed, cam }; stage.current?.skip(); }
  }, []);
  /** Ends a replay (no restart). */
  const backToLive = useCallback(() => { replayRestart.current = null; stage.current?.skip(); }, []);

  const togglePause = useCallback(() => {
    const next = !pausedRef.current;
    if (next) {
      // An unsent delivery (run-up / ball in flight / meter) is abandoned so a pause can never help the timing.
      const ph = machine.state.phase;
      if (ph === "BOWLER_RUNUP" || ph === "BALL_IN_FLIGHT" || ph === "METER") cancelUnsent();
      stage.current?.pause();
      audio.setPaused(true);
    } else {
      stage.current?.resume();
      audio.setPaused(false);
    }
    pausedRef.current = next;
    setPaused(next);
  }, [machine, cancelUnsent, audio]);

  const setCamera = useCallback((c: MatchCamera) => { preferences.set({ matchCamera: c }); }, []);
  const setQuality = useCallback((q: MatchQuality) => { preferences.set({ matchQuality: q }); }, []);

  /* ------------------------------------------------------------ lifecycle guards */

  // Tab hidden / app backgrounded mid run-up or meter: the ball hasn't been sent, so abandon it cleanly (timers
  // would otherwise fire late and auto-swing). Already-sent deliveries finish normally.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "hidden") cancelUnsent(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", cancelUnsent);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pagehide", cancelUnsent); };
  }, [cancelUnsent]);

  /* ------------------------------------------------------------ keyboard */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || interlude || confirmSim || keysOpen || sheetOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = truth.current;
      const p = s?.pending;
      const action = e.code === "Space" || e.key === "Enter";
      const k = e.key.toLowerCase();
      // Held keys auto-repeat: only a fresh press may face / swing / bowl.
      if (e.repeat) { if (action) e.preventDefault(); return; }
      if (k === "p" && s && s.phase === "PLAY") { e.preventDefault(); togglePause(); return; }
      if (pausedRef.current) { if (action) e.preventDefault(); return; }
      if (k === "c") { const i = MATCH_CAMERAS.indexOf(prefs.matchCamera); setCamera(MATCH_CAMERAS[(i + 1) % MATCH_CAMERAS.length]); return; }
      const phase = machine.state.phase;
      // Any input during an outcome sequence / replay / highlights only skips it – never a new ball.
      if (replayingRef.current || simming || phase === "OUTCOME_ANIMATION" || phase === "DELIVERY_COMPLETE") {
        if (action || k === "s" || e.key === "Escape") { e.preventDefault(); if (replayingRef.current) backToLive(); else skip(); }
        return;
      }
      if (k === "s" && stage.current?.busy()) { skip(); return; }
      if (k === "r" && phase === "READY") { void startReplay(); return; }
      if (!s || !p) return;
      if (action && performance.now() < skipGuard.current) { e.preventDefault(); return; }
      const hand = L.player(currentInnings(s)?.striker ?? "")?.bat ?? "R";
      if (p.kind === "BAT") {
        if (action) {
          e.preventDefault();
          if (phase === "READY") face();
          else if (batPhaseOf(machine.state) === "incoming") void swing();
          return;
        }
        const shots = s.v >= 3 ? SHOTS_V3 : SHOTS;
        const si = shots.findIndex((x) => x.key === e.key);
        if (si >= 0) { setShot(shots[si].id); return; }
        const order = directionOrder(hand);
        if (e.key === "ArrowLeft") { e.preventDefault(); setDir(order[0]); }
        if (e.key === "ArrowUp") { e.preventDefault(); setDir("straight"); }
        if (e.key === "ArrowRight") { e.preventDefault(); setDir(order[2]); }
      } else if (p.kind === "BOWL" && phase === "READY") {
        if (action) { e.preventDefault(); startBowl(); return; }
        const n = Number(e.key);
        const order = lineOrder(hand);
        if (p.lengths) {
          if (n >= 1 && n <= p.lengths.length) setBowlPick((b) => ({ ...b, length: p.lengths![n - 1] }));
          const pi = ["q", "w", "e"].indexOf(k);
          if (pi >= 0 && p.paces?.[pi]) setBowlPick((b) => ({ ...b, pace: p.paces![pi] }));
          if (k === "v" && p.variations && p.variations.length > 1) setBowlPick((b) => ({ ...b, variation: p.variations![(p.variations!.indexOf(b.variation) + 1) % p.variations!.length] }));
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            setBowlPick((b) => { const i = order.indexOf(b.line); return { ...b, line: order[e.key === "ArrowLeft" ? Math.max(0, i - 1) : Math.min(order.length - 1, i + 1)] }; });
          }
        } else {
          if (n >= 1 && n <= p.options.length) setDelivery(p.options[n - 1]);
          const idx = order.indexOf(line);
          if (e.key === "ArrowLeft") { e.preventDefault(); setLine(order[Math.max(0, idx - 1)]); }
          if (e.key === "ArrowRight") { e.preventDefault(); setLine(order[Math.min(order.length - 1, idx + 1)]); }
        }
      } else if (action && p.kind === "BOWL") {
        e.preventDefault(); // meter running (it has its own Space handler) or ball in progress
      }
      if (s.v >= 3 && (p.kind === "BOWL" || p.kind === "BOWLER") && phase === "READY" && k === "f") {
        const cur = currentInnings(s);
        if (cur && cur.bowlingTeam === userTeam) setField(FIELD_PRESETS[(FIELD_PRESETS.indexOf(cur.field ?? "balanced") + 1) % FIELD_PRESETS.length]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [machine, face, swing, startBowl, line, interlude, confirmSim, keysOpen, sheetOpen, L, setField, userTeam, togglePause, skip, backToLive, startReplay, simming, prefs.matchCamera, setCamera]);

  const onStageTap = () => {
    if (pausedRef.current) return;
    const ph = machine.state.phase;
    if (replayingRef.current) { skipGuard.current = performance.now() + 650; backToLive(); return; }
    if (simming || ph === "OUTCOME_ANIMATION" || ph === "DELIVERY_COMPLETE") { skip(); return; }
    if (performance.now() < skipGuard.current) return;
    const p = truth.current?.pending;
    if (p?.kind !== "BAT") return;
    if (ph === "READY") face();
    else if (batPhaseOf(machine.state) === "incoming") void swing();
  };

  /* ------------------------------------------------------------ match end: result, PoTM, trophy (final) */

  const done = st?.phase === "DONE";
  useEffect(() => {
    if (!done || !st?.result || trophyShown.current || stageMode !== "3d") return;
    if (!meta.final || !st.result.winner) return;
    trophyShown.current = true;
    const winner = st.result.winner;
    const t = window.setTimeout(() => {
      const ok = stage.current?.presentTrophy(kitOf(L.team(winner)), st.xi[winner]?.players ?? []);
      if (ok) pushBanner("result", L.teamName(winner), `${L.league.name} champions`, 5000, winner);
    }, 4500);
    return () => window.clearTimeout(t);
  }, [done, st, stageMode, meta.final, L, pushBanner]);
  // A finished match loaded as such (resume / view result): show the result + PoTM once on the stage.
  const shownDone = useRef(false);
  useEffect(() => {
    if (!done || shownDone.current || !scard?.result || initial?.phase !== "DONE") return; // just finished: commit() showed them
    const r = scard.result;
    const t = window.setTimeout(() => {
      shownDone.current = true;
      pushBanner("result", r.type === "tie" ? "Match tied" : `${L.teamName(r.winner)} win`, r.text, 4200, r.type === "tie" ? undefined : r.winner);
    }, 400);
    return () => window.clearTimeout(t);
  }, [done, scard, initial, L, pushBanner]);

  /* ------------------------------------------------------------ render */

  const LS = "[@media(orientation:landscape)_and_(max-height:520px)]"; // documentation only – classes below are written out in full
  void LS;
  const errorBar = error && (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
      {error.err.kind === "offline" ? <WifiOff className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
      <span className="min-w-0 flex-1">{error.err.message}</span>
      {error.retry && <Button size="sm" variant="danger" onClick={() => error.retry?.()} loading={busy}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button>}
      {error.err.kind === "conflict" && !error.err.state && <Button size="sm" variant="danger" onClick={() => window.location.reload()}>Reload</Button>}
      {(error.err.kind === "rejected" || (error.err.kind === "conflict" && error.err.state)) && <Button size="sm" variant="ghost" onClick={() => setError(null)}>Dismiss</Button>}
    </div>
  );

  const status: MatchStatus = !st || st.phase === "TOSS" || st.phase === "DECIDE" || st.phase === "XI" ? "pre" : st.phase === "DONE" ? "result" : interlude ? "break" : "live";
  const headerBar = (
    <MatchHeaderBar
      st={st} home={st?.config.home ?? meta.home} away={st?.config.away ?? meta.away} status={status}
      overs={st?.config.overs ?? meta.overs} difficulty={DIFFICULTY_LABEL[difficulty]} conditions={conditions} info={headerInfo}
    />
  );

  // Pre-match: toss / decide / XI
  if (!st || st.phase === "TOSS" || st.phase === "DECIDE" || (st.phase === "XI" && !tossAck)) {
    return (
      <div className="space-y-4">
        <BroadcastKeyframes />
        {headerBar}
        {errorBar}
        <section className="relative overflow-hidden rounded-2xl border border-line bg-card/50 px-4 py-8 sm:px-8 sm:py-10" aria-label="Toss">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_70%_at_50%_0%,rgb(128_92_255/0.16),transparent_70%)]" aria-hidden />
          <div className="relative">
            {!st || st.phase === "TOSS" ? (
              <TossCallPanel home={st?.config.home ?? meta.home} away={st?.config.away ?? meta.away} busy={busy} onCall={(c) => { leagueSfx.coin(); void simple({ type: "TOSS", call: c }); }} />
            ) : st.toss ? (
              <TossResultPanel toss={st.toss} userTeam={userTeam} mustDecide={st.phase === "DECIDE"} busy={busy} onDecide={(c) => { setTossAck(true); void simple({ type: "DECIDE", choice: c }); }} onContinue={() => setTossAck(true)} />
            ) : null}
            {conditions && <div className="mt-8"><ConditionsCard c={conditions} /></div>}
          </div>
        </section>
      </div>
    );
  }

  if (st.phase === "XI" && pending?.kind === "XI") {
    return (
      <div className="space-y-4">
        <BroadcastKeyframes />
        {headerBar}
        {errorBar}
        <section className="rounded-2xl border border-line bg-card/50 p-3 sm:p-5" aria-label="Playing XI">
          {st.toss && <p className="mb-4 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 py-1.5 text-sm text-muted"><Info className="h-4 w-4 text-cyan" aria-hidden />{st.toss.winner === userTeam ? "You" : L.teamName(st.toss.winner)} won the toss and chose to <b className="text-fg">{st.toss.decision}</b> first.</p>}
          <XIPicker teamId={userTeam} busy={busy} leaders={v3} onSubmit={(players, keeper, captain, viceCaptain) => void simple(v3 && captain && viceCaptain ? { type: "XI", players, keeper, captain, viceCaptain } : { type: "XI", players, keeper })} />
        </section>
      </div>
    );
  }

  const userBatting = inn?.battingTeam === userTeam;
  const striker = inn ? L.player(inn.striker) : undefined;
  const firstInn = st.innings[0] ?? null;
  const initialTeams: SceneTeams = firstInn ? teamsFor(st, inn ?? firstInn) : { batting: kitOf(L.team(meta.home)), bowling: kitOf(L.team(meta.away)) };
  const inputsLocked = paused || replaying || stageMode === "loading";
  const canSim = !done && !!pending && ["BOWLER", "BAT", "BOWL"].includes(pending.kind);
  const simDisabled = busy || batPhase !== "ready" || metering || bowlSent || inputsLocked;

  const TABS = { commentary: { label: "Commentary", Icon: MessageSquareText }, scorecard: { label: "Scorecard", Icon: ListOrdered }, chart: { label: "Worm & Manhattan", Icon: BarChart3 }, field: { label: "Field", Icon: Target } } as const;
  const tabIds = ["commentary", "scorecard", "chart", ...(v3 && inn && !done ? ["field" as const] : [])] as const;
  const tabsBody = (sfx: string) => (
    <>
      <div role="tablist" aria-label="Match details" className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-bg/60 p-1 scrollbar-thin">
        {tabIds.map((t) => {
          const { label, Icon } = TABS[t];
          return (
            <button key={t} id={`tab-${t}${sfx}`} role="tab" aria-selected={tab === t} aria-controls={`match-tabpanel${sfx}`} onClick={() => setTab(t)}
              className={cn("flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors", tab === t ? "bg-violet text-white shadow-[0_4px_14px_-4px_rgb(128_92_255/0.8)]" : "text-muted hover:bg-white/5 hover:text-fg")}>
              <Icon className="h-4 w-4" aria-hidden />{label}
            </button>
          );
        })}
      </div>
      <div id={`match-tabpanel${sfx}`} role="tabpanel" aria-labelledby={`tab-${tab}${sfx}`} className={cn("mt-3", tab === "commentary" && "max-h-[440px] overflow-y-auto pr-1 scrollbar-thin")}>
        {tab === "commentary" && <Commentary items={feed} />}
        {tab === "scorecard" && scard && <ScorecardView key={scard.innings.length + scard.superOvers.length} card={scard} highlightTeam={userTeam} />}
        {tab === "chart" && scard && <RunChart innings={scard.innings} maxOvers={st.config.overs} />}
        {tab === "field" && v3 && inn && !done && (
          <FieldPanel
            key={`${inn.index}-${inn.bowlingTeam === userTeam}`}
            inn={inn} overs={st.config.overs} editable={inn.bowlingTeam === userTeam && pending?.kind !== "BAT"} busy={busy || metering || bowlSent || inputsLocked}
            leftHanded={striker?.bat === "L"} onSet={setField}
          />
        )}
      </div>
    </>
  );
  const tabs = (
    <section ref={tabsRef} className="scroll-mt-20 rounded-2xl border border-line bg-card/60 p-2.5 sm:p-4 [@media(orientation:landscape)_and_(max-height:520px)]:hidden" aria-label="Match details">
      {tabsBody("")}
    </section>
  );
  const openScorecard = () => {
    setTab("scorecard");
    if (window.matchMedia("(orientation: landscape) and (max-height: 520px)").matches) { setSheetOpen(true); return; }
    tabsRef.current?.scrollIntoView({ behavior: fx.reducedMotion ? "auto" : "smooth", block: "start" });
  };

  const toolbar = (
    <div className="absolute right-2 top-2 z-30 flex items-start gap-1.5 sm:right-3 sm:top-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)]" data-testid="stage-toolbar">
      {stageMode === "3d" && (
        <ChoiceMenu label="Camera" tip="Camera (C)" icon={<Video className="h-4 w-4" aria-hidden />} value={prefs.matchCamera} onChange={setCamera}
          items={MATCH_CAMERAS.map((c) => ({ id: c, label: CAM_LABEL[c] }))} />
      )}
      {!done && (
        <IconButton label={paused ? "Resume (P)" : "Pause (P)"} aria-pressed={paused} onClick={togglePause} active={paused}>
          {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
        </IconButton>
      )}
      <IconButton label="Graphics and audio" tip="Graphics & audio" align="end" aria-expanded={settingsOpen} active={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
        <Settings2 className="h-4 w-4" aria-hidden />
      </IconButton>
      <div className="hidden [@media(orientation:landscape)_and_(max-height:520px)]:block">
        <IconButton label="Match details" align="end" onClick={() => setSheetOpen(true)}><PanelBottomOpen className="h-4 w-4" aria-hidden /></IconButton>
      </div>
      {settingsOpen && (
        <div className="pn-rise absolute right-0 top-12 w-[min(19rem,84vw)] space-y-3 rounded-2xl border border-line bg-bg-2/95 p-3.5 text-sm shadow-2xl backdrop-blur-md max-sm:top-14" role="dialog" aria-label="Graphics and audio">
          <div className="flex items-center justify-between"><b className="font-display">Graphics &amp; audio</b><button type="button" onClick={() => setSettingsOpen(false)} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg" aria-label="Close"><X className="h-4 w-4" /></button></div>
          {stageMode === "3d" && (
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Graphics quality</div>
              <div role="radiogroup" aria-label="Graphics quality" className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-bg/60 p-1">
                {(["auto", "high", "medium", "low"] as const).map((q) => (
                  <button key={q} type="button" role="radio" aria-checked={prefs.matchQuality === q} onClick={() => setQuality(q)} title={q === "auto" ? "Adapts to this device" : undefined}
                    className={cn("h-9 rounded-lg text-xs font-semibold capitalize", prefs.matchQuality === q ? "bg-violet text-white" : "text-muted hover:bg-white/5 hover:text-fg")}>{q}</button>
                ))}
              </div>
            </div>
          )}
          {([["matchCrowd", "Crowd"], ["matchEffects", "Effects"], ["matchCommentary", "Commentary voice"]] as const).map(([key, label]) => (
            <label key={key} className="block">
              <span className="mb-1 flex justify-between text-xs text-muted"><span>{label}</span><span className="tabular-nums">{Math.round(prefs[key] * 100)}%</span></span>
              <input type="range" min={0} max={100} step={5} value={Math.round(prefs[key] * 100)} aria-label={`${label} volume`} disabled={key === "matchCommentary" && !prefs.matchSpeech}
                onChange={(e) => preferences.set({ [key]: Number(e.target.value) / 100 })} className="w-full accent-[#805CFF] disabled:opacity-40" />
            </label>
          ))}
          <label className="flex min-h-9 items-center justify-between gap-2 text-xs"><span>Read commentary aloud <span className="text-muted">(browser voice)</span></span>
            <input type="checkbox" checked={prefs.matchSpeech} onChange={(e) => preferences.set({ matchSpeech: e.target.checked })} className="h-5 w-5 accent-[#805CFF]" />
          </label>
          <label className="flex min-h-9 items-center justify-between gap-2 text-xs"><span>3D highlights when simulating</span>
            <input type="checkbox" checked={prefs.matchSimHighlights} onChange={(e) => preferences.set({ matchSimHighlights: e.target.checked })} className="h-5 w-5 accent-[#805CFF]" />
          </label>
          <p className="text-[11px] text-muted">Site-wide mute and master volume still apply. Saved on this device.</p>
        </div>
      )}
    </div>
  );

  const speedText = (x: number) => (x === 1 ? "1×" : x === 0.5 ? "½×" : "¼×");
  const replaySting = stageMode === "3d" && replaying && (
    <div className="pn-wipe pointer-events-none absolute left-2 top-2 z-30 flex items-stretch overflow-hidden rounded-md shadow-lg sm:left-3 sm:top-3" data-testid="replay-sting">
      <span className="flex items-center gap-1.5 bg-danger px-2.5 font-gaming text-sm font-bold italic tracking-[0.22em] text-white"><span className="pn-live h-1.5 w-1.5 rounded-full bg-white" aria-hidden />REPLAY</span>
      <span className="bg-[#070a14]/90 px-2.5 py-1 text-[11px] font-semibold text-white/85 backdrop-blur-md">{speedText(replaySpeed)} · {REPLAY_CAMS.find((c) => c.id === replayCam)?.label ?? "Director"}</span>
    </div>
  );
  const replayBar = stageMode === "3d" && !paused && (replaying || (replayable && dl.phase === "READY" && !simming)) && (
    <div className="pn-rise pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#070a14]/85 p-1 text-white shadow-lg backdrop-blur-md" data-testid={replaying ? "replay-controls" : "replay-bar"}>
      {replaying ? (
        <button type="button" onClick={backToLive} className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-danger px-3 text-xs font-bold hover:brightness-110 max-sm:h-11" data-testid="back-to-live">
          <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />Back to live
        </button>
      ) : (
        <button type="button" onClick={() => void startReplay()} className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white/10 px-3 text-xs font-bold hover:bg-white/15 max-sm:h-11" aria-label="Replay the last ball (R)">
          <Repeat2 className="h-4 w-4" aria-hidden />Replay
        </button>
      )}
      <div role="radiogroup" aria-label="Replay speed" className="flex">
        {[0.25, 0.5, 1].map((x) => (
          <button key={x} type="button" role="radio" aria-checked={replaySpeed === x} onClick={() => changeReplay(x, replayCam)}
            className={cn("h-9 min-w-9 rounded-lg px-2 text-xs font-bold tabular-nums max-sm:h-11 max-sm:min-w-10", replaySpeed === x ? "bg-violet text-white" : "text-white/70 hover:bg-white/10")}>{speedText(x)}</button>
        ))}
      </div>
      <ChoiceMenu label="Replay camera" icon={<Video className="h-4 w-4" aria-hidden />} variant="bar" up value={replayCam} onChange={(c) => changeReplay(replaySpeed, c)}
        items={REPLAY_CAMS.map((c) => ({ id: c.id, label: c.label }))} />
    </div>
  );
  const skipBtn = animating && !replaying && stageMode === "3d" && !simming && (
    <button type="button" onClick={skip} className="pn-rise pointer-events-auto flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-[#070a14]/80 px-3 text-xs font-bold text-white backdrop-blur-md hover:bg-[#070a14] max-sm:h-11" aria-label="Skip (S)" data-testid="skip-sequence">
      <SkipForward className="h-4 w-4" aria-hidden />Skip
    </button>
  );

  // Lower row (card · timing · speed gun / skip / replay) stacked on the score bug: overlays never overlap.
  const lower = (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-col gap-2 sm:inset-x-3 sm:bottom-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)]">
      <div className="flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-end"><PlayerCardView c={card} /></div>
        <div className="flex shrink-0 justify-center"><TimingChip t={timingChip} /></div>
        <div className="flex min-w-0 flex-1 flex-col items-end gap-2">
          <SpeedGun d={gun} />
          {skipBtn}
          {replayBar}
        </div>
      </div>
      {inn && (
        <>
          <div className="hidden [@media(min-width:640px)_and_(min-height:521px)]:block [@media(min-width:640px)_and_(orientation:portrait)]:block"><ScoreBar inn={inn} card={innCard} userTeam={userTeam} result={done ? scard?.result?.text : null} /></div>
          {/* Compact bug on phones, including phone landscape where the stage is only ~500px wide. */}
          <div className="[@media(min-width:640px)_and_(min-height:521px)]:hidden [@media(min-width:640px)_and_(orientation:portrait)]:hidden"><ScoreBar inn={inn} card={innCard} userTeam={userTeam} compact result={done ? scard?.result?.text : null} /></div>
        </>
      )}
    </div>
  );

  const stageEl = (
    <MatchStage
      ref={stage}
      quality={prefs.matchQuality}
      reducedMotion={fx.reducedMotion}
      reducedEffects={fx.reducedEffects}
      teams={initialTeams}
      conditions={{ pitch: conditions?.pitch ?? "flat", weather: conditions?.weather ?? "clear", night: conditions?.night ?? false }}
      leagueName={L.league.name}
      leagueShort={L.league.shortName}
      camera={prefs.matchCamera}
      onCue={(c, v) => { if (replayingRef.current) return; audio.cue(c, v); if (c === "release") showGun(); }}
      onOverlay={onOverlay}
      onMode={(m, reason) => { setStageMode(m); if (m === "2d") setFallbackReason(reason ?? null); }}
      onTap={onStageTap}
      label={pending?.kind === "BAT" ? "Match view – tap to face the ball, tap again to swing, tap during a replay or outcome to skip" : "Match view – tap to skip an outcome or replay"}
      className={cn(
        "h-[54svh] min-h-[300px] rounded-2xl border border-line shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9)] sm:aspect-video sm:h-auto sm:min-h-0 lg:max-h-[74vh]",
        "[@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[61] [@media(orientation:landscape)_and_(max-height:520px)]:aspect-auto [@media(orientation:landscape)_and_(max-height:520px)]:h-[100dvh] [@media(orientation:landscape)_and_(max-height:520px)]:max-h-none [@media(orientation:landscape)_and_(max-height:520px)]:rounded-none [@media(orientation:landscape)_and_(max-height:520px)]:border-0",
      )}
    >
      <EventBanner b={banner} />
      {pending?.kind === "BAT" && batPhase === "incoming" && guide && <TimingGuide releaseAt={guide.releaseAt} arriveAt={guide.arriveAt} />}
      {toolbar}
      {replaySting}
      {lower}
      {simming !== null && (
        <div className={cn("absolute z-30", simming.highlight ? "inset-x-0 top-16 flex justify-center px-3" : "inset-0 grid place-items-center bg-[#05070d]/70 backdrop-blur-[2px]")} role="status">
          <div className="pn-rise flex max-w-full items-center gap-3 rounded-xl border border-white/10 bg-[#070a14]/90 px-4 py-2.5 text-sm text-white shadow-2xl backdrop-blur-md">
            <FastForward className="h-4 w-4 shrink-0 text-cyan" aria-hidden />
            <span className="min-w-0 font-semibold">{simming.highlight ? <>Highlights <span className="font-normal text-white/75">· {simming.highlight}</span></> : <>Simulating · ball <span className="tabular-nums">{simming.ball}</span> of <span className="tabular-nums">{simming.of}</span></>}</span>
            <button type="button" onClick={() => { skipAll.current = true; stage.current?.skip(); }} className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-white/15 px-2.5 text-xs font-bold hover:bg-white/10 max-sm:h-11">Skip all</button>
          </div>
        </div>
      )}
      {paused && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[#05070d]/60 backdrop-blur-[3px]" role="dialog" aria-modal="false" aria-label="Paused">
          <div className="pn-rise w-[min(340px,86%)] space-y-3 rounded-2xl border border-white/10 bg-[#070a14]/90 p-5 text-center text-white shadow-2xl">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white/10"><Pause className="h-5 w-5" aria-hidden /></div>
            <div className="font-gaming text-2xl font-bold tracking-[0.3em]">PAUSED</div>
            <p className="text-xs text-white/70">The match is on hold – nothing is sent while paused.{dl.phase === "READY" ? "" : " The ball in progress finishes when you resume."}</p>
            <Button onClick={togglePause} autoFocus data-testid="resume" className="w-full"><Play className="h-4 w-4" /> Resume</Button>
          </div>
        </div>
      )}
      {stageMode === "2d" && fallbackReason && (
        <div className="pointer-events-none absolute left-2 top-2 z-10 rounded-md bg-black/60 px-2 py-0.5 text-[10px] text-white/80 sm:left-3 sm:top-3" data-testid="fallback-note">2D view · {fallbackReason === "context-lost" ? "3D graphics stopped responding" : "3D graphics unavailable on this device"}</div>
      )}
    </MatchStage>
  );

  const bowlerP = pending?.kind === "BAT" || pending?.kind === "BOWL" ? L.player(pending.bowler) : undefined;
  const dockHead = (eyebrow: string, title: ReactNode, right?: ReactNode) => (
    <div className="mb-3 flex items-end justify-between gap-3 max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:mb-1.5">
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan">{eyebrow}</div>
        <h2 className="font-display text-base font-bold leading-tight">{title}</h2>
      </div>
      {right && <div className="shrink-0 text-right text-[11px] leading-tight text-muted">{right}</div>}
    </div>
  );
  const controls = (
    <div className={cn("rounded-2xl border border-line bg-card/70 p-3 shadow-[0_20px_50px_-30px_rgb(0_0_0/0.9)] sm:p-3.5", "[@media(orientation:landscape)_and_(max-height:520px)]:border-white/10 [@media(orientation:landscape)_and_(max-height:520px)]:bg-transparent [@media(orientation:landscape)_and_(max-height:520px)]:p-1.5 [@media(orientation:landscape)_and_(max-height:520px)]:shadow-none", inputsLocked && "pointer-events-none opacity-60")} aria-disabled={inputsLocked || undefined}>
      {pending?.kind === "BOWLER" && inn ? (
        <BowlerPicker st={st} inn={inn} card={innCard} eligible={pending.eligible} busy={busy} onPick={(id) => { leagueSfx.select(); void simple({ type: "BOWLER", playerId: id }); }} />
      ) : pending?.kind === "BAT" ? (
        <>
          {dockHead("On strike", <>{striker?.name} <span className="text-xs font-medium text-muted">{striker?.bat}HB</span></>, <>Bowler<br /><b className="text-[12px] text-fg">{initialsName(bowlerP?.name)}</b></>)}
          {v3
            ? <BatControlsV3 hand={striker?.bat ?? "R"} shot={shotOk} dir={dir} phase={batPhase} wide={batPhase !== "ready" && pending.delivery.extra === "wd"} onShot={setShot} onDir={setDir} onFace={face} onSwing={() => void swing()} />
            : <BatControls hand={striker?.bat ?? "R"} shot={shotOk} dir={dir} phase={batPhase} wide={batPhase !== "ready" && pending.delivery.extra === "wd"} onShot={setShot} onDir={setDir} onFace={face} onSwing={() => void swing()} />}
        </>
      ) : pending?.kind === "BOWL" && delivery ? (
        <>
          {dockHead("You're bowling", bowlerP?.name, <>To<br /><b className="text-[12px] text-fg">{initialsName(striker?.name)}</b> <span>{striker?.bat}HB</span></>)}
          {plan && pending.lengths
            ? <BowlControlsV3 spin={!!bowlerP && isSpin(bowlerP)} lengths={pending.lengths} paces={pending.paces ?? []} variations={pending.variations ?? ["none"]} pick={plan} hand={striker?.bat ?? "R"} bouncerUsed={pending.bouncerUsed} freeHit={pending.freeHit} metering={metering} sent={bowlSent || busy} onPick={(x) => setBowlPick((b) => ({ ...b, ...x }))} onStart={startBowl} onLock={(a) => void lockBowl(a)}
                field={v3 && inn && inn.bowlingTeam === userTeam ? { preset: fieldNow(inn, st.config.overs).preset, onSet: setField, disabled: busy || bowlSent || inputsLocked } : undefined} />
            : <BowlControls options={pending.options} delivery={delivery} line={line} hand={striker?.bat ?? "R"} bouncerUsed={pending.bouncerUsed} freeHit={pending.freeHit} metering={metering} sent={bowlSent || busy} onDelivery={setDelivery} onLine={setLine} onStart={startBowl} onLock={(a) => void lockBowl(a)} />}
        </>
      ) : (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan border-t-transparent" aria-hidden />
          {busy ? "Waiting for the server…" : simming ? "Simulating…" : animating ? "Ball in play…" : "Getting the next ball ready…"}
        </div>
      )}
    </div>
  );

  const actionRow = canSim && (
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" className="h-10 flex-1 max-sm:h-11" disabled={simDisabled} onClick={() => setConfirmSim("innings")}><FastForward className="h-4 w-4" aria-hidden /> Simulate innings</Button>
      <Button variant="secondary" size="sm" className="h-10 flex-1 max-sm:h-11" disabled={simDisabled} onClick={() => setConfirmSim("match")}><SkipForward className="h-4 w-4" aria-hidden /> Simulate match</Button>
      <Button variant="secondary" size="icon" className="hidden lg:inline-flex" aria-label="Keyboard shortcuts" data-tip="Keyboard shortcuts" data-tip-align="end" onClick={() => setKeysOpen(true)}><Keyboard className="h-4 w-4" aria-hidden /></Button>
    </div>
  );
  const footnote = (
    <p className="flex items-start gap-1.5 px-0.5 text-[11px] leading-4 text-muted [@media(orientation:landscape)_and_(max-height:520px)]:hidden">
      <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-success/80" aria-hidden />
      {driver.kind === "season" ? "Every ball is decided by the league server – leave any time and you'll resume from the same ball." : "Exhibition – played in your browser only. Not saved: no XP, no stats."}
    </p>
  );

  const prevCard = interlude && scard ? [...scard.innings, ...scard.superOvers].find((c) => c.index === interlude.from) : undefined;
  const keys = userBatting
    ? [[v3 ? ["1", "–", "7"] : ["1", "–", "3"], "Choose a shot"], [["←", "↑", "→"], "Direction"], [["Space"], "Face the ball, then swing"]] as const
    : v3
      ? [[["1", "–", "5"], "Length"], [["Q", "W", "E"], "Pace / flight"], [["V"], "Spin variation"], [["←", "→"], "Line"], [["F"], "Cycle the field"], [["Space"], "Run in, then stop the meter"]] as const
      : [[["1", "–", "5"], "Delivery"], [["←", "→"], "Line"], [["Space"], "Run in, then stop the meter"]] as const;

  return (
    <div className="space-y-3 [@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[60] [@media(orientation:landscape)_and_(max-height:520px)]:overflow-hidden [@media(orientation:landscape)_and_(max-height:520px)]:bg-black">
      <BroadcastKeyframes />
      <div className="[@media(orientation:landscape)_and_(max-height:520px)]:hidden">{headerBar}</div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,360px)] lg:items-start">
        <div className="min-w-0">{stageEl}</div>
        <aside className={cn("min-w-0 space-y-2.5 lg:sticky lg:top-20", "[@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-y-0 [@media(orientation:landscape)_and_(max-height:520px)]:right-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[62] [@media(orientation:landscape)_and_(max-height:520px)]:w-[min(42vw,340px)] [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5 [@media(orientation:landscape)_and_(max-height:520px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:520px)]:border-l [@media(orientation:landscape)_and_(max-height:520px)]:border-white/10 [@media(orientation:landscape)_and_(max-height:520px)]:bg-[#070a14]/70 [@media(orientation:landscape)_and_(max-height:520px)]:p-2 [@media(orientation:landscape)_and_(max-height:520px)]:backdrop-blur-md")} aria-label="Match controls">
          {errorBar}
          {done && scard ? (
            <>
              <ResultCard card={scard} userTeam={userTeam}>
                <div className="flex flex-wrap gap-2">
                  {doneActions}
                  <Button variant="secondary" onClick={openScorecard}><ListOrdered className="h-4 w-4" aria-hidden /> Full scorecard</Button>
                  {replayable && stageMode === "3d" && <Button variant="ghost" onClick={() => void startReplay()} disabled={replaying}><Repeat2 className="h-4 w-4" aria-hidden /> Last-ball replay</Button>}
                </div>
              </ResultCard>
              <PotmCard card={scard} />
            </>
          ) : controls}
          {actionRow}
          {!done && footnote}
        </aside>
      </div>

      {done && scard && <MatchSummary card={scard} withPotm={false} />}
      {tabs}
      <p className="sr-only" aria-live="assertive" role="status">{liveText}</p>

      {confirmSim && (
        <MatchDialog labelId="sim-title" eyebrow="Simulate" title={confirmSim === "innings" ? "Simulate the rest of this innings?" : "Simulate the rest of the match?"} onClose={() => setConfirmSim(null)}
          footer={<>
            <Button variant="ghost" onClick={() => setConfirmSim(null)} autoFocus>Cancel</Button>
            <Button onClick={() => { const k = confirmSim; setConfirmSim(null); void simple({ type: k === "innings" ? "SIM_INNINGS" : "SIM_MATCH" }); }}>Simulate</Button>
          </>}>
          <p className="text-sm text-muted">The AI plays your side {confirmSim === "innings" ? "until this innings ends; you take over again after that" : "to the end of the match"}. Every ball is still decided by the same engine. This can&apos;t be undone.</p>
          {stageMode === "3d" && !fx.reducedMotion && (
            <label className="mt-3 flex min-h-10 items-center gap-2.5 rounded-xl border border-line bg-bg/50 px-3 text-sm"><input type="checkbox" checked={prefs.matchSimHighlights} onChange={(e) => preferences.set({ matchSimHighlights: e.target.checked })} className="h-4 w-4 accent-[#805CFF]" /> Show 3D highlights (wickets and sixes) – skippable</label>
          )}
        </MatchDialog>
      )}

      {keysOpen && (
        <MatchDialog labelId="keys-title" eyebrow={userBatting ? "Batting" : "Bowling"} title="Keyboard shortcuts" onClose={() => setKeysOpen(false)} footer={<Button variant="secondary" onClick={() => setKeysOpen(false)} autoFocus>Done</Button>}>
          <ul className="divide-y divide-line">
            {keys.map(([k, t]) => <KeyRow key={t} keys={[...k]}>{t}</KeyRow>)}
          </ul>
          <h3 className="mb-1 mt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Match</h3>
          <ul className="divide-y divide-line">
            <KeyRow keys={["S"]}>Skip the outcome / replay</KeyRow>
            <KeyRow keys={["R"]}>Replay the last ball</KeyRow>
            <KeyRow keys={["P"]}>Pause / resume</KeyRow>
            <KeyRow keys={["C"]}>Next camera</KeyRow>
          </ul>
        </MatchDialog>
      )}

      {sheetOpen && (
        <MatchDialog labelId="sheet-title" title="Match details" onClose={() => setSheetOpen(false)} wide>
          {tabsBody("-sheet")}
        </MatchDialog>
      )}

      {interlude && prevCard && inn && (
        <MatchDialog labelId="break-title" persistent wide
          eyebrow={interlude.kind === "super" ? "Super over" : `End of the ${prevCard.index === 0 ? "1st" : "2nd"} innings`}
          title={interlude.kind === "super" ? (inn.superOver === 1 && prevCard.superOver === 0 ? "It's a tie! Super Over" : `Super Over ${inn.superOver}`) : "Innings break"}
          footer={<Button onClick={() => setInterlude(null)} autoFocus>{inn.battingTeam === userTeam ? "Pad up" : "Take the field"}</Button>}>
          <InningsSummary inn={prevCard} />
          {inn.target !== null && (
            <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-cyan/30 bg-cyan/10 px-4 py-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan">Target</div>
                <div className="font-gaming text-4xl font-bold leading-none tabular-nums">{inn.target}</div>
              </div>
              <div className="text-right text-sm">
                <div className="flex items-center justify-end gap-2 font-semibold"><Crest teamId={inn.battingTeam} size={20} />{L.teamName(inn.battingTeam)}</div>
                <div className="text-muted">need <b className="tabular-nums text-fg">{inn.target}</b> from <span className="tabular-nums">{inn.maxOvers * 6}</span> balls{inn.superOver ? ` · ${inn.maxWickets} wickets` : ""}</div>
                {!inn.superOver && <div className="text-xs tabular-nums text-muted">Required rate {(inn.target / inn.maxOvers).toFixed(2)}</div>}
              </div>
            </div>
          )}
          <p className="mt-3 text-sm text-muted">
            {inn.target === null && <>{L.teamName(inn.battingTeam)} bat first in Super Over {inn.superOver}. </>}
            {inn.battingTeam === userTeam ? "You're batting next." : "You're in the field next."}
            {inn.superOver > 0 && " The AI picks the three super-over batters; you choose the bowler when you're in the field."}
          </p>
        </MatchDialog>
      )}
    </div>
  );
}
