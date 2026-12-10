"use client";
/**
 * Broadcast graphics layered over the 3D stage – one consistent system:
 *   - ScoreBar: the TV score bug along the bottom (team colour block, score, overs, striker / non-striker, bowler
 *     figures, this over, rates). `compact` = phone portrait.
 *   - EventBanner: centre-top sting (FOUR / SIX / WICKET / extras / milestones / result) that wipes in with the team
 *     colour; one at a time (the match centre queues them).
 *   - PlayerCardView: NEW BATTER / PLAYER OF THE MATCH lower third (bottom-left, above the score bug).
 *   - TimingChip (bottom-centre) and SpeedGun (bottom-right) share the lower row with the card, so they never overlap.
 * Every number comes from the engine state / scorecard. Each banner is mirrored into an aria-live region by the
 * match centre as plain text.
 */
import { oversString, type Delivery, type InningsCard, type InningsState, type Role } from "@/league/engine";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";
import { ballChip, chaseInfo, type TimingFeedback } from "./derive";
import { initialsName } from "./match-ui";

export type BannerTone = "four" | "six" | "wicket" | "extra" | "milestone" | "result" | "info" | "replay" | "review" | "notout";
export interface Banner { id: number; tone: BannerTone; title: string; detail?: string; ms: number; team?: string }

export interface PlayerCard { kind: "NEW_BATTER" | "POTM"; playerId: string; team: string; detail?: string; id: number }

/** Accent of each sting: the flash bar + title colour. */
const TONE: Record<BannerTone, { bar: string; title: string; label?: string }> = {
  four: { bar: "bg-cyan", title: "text-white", label: "Boundary" },
  six: { bar: "bg-warning", title: "text-white", label: "Maximum" },
  wicket: { bar: "bg-danger", title: "text-white", label: "Wicket" },
  extra: { bar: "bg-violet", title: "text-white", label: "Extra" },
  milestone: { bar: "bg-warning", title: "text-warning", label: "Milestone" },
  result: { bar: "bg-gradient-to-b from-violet to-cyan", title: "text-white", label: "Result" },
  info: { bar: "bg-cyan", title: "text-white" },
  replay: { bar: "bg-danger", title: "text-white" },
  /** v5 decisions: third umpire / DRS – "review" while it is being decided or for an OUT, "notout" for NOT OUT. */
  review: { bar: "bg-cyan", title: "text-white", label: "Decision" },
  notout: { bar: "bg-success", title: "text-success", label: "Decision" },
};

/** Centre-top sting: team colour slab + dark glass panel, wipes in left → right. Never over the pitch centre. */
export function EventBanner({ b }: { b: Banner | null }) {
  const L = useLeague();
  if (!b) return null;
  const t = TONE[b.tone];
  const team = b.team ? L.team(b.team) : undefined;
  const big = b.tone === "four" || b.tone === "six";
  return (
    <div key={b.id} className="mc-shift pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-3 lg:top-[6%] [@media(orientation:landscape)_and_(max-height:520px)]:right-[min(42vw,340px)] [@media(orientation:landscape)_and_(max-height:520px)]:top-14" data-testid="event-banner" data-tone={b.tone}>
      <div className="pn-wipe flex min-w-0 max-w-[min(100%,560px)] items-stretch overflow-hidden rounded-lg shadow-[0_14px_40px_-10px_rgb(0_0_0/0.85)]">
        <div className={cn("w-1.5 shrink-0", t.bar)} aria-hidden />
        {team && (
          <div className="grid shrink-0 place-items-center px-2 sm:px-3" style={{ background: `linear-gradient(135deg, ${team.colors.primary}, ${team.colors.primary}cc)` }}>
            <Crest teamId={b.team} size={big ? 34 : 28} />
          </div>
        )}
        <div className="min-w-0 bg-[#070a14]/92 px-3 py-1.5 backdrop-blur-md sm:px-5 sm:py-2">
          {t.label && !big && <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-white/55 sm:text-[10px]">{t.label}</div>}
          <div className={cn("font-gaming font-bold uppercase italic leading-[1.05] tracking-wide [overflow-wrap:anywhere]", t.title, big ? "text-3xl sm:text-5xl [@media(max-height:520px)]:text-3xl" : b.title.length > 22 ? "text-base sm:text-2xl [@media(max-height:520px)]:text-base" : "text-xl sm:text-3xl [@media(max-height:520px)]:text-xl")}>{b.title}</div>
          {b.detail && <div className="mt-0.5 text-[11px] font-medium leading-snug text-white/80 sm:text-sm [@media(max-height:520px)]:text-[11px]">{b.detail}</div>}
        </div>
        {big && <div className={cn("w-1.5 shrink-0", t.bar)} aria-hidden />}
      </div>
    </div>
  );
}

const ROLE_LABEL: Record<Role, string> = { BAT: "Batter", BOWL: "Bowler", AR: "All-rounder", WK: "Wicket-keeper" };

/** NEW BATTER / PLAYER OF THE MATCH lower third (sits in the stage's lower row, left). */
export function PlayerCardView({ c }: { c: PlayerCard | null }) {
  const L = useLeague();
  if (!c) return null;
  const p = L.player(c.playerId);
  const t = L.team(c.team);
  if (!p) return null;
  return (
    <div key={c.id} className="pn-slide pointer-events-none w-[min(300px,100%)] min-w-0" data-testid={c.kind === "POTM" ? "potm-card" : "new-batter-card"}>
      <div className="flex overflow-hidden rounded-lg border border-white/10 bg-[#070a14]/92 shadow-[0_14px_40px_-10px_rgb(0_0_0/0.85)] backdrop-blur-md">
        <div className="grid w-12 shrink-0 place-items-center sm:w-14" style={{ background: t ? `linear-gradient(160deg, ${t.colors.primary}, ${t.colors.primary}99)` : undefined }}>
          <Crest teamId={c.team} size={30} />
        </div>
        <div className="min-w-0 px-3 py-1.5">
          <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-cyan sm:text-[10px]">{c.kind === "POTM" ? "Player of the match" : "New batter"}</div>
          <div className="font-display text-sm font-bold leading-tight text-white sm:text-base">{p.name}</div>
          <div className="text-[11px] text-white/65">{t?.short ?? ""} · {ROLE_LABEL[p.role] ?? p.role} · {p.bat === "L" ? "Left" : "Right"}-hand bat</div>
          {c.detail && <div className="mt-0.5 text-xs font-semibold text-white">{c.detail}</div>}
        </div>
      </div>
    </div>
  );
}

const TIMING_TONE = { perfect: "border-success/50 text-success", good: "border-cyan/50 text-cyan", off: "border-warning/50 text-warning" } as const;

/** Timing feedback (Perfect / Early 80ms / Late …): a small chip, bottom-centre of the lower row. */
export function TimingChip({ t }: { t: (TimingFeedback & { id: number }) | null }) {
  if (!t) return null;
  return (
    <span key={t.id} data-testid="timing-chip" className={cn("pn-rise pointer-events-none inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border bg-[#070a14]/85 px-3 text-xs font-bold backdrop-blur-md", TIMING_TONE[t.tone])}>
      <span className="text-[9px] uppercase tracking-[0.18em] text-white/55">Timing</span>{t.label}
    </span>
  );
}

/** Speed-gun graphic after release: km/h + the delivery type / length / line (bottom-right of the lower row). */
export function SpeedGun({ d }: { d: (Delivery & { id: number }) | null }) {
  if (!d) return null;
  const what = d.label.replace(/,?\s*\d+(\.\d+)?\s*km\/h/i, "").replace(/[\s,–-]+$/, "");
  return (
    <div key={d.id} className="pn-slide pointer-events-none flex items-stretch overflow-hidden rounded-lg border border-white/10 bg-[#070a14]/88 shadow-lg backdrop-blur-md" data-testid="speed-gun">
      <div className="flex flex-col items-center justify-center bg-white/[0.06] px-2.5 py-1">
        <span className="font-gaming text-xl font-bold leading-none tabular-nums text-white sm:text-2xl">{Math.round(d.speed)}</span>
        <span className="text-[9px] font-bold uppercase tracking-widest text-white/55">km/h</span>
      </div>
      <div className="hidden max-w-[240px] flex-col justify-center px-2.5 py-1 sm:flex">
        <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-cyan">Delivery</span>
        <span className="text-[11px] font-semibold leading-tight text-white/90">{what}</span>
      </div>
    </div>
  );
}

/** One ball chip of the score bug's this-over strip. */
function Chip({ text, tone }: { text: string; tone: ReturnType<typeof ballChip>["tone"] }) {
  return (
    <span className={cn("grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1 text-[10px] font-bold tabular-nums sm:h-6 sm:min-w-6 sm:text-[11px]",
      tone === "dot" && "bg-white/[0.08] text-white/60", tone === "run" && "bg-white/15 text-white", tone === "four" && "bg-cyan text-[#00141a]",
      tone === "six" && "bg-warning text-[#241400]", tone === "wicket" && "bg-danger text-white", tone === "extra" && "bg-violet/70 text-white")}>{text}</span>
  );
}

/** The over in progress (between overs: the one just completed), as chips. */
function OverChips({ inn, compact }: { inn: InningsState; compact?: boolean }) {
  const lastBall = inn.balls.at(-1);
  const overIdx = inn.legal % 6 === 0 && inn.bowler === null && lastBall ? lastBall.over : Math.floor(inn.legal / 6);
  const balls = inn.balls.filter((b) => b.over === overIdx);
  const empty = Math.max(0, 6 - balls.filter((b) => b.legal).length);
  return (
    <div className="flex min-w-0 items-center gap-1" aria-label={`This over: ${balls.map((b) => ballChip(b).text).join(" ") || "no balls yet"}`}>
      {!compact && <span className="mr-0.5 shrink-0 text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">This over</span>}
      {balls.map((b) => { const c = ballChip(b); return <Chip key={b.n} text={c.text} tone={c.tone} />; })}
      {Array.from({ length: empty }, (_, i) => <span key={`e${i}`} className={cn("shrink-0 rounded-full border border-white/15", compact ? "h-2.5 w-2.5" : "h-5 w-5 sm:h-6 sm:w-6")} aria-hidden />)}
    </div>
  );
}

/** TV score bug. `compact` = phone portrait (two tight rows). */
export function ScoreBar({ inn, card, compact = false, result }: { inn: InningsState; card?: InningsCard; userTeam?: string; compact?: boolean; result?: string | null }) {
  const L = useLeague();
  const chase = chaseInfo(inn);
  const crr = inn.legal ? (inn.runs * 6) / inn.legal : 0;
  const line = (id: string) => card?.batting.find((b) => b.playerId === id);
  const bowl = inn.bowler ? card?.bowling.find((b) => b.playerId === inn.bowler) : null;
  const bt = L.team(inn.battingTeam);
  const name = (id: string) => initialsName(L.player(id)?.name ?? id);
  const batter = (id: string | null, on: boolean, tight = false) => {
    if (!id) return null;
    const l = line(id);
    if (tight) {
      // Compact bug: the non-striker as "Surname 12"; the striker keeps balls faced.
      return (
        <div className={cn("flex min-w-0 items-baseline gap-1 whitespace-nowrap", !on && "text-white/65")}>
          {on && <span className="shrink-0 text-[9px] text-warning" aria-label="on strike">▶</span>}
          <span className={cn("truncate font-semibold", on && "text-white")}>{on ? name(id) : (L.player(id)?.name ?? id).split(/\s+/).at(-1)}</span>
          <b className="font-gaming tabular-nums text-white">{l?.runs ?? 0}</b>
          {on && <span className="text-[10px] tabular-nums text-white/55">({l?.balls ?? 0})</span>}
        </div>
      );
    }
    return (
      <div className={cn("flex items-baseline gap-1.5 whitespace-nowrap", !on && "text-white/65")}>
        <span className={cn("w-2 shrink-0 text-[10px]", on ? "text-warning" : "text-transparent")} aria-label={on ? "on strike" : undefined}>{on ? "▶" : ""}</span>
        <span className={cn("font-semibold", on && "text-white")}>{name(id)}</span>
        <b className="font-gaming text-[15px] tabular-nums text-white">{l?.runs ?? 0}</b>
        <span className="text-[10px] tabular-nums text-white/55">({l?.balls ?? 0})</span>
      </div>
    );
  };
  const situation = result
    ? <span className="font-semibold text-warning">{result}</span>
    : chase ? (chase.need > 0
      ? <span className="font-semibold text-cyan">Need {chase.need} off {chase.left} ball{chase.left === 1 ? "" : "s"}</span>
      : <span className="font-semibold text-success">Target reached</span>)
    : inn.superOver ? <span className="font-semibold text-warning">Super over {inn.superOver}</span> : null;
  const teamBlock = (
    <div className={cn("flex shrink-0 items-center gap-2 sm:px-3", compact ? "px-2 py-1" : "px-2.5 py-1.5")} style={{ background: bt ? `linear-gradient(120deg, ${bt.colors.primary} 0%, ${bt.colors.primary}c0 70%, ${bt.colors.primary}80 100%)` : undefined }}>
      <Crest teamId={inn.battingTeam} size={compact ? 18 : 30} />
      <span className="font-gaming text-sm font-bold tracking-wider text-white drop-shadow sm:text-base">{L.teamShort(inn.battingTeam)}</span>
      <span className={cn("font-gaming font-bold leading-none tabular-nums text-white drop-shadow", compact ? "text-lg" : "text-2xl sm:text-[28px]")}>{inn.runs}/{inn.wickets}</span>
      <span className="flex flex-col leading-none">
        <span className={cn("font-gaming font-semibold tabular-nums text-white", compact ? "text-xs" : "text-sm sm:text-base")}>{oversString(inn.legal)}</span>
        <span className={cn("font-semibold uppercase tracking-wider text-white/70", compact ? "text-[8px]" : "text-[9px]")}>of {inn.maxOvers} ov</span>
      </span>
    </div>
  );
  const rates = !result && (
    <div className="flex shrink-0 items-center gap-3 px-2.5 text-right sm:px-3">
      <div className="leading-tight"><div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">CRR</div><div className="font-gaming text-sm font-semibold tabular-nums text-white sm:text-base">{crr.toFixed(2)}</div></div>
      {chase && (
        <>
          <div className="leading-tight"><div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">Target</div><div className="font-gaming text-sm font-semibold tabular-nums text-white sm:text-base">{inn.target}</div></div>
          <div className="leading-tight"><div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">RRR</div><div className="font-gaming text-sm font-semibold tabular-nums text-cyan sm:text-base">{chase.rrr !== null && chase.need > 0 ? chase.rrr.toFixed(2) : "–"}</div></div>
        </>
      )}
    </div>
  );
  const bowler = inn.bowler && (
    <div className="flex min-w-0 flex-col justify-center whitespace-nowrap leading-tight">
      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/50">Bowler</span>
      <span className="flex items-baseline gap-1.5"><span className="font-semibold text-white">{name(inn.bowler)}</span><b className="font-gaming text-[15px] tabular-nums text-white">{bowl ? `${bowl.wickets}-${bowl.runs}` : "0-0"}</b><span className="text-[10px] tabular-nums text-white/55">({bowl?.overs ?? "0.0"})</span></span>
    </div>
  );

  if (compact) {
    // Phones: two tight rows (≤ ~16% of the stage) – score + this over / situation, then batters + bowler.
    const right = result || chase || inn.superOver || inn.freeHit
      ? <div className="min-w-0 truncate text-right text-[10px] leading-tight">{inn.freeHit && <b className="mr-1 rounded bg-warning px-1 text-[9px] font-extrabold tracking-widest text-[#241400]">FREE HIT</b>}{situation}{chase && !result && chase.need > 0 && chase.rrr !== null && <span className="text-white/60"> · RRR {chase.rrr.toFixed(2)}</span>}</div>
      : <><span className="text-[8px] font-bold uppercase tracking-widest text-white/50">CRR <b className="font-gaming text-[11px] text-white">{crr.toFixed(2)}</b></span><OverChips inn={inn} compact /></>;
    return (
      <div className="pointer-events-none overflow-hidden rounded-lg border border-white/10 bg-[#070a14]/90 text-[11px] text-white shadow-[0_10px_30px_-8px_rgb(0_0_0/0.85)] backdrop-blur-md" data-testid="score-bar" data-compact="1">
        <div className="flex items-stretch">
          {teamBlock}
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 px-2">{right}</div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-2 py-0.5 [&_b]:text-[13px]">
          <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">{batter(inn.striker, true, true)}{batter(inn.nonStriker, false, true)}</div>
          {inn.bowler && (
            <span className="flex shrink-0 items-baseline gap-1 whitespace-nowrap"><span className="text-white/60">{name(inn.bowler)}</span><b className="font-gaming tabular-nums">{bowl ? `${bowl.wickets}-${bowl.runs}` : "0-0"}</b></span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none text-white" data-testid="score-bar">
      {(situation || inn.freeHit) && (
        <div className={cn("mb-1 flex justify-start gap-1.5", !inn.freeHit && "@[72rem]:hidden")}>
          {inn.freeHit && <span className="rounded bg-warning px-1.5 py-0.5 text-[10px] font-extrabold tracking-widest text-[#241400]">FREE HIT</span>}
          {situation && <span className="rounded bg-[#070a14]/85 px-2 py-0.5 text-[11px] backdrop-blur-md @[72rem]:hidden">{situation}</span>}
        </div>
      )}
      <div className="flex items-stretch overflow-hidden rounded-lg border border-white/10 bg-[#070a14]/90 text-xs shadow-[0_14px_40px_-10px_rgb(0_0_0/0.9)] backdrop-blur-md sm:text-[13px]">
        {teamBlock}
        <div className="flex min-w-0 flex-col justify-center gap-0.5 border-r border-white/10 px-2.5 py-1">
          {batter(inn.striker, true)}
          {batter(inn.nonStriker, false)}
        </div>
        <div className="hidden min-w-0 items-center gap-4 border-r border-white/10 px-3 md:flex">
          {bowler}
          <OverChips inn={inn} />
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end">
          {situation && <div className="hidden whitespace-nowrap px-3 text-right text-xs leading-tight @[72rem]:block">{situation}</div>}
          {rates}
        </div>
      </div>
    </div>
  );
}
