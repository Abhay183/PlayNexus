import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, GitBranch, Shield, Trophy, Users } from "lucide-react";
import { SectionHeader } from "@/components/ui/primitives";
import { CrestFan, FranchiseGallery, HowItWorks, HubActions, HubHeading, MySeasons } from "@/components/league/hub";
import { MyTournaments } from "@/components/league/tournament/my-tournaments";

export const metadata: Metadata = {
  title: "T20 League",
  description: "Run a T20 franchise in the PlayNexus league: ball-by-ball batting and bowling, points table with net run rate, playoffs and season awards.",
  alternates: { canonical: "/league" },
};

export default function LeagueHubPage() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <section className="relative -mx-4 mb-10 overflow-hidden border-white/[0.07] bg-[radial-gradient(80%_120%_at_0%_0%,rgb(128_92_255/0.24),transparent_60%),radial-gradient(60%_100%_at_100%_100%,rgb(0_212_255/0.16),transparent_60%)] bg-bg-2/70 px-5 py-10 sm:mx-0 sm:mt-6 sm:rounded-3xl sm:border sm:px-10">
        <div className="grid items-center gap-8 md:grid-cols-[1.25fr_1fr]">
          <div>
            <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan/30 bg-cyan/10 px-3 py-1 text-xs font-semibold text-cyan">A PlayNexus T20 league · every stat from your own matches</p>
            <HubHeading />
            <HubActions />
          </div>
          <CrestFan className="hidden md:block" />
        </div>
      </section>

      <div className="space-y-12 pb-12">
        <section>
          <SectionHeader icon={<Trophy />} title="Your seasons" subtitle="Pick up exactly where you left off – every ball is saved." />
          <MySeasons />
        </section>
        <section id="tournaments" className="scroll-mt-20">
          <SectionHeader icon={<GitBranch />} title="Custom tournaments" subtitle="Your own competition: 3–12 teams, knockout, round robin or groups → knockout. Saved after every ball." />
          <MyTournaments />
        </section>
        <section>
          <SectionHeader icon={<Users />} title="The franchises" subtitle="Strengths are computed from each squad's player ratings." />
          <FranchiseGallery />
        </section>
        <section className="rounded-2xl border border-line bg-card/50 p-5 text-sm text-muted">
          <h2 className="mb-2 flex items-center gap-2 font-display text-base font-bold text-fg"><Shield className="h-4 w-4 text-violet-soft" /> How a season works</h2>
          <HowItWorks />
        </section>
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card/50 p-5 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="mb-1 flex items-center gap-2 font-display text-base font-bold text-fg"><BookOpen className="h-4 w-4 text-cyan" /> Real IPL history, 2008 onwards</h2>
            <p>Separate from this game: real seasons, scorecards and player records from Cricsheet&apos;s open ball-by-ball data. PlayNexus is not affiliated with the IPL or BCCI.</p>
          </div>
          <Link href="/cricket-history" className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-white/15 bg-white/5 px-4 py-2 font-semibold text-fg hover:bg-white/10 sm:self-center">Open IPL history <ArrowRight className="h-4 w-4" /></Link>
        </section>
        <p className="text-xs leading-relaxed text-muted">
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
