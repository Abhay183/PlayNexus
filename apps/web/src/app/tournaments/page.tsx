import type { Metadata } from "next";
import { publicGet } from "@/lib/server-api";
import type { TournamentListItem } from "@/lib/tournaments";
import { EmptyState, SectionHeader } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { PageHeading } from "@/components/games/game-browser";
import { TournamentCard } from "@/components/tournaments/tournament-card";

// ISR: the list is public; refreshed every 15 s (matches the fetch below) instead of an API call per visit.
export const revalidate = 15;
export const metadata: Metadata = {
  title: "Tournaments",
  description: "Knockout and round-robin tournaments on PlayNexus. Every match is played live and decided by the game server.",
  alternates: { canonical: "/tournaments" },
};

function List({ items }: { items: TournamentListItem[] }) {
  return <ul className="divide-y divide-line border-y border-line">{items.map((t) => <li key={t.id}><TournamentCard t={t} /></li>)}</ul>;
}

export default async function TournamentsPage() {
  const list = await publicGet<TournamentListItem[]>("/tournaments", 15);
  const open = list?.filter((t) => t.status === "REGISTRATION") ?? [];
  const live = list?.filter((t) => t.status === "IN_PROGRESS") ?? [];
  const done = (list?.filter((t) => t.status === "COMPLETED") ?? []).sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Tournaments" subtitle="Sign up, get drawn into a bracket and play your matches live against the other entrants. The game server decides every result, so nobody types in their own score." />

      {list === null ? (
        <EmptyState mascot="oops" title="We can't load tournaments" description="The server didn't answer. Give it a minute and reload." action={<LinkButton href="/tournaments" variant="secondary">Reload</LinkButton>} />
      ) : list.length === 0 ? (
        <EmptyState mascot="wave" title="No tournaments yet" description="Nothing is scheduled right now. The multiplayer lobby is open in the meantime." action={<LinkButton href="/multiplayer" variant="secondary">Go to the lobby</LinkButton>} />
      ) : (
        <div className="space-y-12">
          {live.length > 0 && <section aria-labelledby="t-live"><SectionHeader id="t-live" title="Being played now" count={live.length} subtitle="Brackets update as matches finish." /><List items={live} /></section>}
          <section aria-labelledby="t-open">
            <SectionHeader id="t-open" title="Open for sign-up" count={open.length || undefined} subtitle={open.length ? "Grab a place before the draw." : undefined} />
            {open.length ? <List items={open} /> : <p className="border-t border-line py-5 text-sm text-muted">Nothing is open for sign-up right now. New tournaments show up here as soon as they open.</p>}
          </section>
          {done.length > 0 && <section aria-labelledby="t-done"><SectionHeader id="t-done" title="Finished" count={done.length} subtitle="Final brackets and who won." /><List items={done} /></section>}
        </div>
      )}
    </div>
  );
}
