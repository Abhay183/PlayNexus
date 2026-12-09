import type { Metadata } from "next";
import { Radio, Trophy, UserPlus } from "lucide-react";
import { publicGet } from "@/lib/server-api";
import type { TournamentListItem } from "@/lib/tournaments";
import { EmptyState, SectionHeader } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { BracketArt } from "@/components/tournaments/bracket-art";
import { TournamentCard } from "@/components/tournaments/tournament-card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Tournaments",
  description: "Bracket and round-robin tournaments on PlayNexus. Every match is played live and decided by the game server.",
  alternates: { canonical: "/tournaments" },
};

function Grid({ items }: { items: TournamentListItem[] }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map((t) => <TournamentCard key={t.id} t={t} />)}</div>;
}

export default async function TournamentsPage() {
  const list = await publicGet<TournamentListItem[]>("/tournaments", 15);
  const open = list?.filter((t) => t.status === "REGISTRATION") ?? [];
  const live = list?.filter((t) => t.status === "IN_PROGRESS") ?? [];
  const done = (list?.filter((t) => t.status === "COMPLETED") ?? []).sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <section className="relative -mx-4 mb-10 overflow-hidden border-white/[0.07] bg-[radial-gradient(80%_120%_at_0%_0%,rgb(128_92_255/0.22),transparent_60%),radial-gradient(60%_100%_at_100%_100%,rgb(0_212_255/0.14),transparent_60%)] bg-bg-2/70 px-5 py-10 sm:mx-0 sm:mt-6 sm:rounded-3xl sm:border sm:px-10">
        <div className="grid items-center gap-6 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-cyan">Compete</p>
            <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">Tour<span className="text-gradient">naments</span></h1>
            <p className="mt-3 max-w-xl text-muted">Sign up, get drawn into a bracket and play your matches live against real opponents. Every result is decided by the game server – no self-reported scores.</p>
            <div className="mt-5 flex flex-wrap gap-2 text-sm">
              <span className="rounded-lg border border-line bg-card/70 px-3 py-1.5"><span className="font-bold tabular-nums">{open.length}</span> <span className="text-muted">open for registration</span></span>
              <span className="rounded-lg border border-line bg-card/70 px-3 py-1.5"><span className="font-bold tabular-nums">{live.length}</span> <span className="text-muted">in progress</span></span>
              <span className="rounded-lg border border-line bg-card/70 px-3 py-1.5"><span className="font-bold tabular-nums">{done.length}</span> <span className="text-muted">completed</span></span>
            </div>
          </div>
          <BracketArt className="mx-auto hidden w-full max-w-sm md:block" />
        </div>
      </section>

      {list === null ? (
        <EmptyState mascot="oops" title="We can't load tournaments right now" description="Please try again in a moment." action={<LinkButton href="/tournaments">Retry</LinkButton>} />
      ) : list.length === 0 ? (
        <EmptyState mascot="wave" title="No tournaments yet" description="There aren't any tournaments scheduled right now. Warm up in the multiplayer lobby in the meantime." action={<LinkButton href="/multiplayer">Play multiplayer</LinkButton>} />
      ) : (
        <div className="space-y-12 pb-12">
          {live.length > 0 && <section><SectionHeader icon={<Radio />} title="Live now" subtitle="Brackets update as matches finish." /><Grid items={live} /></section>}
          <section>
            <SectionHeader icon={<UserPlus />} title="Upcoming" subtitle="Registration is open – grab a spot before the draw." />
            {open.length ? <Grid items={open} /> : <EmptyState mascot="sleep" tone="cyan" title="Nothing open for registration" description="New tournaments appear here as soon as organisers open sign-ups." />}
          </section>
          {done.length > 0 && <section><SectionHeader icon={<Trophy />} title="Completed" subtitle="Final brackets and champions." /><Grid items={done} /></section>}
        </div>
      )}
    </div>
  );
}
