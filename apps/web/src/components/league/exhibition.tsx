"use client";
import { useEffect, useMemo, useState } from "react";
import { Info, Play, RotateCcw } from "lucide-react";
import { BackLink } from "./ui/primitives";
import {
  createMatch, DIFFICULTIES, ENGINE_VERSION, MAX_OVERS, MIN_OVERS, OVERS_PRESETS, randomSeed, subRoster, SUPPORTED_ENGINE_VERSIONS,
  type Conditions, type Difficulty, type MatchState, type Overs,
} from "@/league/engine";
import { Button, LinkButton } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { DIFFICULTY_LABEL, type ConditionsMode } from "@/lib/league-api";
import { ConditionsPicker, OversPicker } from "./match-options";
import { DIFF_TEXT } from "./new-season";
import { EXHIBITION_KEY, LocalDriver } from "./match/driver";
import { MatchCentre } from "./match/match-centre";
import { HeaderBadge } from "./match/match-header";
import { TeamPicker } from "./team-picker";
import { LeagueDataProvider, LeagueViewProvider, makeLeagueView, useLeague, type LeagueView } from "./league-data";

function loadSaved(): MatchState | null {
  try {
    const raw = localStorage.getItem(EXHIBITION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as MatchState;
    // Saves from any supported engine version resume with their own model; saves without a roster snapshot
    // (before league datasets) are discarded, not guessed.
    if (!SUPPORTED_ENGINE_VERSIONS.includes(s?.v) || !s.config?.userTeam || !Array.isArray(s.actions) || !Array.isArray(s.config.roster?.teams) || !Array.isArray(s.config.roster?.players)) return null;
    return s;
  } catch { return null; }
}

const seg = (on: boolean) => cn("rounded border px-3 py-2 text-sm font-semibold transition-colors duration-150 pointer-coarse:min-h-11", on ? "border-accent bg-accent-soft text-accent" : "border-line bg-bg-2 text-muted hover:border-line-strong hover:text-fg");

/** Exhibition matches use the currently PUBLISHED dataset; a saved match keeps the roster it started with. */
export function Exhibition() {
  return (
    <LeagueDataProvider fallback={<div className="space-y-4" aria-busy="true"><div className="skeleton h-24 rounded-md" /><div className="skeleton h-64 rounded-md" /></div>}>
      <ExhibitionInner />
    </LeagueDataProvider>
  );
}

/** A view over the two-team roster stored in the match itself (names/colours as they were at the start). */
function matchView(st: MatchState, L: LeagueView): LeagueView {
  return makeLeagueView({ id: L.datasetId, version: L.version, data: { ...L.data, teams: st.config.roster.teams, players: st.config.roster.players } });
}

function ExhibitionInner() {
  const L = useLeague();
  const [saved, setSaved] = useState<MatchState | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [mine, setMine] = useState(() => L.teams[0].id);
  const [opp, setOpp] = useState(() => L.teams[1].id);
  const [overs, setOvers] = useState<Overs>(2);
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");
  const [condMode, setCondMode] = useState<ConditionsMode>("RANDOM");
  const [cond, setCond] = useState<Conditions>({ pitch: "flat", weather: "clear", night: false });
  const [gen, setGen] = useState(0);
  const oversOk = Number.isInteger(overs) && overs >= MIN_OVERS && overs <= MAX_OVERS;

  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is browser-only; read after hydration
  useEffect(() => setSaved(loadSaved()), []);

  const driver = useMemo(() => (match ? new LocalDriver(match) : null), [match]);
  const matchL = useMemo(() => (match ? matchView(match, L) : null), [match, L]);
  const savedL = useMemo(() => (saved ? matchView(saved, L) : null), [saved, L]);

  const start = () => {
    if (!oversOk) return;
    const st = createMatch({
      matchId: `ex-${Date.now()}`, seed: randomSeed(), overs, difficulty, home: mine, away: opp, userTeam: mine, roster: subRoster(L.roster.roster, [mine, opp]), engine: ENGINE_VERSION,
      ...(condMode === "FIXED" ? { conditions: cond } : {}),
    });
    try { localStorage.setItem(EXHIBITION_KEY, JSON.stringify(st)); } catch { /* resume unavailable */ }
    setMatch(st);
    setGen((g) => g + 1);
  };
  const reset = () => { try { localStorage.removeItem(EXHIBITION_KEY); } catch { /* ignore */ } setSaved(null); setMatch(null); };

  if (match && driver && matchL) {
    const c = match.config;
    const MV = matchL;
    return (
      <LeagueViewProvider view={MV}>
      <MatchCentre
        key={gen}
        driver={driver}
        initial={match}
        meta={{ home: c.home, away: c.away, userTeam: c.userTeam!, overs: c.overs, difficulty: c.difficulty, engineVersion: match.v, conditions: c.conditions ?? null, competition: "Exhibition" }}
        headerInfo={{
          back: { href: "/league", label: "League hub" },
          stage: "Exhibition",
          badge: <HeaderBadge>Not saved</HeaderBadge>,
          actions: <Button variant="ghost" size="sm" onClick={reset} className="max-sm:h-10"><RotateCcw className="h-4 w-4" /> New exhibition</Button>,
        }}
        doneActions={<><Button onClick={reset}>Play another exhibition</Button><LinkButton href="/league" variant="secondary">Back to the league</LinkButton></>}
      />
      </LeagueViewProvider>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2"><BackLink href="/league">League</BackLink></div>
          <h1 className="font-display text-[2.25rem] font-bold leading-none sm:text-5xl">One-off match</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">One match against the AI, played entirely in your browser. Nothing is sent to PlayNexus: no account needed, no XP, no stats, and it won&apos;t appear in any season. Your match is kept on this device so you can resume it.</p>
        </div>
      </div>
      {saved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line border-l-[3px] border-l-info bg-bg-2 p-4">
          <div className="flex items-center gap-3 text-sm">
            <Info className="h-5 w-5 text-info" />
            <span>You have an unfinished exhibition on this device: <b>{savedL?.teamName(saved.config.home)}</b> vs <b>{savedL?.teamName(saved.config.away)}</b> ({saved.config.overs} overs{saved.phase === "DONE" ? ", finished" : ""}).</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => { setMatch(saved); setGen((g) => g + 1); }}>{saved.phase === "DONE" ? "View result" : "Resume"}</Button>
            <Button size="sm" variant="ghost" onClick={reset}>Discard</Button>
          </div>
        </div>
      )}
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">Your team</h2>
        <TeamPicker label="Your team" value={mine} onChange={(id) => { setMine(id); if (id === opp) setOpp(L.teams.find((t) => t.id !== id)!.id); }} compact />
      </section>
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">Opponent</h2>
        <TeamPicker label="Opponent" value={opp} onChange={setOpp} exclude={mine} compact />
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 font-display text-xl font-semibold">Overs per side</h2>
          <OversPicker value={overs} onChange={setOvers} presets={OVERS_PRESETS} compact />
          {overs > 20 && <p className="mt-2 text-xs text-muted">A {overs}-over match is long: roughly {Math.round((overs * 12 * 1.05 * 3.5) / 60)} min if you play every ball (approx.). You can simulate any innings.</p>}
        </div>
        <div>
          <h2 className="mb-2 font-display text-xl font-semibold">Difficulty</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Difficulty">{DIFFICULTIES.map((d) => <button key={d} role="radio" aria-checked={difficulty === d} onClick={() => setDifficulty(d)} className={seg(difficulty === d)}>{DIFFICULTY_LABEL[d]}</button>)}</div>
          <p className="mt-2 text-xs text-muted">{DIFF_TEXT[difficulty]}</p>
        </div>
      </section>
      <section><ConditionsPicker mode={condMode} onMode={setCondMode} value={cond} onChange={setCond} /></section>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={start} disabled={!oversOk}><Play className="h-5 w-5" /> Start exhibition</Button>
        {saved && <span className="text-xs text-muted">Starting a new one replaces the saved exhibition.</span>}
      </div>
    </div>
  );
}
