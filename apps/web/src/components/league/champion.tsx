"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Award, Crown, Star } from "lucide-react";
import { STAGE_REACHED_LABEL, type AwardEntry, type SeasonAwardsFull, type SeasonRecords, type TournamentAwards } from "@/lib/league-api";
import { Crest, ordinal, teamInk } from "./team";
import { CapIcon, capInk } from "./cap";
import { LeagueDataProvider, useLeague, useMaybeLeague } from "./league-data";
import { leagueSfx } from "./match/sfx";
import { SectionTitle } from "./ui/primitives";

export const MVP_RULE = "MVP points per match: 1 per run, +1 per four, +2 per six, +10 for a fifty (+20 for a hundred); 25 per wicket, +1 per dot ball, +12 per maiden, +10 for 3+ wickets; 8 per catch, 10 per stumping, 8 per run-out.";

function Confetti() {
  const colors = ["#805CFF", "#00D4FF", "#FFB547", "#22C98A", "#FF4D6D", "#F7F8FC"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden [html[data-effects=reduced]_&]:hidden [html[data-motion=reduce]_&]:hidden" aria-hidden>
      <style>{`@keyframes npl-fall{0%{transform:translateY(-20px) rotate(0)}100%{transform:translateY(520px) rotate(540deg)}}@media (prefers-reduced-motion: reduce){.npl-confetti{display:none}}`}</style>
      {Array.from({ length: 36 }, (_, i) => (
        <span key={i} className="npl-confetti absolute top-0 block h-2.5 w-1.5 rounded-sm" style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animation: `npl-fall ${2.6 + (i % 5) * 0.5}s linear ${(i % 7) * 0.3}s infinite`, opacity: 0.85 }} />
      ))}
    </div>
  );
}

function AwardCard({ icon, title, a, note, colour }: { icon: React.ReactNode; title: string; a: AwardEntry | null; note?: string; colour?: string }) {
  const L = useLeague();
  return (
    <div className="rounded-2xl border border-line bg-card/80 p-4" style={colour ? { borderColor: `${colour}66`, background: `linear-gradient(150deg, ${colour}1f, transparent 60%), rgb(23 29 46 / 0.8)` } : undefined}>
      <div className={`mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${colour ? "" : "text-warning"}`} style={colour ? { color: capInk(colour) } : undefined}>{icon}{title}</div>
      {a ? (
        <div className="flex items-center gap-3">
          <Crest teamId={a.teamId} size={36} />
          <div className="min-w-0">
            <div className="truncate font-display font-bold" title={a.name}>{a.name}</div>
            <div className="text-xs text-muted">{L.teamName(a.teamId)} · {a.detail}</div>
          </div>
        </div>
      ) : <p className="text-sm text-muted">Not awarded</p>}
      {note && <p className="mt-2 text-[11px] text-muted">{note}</p>}
    </div>
  );
}

interface RecordItem { label: string; value: string; who: string | null; vs?: string; href: string | null; team: string; datasetId?: string }

function RecordCard({ r }: { r: RecordItem }) {
  const L = useMaybeLeague();
  const who = r.who ?? `${L?.teamName(r.team) ?? r.team}${r.vs ? ` v ${L?.teamShort(r.vs) ?? r.vs}` : ""}`;
  const body = (<><div className="text-[10px] font-bold uppercase tracking-widest text-muted">{r.label}</div><div className="mt-1 whitespace-nowrap font-gaming text-2xl font-bold leading-none tabular-nums">{r.value}</div><div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-muted"><Crest teamId={r.team} size={14} /><span className="truncate" title={who}>{who}</span></div></>);
  return r.href ? <Link href={r.href} className="block h-full rounded-xl border border-line bg-card/60 p-3.5 transition-colors hover:border-violet/50">{body}</Link> : <div className="h-full rounded-xl border border-line bg-card/60 p-3.5">{body}</div>;
}

/** Season / all-time records. All-time records carry their season's datasetId, so names come from that version. */
export function RecordsList({ records }: { records?: SeasonRecords }) {
  if (!records) return null;
  const items = [
    records.highestTotal && { label: "Highest team total", value: `${records.highestTotal.runs}/${records.highestTotal.wickets} (${records.highestTotal.overs})`, who: null, vs: records.highestTotal.vs, href: `/league/match/${records.highestTotal.matchId}`, team: records.highestTotal.teamId, datasetId: records.highestTotal.datasetId },
    records.bestBatting && { label: "Best batting", value: `${records.bestBatting.runs}${records.bestBatting.notOut ? "*" : ""} (${records.bestBatting.balls})`, who: records.bestBatting.name, href: `/league/match/${records.bestBatting.matchId}`, team: records.bestBatting.teamId, datasetId: records.bestBatting.datasetId },
    records.bestBowling && { label: "Best bowling", value: `${records.bestBowling.wickets}/${records.bestBowling.runs}`, who: records.bestBowling.name, href: `/league/match/${records.bestBowling.matchId}`, team: records.bestBowling.teamId, datasetId: records.bestBowling.datasetId },
    records.mostSixes && { label: "Most sixes", value: String(records.mostSixes.sixes), who: records.mostSixes.name, href: null, team: records.mostSixes.teamId, datasetId: records.mostSixes.datasetId },
  ].filter(Boolean) as RecordItem[];
  if (!items.length) return null;
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((r) => (
        <li key={r.label}>{r.datasetId ? <LeagueDataProvider datasetId={r.datasetId} fallback={<div className="skeleton h-24 rounded-xl" />}><RecordCard r={r} /></LeagueDataProvider> : <RecordCard r={r} />}</li>
      ))}
    </ul>
  );
}

/** Season champion screen; custom tournaments pass their own heading, trophy name and finish text. */
export function ChampionScreen({ champion, userTeam, awards, heading = "Season champions", trophy, finishText, recordsTitle = "Season records" }: {
  champion: string; userTeam: string; awards: SeasonAwardsFull | TournamentAwards | null; heading?: string; trophy?: string; finishText?: string; recordsTitle?: string;
}) {
  const L = useLeague();
  const won = champion === userTeam;
  useEffect(() => { if (won) leagueSfx.champion(); }, [won]);
  const finish = finishText ? null : (awards as SeasonAwardsFull | null)?.userFinish;
  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl border border-warning/30 bg-[radial-gradient(70%_120%_at_50%_0%,rgb(255_181_71/0.22),transparent_70%)] bg-bg-2/80 px-5 py-10 text-center">
        <Confetti />
        <div className="relative flex flex-col items-center gap-3">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-warning"><Crown className="h-4 w-4" /> {heading}</p>
          <Crest teamId={champion} size={110} title={L.teamName(champion)} />
          <h2 className="font-display text-3xl font-bold sm:text-4xl" style={{ color: teamInk(L.team(champion)) }}>{L.teamName(champion)}</h2>
          <p className="text-muted">{won ? `You lifted the ${trophy ?? L.league.name} trophy – what a ${finishText ? "tournament" : "season"}!` : finishText ?? `Your season: ${finish ? `${ordinal(finish.leaguePosition)} in the league · ${STAGE_REACHED_LABEL[finish.stageReached]}` : "complete"}.`}</p>
        </div>
      </section>
      {awards && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AwardCard icon={<CapIcon colour={L.awards.runLeader.colour} size={26} />} colour={L.awards.runLeader.colour} title={L.awards.runLeader.name} a={awards.goldBat} note="Most runs (tie: higher SR, fewer balls)" />
            <AwardCard icon={<CapIcon colour={L.awards.wicketLeader.colour} size={26} />} colour={L.awards.wicketLeader.colour} title={L.awards.wicketLeader.name} a={awards.goldBall} note="Most wickets (tie: lower economy)" />
            <AwardCard icon={<Award className="h-4 w-4" />} title={L.awards.mvp.name} a={awards.mvp} note="Most MVP points" />
            <AwardCard icon={<Star className="h-4 w-4" />} title={L.awards.emerging.name} a={awards.emerging} note="Best MVP points, aged 23 or under" />
          </div>
          <details className="group rounded-xl border border-line bg-card/40 px-4 py-2.5 text-xs text-muted">
            <summary className="cursor-pointer select-none font-semibold text-fg/80 hover:text-fg">How {L.awards.mvp.name} points are calculated</summary>
            <p className="mt-2 leading-relaxed">{MVP_RULE}</p>
          </details>
          {awards.records && <div><SectionTitle>{recordsTitle}</SectionTitle><RecordsList records={awards.records} /></div>}
        </>
      )}
    </div>
  );
}
