"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Clock, LogIn } from "lucide-react";
import { BackLink, PageTitle, WizardSteps } from "./ui/primitives";
import {
  DEFAULT_POINTS_RULE, DIFFICULTIES, validatePointsRule, DIFFICULTY_TUNING, leagueGamesPerTeam, maxOversPerBowler, MAX_OVERS, MIN_OVERS, OVERS_PRESETS, AI_RATING_DELTA,
  type Conditions, type Difficulty, type Overs, type SeasonLength,
} from "@/league/engine";
import { ApiError } from "@/lib/api";
import { DIFFICULTY_LABEL, leagueApi, type ConditionsMode, type TieRule } from "@/lib/league-api";
import { ConditionsPicker, OversPicker, PointsRulePicker } from "./match-options";
import { cn } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/primitives";
import { MIN_BALL_INTERVAL_MS } from "./match/driver";
import { Crest, teamInk } from "./team";
import { StrengthBars, TeamPicker } from "./team-picker";
import { useMeReady } from "./use-me-ready";
import { LeagueDataProvider, useLeague } from "./league-data";

/**
 * Play-time estimate for ONE match you play yourself (approx.):
 *   balls = 2 innings × overs × 6 × 1.05 (extras)
 *   each ball = 1.2 s server minimum + ~2.3 s choosing the shot/delivery and watching it
 *   + ~60 s toss & team selection + ~4 s per bowler choice.
 */
export const SECONDS_PER_BALL = MIN_BALL_INTERVAL_MS / 1000 + 2.3;
export function matchMinutes(overs: number) {
  const balls = overs * 6 * 2 * 1.05;
  return { typical: (balls * SECONDS_PER_BALL + 60 + overs * 4) / 60, floor: (balls * MIN_BALL_INTERVAL_MS) / 60_000 };
}
const fmtMin = (m: number) => (m < 1.5 ? "about 1 min" : `about ${Math.round(m)} min`);

export const DIFF_TEXT: Record<Difficulty, string> = {
  BEGINNER: "Very wide timing windows, an on-screen timing guide, much weaker and calmer opponents.",
  EASY: "Wider timing windows, steadier bowling, weaker opponents.",
  NORMAL: "The balanced experience.",
  HARD: "Tight timing, a stingier meter and stronger opponents.",
  LEGEND: "Tiny timing windows, wrong shots punished hard, the strongest and boldest opponents.",
};

const tile = (on: boolean) => cn("rounded-md border p-4 text-left transition-colors", on ? "border-accent bg-accent-soft" : "border-line bg-card hover:border-line-strong hover:bg-card-hover");

export function NewSeasonWizard({ initialTeam }: { initialTeam?: string }) {
  return (
    <LeagueDataProvider fallback={<div className="skeleton h-96 rounded-md" />}>
      <Wizard initialTeam={initialTeam} />
    </LeagueDataProvider>
  );
}

/** New seasons always use the PUBLISHED dataset (the server stores its id on the season). */
function Wizard({ initialTeam }: { initialTeam?: string }) {
  const L = useLeague();
  const { me: meData, pending: mePending } = useMeReady();
  const router = useRouter();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [teamId, setTeamId] = useState(initialTeam && L.team(initialTeam) ? initialTeam : L.teams[0].id);
  const [overs, setOvers] = useState<Overs>(5);
  const [length, setLength] = useState<SeasonLength>("QUICK");
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");
  const [condMode, setCondMode] = useState<ConditionsMode>("RANDOM");
  const [cond, setCond] = useState<Conditions>({ pitch: "flat", weather: "clear", night: false });
  const [points, setPoints] = useState({ win: DEFAULT_POINTS_RULE.win, tie: DEFAULT_POINTS_RULE.tie, loss: DEFAULT_POINTS_RULE.loss });
  const [tieRule, setTieRule] = useState<TieRule>("SUPER_OVER");
  const create = useMutation({
    mutationFn: () => leagueApi.createSeason({ teamId, overs, length, difficulty, pointsRule: points, tieRule, conditionsMode: condMode, ...(condMode === "FIXED" ? { conditions: cond } : {}) }),
    onSuccess: (d) => { void qc.invalidateQueries({ queryKey: ["league"] }); router.push(`/league/season/${d.season.id}`); },
  });

  if (mePending) return <div className="skeleton h-96 rounded-md" />;
  if (!meData) {
    return <EmptyState mascot="wave" title="Sign in to start a season" description="Seasons are saved to your account so you can resume any time. No account? Try an exhibition match." action={<div className="flex flex-wrap justify-center gap-2"><LinkButton href="/login?next=/league/new"><LogIn className="h-4 w-4" /> Log in</LinkButton><LinkButton href="/league/exhibition" variant="secondary">Exhibition match</LinkButton></div>} />;
  }

  const team = L.team(teamId) ?? L.teams[0];
  const steps = ["Franchise", "Format", "Rules & difficulty"];
  const oversOk = Number.isInteger(overs) && overs >= MIN_OVERS && overs <= MAX_OVERS;
  const rulesOk = validatePointsRule({ ...points, noResult: DEFAULT_POINTS_RULE.noResult }) === null;
  const m = matchMinutes(overs);
  const games = leagueGamesPerTeam(L.teams.length, length);

  return (
    <div className="space-y-6 pb-16">
      <div className="space-y-4">
        <PageTitle back={<BackLink href="/league">League</BackLink>} eyebrow={L.league.name} title="New season" description="Pick your franchise, the format and the rules. Your season is saved after every ball." />
        <WizardSteps steps={steps} step={step} onStep={setStep} canGo={(i) => i <= 1 || oversOk} />
      </div>

      {step === 0 && (
        <section aria-labelledby="pick-team">
          <h2 id="pick-team" className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">Choose your franchise</h2>
          <TeamPicker label="Franchise" value={teamId} onChange={setTeamId} />
        </section>
      )}

      {step === 1 && (
        <section className="space-y-6">
          <div>
            <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">Overs per innings</h2>
            <p className="mb-3 text-sm text-muted">Play time is for one match you play ball by ball (approx.). You can simulate any innings to save time.</p>
            <OversPicker value={overs} onChange={setOvers} presets={OVERS_PRESETS} render={(o) => {
              const e = matchMinutes(o);
              return (
                <>
                  <div className="flex items-center gap-1.5 text-sm"><Clock className="h-4 w-4 text-info" /> {fmtMin(e.typical)} per match <span className="text-muted">(approx.)</span></div>
                  <div className="mt-0.5 text-xs text-muted">never under {fmtMin(e.floor).replace("about ", "")} – the server allows 1 ball per 1.2 s · {maxOversPerBowler(o)} over{maxOversPerBowler(o) === 1 ? "" : "s"} max per bowler</div>
                </>
              );
            }} />
            <p className="mt-2 text-xs text-muted">How we estimate: balls (2 innings × overs × 6, plus ~5% extras) × ({(MIN_BALL_INTERVAL_MS / 1000).toFixed(1)} s server minimum + ~2.3 s to pick and watch each ball) + ~1 min for toss and team selection.</p>
          </div>
          <div>
            <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">Season length</h2>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Season length">
              {(["QUICK", "FULL"] as const).map((l) => (
                <button key={l} role="radio" aria-checked={length === l} onClick={() => setLength(l)} className={tile(length === l)}>
                  <div className="font-display text-xl font-semibold">{l === "QUICK" ? "Quick season" : "Full season"}</div>
                  <div className="text-sm text-muted">{l === "QUICK" ? "Single round robin" : "Home and away"} – {leagueGamesPerTeam(L.teams.length, l)} league games, then up to 3 playoff games.</div>
                  <div className="mt-1 text-xs text-muted">Your matches: {fmtMin(matchMinutes(overs).typical * leagueGamesPerTeam(L.teams.length, l))} for the league stage (approx.).</div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-6">
          <div>
            <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">Difficulty</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => {
                const t = DIFFICULTY_TUNING[d];
                return (
                  <button key={d} role="radio" aria-checked={difficulty === d} onClick={() => setDifficulty(d)} className={tile(difficulty === d)}>
                    <div className="font-display text-xl font-semibold">{DIFFICULTY_LABEL[d]}</div>
                    <div className="text-sm text-muted">{DIFF_TEXT[d]}</div>
                    <ul className="mt-2 space-y-0.5 text-xs text-muted">
                      <li>“Perfect” timing window ±{t.perfect} ms</li>
                      <li>Opponent ratings {AI_RATING_DELTA[d] > 0 ? "+" : ""}{AI_RATING_DELTA[d]}</li>
                    </ul>
                  </button>
                );
              })}
            </div>
          </div>
          <ConditionsPicker mode={condMode} onMode={setCondMode} value={cond} onChange={setCond} />
          <PointsRulePicker value={points} onChange={setPoints} tieRule={tieRule} onTieRule={setTieRule} />
          <div className="rounded-md border border-line bg-card p-4 sm:p-5">
            <h2 className="mb-3 font-display text-xl font-semibold">Summary</h2>
            <div className="flex flex-wrap items-start gap-4">
              <Crest teamId={teamId} size={64} />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <div className="font-display text-[1.375rem] font-semibold leading-tight" style={{ color: teamInk(team) }}>{team.name}</div>
                <div className="text-muted">{overs} overs · {length === "QUICK" ? "Quick" : "Full"} season ({games} league games) · {DIFFICULTY_LABEL[difficulty]}</div>
                <div className="text-muted">Conditions: {condMode === "RANDOM" ? "random per match" : "fixed"} · Points: win {points.win}, tie {points.tie}, loss {points.loss} · Ties: {tieRule === "SUPER_OVER" ? "Super Over" : "shared points"}</div>
                <div className="text-muted">Approx. {fmtMin(m.typical)} per match you play.</div>
              </div>
              <div className="w-full sm:w-72"><StrengthBars teamId={teamId} /></div>
            </div>
          </div>
          {create.error && <Alert>{create.error instanceof ApiError ? create.error.message : "Couldn't create the season – try again."}</Alert>}
        </section>
      )}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-10 flex items-center justify-between gap-3 rounded-md border border-line bg-bg-2 p-3 shadow-[var(--shadow-float)] lg:bottom-3 [@media(max-height:500px)]:static">
        <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <div className="flex min-w-0 items-center gap-2 text-sm"><Crest teamId={teamId} size={24} /><span className="hidden truncate font-semibold sm:inline">{team.name}</span><span className="hidden text-muted lg:inline">· step {step + 1} of {steps.length}</span></div>
        {step < 2 ? <Button onClick={() => setStep((s) => s + 1)} disabled={step === 1 && !oversOk}>Next <ArrowRight className="h-4 w-4" /></Button>
          : <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!oversOk || !rulesOk}>Create season</Button>}
      </div>
    </div>
  );
}
