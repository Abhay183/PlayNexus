import type { Metadata } from "next";
import { SectionHeader } from "@/components/ui/primitives";
import { FranchiseGallery, MySeasons } from "@/components/league/hub";
import { LeagueMasthead, SeasonFormat, TeamsGrid } from "@/components/league/hub-sections";
import { MyTournaments } from "@/components/league/tournament/my-tournaments";

export const metadata: Metadata = {
  title: "T20 League",
  description: "Run a T20 franchise in the PlayNexus league: ball-by-ball batting and bowling, points table with net run rate, playoffs and season awards.",
  alternates: { canonical: "/league" },
};

export default function LeagueHubPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <LeagueMasthead />

      <div className="space-y-14 py-10">
        <section aria-labelledby="seasons-h">
          <SectionHeader id="seasons-h" title="Your seasons" subtitle="Saved after every ball, so you can stop mid-over." />
          <MySeasons />
        </section>
        <section aria-labelledby="teams-h">
          <SectionHeader id="teams-h" title="The teams" subtitle="Squad ratings are averages of each team's best XI. Pick a team to start a season with it." />
          <TeamsGrid />
          <details className="group mt-4 rounded-md border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
              Compare every squad side by side
              <span className="text-muted transition-transform duration-150 group-open:rotate-90" aria-hidden>›</span>
            </summary>
            <div className="border-t border-line p-2 sm:p-3"><FranchiseGallery /></div>
          </details>
        </section>
        <section aria-labelledby="format-h">
          <SectionHeader id="format-h" title="Season format" subtitle="From the league stage to the final, the same route every season." />
          <SeasonFormat />
        </section>
        <section id="tournaments" aria-labelledby="tournaments-h" className="scroll-mt-20">
          <SectionHeader id="tournaments-h" title="Custom tournaments" subtitle="Three to twelve teams: knockout, round robin, or groups then knockout." />
          <MyTournaments />
        </section>
        <p className="border-t border-line pt-6 text-xs leading-relaxed text-muted">
          Team and player data:{" "}
          <a href="https://cricsheet.org/" target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">Cricsheet</a> (
          <a href="https://opendatacommons.org/licenses/by/1-0/" target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">ODC-By 1.0</a>),{" "}
          <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">Wikidata</a> (CC0) and{" "}
          <a href="https://en.wikipedia.org/" target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">Wikipedia</a> contributors (
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">CC BY-SA 4.0</a>). Player ratings are computed by PlayNexus. Team names are used for identification only; PlayNexus is not affiliated with the IPL, BCCI or any franchise.
        </p>
      </div>
    </div>
  );
}
