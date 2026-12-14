"use client";
import Link from "next/link";
import type { GameCard } from "@/lib/types";
import { Crest } from "@/components/league/team";
import { LeagueDataProvider, useLeague } from "@/components/league/league-data";
import { LinkButton } from "@/components/ui/button";

/**
 * Cricket feature: the T20 league (published dataset from the API) plus the standalone cricket games.
 * League and team names come from the dataset, never hard-coded.
 */
export function LeagueFeature({ cricketGames }: { cricketGames: GameCard[] }) {
  return (
    <section aria-labelledby="league-feature" className="mb-14 overflow-hidden rounded-md border border-line bg-bg-2">
      <div className="grid lg:grid-cols-[1.7fr_1fr]">
        <div className="p-5 sm:p-8">
          <LeagueDataProvider fallback={<LeagueBody name={null} teams={null} />}>
            <FromData />
          </LeagueDataProvider>
        </div>
        {cricketGames.length > 0 && (
          <div className="border-t border-line p-5 sm:p-8 lg:border-l lg:border-t-0">
            <h3 className="font-display text-xl font-semibold">Quick cricket games</h3>
            <p className="mt-1 text-sm text-muted">One innings, no season to manage.</p>
            <ul className="mt-4">
              {cricketGames.map((g) => (
                <li key={g.slug} className="border-t border-line first:border-t-0">
                  <Link href={`/play/${g.slug}`} className="group flex items-center gap-3 py-3">
                    {g.thumbnailUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={g.thumbnailUrl} alt="" loading="lazy" className="h-12 w-[76px] shrink-0 rounded object-cover" />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-semibold group-hover:text-accent">{g.title}</span>
                      <span className="line-clamp-1 text-xs text-muted">{g.shortDescription}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function FromData() {
  const L = useLeague();
  return <LeagueBody name={L.league.name} teams={L.teams.map((t) => t.id)} />;
}

function LeagueBody({ name, teams }: { name: string | null; teams: string[] | null }) {
  return (
    <>
      <p className="text-sm font-semibold text-accent">T20 franchise league</p>
      <h2 id="league-feature" className="mt-1 font-display text-[2.25rem] font-bold uppercase leading-[0.95] sm:text-5xl">{name ?? "Cricket league"}</h2>
      <p className="mt-4 max-w-xl text-fg/85">
        Take charge of {teams ? `one of ${teams.length} franchises` : "a franchise"} for a full season: league stage, playoffs and a final, from 2 to 20 overs a side.
        The table, the caps and the awards are worked out from your own matches.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <LinkButton href="/league">Start a season</LinkButton>
        <LinkButton href="/league/exhibition" variant="secondary">One-off match, no account</LinkButton>
      </div>
      <div className="mt-7 flex flex-wrap gap-2" aria-hidden>
        {teams ? teams.map((id) => <Crest key={id} teamId={id} size={36} />) : Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton h-9 w-9 rounded" />)}
      </div>
    </>
  );
}
