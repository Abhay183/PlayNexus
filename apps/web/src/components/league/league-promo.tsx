"use client";
import { LinkButton } from "@/components/ui/button";
import { Crest } from "./team";
import { LeagueDataProvider, useLeague } from "./league-data";

/** Compact entry point to the T20 league (published dataset), used on the home Sports Arena and the Sportsverse world. */
export function LeaguePromo({ className = "" }: { className?: string }) {
  return (
    <div className={`rounded-md border border-line bg-bg-2 p-5 sm:p-6 ${className}`}>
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
    <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
      <div className="max-w-xl">
        <p className="mb-1 text-sm font-semibold text-accent">{name}</p>
        <h3 className="font-display text-[1.75rem] font-semibold leading-none">Run a T20 season</h3>
        <p className="mt-2 text-sm text-muted">Pick {teams ? `one of ${teams.length}` : "a"} franchise{teams ? "s" : ""}, set 2 to 20 overs and play it ball by ball. The table and the awards come from your own matches.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href="/league">Start a season</LinkButton>
          <LinkButton href="/league/exhibition" variant="secondary">One-off match, no account</LinkButton>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-5 gap-2 self-start md:self-center" aria-hidden>
        {teams ? teams.map((id) => <Crest key={id} teamId={id} size={40} />) : Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton h-10 w-10 rounded" />)}
      </div>
    </div>
  );
}
