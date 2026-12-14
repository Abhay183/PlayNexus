"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, LogIn, Shuffle } from "lucide-react";
import {
  COMPETITION_LIMITS, competitionMatchCount, DEFAULT_POINTS_RULE, DIFFICULTIES, MAX_OVERS, MIN_OVERS, OVERS_PRESETS, sanitizeCompetitionName, validateCompetitionOptions,
  validatePointsRule, type CompetitionFormat, type Conditions, type Difficulty, type Overs, type RoundRobinFinish, type Seeding,
} from "@/league/engine";
import { ApiError } from "@/lib/api";
import { DIFFICULTY_LABEL, FORMAT_LABEL, leagueApi, type ConditionsMode, type TieRule } from "@/lib/league-api";
import { cn } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, EmptyState, Field, Input } from "@/components/ui/primitives";
import { ConditionsPicker, OversPicker, PointsRulePicker } from "../match-options";
import { DIFF_TEXT, matchMinutes } from "../new-season";
import { Crest, teamInk } from "../team";
import { squadStrength } from "../team-picker";
import { LeagueDataProvider, useLeague } from "../league-data";
import { useMeReady } from "../use-me-ready";
import { BackLink, PageTitle, WizardSteps } from "../ui/primitives";

const tile = (on: boolean) => cn("rounded-md border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45", on ? "border-accent bg-accent-soft" : "border-line bg-card hover:border-line-strong hover:bg-card-hover");
const seg = (on: boolean) => cn("rounded border px-3 py-2 text-sm font-semibold transition-colors duration-150 pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:opacity-45", on ? "border-accent bg-accent-soft text-accent" : "border-line bg-bg-2 text-muted hover:border-line-strong hover:text-fg");
const fmtMin = (m: number) => (m < 1.5 ? "about 1 min" : `about ${Math.round(m)} min`);

const FORMAT_TEXT: Record<CompetitionFormat, string> = {
  KNOCKOUT: "Single elimination. Lose once and you're out. Byes go to the top seeds when the team count isn't a power of two.",
  ROUND_ROBIN: "Everyone plays everyone (once or twice). Finish with the table, a final, or IPL-style playoffs.",
  GROUPS: "Two groups play a round robin; the top two in each go to the semi-finals, then the final.",
};

export function NewTournamentWizard() {
  return (
    <LeagueDataProvider fallback={<div className="skeleton h-96 rounded-md" />}>
      <Wizard />
    </LeagueDataProvider>
  );
}

/** Custom tournaments use the PUBLISHED dataset's teams (the server stores the dataset version on the tournament). */
function Wizard() {
  const L = useLeague();
  const { me: meData, pending: mePending } = useMeReady();
  const router = useRouter();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [format, setFormat] = useState<CompetitionFormat>("KNOCKOUT");
  const [seeding, setSeeding] = useState<Seeding>("STRENGTH");
  const [rounds, setRounds] = useState<1 | 2>(1);
  const [finish, setFinish] = useState<RoundRobinFinish>("FINAL");
  const [overs, setOvers] = useState<Overs>(5);
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");
  const [condMode, setCondMode] = useState<ConditionsMode>("RANDOM");
  const [cond, setCond] = useState<Conditions>({ pitch: "flat", weather: "clear", night: false });
  const [points, setPoints] = useState({ win: DEFAULT_POINTS_RULE.win, tie: DEFAULT_POINTS_RULE.tie, loss: DEFAULT_POINTS_RULE.loss });
  const [tieRule, setTieRule] = useState<TieRule>("SUPER_OVER");
  const [name, setName] = useState(`${L.league.shortName} Invitational`);
  const strength = useMemo(() => new Map(L.teams.map((t) => [t.id, squadStrength(L, t.id)])), [L]);

  const n = teamIds.length;
  const { minTeams, maxTeams, groupsMinTeams, playoffsMinTeams } = COMPETITION_LIMITS;
  const effRounds: 1 | 2 = format === "KNOCKOUT" ? 1 : rounds;
  const effFinish: RoundRobinFinish = format === "ROUND_ROBIN" ? finish : "NONE";
  const optionsError = validateCompetitionOptions({ format, teamIds, seeding, rounds: effRounds, finish: effFinish }, L.teams.map((t) => t.id));
  const nameCheck = sanitizeCompetitionName(name);
  const nameError = "error" in nameCheck ? nameCheck.error : null;
  const oversOk = Number.isInteger(overs) && overs >= MIN_OVERS && overs <= MAX_OVERS;
  const rulesOk = validatePointsRule({ ...points, noResult: DEFAULT_POINTS_RULE.noResult }) === null;
  const teamsOk = n >= minTeams && n <= maxTeams && !!teamId && teamIds.includes(teamId);
  const counts = competitionMatchCount(format, Math.max(n, 2), effRounds, effFinish);
  const usesTable = format !== "KNOCKOUT";

  const create = useMutation({
    mutationFn: () => leagueApi.createTournament({
      name, format, teamIds, teamId: teamId!, seeding, overs, difficulty, conditionsMode: condMode, ...(condMode === "FIXED" ? { conditions: cond } : {}),
      ...(format !== "KNOCKOUT" ? { rounds } : {}), ...(format === "ROUND_ROBIN" ? { finish } : {}),
      ...(usesTable ? { pointsRule: points, tieRule } : {}),
    }),
    onSuccess: (d) => { void qc.invalidateQueries({ queryKey: ["league", "tournaments"] }); router.push(`/league/tournament/${d.tournament.id}`); },
  });

  if (mePending) return <div className="skeleton h-96 rounded-md" />;
  if (!meData) {
    return <EmptyState mascot="wave" title="Sign in to create a tournament" description="Tournaments are saved to your account so you can resume any time." action={<LinkButton href="/login?next=/league/tournament/new"><LogIn className="h-4 w-4" /> Log in</LinkButton>} />;
  }

  const toggle = (id: string) => {
    if (teamIds.includes(id)) {
      const rest = teamIds.filter((x) => x !== id);
      setTeamIds(rest);
      if (teamId === id) setTeamId(rest[0] ?? null);
      return;
    }
    if (teamIds.length >= maxTeams) return;
    setTeamIds([...teamIds, id]);
    if (!teamId) setTeamId(id);
  };
  const steps = ["Teams", "Format", "Rules & name"];
  const canNext = step === 0 ? teamsOk : step === 1 ? !optionsError && oversOk : true;
  const ready = teamsOk && !optionsError && oversOk && rulesOk && !nameError;

  return (
    <div className="space-y-6 pb-16">
      <div className="space-y-4">
        <PageTitle back={<BackLink href="/league#tournaments">League</BackLink>} eyebrow="Custom tournament" title="New tournament"
          description={<>Pick {minTeams}–{maxTeams} teams from the {L.league.name} and the one you&apos;ll control. Every other match is simulated. Your progress is saved after every ball.</>} />
        <WizardSteps steps={steps} step={step} onStep={setStep} canGo={(i) => i <= step || (i === 1 ? teamsOk : teamsOk && !optionsError && oversOk)} />
      </div>

      {step === 0 && (
        <section className="space-y-5" aria-labelledby="pick-teams">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="pick-teams" className="font-display text-[1.375rem] font-semibold leading-tight">Choose the teams</h2>
              <p className="text-sm text-muted"><b className={cn("tabular-nums", n >= minTeams ? "text-success" : "text-fg")}>{n}</b> of {minTeams}–{maxTeams} selected</p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { const all = L.teams.slice(0, maxTeams).map((t) => t.id); setTeamIds(all); if (!teamId || !all.includes(teamId)) setTeamId(all[0]); }}>Select all</Button>
              <Button variant="ghost" size="sm" onClick={() => { setTeamIds([]); setTeamId(null); }} disabled={!n}>Clear</Button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5" role="group" aria-label="Tournament teams">
            {L.teams.map((t) => {
              const on = teamIds.includes(t.id);
              const s = strength.get(t.id);
              return (
                <button key={t.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(t.id)} disabled={!on && n >= maxTeams}
                  className={cn("flex items-center gap-3 rounded-md border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40", on ? "border-accent bg-accent-soft" : "border-line bg-card hover:border-line-strong hover:bg-card-hover")}>
                  <Crest teamId={t.id} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-tight">{t.name}</span>
                    {s && <span className="block text-xs text-muted">Bat {s.batting.toFixed(0)} · Bowl {s.bowling.toFixed(0)}</span>}
                  </span>
                  <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border", on ? "border-accent bg-accent text-accent-ink" : "border-line")} aria-hidden>{on && <Check className="h-3.5 w-3.5" />}</span>
                </button>
              );
            })}
          </div>
          <div>
            <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">Your team</h2>
            <p className="mb-3 text-sm text-muted">You control exactly one team: you play its matches ball by ball (or simulate them).</p>
            {n === 0 ? <p className="rounded-md border border-dashed border-line p-3 text-sm text-muted">Select teams above first.</p> : (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Your team">
                {teamIds.map((id) => (
                  <button key={id} role="radio" aria-checked={teamId === id} onClick={() => setTeamId(id)} className={cn("inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold", teamId === id ? "border-accent bg-accent-soft text-fg" : "border-line bg-bg-2 text-muted hover:text-fg")}>
                    <Crest teamId={id} size={20} />{L.teamName(id)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-6">
          <div>
            <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">Format</h2>
            <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Format">
              {(["KNOCKOUT", "ROUND_ROBIN", "GROUPS"] as const).map((f) => {
                const disabled = f === "GROUPS" && n < groupsMinTeams;
                const c = competitionMatchCount(f, n, f === "KNOCKOUT" ? 1 : rounds, f === "ROUND_ROBIN" ? finish : "NONE");
                return (
                  <button key={f} role="radio" aria-checked={format === f} disabled={disabled} onClick={() => setFormat(f)} className={tile(format === f)}>
                    <div className="font-display text-xl font-semibold">{FORMAT_LABEL[f]}</div>
                    <div className="text-sm text-muted">{FORMAT_TEXT[f]}</div>
                    <div className="mt-2 text-xs text-muted">{disabled ? `Needs at least ${groupsMinTeams} teams (you have ${n}).` : `${c.total} matches in total · up to ${c.maxUser} for you`}</div>
                  </button>
                );
              })}
            </div>
          </div>
          {format !== "ROUND_ROBIN" && (
            <div>
              <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">{format === "KNOCKOUT" ? "Seeding" : "Group draw"}</h2>
              <p className="mb-3 text-sm text-muted">{format === "KNOCKOUT" ? "Seeds decide the bracket: 1 and 2 can only meet in the final, and byes go to the top seeds." : "Teams are snake-seeded into the two groups (1→A, 2→B, 3→B, 4→A …)."}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Seeding">
                <button role="radio" aria-checked={seeding === "STRENGTH"} onClick={() => setSeeding("STRENGTH")} className={seg(seeding === "STRENGTH")}>By squad strength</button>
                <button role="radio" aria-checked={seeding === "RANDOM"} onClick={() => setSeeding("RANDOM")} className={seg(seeding === "RANDOM")}><Shuffle className="mr-1 inline h-4 w-4" />Random draw</button>
              </div>
            </div>
          )}
          {format !== "KNOCKOUT" && (
            <div>
              <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">{format === "GROUPS" ? "Group matches" : "Round robin"}</h2>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Rounds">
                <button role="radio" aria-checked={rounds === 1} onClick={() => setRounds(1)} className={seg(rounds === 1)}>Single (play each team once)</button>
                <button role="radio" aria-checked={rounds === 2} onClick={() => setRounds(2)} className={seg(rounds === 2)}>Double (home and away)</button>
              </div>
            </div>
          )}
          {format === "ROUND_ROBIN" && (
            <div>
              <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">After the round robin</h2>
              <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="After the round robin">
                {([["NONE", "Table decides", "Top of the table is champion."], ["FINAL", "Final", "1st v 2nd in a one-off final."], ["PLAYOFFS", "Playoffs", "Top 4: Qualifier 1, Eliminator, Qualifier 2, Final."]] as const).map(([f, label, text]) => {
                  const disabled = f === "PLAYOFFS" && n < playoffsMinTeams;
                  return (
                    <button key={f} role="radio" aria-checked={finish === f} disabled={disabled} onClick={() => setFinish(f)} className={tile(finish === f)}>
                      <div className="font-display text-lg font-semibold">{label}</div>
                      <div className="text-sm text-muted">{disabled ? `Needs at least ${playoffsMinTeams} teams.` : text}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">Overs per innings</h2>
            <p className="mb-3 text-sm text-muted">{fmtMin(matchMinutes(overs).typical).replace(/^a/, "A")} per match you play ball by ball (approx.). You can simulate any innings.</p>
            <OversPicker value={overs} onChange={setOvers} presets={OVERS_PRESETS} compact />
          </div>
          {optionsError && n >= minTeams && <Alert>{optionsError}</Alert>}
        </section>
      )}

      {step === 2 && (
        <section className="space-y-6">
          <div>
            <h2 className="mb-3 font-display text-[1.375rem] font-semibold leading-tight">Difficulty</h2>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => <button key={d} role="radio" aria-checked={difficulty === d} onClick={() => setDifficulty(d)} className={seg(difficulty === d)}>{DIFFICULTY_LABEL[d]}</button>)}
            </div>
            <p className="mt-2 text-sm text-muted">{DIFF_TEXT[difficulty]}</p>
          </div>
          <ConditionsPicker mode={condMode} onMode={setCondMode} value={cond} onChange={setCond} />
          {usesTable ? <PointsRulePicker value={points} onChange={setPoints} tieRule={tieRule} onTieRule={setTieRule} />
            : <p className="rounded-md border border-line bg-card p-4 text-sm text-muted">Knockout matches can&apos;t end level: a tie always goes to a Super Over.</p>}
          {usesTable && <p className="-mt-3 text-xs text-muted">Knockout and playoff matches always use a Super Over, whatever the tie rule.</p>}
          <div className="max-w-md">
            <Field label="Tournament name" htmlFor="t-name" error={nameError} hint={`${COMPETITION_LIMITS.nameMin}–${COMPETITION_LIMITS.nameMax} characters: letters, numbers, spaces and simple punctuation.`}>
              <Input id="t-name" value={name} maxLength={COMPETITION_LIMITS.nameMax + 10} onChange={(e) => setName(e.target.value)} aria-invalid={!!nameError} />
            </Field>
          </div>
          <div className="rounded-md border border-line bg-card p-4 sm:p-5">
            <h2 className="mb-3 font-display text-xl font-semibold">Summary</h2>
            <div className="flex flex-wrap items-start gap-4">
              {teamId && <Crest teamId={teamId} size={56} />}
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <div className="break-words font-display text-[1.375rem] font-semibold leading-tight">{"name" in nameCheck ? nameCheck.name : name}</div>
                {teamId && <div>You play as <b style={{ color: teamInk(L.team(teamId)) }}>{L.teamName(teamId)}</b></div>}
                <div className="text-muted">{FORMAT_LABEL[format]} · {n} teams{format !== "KNOCKOUT" ? ` · ${effRounds === 2 ? "double" : "single"} round robin` : ""}{format === "ROUND_ROBIN" ? ` · ${finish === "NONE" ? "table decides" : finish === "FINAL" ? "then a final" : "then playoffs"}` : ` · ${seeding === "STRENGTH" ? "seeded by strength" : "random draw"}`}</div>
                <div className="text-muted">{overs} overs · {DIFFICULTY_LABEL[difficulty]} · conditions {condMode === "RANDOM" ? "random per match" : "fixed"}{usesTable ? ` · points ${points.win}/${points.tie}/${points.loss} · ties: ${tieRule === "SUPER_OVER" ? "Super Over" : "shared"}` : ""}</div>
                <div className="text-muted">{counts.total} matches in total, up to {counts.maxUser} for you ({fmtMin(matchMinutes(overs).typical * counts.maxUser)} if you play them all, approx.).</div>
              </div>
            </div>
          </div>
          {create.error && <Alert>{create.error instanceof ApiError ? create.error.message : "Couldn't create the tournament – try again."}</Alert>}
        </section>
      )}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-10 flex items-center justify-between gap-3 rounded-md border border-line bg-bg-2 p-3 shadow-[var(--shadow-float)] lg:bottom-3 [@media(max-height:500px)]:static">
        <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted">{teamId && <Crest teamId={teamId} size={22} />}<span className="hidden truncate sm:inline">{n} team{n === 1 ? "" : "s"}{step > 0 ? ` · ${FORMAT_LABEL[format]}` : ""}</span></div>
        {step < 2 ? <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext}>Next <ArrowRight className="h-4 w-4" /></Button>
          : <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!ready}>Create tournament</Button>}
      </div>
    </div>
  );
}
