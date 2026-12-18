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
import { AlertTriangle, ArrowLeftRight, BarChart3, Keyboard, ListOrdered, Maximize2, MessageSquareText, Minimize2, PanelBottomOpen, PanelRightClose, PanelRightOpen, Pause, Play, RectangleHorizontal, RefreshCw, Repeat2, Settings2, ShieldCheck, SkipForward, Target, Trophy, Video, WifiOff, X, FastForward } from "lucide-react";
import {
  autoShot, BAT_INTENTS, buildScorecard, FIELD_PRESETS, oversString, FIXED_DIRECTION, isSpin, LEGACY_SHOTS, playerOf, shotChoiceNote, shotFit, TIMING_CLAMP_MS, type BallEvent, type BatIntent, type Conditions, type DeliveryKind, type Difficulty, type Direction,
  type Delivery, type FieldPreset, type Footwork, type InningsState, type InputLine, type MatchAction, type MatchState, type Review, type RunCall, type Shot,
  footworkDelivery,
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
import {
  AutoShotToggle, BatAutoControls, BatControlsV3, BowlControlsV3, ConditionsChip, FieldPanel, fieldNow, LengthCue, savedCustomField, SHOTS_V3, ShotNoteChip, TimingGuide, type BowlPick, type ShotNote,
} from "./controls-v3";
import { ballHeadline, cardFor, currentInnings, DECISION_LABEL, overCardOf, reviewsByInnings, reviewText, timingFeedback, type TimingFeedback } from "./derive";
import { FOOT_KEYS, FootRunControls, footLabel, RUN_KEYS, runLabel } from "./controls-v5";
import { OverCard, type OverCardState } from "./over-card";
import { DecisionCard, ReviewPrompt } from "./review-panel";
import { useCountdown } from "./use-countdown";
import { DriverError, type ActResult, type MatchDriver } from "./driver";
import { debugDeliveryStart, debugLog } from "./state/debug";
import { batPhaseOf, DeliveryMachine, INITIAL_DELIVERY, TimerBag, type DeliveryState } from "./state/delivery-machine";
import { Commentary, feedOf } from "./hud";
import { MatchAudio } from "./match-audio";
import { MatchStage, type Presentation, type StageHandle, type StageMode } from "./match-stage";
import { inningsOf, milestonesBetween, sceneHints, type Milestone } from "./milestones";
import { MatchSummary, PotmCard, ResultCard } from "./result-panel";
import { MatchHeaderBar, type HeaderInfo, type MatchStatus } from "./match-header";
import { BroadcastKeyframes, ChoiceMenu, IconButton, initialsName, KeyRow, MatchDialog, MatchLayoutStyles } from "./match-ui";
import { Kbd } from "@/components/ui/kbd";
import { kitOf, sceneContextFor, teamsFor, type CameraMode, type MatchContext, type OverlayKind, type OverlayPayload, type PresentTeam, type ScenePlayer, type SceneTeams } from "./scene3d";
import { leagueSfx } from "./sfx";
import { TossCallPanel, TossResultPanel } from "./toss-panel";
import { XIPicker } from "./xi-picker";
import { useLeague } from "../league-data";
import { DIFFICULTY_LABEL } from "@/lib/league-api";

type Interlude = { kind: "break" | "super"; from: number } | null;
const CAM_LABEL: Record<MatchCamera, string> = { auto: "Director (auto)", broadcast: "Broadcast", bowler: "Bowler end", batter: "Batter close-up", ball: "Ball tracking", boundary: "Boundary", overview: "Overview (top-down)", side: "Side-on", spider: "Spider cam (aerial)" };
const REPLAY_CAMS: { id: CameraMode | "auto"; label: string }[] = [{ id: "auto", label: "Director" }, { id: "broadcast", label: "Broadcast" }, { id: "batter", label: "Batter" }, { id: "ball", label: "Ball" }, { id: "wicket", label: "Stumps" }, { id: "side", label: "Side-on" }, { id: "spider", label: "Spider cam" }, { id: "overview", label: "Overview" }];
const THEATRE_KEY = "pn:match-theatre";
const IMM_OFFER_KEY = "pn:match-fullscreen-offered";
/** Batting mode (engine v3+): "auto" (intent → best stroke for the ball, the default) or "manual" (exact stroke). */
const BAT_MODE_KEY = "pn:match-bat-mode";
/** The length cue on the stage is shown on these difficulties. */
const LENGTH_CUE: readonly Difficulty[] = ["BEGINNER", "EASY", "NORMAL"];
/** v5 DRS: seconds to decide before the on-field decision is accepted automatically (client-side). */
const DRS_MS = 15000;
/** End-of-over card: auto-continue after this long (unless the user has to pick the next bowler). */
const OVER_CARD_MS = 6000;
const DISMISS: Record<string, string> = { bowled: "Bowled", caught: "Caught", lbw: "LBW", run_out: "Run out", stumped: "Stumped", hit_wicket: "Hit wicket" };
/** Landscape phones (classes written out in full so Tailwind sees them): `[@media(orientation:landscape)_and_(max-height:520px)]:` – the stage fills the screen, controls float over it. */

export interface MatchCentreProps {
  driver: MatchDriver;
  initial: MatchState | null;
  /** Needed when `initial` is null (a season match that hasn't started). `final`: a season / tournament final (trophy presentation). */
  meta: { home: string; away: string; userTeam: string; overs: number; difficulty: Difficulty; engineVersion?: number; conditions?: Conditions | null; final?: boolean;
    /** Competition name for the champions graphic (tournament name / season label). Default: the tournament name from the back link, else the league name. */
    competition?: string };
  onStateChange?: (st: MatchState) => void;
  /** Rendered in the result card when the match is over (e.g. "Back to season"). */
  doneActions?: ReactNode;
  /** Header bar extras: back link, stage text, badge, actions. */
  headerInfo?: HeaderInfo;
}

let bannerSeq = 0;

/**
 * Scene context between balls. At the start of an over the bowler isn't chosen yet (pending BOWLER): the tableau
 * keeps the batters, keeper and fielders with a stand-in bowler (last over's bowler, else the first eligible one)
 * at the top of the mark instead of an empty pitch.
 */
function idleContext(st: MatchState, inn: InningsState): MatchContext | null {
  const ctx = sceneContextFor(st, inn);
  if (ctx) return ctx;
  const stand = st.pending?.kind === "BOWLER" ? st.pending.eligible[0] : undefined;
  return stand ? sceneContextFor(st, { ...inn, bowler: stand }) : null;
}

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
  const [autoMode, setAutoMode] = useState(true);
  const [intent, setIntent] = useState<BatIntent>("attack");
  // Engine v5: footwork + running call (sticky until changed).
  const [foot, setFoot] = useState<Footwork>("stay");
  const [runCall, setRunCall] = useState<RunCall>("normal");
  /** End-of-over card (every engine version). */
  const [overCard, setOverCard] = useState<OverCardState | null>(null);
  const overCardRef = useRef<OverCardState | null>(null);
  /** HUD decision card (third umpire / DRS) when the 3D scene has no such moment. */
  const [decision, setDecision] = useState<{ review: Review; event: BallEvent; phase: "pending" | "result"; id: number; team?: string } | null>(null);
  /** Resolves the running HUD decision card wait early (skip). */
  const momentSkip = useRef<(() => void) | null>(null);
  const [shotNote, setShotNote] = useState<(ShotNote & { id: number }) | null>(null);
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
  // Viewing modes: theatre (desktop: full-width stage, side panel as an overlay) and immersive full screen
  // (Fullscreen API where supported, otherwise a fixed full-viewport layer – iOS Safari).
  const [theatre, setTheatre] = useState(false);
  const [imm, setImm] = useState(false);
  const [drawer, setDrawer] = useState(true);
  const [immOffer, setImmOffer] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const lowerRef = useRef<HTMLDivElement>(null);
  /** Broadcast presentation running on the stage (toss, walk-out, innings break, winning moment) – inputs only skip it. */
  const [presenting, setPresenting] = useState<null | "toss" | "walkout" | "inningsBreak" | "matchWin">(null);
  const presentingRef = useRef(false);
  const [tossShown, setTossShown] = useState(() => !!initial?.toss);
  const [celebrating, setCelebrating] = useState(false);
  const [trophyOn, setTrophyOn] = useState(false);
  /** NEW BATTER card is up: the dock already names the incoming batter (the state commits after the sequence). */
  const [nextIn, setNextIn] = useState<string | null>(null);
  const [replayProg, setReplayProg] = useState(0);
  /** The scene hides the score bug during toss / walk-out / break / winning moment / trophy (and brings it back on exit). */
  const [hudHidden, setHudHidden] = useState(false);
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
  // A ball the server hasn't answered after 3 s (a real network problem – normal balls answer well inside that): say
  // so on the stage, so it never looks like a hang. Shorter waits are covered by the scene's contact slow motion.
  const [slowServer, setSlowServer] = useState(false);
  useEffect(() => {
    if (!busy) { const t0 = window.setTimeout(() => setSlowServer(false), 0); return () => window.clearTimeout(t0); }
    const t = window.setTimeout(() => setSlowServer(true), 3000);
    return () => window.clearTimeout(t);
  }, [busy]);
  const batPhase: BatPhase = dl.kind === "bat" && dl.phase === "BOWLER_RUNUP" ? "runup" : batPhaseOf(dl);
  const metering = dl.phase === "METER";
  const bowlSent = dl.kind === "bowl" && dl.phase !== "METER" && dl.phase !== "READY";
  const animating = dl.phase === "OUTCOME_ANIMATION" || dl.phase === "DELIVERY_COMPLETE";

  const userTeam = meta.userTeam;
  const difficulty = st?.config.difficulty ?? meta.difficulty;
  /** Engine v3+: new shots, bowling plans, field settings, conditions, captains. */
  const v3 = (st?.v ?? meta.engineVersion ?? 2) >= 3;
  /** Engine v5: footwork, running calls, DRS / third umpire. Older matches never show these. */
  const v5 = (st?.v ?? meta.engineVersion ?? 2) >= 5;
  const conditions = st?.config.conditions ?? meta.conditions ?? null;
  const pending = st?.pending ?? (st ? null : ({ kind: "TOSS" } as const));
  const inn = st ? currentInnings(st) : null;
  const scard = useMemo(() => (st && st.innings.length ? buildScorecard(st) : null), [st]);
  const innCard = scard && inn ? cardFor(scard, inn) : undefined;
  const feed = useMemo(() => (st ? feedOf(st.innings) : []), [st]);
  /** v5: DRS used / left and third-umpire decisions per innings (scorecard). */
  const reviewLog = useMemo(() => reviewsByInnings(st, (id) => L.player(id)?.name ?? L.teamName(id) ?? id), [st, L]);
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
    if (!shotNote) return;
    const t = window.setTimeout(() => setShotNote(null), 2600);
    return () => window.clearTimeout(t);
  }, [shotNote]);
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
      case "NEW_BATTER": if (p.player && cur) { setCard({ kind: "NEW_BATTER", playerId: p.player.id, team: cur.battingTeam, id: ++bannerSeq }); setNextIn(p.player.name); } break;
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
      const inId = ai && after.phase === "PLAY" ? [ai.striker, ai.nonStriker].find((x) => x && x !== e.striker && x !== e.nonStriker) : undefined;
      if (ai && inId) { setCard({ kind: "NEW_BATTER", playerId: inId, team: ai.battingTeam, id: ++bannerSeq }); setNextIn(playerName(inId)); }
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
    setNextIn(null);
    onStateChange?.(next);
    if (prev && next.phase !== "DONE" && next.innings.length > prev.innings.length && prev.innings.length > 0) {
      const sup = next.innings[next.innings.length - 1].superOver > 0;
      setInterlude({ kind: sup ? "super" : "break", from: prev.innings.length - 1 });
    }
    // End of an over (6th legal ball, the same innings continues): the over card (+ the 3D change of ends, below).
    // A card waiting for the bowler pick closes once the pick is made; a new innings / result closes any card.
    const pi = prev ? currentInnings(prev) : null, ni = currentInnings(next);
    const oc0 = overCardRef.current;
    if (oc0 && ((oc0.needPick && next.pending?.kind !== "BOWLER") || next.phase !== "PLAY" || ni?.index !== pi?.index)) { overCardRef.current = null; setOverCard(null); }
    if (pi && ni && pi.index === ni.index && next.phase === "PLAY" && next.pending?.kind !== "REVIEW" && !ni.done
      && ni.legal > 0 && ni.legal % 6 === 0 && Math.floor(ni.legal / 6) === Math.floor(pi.legal / 6) + 1) {
      const data = overCardOf(ni, ni.legal / 6 - 1, cardFor(buildScorecard(next), ni));
      if (data) {
        const needPick = next.pending?.kind === "BOWLER";
        const oc: OverCardState = { key: `${ni.index}:${ni.legal}`, team: ni.battingTeam, maxOvers: ni.maxOvers, superOver: ni.superOver, data, needPick, nextBowler: needPick ? null : ni.bowler };
        overCardRef.current = oc;
        setOverCard(oc);
        setLiveText(`End of over ${data.over + 1}: ${data.runs} run${data.runs === 1 ? "" : "s"}${data.wickets ? `, ${data.wickets} wicket${data.wickets === 1 ? "" : "s"}` : ""}. ${L.teamShort(ni.battingTeam)} ${data.score[0]} for ${data.score[1]}.${needPick ? " Pick the bowler for the next over." : ""}`);
      }
    }
    if (prev) showMilestones(milestonesBetween(prev, next, { player: (id) => L.player(id)?.name ?? id, team: (id) => L.teamName(id) }, events));
    if (next.phase === "DONE" && prev?.phase !== "DONE" && next.result) {
      if (next.result.winner === userTeam) { leagueSfx.win(); audio.win(); } else leagueSfx.lose();
      // Winning moment on the stage before the result card (3D only; reduced motion goes straight to the card).
      if (stage.current?.mode() === "3d" && next.result.winner) setCelebrating(true);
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
    // A null context keeps the last tableau on the stage (never an empty pitch).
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
    pushContext(st, idleContext(st, inn));
  }, [st, inn, pushContext, stageMode]);

  /** Closes the end-of-over card (Continue, auto-continue, facing the next ball) and leaves the 3D change of ends. */
  const closeOverCard = useCallback(() => {
    if (!overCardRef.current) return;
    overCardRef.current = null;
    setOverCard(null);
    if (stage.current?.presenting() && !presentingRef.current) stage.current.endPresentation("exit");
  }, []);

  // End of over: the 3D change of ends (fielders cross, batters meet, the camera cuts to the other end) under the
  // over card. Purely visual and feature-detected; Continue / the next ball leaves it.
  const overKey = overCard?.key ?? null;
  useEffect(() => {
    const oc = overCardRef.current;
    const sg = stage.current;
    if (!overKey || !oc || oc.key !== overKey || !sg || sg.mode() !== "3d" || !sg.hasMoment("overChange") || presentingRef.current) return;
    const p = oc.nextBowler ? L.player(oc.nextBowler) : undefined;
    const s = truth.current;
    const i = s ? currentInnings(s) : null;
    const ctx = s && i ? idleContext(s, i) : null;
    const d = oc.data;
    void sg.moment({ kind: "overChange", o: {
      over: d.over + 1,
      ...(p ? { nextBowler: { id: p.id, name: p.name, short: p.short, hand: p.bat, role: p.role, bowl: p.bowl, arm: p.arm } } : {}),
      ...(ctx ? { context: ctx } : {}),
      summary: `END OF OVER ${d.over + 1} · ${L.teamShort(oc.team)} ${d.score[0]}/${d.score[1]} · ${d.runs} OFF THE OVER`,
    } });
  }, [overKey, L]);
  // Auto-continue: a Space / Enter the user meant for the card as it closes must not face / bowl the next ball.
  const overLeft = useCountdown(overCard && !overCard.needPick ? overCard.key : null, OVER_CARD_MS, !paused && !interlude, () => { skipGuard.current = performance.now() + 650; closeOverCard(); });

  /** A wait that skip() can cut short (the HUD decision card). */
  const skippableWait = useCallback((ms: number) => new Promise<void>((res) => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const fin = () => { if (momentSkip.current === fin) momentSkip.current = null; timers.clear(t); res(); };
    momentSkip.current = fin;
    t = timers.set(fin, ms);
  }), [timers]);

  /**
   * Engine v5: a decision that went upstairs on this ball (third umpire / DRS) – the 3D moment when the scene has it,
   * otherwise the HUD decision card (pending → verdict) – then the decision banner (aria-live via pushBanner).
   * Resolves false when the delivery is no longer active.
   */
  const reviewMoment = useCallback(async (e: BallEvent, after: MatchState, id: string): Promise<boolean> => {
    const rv = e.review;
    if (!rv) return machine.isActive(id);
    const cur = truth.current ? currentInnings(truth.current) : null;
    const team = rv.kind === "drs" ? (rv.by === "batting" ? cur?.battingTeam : cur?.bowlingTeam) : undefined;
    const t = reviewText(rv, playerName);
    const sg = stage.current;
    const kind = rv.kind === "drs" ? "drsReview" : "thirdUmpire";
    if (sg && sg.mode() === "3d" && sg.hasMoment(kind)) {
      // The scene shows the big-screen graphics; the HUD names the referral (the HUD card below carries its own header).
      pushBanner("review", rv.kind === "third_umpire" ? "Third umpire" : "DRS review", rv.kind === "third_umpire"
        ? `${rv.for === "run_out" ? "Run out" : "Stumping"} referral – ${playerName(rv.batter)}`
        : `${DECISION_LABEL[rv.decision]} – ${team ? L.teamShort(team) : ""} review${rv.byUser ? " (yours)" : ""}`, 1400, team);
      const o = { next: nextCtx(after, e) };
      await (rv.kind === "drs" ? sg.moment({ kind: "drsReview", review: rv, event: e, o }) : sg.moment({ kind: "thirdUmpire", review: rv, event: e, o }));
    } else {
      setLiveText(rv.kind === "third_umpire" ? `Third umpire: ${rv.for === "run_out" ? "run out" : "stumping"} referral, ${playerName(rv.batter)}. Decision pending.` : `DRS review, ${DECISION_LABEL[rv.decision]}. Decision pending.`);
      const did = ++bannerSeq;
      setDecision({ review: rv, event: e, phase: "pending", id: did, team: team ? L.teamShort(team) : undefined });
      await skippableWait(fx.reducedMotion ? 700 : 1800);
      if (machine.isActive(id)) {
        setDecision((d) => (d && d.id === did ? { ...d, phase: "result" } : d));
        await skippableWait(fx.reducedMotion ? 1400 : 2400);
      }
      setDecision((d) => (d && d.id === did ? null : d));
    }
    if (!machine.isActive(id)) return false;
    pushBanner(t.tone === "not_out" ? "notout" : "review", t.title, t.detail, 2800, rv.kind === "drs" ? team : undefined);
    audio.say(`${t.title}. ${t.detail}`, { interrupt: false });
    return machine.isActive(id);
  }, [machine, playerName, pushBanner, L, skippableWait, fx.reducedMotion, audio, nextCtx]);

  /** After the server answered: play the user's ball through to its decided outcome, AI balls, commit, READY. */
  const finishDelivery = useCallback(async (r: ActResult, id: string, how: "resolve" | "play", timing: (e: BallEvent) => TimingFeedback | undefined) => {
    if (!machine.send({ type: "SUBMIT_OK", id })) return;
    // v5: a decision the user may review – the ball is not final yet; its provisional event is played (appeal /
    // given out), then the DRS panel takes over once the state is committed.
    const rp = r.state.pending?.kind === "REVIEW" ? r.state.pending : null;
    const ball = r.events[0] ?? rp?.event;
    if (ball) {
      const tf = timing(ball);
      if (tf) setTimingChip({ ...tf, id: ++bannerSeq });
      const hints = sceneHints(r.state, ball);
      const opts = { next: nextCtx(r.state, ball), ...hints, ...(rp ? { provisional: true } : {}) };
      const two = stage.current?.mode() !== "3d";
      ballDel.current = ball.delivery;
      if (two) timers.set(() => audio.ball(ball), how === "play" ? 900 : 250);
      if (two && how === "play") timers.set(showGun, 700);
      await (how === "resolve" ? stage.current?.resolve(ball, opts) : stage.current?.play(ball, opts));
      if (!machine.isActive(id)) return;
      // A provisional decision: the DRS panel announces it (no wicket sting / new batter before it's final).
      if (two && !rp) bannersFor2D(ball, r.state);
      audio.say(ball.commentary);
      if (!rp && ball.review && !(await reviewMoment(ball, r.state, id))) return;
    }
    if (r.events.length > 1 && !(await fastForward(r.events.slice(1), r.state, id))) return;
    if (!machine.send({ type: "ANIM_DONE", id })) return;
    commit(r.state, r.events);
    if (ball) setReplayable(stage.current?.mode() === "3d" && !!stage.current?.canReplay() && notable(ball, r.state));
    machine.send({ type: "COMMITTED", id });
  }, [machine, timers, audio, nextCtx, bannersFor2D, fastForward, commit, showGun, reviewMoment]);

  /**
   * v5: answer a pending REVIEW. take=true → the 3D DRS moment (or the HUD card) with the decision; false → the
   * on-field decision stands. Then any following balls, commit.
   */
  const answerReview = useCallback(async (take: boolean) => {
    const s = truth.current;
    const p = s?.pending;
    if (!s || p?.kind !== "REVIEW" || pausedRef.current) return;
    const id = machine.newId("rev");
    if (!machine.send({ type: "BEGIN", id })) return;
    debugDeliveryStart(id, "review");
    leagueSfx.select();
    const r = await run({ type: "REVIEW", take }, id);
    if (!r || !machine.send({ type: "SUBMIT_OK", id })) return;
    const ball = r.events[0];
    if (ball) {
      const out = !!ball.wicket && !ball.freeHitSaved;
      const sg = stage.current;
      // A v5 scene holds the provisional sequence: it finishes it (drsReview, or resolving the final event) and
      // emits the WICKET / NEW_BATTER overlays itself. Otherwise the HUD does it.
      const scene5 = !!sg && sg.mode() === "3d" && sg.hasMoment("drsReview");
      if (ball.review?.kind === "drs") {
        if (!(await reviewMoment(ball, r.state, id))) return;
      } else {
        pushBanner(out ? "review" : "notout", out ? "Decision stands: OUT" : "Decision stands: NOT OUT", `${playerName(p.batter)} – ${DECISION_LABEL[p.decision]}${p.onField === "out" ? "" : " appeal"}`, 1800);
        // Accepted: the scene already showed the on-field call on the provisional ball. Never resolve() it again –
        // that would bowl the whole delivery a second time; the HUD finishes it (banner above + next batter below).
      }
      // A new wicket (an appeal turned into OUT, or an accepted OUT): the next batter. Only a taken DRS review on a
      // v5 scene emits WICKET / NEW_BATTER itself (drsReview()).
      if (out && !(scene5 && ball.review?.kind === "drs")) {
        if (p.onField !== "out") pushBanner("wicket", DISMISS[ball.wicket!.kind] ?? "Out", playerName(ball.wicket!.batter), 2000, currentInnings(s)?.bowlingTeam);
        const ai = currentInnings(r.state);
        const inId = ai && r.state.phase === "PLAY" ? [ai.striker, ai.nonStriker].find((x) => x && x !== ball.striker && x !== ball.nonStriker) : undefined;
        if (ai && inId) { setCard({ kind: "NEW_BATTER", playerId: inId, team: ai.battingTeam, id: ++bannerSeq }); setNextIn(playerName(inId)); }
      }
      audio.say(ball.commentary, { interrupt: false });
    }
    if (r.events.length > 1 && !(await fastForward(r.events.slice(1), r.state, id))) return;
    if (!machine.send({ type: "ANIM_DONE", id })) return;
    commit(r.state, r.events);
    machine.send({ type: "COMMITTED", id });
  }, [machine, run, reviewMoment, pushBanner, playerName, audio, fastForward, commit]);
  const reviewPending = st?.pending?.kind === "REVIEW" ? st.pending : null;
  const reviewKey = reviewPending ? `${reviewPending.innings}:${reviewPending.event.n}:${reviewPending.event.label}` : null;
  // 15 s to decide (client-side): the on-field decision is accepted when it runs out. Holds while paused.
  // Held while a presentation (e.g. the walk-out after a reload) covers the stage or the scene is still loading – the
  // prompt is hidden then, so the user always gets the full 15 s with the prompt on screen.
  const drsOpen = !!reviewKey && dl.phase === "READY" && !paused && !presenting && stageMode !== "loading";
  const drsLeft = useCountdown(reviewKey, DRS_MS, drsOpen, () => { void answerReview(false); });

  /** Phones: a delivery starts with the stage on screen (the dock may have been scrolled). */
  const revealStage = useCallback(() => {
    const el = stageBox.current;
    if (!el || imm) return;
    const r = el.getBoundingClientRect();
    // Below the sticky site header (~4rem); only when the stage is partly off screen.
    if (r.top < 56 || r.bottom > window.innerHeight + 4) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 64) });
  }, [imm]);

  /* ------------------------------------------------------------ presentations (purely visual, never a ball) */

  /** Runs one stage presentation; inputs meanwhile only skip it. Resolves when it ends or is skipped. */
  // The scene shortens every moment for reduced motion (static coin, no orbit), so they run in both modes.
  const presentSeq = useRef(0);
  const present = useCallback(async (p: Presentation) => {
    const sg = stage.current;
    if (!sg || sg.mode() !== "3d" || machine.state.phase !== "READY") return;
    const my = ++presentSeq.current;
    presentingRef.current = true;
    setPresenting(p.kind === "preMatch" ? null : p.kind);
    try { await sg.present(p); } finally {
      if (presentSeq.current === my) { presentingRef.current = false; setPresenting(null); }
    }
  }, [machine]);
  const skipPresentation = useCallback(() => {
    skipGuard.current = performance.now() + 650;
    stage.current?.endPresentation("skip");
  }, []);
  /** A side as the presentation moments need it (the XI when picked, else the first 11 of the squad). */
  const presentTeam = useCallback((s: MatchState | null, id: string): PresentTeam => {
    const xi = s?.xi[id];
    const ids = xi?.players ?? L.squad(id).slice(0, 11).map((p) => p.id);
    const players: ScenePlayer[] = ids.map((pid) => { const p = L.player(pid); return p ? { id: p.id, name: p.name, short: p.short, hand: p.bat, role: p.role, bowl: p.bowl, arm: p.arm } : { id: pid, name: pid }; });
    return { kit: kitOf(L.team(id)), players, captainId: xi?.captain, keeperId: xi?.keeper };
  }, [L]);

  /* ------------------------------------------------------------ batting */

  const face = useCallback(() => {
    const s = truth.current;
    if (!s || s.pending?.kind !== "BAT" || pausedRef.current || replayingRef.current || presentingRef.current) return;
    const sg = stage.current;
    if (!sg || sg.mode() === "loading") return;
    const id = machine.newId("bat");
    if (!machine.send({ type: "FACE", id })) return; // a delivery is already active: ignore
    closeOverCard(); // "Face the ball" also continues past the end-of-over card
    debugDeliveryStart(id, "bat");
    revealStage();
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
      // The deadline follows the ball as drawn (sg.clock): if frames ran slow, the timer re-arms instead of swinging
      // before the player has seen the ball reach the bat.
      const armLate = () => {
        if (!machine.isActive(id) || batPhaseOf(machine.state) !== "incoming") return;
        const due = (sg.clock()?.arriveAt ?? t.arriveAt) + TIMING_CLAMP_MS;
        const wait = due - performance.now();
        if (wait > 8) lateTimer.current = timers.set(armLate, wait);
        else swingRef.current({ id, late: true });
      };
      lateTimer.current = timers.set(armLate, t.arriveAt - now + TIMING_CLAMP_MS);
    }, () => cancelUnsent());
  }, [machine, timers, audio, cancelUnsent, showGun, revealStage, closeOverCard]);

  const swing = useCallback(async (o: { id?: string; late?: boolean; intent?: BatIntent } = {}) => {
    const s = truth.current;
    const a = arrive.current;
    const cur = machine.state;
    const id = cur.id;
    if (!s || s.pending?.kind !== "BAT" || !id || cur.kind !== "bat" || !a || a.id !== id) return;
    if (o.id !== undefined && o.id !== id) return; // a timer of an earlier delivery
    if (pausedRef.current && !o.late) return;
    const now = performance.now();
    // Timing is measured against the ball as drawn (3D), falling back to the release-frame estimate (2D).
    const clk = stage.current?.clock() ?? null;
    const releaseAt = clk?.releaseAt ?? a.releaseAt;
    const arriveAt = clk?.arriveAt ?? a.arriveAt;
    if (!o.late && now < releaseAt) {
      // Pressed during the run-up: nothing to hit yet. Don't throw the ball away as a wild early swing.
      setShotNote({ text: "Wait for the release – swing as the ball reaches you.", good: false, id: ++bannerSeq });
      return;
    }
    const raw = now - arriveAt;
    const timing = Math.max(-TIMING_CLAMP_MS, Math.min(TIMING_CLAMP_MS, Math.round(raw)));
    if (!machine.send({ type: "SWING", id, timing, late: !!o.late })) return; // already swung
    timers.clear(lateTimer.current);
    lateTimer.current = null;
    // Auto shot (v3+): the stroke that best fits the delivery for the chosen intent (the delivery is already known
    // client-side; the server accepts any stroke, so this needs no new trust). Manual: the stroke as chosen.
    const spin = s.v >= 3 && isSpin(playerOf(s.config.roster, s.pending.bowler));
    let shotUse = shotOk;
    let direction = FIXED_DIRECTION[shotOk] ?? dir;
    if (s.v >= 3 && autoMode) {
      // v5: footwork changes the length/line the batter meets, so pick the stroke for that ball.
      const pick = autoShot(o.intent ?? intent, dir, s.v >= 5 ? footworkDelivery(s.pending.delivery, foot) : s.pending.delivery, spin);
      shotUse = pick.shot;
      direction = FIXED_DIRECTION[pick.shot] ?? pick.direction;
    }
    setGuide(null);
    stage.current?.swing(shotUse, direction);
    if (!machine.send({ type: "SUBMIT", id })) return;
    // v5: footwork + running call ride along with the stroke (engines < 5 reject the keys, so never sent there).
    const r = await run({ type: "BAT", input: { shot: shotUse, direction, timing, ...(s.v >= 5 ? { foot, run: runCall } : {}) } }, id);
    if (!r) { if (machine.state.phase === "READY") stage.current?.stop(); return; }
    const v = truth.current?.v ?? 2;
    await finishDelivery(r, id, "resolve", (e) => {
      if (e.delivery.extra === "wd") return undefined;
      // Shot-choice feedback (v3+ strokes): the engine's own fit of the stroke for the ball that was bowled.
      if (v >= 3) {
        const met = v >= 5 ? footworkDelivery(e.delivery, foot) : e.delivery;
        const fit = shotFit(shotUse, direction, met, spin).fit;
        setShotNote({ text: shotChoiceNote(shotUse, fit, met), good: fit >= 0.6, id: ++bannerSeq });
      }
      return timingFeedback(timing, difficulty, v);
    });
  }, [machine, timers, shotOk, dir, run, finishDelivery, difficulty, autoMode, intent, foot, runCall]);
  useEffect(() => { swingRef.current = (o) => { void swing(o); }; }, [swing]);

  /* ------------------------------------------------------------ bowling */

  const startBowl = useCallback(() => {
    if (truth.current?.pending?.kind !== "BOWL" || pausedRef.current || replayingRef.current || presentingRef.current || stage.current?.mode() === "loading") return;
    const id = machine.newId("bowl");
    if (!machine.send({ type: "START_BOWL", id })) return;
    debugDeliveryStart(id, "bowl");
    closeOverCard();
    revealStage();
    setError(null);
    setReplayable(false);
    setCard(null);
    setQueue([]);
    audio.wake();
  }, [machine, audio, revealStage, closeOverCard]);

  const lockBowl = useCallback(async (accuracy: number) => {
    const s = truth.current;
    const cur = machine.state;
    const id = cur.id;
    if (!s || s.pending?.kind !== "BOWL" || !delivery || !id || cur.kind !== "bowl") return;
    if (!machine.send({ type: "LOCK", id, accuracy })) return; // the meter was already locked
    const aim: InputLine = delivery === "wide_yorker" ? "wide-off" : line;
    // The run-up starts now, while the server decides the ball (it is the same run-up whatever the ball turns out
    // to be), so locking the meter never shows a still frame; the decided ball takes over before the release.
    stage.current?.previewBowl({
      kind: delivery, aim, line: aim, length: plan?.length ?? "good", speed: 130, quality: 1, extra: null, label: "",
    });
    const r = await run(plan
      ? { type: "BOWL", input: { length: plan.length, line: plan.line, pace: plan.pace, variation: plan.variation, accuracy } }
      : { type: "BOWL", input: { delivery, line: aim, accuracy } }, id);
    if (!r) { if (machine.state.phase === "READY") stage.current?.stop(); return; } // failed: don't leave the run-up holding
    await finishDelivery(r, id, "play", () => undefined);
  }, [machine, delivery, line, plan, run, finishDelivery]);

  /* ------------------------------------------------------------ field (v3) */

  const setField = useCallback((preset: FieldPreset, spots?: string[]) => {
    const s = truth.current;
    const p = s?.pending;
    if (!s || !p || (p.kind !== "BOWLER" && p.kind !== "BOWL") || machine.state.phase !== "READY") return;
    const cur = currentInnings(s);
    const custom = preset === "custom" ? spots : undefined;
    if (preset === "custom" && !custom) return;
    if ((cur?.field ?? "balanced") === preset && (cur?.fieldSpots ?? []).join("|") === (custom ?? []).join("|")) return;
    leagueSfx.select();
    void simple(custom ? { type: "FIELD", preset: "custom", spots: custom } : { type: "FIELD", preset });
  }, [machine, simple]);

  /** Dock "Custom": re-applies the last custom field, or opens the field editor when there isn't one yet. */
  const customField = useCallback(() => {
    const saved = savedCustomField();
    if (saved) setField("custom", saved);
    else setTab("field");
  }, [setField]);

  /* ------------------------------------------------------------ skip / replay / pause / camera */

  /** Skips the running outcome sequence, replay or highlights. Never starts a ball. */
  const skip = useCallback(() => {
    skipGuard.current = performance.now() + 650;
    if (presentingRef.current) { stage.current?.endPresentation("skip"); return; }
    // v5 decision moments: the HUD card wait, or the scene's third-umpire / DRS moment.
    if (momentSkip.current) { momentSkip.current(); return; }
    if (machine.state.phase !== "READY" && stage.current?.presenting()) { stage.current.endPresentation("skip"); return; }
    if (simming) skipAll.current = true;
    stage.current?.skip();
  }, [simming, machine]);

  const startReplay = useCallback(async (speed = replaySpeed, cam = replayCam) => {
    const sg = stage.current;
    if (!sg || !replayable || machine.state.phase !== "READY" || replayingRef.current || pausedRef.current || presentingRef.current || overCardRef.current) return;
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

  /* ------------------------------------------------------------ theatre / full screen */

  const exitImm = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    setImm(false);
  }, []);
  const enterImm = useCallback(() => {
    setImm(true);
    setSettingsOpen(false);
    setImmOffer(false);
    try { localStorage.setItem(IMM_OFFER_KEY, "1"); } catch { /* not remembered */ }
    const el = rootRef.current;
    // Real full screen where the browser allows it (desktop, Android); otherwise the fixed full-viewport layer.
    if (el && document.fullscreenEnabled && !document.fullscreenElement) void el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  }, []);
  const toggleImm = useCallback(() => { if (imm) exitImm(); else enterImm(); }, [imm, enterImm, exitImm]);
  const toggleTheatre = useCallback(() => {
    setTheatre((t) => {
      try { localStorage.setItem(THEATRE_KEY, t ? "0" : "1"); } catch { /* not remembered */ }
      return !t;
    });
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is browser-only; read after hydration
  useEffect(() => { try { setTheatre(localStorage.getItem(THEATRE_KEY) === "1"); } catch { /* default off */ } }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is browser-only; read after hydration
  useEffect(() => { try { setAutoMode(localStorage.getItem(BAT_MODE_KEY) !== "manual"); } catch { /* default auto */ } }, []);
  const changeBatMode = useCallback((on: boolean) => {
    setAutoMode(on);
    try { localStorage.setItem(BAT_MODE_KEY, on ? "auto" : "manual"); } catch { /* not remembered */ }
  }, []);
  // The browser left full screen (Esc, gesture): leave the immersive layer too.
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement) setImm(false); };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  // Immersive layer: no page scroll / overscroll bounce behind it (iOS fallback); restored on exit.
  useEffect(() => {
    if (!imm) return;
    const h = document.documentElement, b = document.body;
    const prev = [h.style.overflow, b.style.overflow, b.style.overscrollBehavior];
    const y = window.scrollY;
    h.style.overflow = "hidden"; b.style.overflow = "hidden"; b.style.overscrollBehavior = "none";
    // Leaving restores the page exactly where it was.
    return () => { h.style.overflow = prev[0]; b.style.overflow = prev[1]; b.style.overscrollBehavior = prev[2]; requestAnimationFrame(() => window.scrollTo({ top: y })); };
  }, [imm]);
  useEffect(() => () => { if (document.fullscreenElement && document.fullscreenElement === rootRef.current) void document.exitFullscreen().catch(() => {}); }, []);
  // Phones: offer full screen once when play starts (dismissible, remembered on this device).
  const playing = st?.phase === "PLAY";
  useEffect(() => {
    if (!playing) return;
    let seen = true;
    try { seen = localStorage.getItem(IMM_OFFER_KEY) === "1"; } catch { /* treat as seen */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- device check (matchMedia) after hydration
    if (!seen && window.matchMedia("(max-width: 767px), (max-height: 520px)").matches && window.matchMedia("(pointer: coarse)").matches) setImmOffer(true);
  }, [playing]);
  const dismissImmOffer = useCallback(() => {
    setImmOffer(false);
    try { localStorage.setItem(IMM_OFFER_KEY, "1"); } catch { /* not remembered */ }
  }, []);

  const closeInterlude = useCallback(() => {
    stage.current?.endPresentation("exit");
    setInterlude(null);
  }, []);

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
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || confirmSim || keysOpen || sheetOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = truth.current;
      const p = s?.pending;
      const action = e.code === "Space" || e.key === "Enter";
      const k = e.key.toLowerCase();
      // The graphics popover is open: Escape closes it; action keys never start a ball behind it.
      if (settingsOpen) { if (e.key === "Escape") { e.preventDefault(); setSettingsOpen(false); } else if (action) e.preventDefault(); return; }
      // Held keys auto-repeat: only a fresh press may face / swing / bowl.
      if (e.repeat) { if (action) e.preventDefault(); return; }
      // Innings break card: Space / Enter continue (it never starts the next ball – that needs a fresh press).
      if (interlude) {
        if (action) { e.preventDefault(); skipGuard.current = performance.now() + 650; closeInterlude(); }
        return;
      }
      if (k === "f" && s && (s.phase === "PLAY" || s.phase === "DONE")) { e.preventDefault(); toggleImm(); return; }
      if (k === "t" && s && (s.phase === "PLAY" || s.phase === "DONE") && !imm && window.matchMedia("(min-width: 1024px)").matches) { e.preventDefault(); toggleTheatre(); return; }
      if (k === "p" && s && s.phase === "PLAY") { e.preventDefault(); togglePause(); return; }
      if (pausedRef.current) { if (action) e.preventDefault(); return; }
      // A presentation (toss, walk-out, innings break, winning moment): any input only skips it.
      if (presentingRef.current) {
        if (action || k === "s" || e.key === "Escape") { e.preventDefault(); skipPresentation(); }
        return;
      }
      if (k === "c") { const i = MATCH_CAMERAS.indexOf(prefs.matchCamera); setCamera(MATCH_CAMERAS[(i + 1) % MATCH_CAMERAS.length]); return; }
      const phase = machine.state.phase;
      // End-of-over card: Space / Enter / Escape continue (never the next ball – that needs a fresh press). While the
      // user picks the next bowler the card just points at the picker (Escape hides it).
      const oc = overCardRef.current;
      if (oc && phase === "READY" && (action || e.key === "Escape")) {
        e.preventDefault();
        if (!oc.needPick || e.key === "Escape") { skipGuard.current = performance.now() + 650; closeOverCard(); }
        return;
      }
      // Any input during an outcome sequence / replay / highlights only skips it – never a new ball.
      if (replayingRef.current || simming || phase === "OUTCOME_ANIMATION" || phase === "DELIVERY_COMPLETE") {
        if (action || k === "s" || e.key === "Escape") { e.preventDefault(); if (replayingRef.current) backToLive(); else skip(); }
        return;
      }
      if (k === "s" && stage.current?.busy()) { skip(); return; }
      // Full-screen layer without the Fullscreen API (iOS): Escape leaves it (the browser handles the real one).
      if (e.key === "Escape" && imm && !document.fullscreenElement) { exitImm(); return; }
      // v5 DRS: R = review, A / Enter = accept the on-field decision.
      if (p?.kind === "REVIEW") {
        if (phase !== "READY") return;
        if (k === "r") { e.preventDefault(); void answerReview(true); }
        else if (k === "a" || e.key === "Enter") { e.preventDefault(); void answerReview(false); }
        else if (action) e.preventDefault();
        return;
      }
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
        if (s.v >= 3 && k === "m" && phase !== "SUBMITTING") { changeBatMode(!autoMode); return; }
        // v5: footwork (Q W E D) and running call (Z X V) – sticky, changeable until the shot is played.
        if (s.v >= 5 && (phase === "READY" || batPhaseOf(machine.state) === "incoming")) {
          if (FOOT_KEYS[k]) { setFoot(FOOT_KEYS[k]); return; }
          if (RUN_KEYS[k]) { setRunCall(RUN_KEYS[k]); return; }
        }
        if (s.v >= 3 && autoMode) {
          // Auto shot: 1–4 = Defend / Rotate / Attack / Loft; while the ball is coming the key swings at once.
          const ii = ["1", "2", "3", "4"].indexOf(e.key);
          if (ii >= 0) {
            setIntent(BAT_INTENTS[ii]);
            if (machine.state.phase === "BALL_IN_FLIGHT") void swing({ intent: BAT_INTENTS[ii] }); // run-up: just picks it
            return;
          }
        } else {
          const shots = s.v >= 3 ? SHOTS_V3 : SHOTS;
          const si = shots.findIndex((x) => x.key === e.key);
          if (si >= 0) { setShot(shots[si].id); return; }
        }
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
      if (s.v >= 3 && (p.kind === "BOWL" || p.kind === "BOWLER") && phase === "READY" && k === "g") {
        const cur = currentInnings(s);
        if (cur && cur.bowlingTeam === userTeam) setField(FIELD_PRESETS[((FIELD_PRESETS as readonly FieldPreset[]).indexOf(cur.field ?? "balanced") + 1) % FIELD_PRESETS.length]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [machine, face, swing, startBowl, line, interlude, confirmSim, keysOpen, sheetOpen, L, setField, userTeam, togglePause, skip, backToLive, startReplay, simming, prefs.matchCamera, setCamera, settingsOpen, closeInterlude, toggleImm, toggleTheatre, exitImm, imm, skipPresentation, autoMode, changeBatMode, closeOverCard, answerReview]);

  const onStageTap = () => {
    if (pausedRef.current) return;
    if (presentingRef.current) { skipPresentation(); return; }
    const ph = machine.state.phase;
    if (replayingRef.current) { skipGuard.current = performance.now() + 650; backToLive(); return; }
    if (simming || ph === "OUTCOME_ANIMATION" || ph === "DELIVERY_COMPLETE") { skip(); return; }
    if (performance.now() < skipGuard.current) return;
    const oc = overCardRef.current;
    if (oc && !oc.needPick && ph === "READY") { skipGuard.current = performance.now() + 650; closeOverCard(); return; }
    const p = truth.current?.pending;
    if (p?.kind !== "BAT") return;
    if (ph === "READY") face();
    else if (batPhaseOf(machine.state) === "incoming") void swing();
  };

  /* ------------------------------------------------------------ match end: result, PoTM, trophy (final) */

  const done = st?.phase === "DONE";
  /** Competition named on the champions graphic: the tournament / season label, never a hard-coded league name. */
  const competition = meta.competition ?? (headerInfo?.back && headerInfo.back.label !== "Season" ? headerInfo.back.label : L.league.name);
  // Winning moment (batters celebrate, fielders walk off, crowd swell) before the result card. Skippable.
  const celebrated = useRef(false);
  useEffect(() => {
    if (!celebrating || celebrated.current || !st?.result) return;
    celebrated.current = true;
    let fired = false;
    const r = st.result;
    const last = st.innings[st.innings.length - 1];
    const ball = last?.balls.at(-1);
    if (!r.winner || !last) return; // (a tie never starts a celebration – see commit)
    const ctx = sceneContextFor(st, last, ball) ?? undefined;
    const resultText = (scard?.result?.text ?? "").replace(L.teamName(r.winner), L.teamShort(r.winner)).toUpperCase();
    // Let the final ball's sequence settle first (the commit happens right after it).
    const t = window.setTimeout(() => {
      fired = true;
      void present({ kind: "matchWin", o: { winner: r.winner === last.battingTeam ? "batting" : "bowling", context: ctx, battingTeam: presentTeam(st, last.battingTeam), bowlingTeam: presentTeam(st, last.bowlingTeam), resultText } })
        .finally(() => setCelebrating(false));
    }, 300);
    return () => { window.clearTimeout(t); if (!fired) celebrated.current = false; };
  }, [celebrating, st, L, present, scard, presentTeam]);
  // Final: the trophy ceremony after the winning moment.
  useEffect(() => {
    if (!done || !st?.result || trophyShown.current || stageMode !== "3d" || celebrating) return;
    if (!meta.final || !st.result.winner) return;
    trophyShown.current = true;
    const winner = st.result.winner;
    const t = window.setTimeout(() => {
      const team = presentTeam(st, winner);
      const ok = stage.current?.presentTrophy({ kit: team.kit, playerIds: st.xi[winner]?.players ?? [], players: team.players, captainId: team.captainId, teamName: L.teamName(winner) });
      if (ok) { setTrophyOn(true); pushBanner("result", L.teamName(winner), `${competition} champions`, 5000, winner); }
    }, celebrated.current ? 1200 : 4500);
    return () => window.clearTimeout(t);
  }, [done, st, stageMode, meta.final, L, pushBanner, celebrating, competition, presentTeam]);

  // Pre-match: an establishing shot of the stadium behind the toss / XI panels; the toss in 3D once it's known;
  // the walk-out before the first ball; an aerial innings-break moment. All skippable, all purely visual.
  const prePhase = !st || st.phase === "TOSS" || st.phase === "DECIDE" || st.phase === "XI";
  const home = st?.config.home ?? meta.home, away = st?.config.away ?? meta.away;
  const condKey = conditions ? `${conditions.pitch}|${conditions.weather}|${conditions.night}` : "";
  useEffect(() => {
    // Establishing shot behind the toss call, and again behind the XI picker (after the toss moment).
    if (stageMode !== "3d" || !prePhase || presentingRef.current) return;
    if (st?.toss && st.phase !== "XI") return;
    void stage.current?.present({ kind: "preMatch", o: { teams: { batting: kitOf(L.team(home)), bowling: kitOf(L.team(away)) }, ...(conditions ? { conditions: { pitch: conditions.pitch, weather: conditions.weather, night: conditions.night } } : {}) } });
    // Re-run on the phase / conditions, not on every state object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageMode, prePhase, st?.phase, condKey, home, away, tossShown, tossAck]);
  useEffect(() => {
    if (stageMode !== "3d" || tossShown || !st?.toss) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot presentation trigger
    setTossShown(true);
    const tw = st.toss;
    const other = st.config.home === userTeam ? st.config.away : st.config.home;
    void present({ kind: "toss", o: { callerTeam: presentTeam(st, userTeam), otherTeam: presentTeam(st, other), call: tw.call, result: tw.coin, winnerChoice: tw.decision ?? null } });
  }, [stageMode, tossShown, st, present, presentTeam, userTeam]);
  const walked = useRef(!!initial && initial.innings.some((i) => i.balls.length > 0));
  useEffect(() => {
    if (walked.current || stageMode !== "3d" || !st || st.phase !== "PLAY" || !tossAck) return;
    const first = st.innings[0];
    if (!first || first.balls.length > 0 || st.innings.length > 1) { walked.current = true; return; }
    const ctx = idleContext(st, first);
    if (!ctx) return;
    walked.current = true;
    // The walk-out ends in the pre-ball tableau: leave the presentation so the score bug comes back.
    void present({ kind: "walkout", o: { battingTeam: presentTeam(st, first.battingTeam), bowlingTeam: presentTeam(st, first.bowlingTeam), context: ctx } })
      .then(() => { if (!presentingRef.current) stage.current?.endPresentation("exit"); });
  }, [stageMode, st, tossAck, present, presentTeam]);
  // Breaks and the winning moment happen on the stage: make sure it's on screen (phones scroll the dock).
  useEffect(() => { if (interlude || celebrating) revealStage(); }, [interlude, celebrating, revealStage]);
  useEffect(() => {
    if (!interlude || !st) return;
    const cur = currentInnings(st);
    const prevInn = st.innings[interlude.from];
    if (!cur || !prevInn) return;
    void present({ kind: "inningsBreak", o: {
      battingTeam: presentTeam(st, prevInn.battingTeam), bowlingTeam: presentTeam(st, prevInn.bowlingTeam),
      context: sceneContextFor(st, prevInn, prevInn.balls.at(-1)) ?? undefined,
      scoreText: `${L.teamShort(prevInn.battingTeam)} ${prevInn.runs}/${prevInn.wickets} (${oversString(prevInn.legal)})`,
      targetText: cur.target !== null ? `TARGET ${cur.target}` : undefined,
    } });
    // Only when a break starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interlude]);

  // HUD safe area: tell the scene how much of the stage the score bug (bottom), toolbar (top) and an overlaid side
  // panel (right) cover, so it frames the action clear of them.
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const box = stageBox.current?.getBoundingClientRect();
        if (!box || !box.height) return;
        const bar = barRef.current?.getBoundingClientRect();
        const bottom = bar && bar.height ? Math.max(0, Math.round(box.bottom - bar.top)) : 0;
        const a = asideRef.current?.getBoundingClientRect();
        const overlaid = !!a && a.width > 0 && a.left > box.left + box.width * 0.4 && a.left < box.right - 8 && a.top < box.bottom && a.bottom > box.top;
        const right = overlaid ? Math.round(box.right - a!.left) : 0;
        void right; // the scene frames vertically only; an overlaid panel is kept narrow instead
        stage.current?.setSafeArea({ top: 56, bottom });
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [stageBox.current, barRef.current, asideRef.current]) if (el) ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [stageMode, imm, theatre, drawer, st?.phase, inn?.index, trophyOn, interlude]);

  // XI confirmed (the long picker is gone): bring the match header + stage back to the top of the screen.
  const wasPre = useRef(prePhase);
  useEffect(() => {
    if (wasPre.current && !prePhase && !imm) {
      const r = rootRef.current?.getBoundingClientRect();
      if (r && (r.top < 0 || r.top > 160)) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 72) });
    }
    wasPre.current = prePhase;
  }, [prePhase, imm]);

  // Replay progress (thin bar in the replay controls).
  useEffect(() => {
    if (!replaying) return;
    let raf = 0;
    const tick = () => { setReplayProg(stage.current?.replayProgress() ?? 0); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [replaying]);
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
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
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

  // Pre-match (toss / decide / XI) is presented over the stadium: the same stage instance stays mounted into play.
  const tossStage = !st || st.phase === "TOSS" || st.phase === "DECIDE" || (st.phase === "XI" && !tossAck);
  const xiStage = !tossStage && st?.phase === "XI";
  const preLayout = tossStage || xiStage;
  const canImm = !preLayout;

  const userBatting = inn?.battingTeam === userTeam;
  const striker = inn ? L.player(inn.striker) : undefined;
  const firstInn = st?.innings[0] ?? null;
  const initialTeams: SceneTeams = st && firstInn ? teamsFor(st, inn ?? firstInn) : { batting: kitOf(L.team(meta.home)), bowling: kitOf(L.team(meta.away)) };
  const inputsLocked = paused || replaying || stageMode === "loading" || !!presenting || !!interlude;
  const canSim = !done && !!pending && ["BOWLER", "BAT", "BOWL"].includes(pending.kind);
  const simDisabled = busy || batPhase !== "ready" || metering || bowlSent || inputsLocked;
  const showBar = !!inn && !preLayout && !interlude && !trophyOn && !hudHidden && !overCard;

  const TABS = { commentary: { label: "Commentary", Icon: MessageSquareText }, scorecard: { label: "Scorecard", Icon: ListOrdered }, chart: { label: "Worm & Manhattan", Icon: BarChart3 }, field: { label: "Field", Icon: Target } } as const;
  const tabIds = ["commentary", "scorecard", "chart", ...(v3 && inn && !done ? ["field" as const] : [])] as const;
  const tabsBody = (sfx: string) => (
    <>
      <div role="tablist" aria-label="Match details" className="flex gap-1 overflow-x-auto rounded-md border border-line bg-bg/60 p-1 scrollbar-thin">
        {tabIds.map((t) => {
          const { label, Icon } = TABS[t];
          return (
            <button key={t} id={`tab-${t}${sfx}`} role="tab" aria-selected={tab === t} aria-controls={`match-tabpanel${sfx}`} onClick={() => setTab(t)}
              className={cn("flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors", tab === t ? "bg-accent text-accent-ink" : "text-muted hover:bg-white/5 hover:text-fg")}>
              <Icon className="h-4 w-4" aria-hidden />{label}
            </button>
          );
        })}
      </div>
      <div id={`match-tabpanel${sfx}`} role="tabpanel" aria-labelledby={`tab-${tab}${sfx}`} className={cn("mt-3", tab === "commentary" && "max-h-[440px] overflow-y-auto pr-1 scrollbar-thin")}>
        {tab === "commentary" && <Commentary items={feed} />}
        {tab === "scorecard" && scard && <ScorecardView key={scard.innings.length + scard.superOvers.length} card={scard} highlightTeam={userTeam} reviews={reviewLog} />}
        {tab === "chart" && scard && st && <RunChart innings={scard.innings} maxOvers={st.config.overs} />}
        {tab === "field" && v3 && inn && st && !done && (
          <FieldPanel
            key={`${inn.index}-${inn.bowlingTeam === userTeam}`}
            inn={inn} overs={st.config.overs} editable={inn.bowlingTeam === userTeam && pending?.kind !== "BAT"} busy={busy || metering || bowlSent || inputsLocked}
            leftHanded={striker?.bat === "L"} onSet={setField}
          />
        )}
      </div>
    </>
  );
  const tabs = !preLayout && (
    <section ref={tabsRef} inert={paused || undefined} className="mc-hide-imm scroll-mt-20 rounded-md border border-line bg-card p-2.5 sm:p-4 [@media(orientation:landscape)_and_(max-height:520px)]:hidden" aria-label="Match details">
      {tabsBody("")}
    </section>
  );
  const openScorecard = () => {
    setTab("scorecard");
    if (imm || window.matchMedia("(orientation: landscape) and (max-height: 520px)").matches) { setSheetOpen(true); return; }
    tabsRef.current?.scrollIntoView({ behavior: fx.reducedMotion ? "auto" : "smooth", block: "start" });
  };

  const toolbar = (
    <div inert={paused || undefined} className="mc-shift absolute right-2 top-2 z-30 flex items-start gap-1.5 sm:right-3 sm:top-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)]" data-testid="stage-toolbar">
      {stageMode === "3d" && !preLayout && (
        <ChoiceMenu label="Camera" tip="Camera (C)" icon={<Video className="h-4 w-4" aria-hidden />} value={prefs.matchCamera} onChange={setCamera}
          items={MATCH_CAMERAS.map((c) => ({ id: c, label: CAM_LABEL[c] }))} />
      )}
      {!done && !preLayout && (
        <IconButton label={paused ? "Resume (P)" : "Pause (P)"} aria-pressed={paused} onClick={togglePause} active={paused}>
          {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
        </IconButton>
      )}
      <IconButton label="Graphics and audio" tip="Graphics & audio" align="end" aria-expanded={settingsOpen} active={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
        <Settings2 className="h-4 w-4" aria-hidden />
      </IconButton>
      {canImm && !imm && (
        <span className="hidden lg:block">
          <IconButton label={theatre ? "Exit theatre mode (T)" : "Theatre mode (T)"} align="end" aria-pressed={theatre} active={theatre} onClick={toggleTheatre} data-testid="theatre-toggle">
            <RectangleHorizontal className="h-4 w-4" aria-hidden />
          </IconButton>
        </span>
      )}
      {canImm && (
        <IconButton label={imm ? "Exit full screen (F)" : "Full screen (F)"} align="end" aria-pressed={imm} active={imm} onClick={toggleImm} data-testid="fullscreen-toggle">
          {imm ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
        </IconButton>
      )}
      {canImm && (imm || theatre) && (
        <span className="mc-drawer-btn">
          <IconButton label={drawer ? "Hide side panel" : "Show side panel"} align="end" aria-pressed={drawer} onClick={() => setDrawer((d) => !d)} data-testid="drawer-toggle">
            {drawer ? <PanelRightClose className="h-4 w-4" aria-hidden /> : <PanelRightOpen className="h-4 w-4" aria-hidden />}
          </IconButton>
        </span>
      )}
      {canImm && (
        <div className={cn("hidden [@media(orientation:landscape)_and_(max-height:520px)]:block", imm && "!block")}>
          <IconButton label="Match details" align="end" onClick={() => setSheetOpen(true)}><PanelBottomOpen className="h-4 w-4" aria-hidden /></IconButton>
        </div>
      )}
      {settingsOpen && (
        <SettingsPopover onClose={() => setSettingsOpen(false)}>
          <div className="flex items-center justify-between"><b className="font-display">Graphics &amp; audio</b><button type="button" onClick={() => setSettingsOpen(false)} className="grid h-9 w-9 place-items-center rounded-md text-muted hover:bg-white/5 hover:text-fg" aria-label="Close"><X className="h-4 w-4" /></button></div>
          {stageMode === "3d" && (
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Graphics quality</div>
              <div role="radiogroup" aria-label="Graphics quality" className="grid grid-cols-4 gap-1 rounded-md border border-line bg-bg/60 p-1">
                {(["auto", "high", "medium", "low"] as const).map((q) => (
                  <button key={q} type="button" role="radio" aria-checked={prefs.matchQuality === q} onClick={() => setQuality(q)} title={q === "auto" ? "Adapts to this device" : undefined}
                    className={cn("h-9 rounded-md text-xs font-semibold capitalize", prefs.matchQuality === q ? "bg-accent text-accent-ink" : "text-muted hover:bg-white/5 hover:text-fg")}>{q}</button>
                ))}
              </div>
              {prefs.matchQuality === "auto" && <p className="mt-1 text-[11px] text-muted">Auto starts from this device&apos;s tier and steps down if frames run slow.</p>}
            </div>
          )}
          {([["matchCrowd", "Crowd"], ["matchEffects", "Effects"], ["matchCommentary", "Commentary voice"]] as const).map(([key, label]) => (
            <label key={key} className="block">
              <span className="mb-1 flex justify-between text-xs text-muted"><span>{label}</span><span className="tabular-nums">{Math.round(prefs[key] * 100)}%</span></span>
              <input type="range" min={0} max={100} step={5} value={Math.round(prefs[key] * 100)} aria-label={`${label} volume`} disabled={key === "matchCommentary" && !prefs.matchSpeech}
                onChange={(e) => preferences.set({ [key]: Number(e.target.value) / 100 })} className="w-full accent-[#ffb000] disabled:opacity-40" />
            </label>
          ))}
          <label className="flex min-h-9 items-center justify-between gap-2 text-xs"><span>Read commentary aloud <span className="text-muted">(browser voice)</span></span>
            <input type="checkbox" checked={prefs.matchSpeech} onChange={(e) => preferences.set({ matchSpeech: e.target.checked })} className="h-5 w-5 accent-[#ffb000]" />
          </label>
          <label className="flex min-h-9 items-center justify-between gap-2 text-xs"><span>3D highlights when simulating</span>
            <input type="checkbox" checked={prefs.matchSimHighlights} onChange={(e) => preferences.set({ matchSimHighlights: e.target.checked })} className="h-5 w-5 accent-[#ffb000]" />
          </label>
          <p className="text-[11px] text-muted">Site-wide mute and master volume still apply. Saved on this device.</p>
        </SettingsPopover>
      )}
    </div>
  );

  const speedText = (x: number) => (x === 1 ? "1×" : x === 0.5 ? "½×" : "¼×");
  const replaySting = stageMode === "3d" && replaying && (
    <div className="pn-wipe pointer-events-none absolute left-2 top-2 z-30 flex items-stretch overflow-hidden rounded-md shadow-lg sm:left-3 sm:top-3" data-testid="replay-sting">
      <span className="flex items-center gap-1.5 bg-danger px-2.5 font-display text-sm font-bold italic tracking-wide text-white"><span className="pn-live h-1.5 w-1.5 rounded-full bg-white" aria-hidden />REPLAY</span>
      <span className="bg-[#111111]/90 px-2.5 py-1 text-[11px] font-semibold text-white/85">{speedText(replaySpeed)} · {REPLAY_CAMS.find((c) => c.id === replayCam)?.label ?? "Director"}</span>
    </div>
  );
  const replayBar = stageMode === "3d" && !paused && !presenting && !reviewPending && !overCard && (replaying || (replayable && dl.phase === "READY" && !simming)) && (
    <div className="pn-rise pointer-events-auto relative flex items-center gap-0.5 overflow-visible rounded-md border border-white/10 bg-[#111111]/85 p-1 text-white shadow-lg" data-testid={replaying ? "replay-controls" : "replay-bar"}>
      {replaying ? (
        <button type="button" onClick={backToLive} className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-danger px-3 text-xs font-bold hover:brightness-110 max-sm:h-11" data-testid="back-to-live">
          <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />Back to live
        </button>
      ) : (
        <button type="button" onClick={() => void startReplay()} className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-white/10 px-3 text-xs font-bold hover:bg-white/15 max-sm:h-11" aria-label="Replay the last ball (R)">
          <Repeat2 className="h-4 w-4" aria-hidden />Replay
        </button>
      )}
      <div role="radiogroup" aria-label="Replay speed" className="flex">
        {[0.25, 0.5, 1].map((x) => (
          <button key={x} type="button" role="radio" aria-checked={replaySpeed === x} onClick={() => changeReplay(x, replayCam)}
            className={cn("h-9 min-w-9 rounded-md px-2 text-xs font-bold tabular-nums max-sm:h-11 max-sm:min-w-10", replaySpeed === x ? "bg-accent text-accent-ink" : "text-white/70 hover:bg-white/10")}>{speedText(x)}</button>
        ))}
      </div>
      <ChoiceMenu label="Replay camera" icon={<Video className="h-4 w-4" aria-hidden />} variant="bar" up value={replayCam} onChange={(c) => changeReplay(replaySpeed, c)}
        items={REPLAY_CAMS.map((c) => ({ id: c.id, label: c.label }))} />
      {replaying && (
        <div className="absolute inset-x-2 bottom-0 h-0.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Replay progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(replayProg * 100)} data-testid="replay-progress">
          <div className="h-full bg-danger" style={{ width: `${replayProg * 100}%` }} />
        </div>
      )}
    </div>
  );
  const skipCls = "pn-rise pointer-events-auto flex h-10 items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 bg-[#111111]/80 px-3 text-xs font-bold text-white hover:bg-[#111111] max-sm:h-11";
  const skipBtn = presenting ? (
    <button type="button" onClick={skipPresentation} className={skipCls} aria-label="Skip (S)" data-testid="skip-presentation">
      <SkipForward className="h-4 w-4" aria-hidden />Skip
    </button>
  ) : animating && !replaying && stageMode === "3d" && !simming && (
    <button type="button" onClick={skip} className={skipCls} aria-label="Skip (S)" data-testid="skip-sequence">
      <SkipForward className="h-4 w-4" aria-hidden />Skip
    </button>
  );

  // Lower row (card · timing · speed gun / skip / replay) stacked on the score bug: overlays never overlap.
  const lower = (
    <div ref={lowerRef} inert={paused || undefined} className="mc-shift pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-col gap-2 sm:inset-x-3 sm:bottom-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)]">
      <div className="flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-end"><PlayerCardView c={card} /></div>
        <div className="flex shrink-0 flex-col items-center gap-1"><ShotNoteChip n={shotNote} /><TimingChip t={timingChip} /></div>
        <div className="flex min-w-0 flex-1 flex-col items-end gap-2">
          <SpeedGun d={overCard ? null : gun} />
          {skipBtn}
          {replayBar}
        </div>
      </div>
      {inn && showBar && (
        <div ref={barRef} className="@container">
          <div className="hidden [@media(min-width:640px)_and_(min-height:521px)]:block [@media(min-width:640px)_and_(orientation:portrait)]:block"><ScoreBar inn={inn} card={innCard} userTeam={userTeam} result={done ? scard?.result?.text : null} /></div>
          {/* Compact bug on phones, including phone landscape where the stage is only ~500px wide. */}
          <div className="[@media(min-width:640px)_and_(min-height:521px)]:hidden [@media(min-width:640px)_and_(orientation:portrait)]:hidden"><ScoreBar inn={inn} card={innCard} userTeam={userTeam} compact result={done ? scard?.result?.text : null} /></div>
        </div>
      )}
    </div>
  );

  const tossOverlay = tossStage && presenting !== "toss" && (
    <div className="absolute inset-0 z-30 flex overflow-y-auto overscroll-contain bg-[linear-gradient(180deg,rgb(11_11_11/0.25),rgb(11_11_11/0.55)_55%,rgb(11_11_11/0.8))] p-3 pt-14 sm:p-6 [@media(max-height:520px)]:p-2 [@media(max-height:520px)]:pr-16" data-testid="toss-overlay">
      <div className="pn-rise m-auto w-full max-w-lg rounded-md border border-white/10 bg-[#111111]/80 p-4 text-white shadow-[var(--shadow-float)] sm:p-6 [@media(max-height:520px)]:p-3">
        {!st || st.phase === "TOSS" ? (
          <TossCallPanel compact home={st?.config.home ?? meta.home} away={st?.config.away ?? meta.away} busy={busy} onCall={(c) => { leagueSfx.coin(); void simple({ type: "TOSS", call: c }); }} />
        ) : st.toss ? (
          <TossResultPanel compact toss={st.toss} userTeam={userTeam} mustDecide={st.phase === "DECIDE"} busy={busy} onDecide={(c) => { setTossAck(true); void simple({ type: "DECIDE", choice: c }); }} onContinue={() => setTossAck(true)} />
        ) : null}
        {conditions && <div className="mt-4 flex justify-center [@media(max-height:520px)]:mt-2"><ConditionsChip c={conditions} /></div>}
      </div>
    </div>
  );
  const xiCaption = xiStage && (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#0b0b0b]/90 to-transparent px-4 pb-3 pt-10 text-white">
      <div className="text-[10px] font-bold uppercase tracking-wide text-info">Pre-match</div>
      <div className="font-display text-lg font-bold leading-tight sm:text-xl">{pending?.kind === "XI" ? "Pick your playing XI" : "Teams are being named…"}</div>
      {st?.toss && <p className="mt-0.5 text-xs text-white/75">{st.toss.winner === userTeam ? "You" : L.teamName(st.toss.winner)} won the toss and chose to <b className="text-white">{st.toss.decision}</b> first.</p>}
    </div>
  );

  const prevCard = interlude && scard ? [...scard.innings, ...scard.superOvers].find((c) => c.index === interlude.from) : undefined;
  // Innings break: a compact card over the 3D moment (not a modal), so the TARGET sting above it stays visible.
  const breakCard = interlude && prevCard && inn && (
    <div className="mc-shift absolute inset-x-0 bottom-2 z-30 flex justify-center px-2 sm:bottom-3 [@media(orientation:landscape)_and_(max-height:520px)]:right-[calc(min(42vw,340px)+0.5rem)]" role="region" aria-labelledby="break-title" data-testid="innings-break">
      <div className="pn-rise w-full max-w-md overflow-hidden rounded-md border border-white/10 bg-[#111111]/88 text-white shadow-[var(--shadow-float)]">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3.5 py-2">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wide text-info">{interlude.kind === "super" ? "Super over" : `End of the ${prevCard.index === 0 ? "1st" : "2nd"} innings`}</div>
            <h2 id="break-title" className="font-display text-base font-bold leading-tight">{interlude.kind === "super" ? (inn.superOver === 1 && prevCard.superOver === 0 ? "It's a tie! Super Over" : `Super Over ${inn.superOver}`) : "Innings break"}</h2>
          </div>
          <span className="flex shrink-0 items-center gap-1.5 font-display text-xl font-bold tabular-nums"><Crest teamId={prevCard.battingTeam} size={22} />{prevCard.runs}/{prevCard.wickets} <span className="text-xs font-medium text-white/60">({prevCard.overs})</span></span>
        </div>
        <div className="space-y-2 px-3.5 py-2.5 text-[13px] sm:text-sm">
          <div className="flex items-center gap-2 text-[12px] text-white/80" data-testid="break-swap" aria-label={`Change of innings: ${L.teamName(inn.battingTeam)} bat, ${L.teamName(inn.bowlingTeam)} take the field`}>
            <span className="flex min-w-0 items-center gap-1.5"><Crest teamId={inn.battingTeam} size={18} /><b className="text-white">{L.teamShort(inn.battingTeam)}</b> to bat</span>
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden />
            <span className="flex min-w-0 items-center gap-1.5"><Crest teamId={inn.bowlingTeam} size={18} /><b className="text-white">{L.teamShort(inn.bowlingTeam)}</b> in the field</span>
          </div>
          {inn.target !== null ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-white/80"><b className="text-white">{L.teamShort(inn.battingTeam)}</b> need <b className="tabular-nums text-white">{inn.target}</b> from <span className="tabular-nums">{inn.maxOvers * 6}</span> balls{inn.superOver ? ` · ${inn.maxWickets} wkts` : ""}{!inn.superOver && <span className="whitespace-nowrap text-white/60"> · RRR {(inn.target / inn.maxOvers).toFixed(2)}</span>}</div>
              <div className="shrink-0 rounded-md border border-info/40 bg-info/15 px-2 py-0.5 text-right"><div className="text-[9px] font-bold uppercase tracking-wide text-info">Target</div><div className="font-display text-2xl font-bold leading-none tabular-nums">{inn.target}</div></div>
            </div>
          ) : <p className="text-white/80">{L.teamName(inn.battingTeam)} bat first in Super Over {inn.superOver}.</p>}
          <p className="text-xs text-white/65 max-sm:hidden">{inn.battingTeam === userTeam ? "You're batting next." : "You're in the field next."}{inn.superOver > 0 && " The AI picks the three super-over batters; you choose the bowler when you're in the field."}</p>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3.5 py-2">
          <span className="text-xs text-white/60 sm:hidden">{inn.battingTeam === userTeam ? "You bat next" : "You field next"}</span>
          <span className="max-sm:hidden" />
          <Button size="sm" onClick={closeInterlude} autoFocus data-testid="break-continue" className="max-sm:h-11">{inn.battingTeam === userTeam ? "Pad up" : "Take the field"}<Kbd className="ml-1 border-white/25 bg-white/15 text-white max-lg:hidden">Enter</Kbd></Button>
        </div>
      </div>
    </div>
  );

  const immOfferCard = immOffer && !imm && !preLayout && (
    <div className="absolute inset-x-3 top-16 z-30 flex justify-center" data-testid="fullscreen-offer">
      <div className="pn-rise flex w-full max-w-sm items-center gap-2 rounded-md border border-white/10 bg-[#111111]/90 p-2 pl-3 text-sm text-white shadow-[var(--shadow-float)]">
        <Maximize2 className="h-4 w-4 shrink-0 text-info" aria-hidden />
        <span className="min-w-0 flex-1 font-semibold">Play in full screen?</span>
        <Button size="sm" onClick={enterImm} className="h-11">Full screen</Button>
        <Button size="sm" variant="ghost" onClick={dismissImmOffer} className="h-11">Not now</Button>
      </div>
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
      onPresentation={(e) => setHudHidden(e.phase !== "exit" && e.hudHidden)}
      onTap={onStageTap}
      label={preLayout ? "Stadium view" : pending?.kind === "BAT" ? "Match view – tap to face the ball, tap again to swing, tap during a replay or outcome to skip" : "Match view – tap to skip an outcome or replay"}
      className={cn(
        "mc-stage h-[54svh] min-h-[300px] rounded-md border border-line shadow-[var(--shadow-float)] sm:aspect-video sm:h-auto sm:min-h-0 lg:max-h-[74vh]",
        xiStage && "max-sm:h-[30svh] max-sm:min-h-[200px] sm:aspect-[21/9] lg:max-h-[42vh]",
        // Phone landscape before play: the stage fits between the site header and the bottom nav.
        tossStage && "[@media(orientation:landscape)_and_(max-height:520px)]:aspect-auto [@media(orientation:landscape)_and_(max-height:520px)]:h-[calc(100dvh-8.5rem)] [@media(orientation:landscape)_and_(max-height:520px)]:min-h-[230px]",
        !preLayout && "[@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[61] [@media(orientation:landscape)_and_(max-height:520px)]:aspect-auto [@media(orientation:landscape)_and_(max-height:520px)]:h-[100dvh] [@media(orientation:landscape)_and_(max-height:520px)]:max-h-none [@media(orientation:landscape)_and_(max-height:520px)]:rounded-none [@media(orientation:landscape)_and_(max-height:520px)]:border-0",
      )}
    >
      <EventBanner b={banner} />
      {slowServer && busy && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm" role="status">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/80 border-t-transparent" aria-hidden />Waiting for the league server…
        </div>
      )}
      {pending?.kind === "BAT" && batPhase === "incoming" && guide && <TimingGuide releaseAt={guide.releaseAt} arriveAt={guide.arriveAt} />}
      {pending?.kind === "BAT" && batPhase === "incoming" && LENGTH_CUE.includes(difficulty) && pending.delivery.extra !== "wd" && <LengthCue d={pending.delivery} />}
      {toolbar}
      {replaySting}
      {lower}
      {tossOverlay}
      {xiCaption}
      {breakCard}
      {overCard && !interlude && <OverCard c={overCard} left={overLeft} total={OVER_CARD_MS / 1000} onContinue={closeOverCard} />}
      {reviewPending && drsOpen && (
        <ReviewPrompt of={inn?.superOver ? 1 : 2} p={reviewPending} batter={playerName(reviewPending.batter)} seconds={drsLeft ?? DRS_MS / 1000} total={DRS_MS / 1000} busy={busy}
          onReview={() => void answerReview(true)} onAccept={() => void answerReview(false)} />
      )}
      {decision && <DecisionCard review={decision.review} event={decision.event} phase={decision.phase} batter={playerName(decision.review.batter)} team={decision.team} />}
      {immOfferCard}
      {simming !== null && (
        <div className={cn("absolute z-30", simming.highlight ? "inset-x-0 top-16 flex justify-center px-3" : "inset-0 grid place-items-center bg-[#0b0b0b]/70")} role="status">
          <div className="pn-rise flex max-w-full items-center gap-3 rounded-md border border-white/10 bg-[#111111]/90 px-4 py-2.5 text-sm text-white shadow-[var(--shadow-float)]">
            <FastForward className="h-4 w-4 shrink-0 text-info" aria-hidden />
            <span className="min-w-0 font-semibold">{simming.highlight ? <>Highlights <span className="font-normal text-white/75">· {simming.highlight}</span></> : <>Simulating · ball <span className="tabular-nums">{simming.ball}</span> of <span className="tabular-nums">{simming.of}</span></>}</span>
            <button type="button" onClick={() => { skipAll.current = true; stage.current?.skip(); }} className="h-9 shrink-0 whitespace-nowrap rounded-md border border-white/15 px-2.5 text-xs font-bold hover:bg-white/10 max-sm:h-11">Skip all</button>
          </div>
        </div>
      )}
      {paused && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[#0b0b0b]/80" role="dialog" aria-modal="true" aria-label="Paused" onKeyDown={(e) => { if (e.key === "Tab") { e.preventDefault(); (e.currentTarget.querySelector("[data-testid=resume]") as HTMLElement | null)?.focus(); } }}>
          <div className="pn-rise w-[min(340px,86%)] space-y-3 rounded-md border border-white/10 bg-[#111111]/90 p-5 text-center text-white shadow-[var(--shadow-float)]">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white/10"><Pause className="h-5 w-5" aria-hidden /></div>
            <div className="font-display text-2xl font-bold tracking-[0.3em]">PAUSED</div>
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
        <div className="text-[10px] font-bold uppercase tracking-wide text-info">{eyebrow}</div>
        <h2 className="font-display text-base font-bold leading-tight">{title}</h2>
      </div>
      {right && <div className="shrink-0 text-right text-[11px] leading-tight text-muted">{right}</div>}
    </div>
  );
  // v5 batting extras (footwork + running call): the dock copy, the phone-bar copy and the played-shot summary.
  const footRun = v5 && st && st.v >= 5 ? {
    extra: <FootRunControls foot={foot} run={runCall} onFoot={setFoot} onRun={setRunCall} disabled={batPhase === "sent"} />,
    barExtra: <FootRunControls bar foot={foot} run={runCall} onFoot={setFoot} onRun={setRunCall} disabled={batPhase === "sent"} />,
    summaryExtra: [foot !== "stay" ? footLabel(foot) : "", runCall !== "normal" ? runLabel(runCall) : ""].filter(Boolean).join(" · "),
  } : {};
  const controls = st && (
    <div className={cn("mc-dock rounded-md border border-line bg-card p-3 shadow-[var(--shadow-float)] sm:p-3.5", "[@media(orientation:landscape)_and_(max-height:520px)]:border-white/10 [@media(orientation:landscape)_and_(max-height:520px)]:bg-transparent [@media(orientation:landscape)_and_(max-height:520px)]:p-1.5 [@media(orientation:landscape)_and_(max-height:520px)]:shadow-none", inputsLocked && "pointer-events-none opacity-60")} aria-disabled={inputsLocked || undefined}>
      {pending?.kind === "BOWLER" && inn ? (
        <BowlerPicker st={st} inn={inn} card={innCard} eligible={pending.eligible} busy={busy} onPick={(id) => { leagueSfx.select(); void simple({ type: "BOWLER", playerId: id }); }} />
      ) : pending?.kind === "BAT" ? (
        <>
          {nextIn
            ? dockHead("Next in", nextIn, <>Bowler<br /><b className="text-[12px] text-fg">{initialsName(bowlerP?.name)}</b></>)
            : dockHead("On strike", <>{striker?.name} <span className="text-xs font-medium text-muted">{striker?.bat}HB</span></>, <>Bowler<br /><b className="text-[12px] text-fg">{initialsName(bowlerP?.name)}</b></>)}
          {v3 && autoMode
            ? <BatAutoControls hand={striker?.bat ?? "R"} intent={intent} dir={dir} phase={batPhase} wide={batPhase !== "ready" && pending.delivery.extra === "wd"} onIntent={setIntent} onIntentSwing={(it) => { setIntent(it); void swing({ intent: it }); }} onDir={setDir} onFace={face} onSwing={() => void swing()}
                modeToggle={<AutoShotToggle on onChange={changeBatMode} disabled={batPhase === "sent"} />} {...footRun} />
            : v3
            ? <BatControlsV3 hand={striker?.bat ?? "R"} shot={shotOk} dir={dir} phase={batPhase} wide={batPhase !== "ready" && pending.delivery.extra === "wd"} onShot={setShot} onDir={setDir} onFace={face} onSwing={() => void swing()}
                modeToggle={<AutoShotToggle on={false} onChange={changeBatMode} disabled={batPhase === "sent"} />} {...footRun} />
            : <BatControls hand={striker?.bat ?? "R"} shot={shotOk} dir={dir} phase={batPhase} wide={batPhase !== "ready" && pending.delivery.extra === "wd"} onShot={setShot} onDir={setDir} onFace={face} onSwing={() => void swing()} />}
        </>
      ) : pending?.kind === "BOWL" && delivery ? (
        <>
          {dockHead("You're bowling", bowlerP?.name, <>To<br /><b className="text-[12px] text-fg">{nextIn ? initialsName(nextIn) : initialsName(striker?.name)}</b> <span>{nextIn ? "" : `${striker?.bat}HB`}</span></>)}
          {plan && pending.lengths
            ? <BowlControlsV3 spin={!!bowlerP && isSpin(bowlerP)} lengths={pending.lengths} paces={pending.paces ?? []} variations={pending.variations ?? ["none"]} pick={plan} hand={striker?.bat ?? "R"} bouncerUsed={pending.bouncerUsed} freeHit={pending.freeHit} metering={metering} sent={bowlSent || busy} onPick={(x) => setBowlPick((b) => ({ ...b, ...x }))} onStart={startBowl} onLock={(a) => void lockBowl(a)}
                field={v3 && inn && inn.bowlingTeam === userTeam ? { preset: fieldNow(inn, st.config.overs).preset, onSet: setField, onCustom: customField, disabled: busy || bowlSent || inputsLocked } : undefined} />
            : <BowlControls options={pending.options} delivery={delivery} line={line} hand={striker?.bat ?? "R"} bouncerUsed={pending.bouncerUsed} freeHit={pending.freeHit} metering={metering} sent={bowlSent || busy} onDelivery={setDelivery} onLine={setLine} onStart={startBowl} onLock={(a) => void lockBowl(a)} />}
        </>
      ) : reviewPending && dl.phase === "READY" ? (
        <ReviewPrompt where="dock" p={reviewPending} batter={playerName(reviewPending.batter)} seconds={drsLeft ?? DRS_MS / 1000} total={DRS_MS / 1000} busy={busy}
          onReview={() => void answerReview(true)} onAccept={() => void answerReview(false)} />
      ) : (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted [@media(orientation:landscape)_and_(max-height:520px)]:py-4" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-info border-t-transparent" aria-hidden />
          {presenting ? "Presentation – tap the stage or press S to skip" : decision ? "Decision pending – tap the stage or press S to skip" : busy ? "Waiting for the server…" : simming ? "Simulating…" : animating ? "Ball in play…" : "Getting the next ball ready…"}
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
    <p className="mc-hide-imm flex items-start gap-1.5 px-0.5 text-[11px] leading-4 text-muted [@media(orientation:landscape)_and_(max-height:520px)]:hidden">
      <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-success/80" aria-hidden />
      {driver.kind === "season" ? "Every ball is decided by the league server – leave any time and you'll resume from the same ball." : "Exhibition – played in your browser only. Not saved: no XP, no stats."}
    </p>
  );

  const v5Keys = v5 ? [[["Q", "W", "E", "D"], "Footwork: stay / down the track / back / across"], [["Z", "X", "V"], "Running: no run / run / push for an extra"]] as const : [];
  const keys = userBatting
    ? v3 && autoMode
      ? [[["1", "–", "4"], "Defend / Rotate / Attack / Loft (while the ball is coming: swing now)"], [["←", "↑", "→"], "Preferred direction"], ...v5Keys, [["Space"], "Face the ball, then swing"], [["M"], "Auto shot off (choose the exact stroke)"]] as const
      : [[v3 ? ["1", "–", "7"] : ["1", "–", "3"], "Choose a shot (also while the ball is coming)"], [["←", "↑", "→"], "Direction"], ...v5Keys, [["Space"], "Face the ball, then swing"], ...(v3 ? [[["M"], "Auto shot on (pick an intent instead)"] as const] : [])] as const
    : v3
      ? [[["1", "–", "5"], "Length"], [["Q", "W", "E"], "Pace / flight"], [["V"], "Spin variation"], [["←", "→"], "Line"], [["G"], "Cycle the field"], [["Space"], "Run in, then stop the meter"]] as const
      : [[["1", "–", "5"], "Delivery"], [["←", "→"], "Line"], [["Space"], "Run in, then stop the meter"]] as const;

  return (
    <div
      ref={rootRef}
      className={cn("mc-root theme-dark space-y-3 rounded-[var(--radius-card)] bg-bg p-2 text-fg sm:p-3", !preLayout && "[@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[60] [@media(orientation:landscape)_and_(max-height:520px)]:overflow-hidden [@media(orientation:landscape)_and_(max-height:520px)]:bg-black")}
      data-imm={imm ? "1" : undefined}
      data-theatre={theatre && !imm && !preLayout ? "1" : undefined}
      data-drawer={drawer ? "open" : "closed"}
      data-testid="match-centre"
    >
      <BroadcastKeyframes />
      <MatchLayoutStyles />
      <div inert={paused || undefined} className={cn("mc-hide-imm", !preLayout && "[@media(orientation:landscape)_and_(max-height:520px)]:hidden")}>{headerBar}</div>
      {preLayout && errorBar}
      <div className={cn("mc-grid grid gap-3", !preLayout && "lg:grid-cols-[minmax(0,1fr)_minmax(320px,360px)] lg:items-start")}>
        <div ref={stageBox} className="mc-stagebox min-w-0">{stageEl}</div>
        {!preLayout && (
          <aside ref={asideRef} inert={paused || undefined} className={cn("mc-aside min-w-0 space-y-2.5 lg:sticky lg:top-20", "[@media(orientation:landscape)_and_(max-height:520px)]:fixed [@media(orientation:landscape)_and_(max-height:520px)]:inset-y-0 [@media(orientation:landscape)_and_(max-height:520px)]:right-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-[62] [@media(orientation:landscape)_and_(max-height:520px)]:w-[min(42vw,340px)] [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5 [@media(orientation:landscape)_and_(max-height:520px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:520px)]:border-l [@media(orientation:landscape)_and_(max-height:520px)]:border-white/10 [@media(orientation:landscape)_and_(max-height:520px)]:bg-[#111111]/70 [@media(orientation:landscape)_and_(max-height:520px)]:p-2 [@media(orientation:landscape)_and_(max-height:520px)]:")} aria-label="Match controls">
            {errorBar}
            {done && scard && celebrating ? (
              <div className="flex items-center gap-3 rounded-md border border-line bg-card p-4" role="status" data-testid="celebrating">
                <Trophy className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                <span className="min-w-0 flex-1 text-sm"><b>{scard.result?.type === "tie" ? "Match tied" : `${L.teamName(scard.result?.winner ?? "")} win`}</b><span className="block text-xs text-muted">{scard.result?.text}</span></span>
                <Button size="sm" variant="secondary" onClick={skipPresentation}>Result</Button>
              </div>
            ) : done && scard ? (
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
        )}
      </div>
      {xiStage && pending?.kind === "XI" && (
        <section className="rounded-md border border-line bg-card p-3 sm:p-5" aria-label="Playing XI">
          <XIPicker teamId={userTeam} busy={busy} leaders={v3} onSubmit={(players, keeper, captain, viceCaptain) => void simple(v3 && captain && viceCaptain ? { type: "XI", players, keeper, captain, viceCaptain } : { type: "XI", players, keeper })} />
        </section>
      )}

      {done && scard && !celebrating && <div className="mc-hide-imm"><MatchSummary card={scard} withPotm={false} /></div>}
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
            <label className="mt-3 flex min-h-10 items-center gap-2.5 rounded-md border border-line bg-bg/50 px-3 text-sm"><input type="checkbox" checked={prefs.matchSimHighlights} onChange={(e) => preferences.set({ matchSimHighlights: e.target.checked })} className="h-4 w-4 accent-[#ffb000]" /> Show 3D highlights (wickets and sixes) – skippable</label>
          )}
        </MatchDialog>
      )}

      {keysOpen && (
        <MatchDialog labelId="keys-title" eyebrow={userBatting ? "Batting" : "Bowling"} title="Keyboard shortcuts" onClose={() => setKeysOpen(false)} footer={<Button variant="secondary" onClick={() => setKeysOpen(false)} autoFocus>Done</Button>}>
          <ul className="divide-y divide-line">
            {keys.map(([k, t]) => <KeyRow key={t} keys={[...k]}>{t}</KeyRow>)}
          </ul>
          <h3 className="mb-1 mt-4 text-[10px] font-bold uppercase tracking-wide text-muted">Match</h3>
          <ul className="divide-y divide-line">
            <KeyRow keys={["S"]}>Skip the outcome / replay / presentation</KeyRow>
            <KeyRow keys={["R"]}>Replay the last ball</KeyRow>
            <KeyRow keys={["P"]}>Pause / resume</KeyRow>
            <KeyRow keys={["C"]}>Next camera</KeyRow>
            <KeyRow keys={["F"]}>Full screen (Esc leaves)</KeyRow>
            <KeyRow keys={["T"]}>Theatre mode</KeyRow>
            <KeyRow keys={["Enter"]}>Continue after the end-of-over card</KeyRow>
            {v5 && <KeyRow keys={["R", "A"]}>Decision review: review (R) / accept (A or Enter)</KeyRow>}
          </ul>
        </MatchDialog>
      )}

      {sheetOpen && (
        <MatchDialog labelId="sheet-title" title="Match details" onClose={() => setSheetOpen(false)} wide>
          {tabsBody("-sheet")}
        </MatchDialog>
      )}
    </div>
  );
}

/** The graphics & audio popover: closes on Escape and outside click; scrolls within the viewport. */
function SettingsPopover({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (box.current?.contains(t) || t.closest?.("[aria-label='Graphics and audio']")) return;
      onClose();
    };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  }, [onClose]);
  return (
    <div ref={box} className="pn-rise absolute right-0 top-12 max-h-[calc(100dvh-4.5rem)] w-[min(19rem,84vw)] space-y-3 overflow-y-auto overscroll-contain rounded-md border border-line bg-bg-2 p-3.5 text-sm shadow-[var(--shadow-float)] scrollbar-thin max-sm:top-14" role="dialog" aria-label="Graphics and audio" data-testid="settings-popover">
      {children}
    </div>
  );
}
