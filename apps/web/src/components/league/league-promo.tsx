"use client";
import Link from "next/link";
import { ArrowRight, Trophy } from "lucide-react";
import { Crest } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";

/** Compact entry point to the T20 league (published dataset), used on the home Sports Arena and the Sportsverse world. */
export function LeaguePromo({ className = "" }: { className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220] p-5 sm:p-6 ${className}`}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_140%_at_100%_0%,#FFB54726,transparent_60%),radial-gradient(60%_120%_at_0%_100%,#22C98A1f,transparent_60%)]" aria-hidden />
      <LeagueDataProvider fallback={<PromoBody name="T20 League" teams={null} />}>
        <PromoFromData />
      </LeagueDataProvider>
    </div>
  );
}

function PromoFromData() {
  const L = useLeague();
  return <PromoBody name={L.league.name} teams={L.teams.map((t) => t.id)} />;
}

function PromoBody({ name, teams }: { name: string; teams: string[] | null }) {
  return (
    <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
      <div className="max-w-xl">
        <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-warning"><Trophy size={14} /> {name}</p>
        <h3 className="font-display text-xl font-bold tracking-tight sm:text-2xl">Run your own T20 franchise season</h3>
        <p className="mt-1 text-sm text-muted">Pick {teams ? `one of ${teams.length}` : "a"} franchise{teams ? "s" : ""}, choose 2–20 overs, bat and bowl ball by ball, chase a playoff spot and lift the trophy. Every stat comes from your own matches.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/league" className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-bg transition-transform hover:-translate-y-0.5">Enter the league <ArrowRight size={16} /></Link>
          <Link href="/league/exhibition" className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10">Quick exhibition · no account</Link>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-5 gap-2 self-start md:self-center" aria-hidden>
        {teams ? teams.map((id) => <Crest key={id} teamId={id} size={40} />) : Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton h-10 w-10 rounded-xl" />)}
      </div>
    </div>
  );
}
