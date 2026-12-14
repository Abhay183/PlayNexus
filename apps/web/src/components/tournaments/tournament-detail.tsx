"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { FORMAT_LABEL, type TournamentDetail } from "@/lib/tournaments";
import { Alert, Avatar, Badge, EmptyState, ProgressBar } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";
import { Bracket } from "./bracket";
import { LocalTime } from "./local-time";
import { Fixtures, StandingsTable } from "./standings";
import { StatusBadge } from "./status-badge";

const noopSubscribe = () => () => {};
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

export function TournamentDetailView({ initial }: { initial: TournamentDetail }) {
  const qc = useQueryClient();
  const meQuery = useMe();
  // The server render never knows the viewer; hold viewer-specific UI until after hydration so both renders match.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const me = mounted ? meQuery.data : undefined;
  const meLoading = !mounted || meQuery.isLoading;
  const key = ["tournament", initial.slug, me?.id ?? null];
  const { data: t = initial } = useQuery({
    queryKey: key,
    queryFn: () => api<TournamentDetail>(`/tournaments/${initial.slug}`),
    initialData: me ? undefined : initial,
    enabled: !meLoading,
    // Live tournaments advance as matches finish; poll so the bracket stays current.
    refetchInterval: (q) => (q.state.data?.status === "IN_PROGRESS" ? 10_000 : false),
  });
  const reg = useMutation({
    mutationFn: (on: boolean) => api(`/tournaments/${t.slug}/register`, { method: on ? "POST" : "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tournament", initial.slug] }),
  });

  const viewerId = me?.id;
  const registered = !!t.viewer?.registered;
  const ready = t.matches.filter((m) => t.viewer?.readyMatchIds.includes(m.id));
  const canPlay = t.status === "IN_PROGRESS";
  const full = t.participantCount >= t.maxParticipants;
  const myResult = viewerId ? t.participants.find((p) => p.user.id === viewerId) : undefined;

  const regText = t.status === "REGISTRATION"
    ? (t.registrationOpen ? (t.registrationClosesAt ? <>Closes <LocalTime iso={t.registrationClosesAt} /></> : "Open until it starts") : full ? "Full" : "Closed")
    : "Closed";

  return (
    <div className="pb-12">
      <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted">
        <Link href="/tournaments" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Tournaments</Link> <span aria-hidden>/</span> <span aria-current="page" className="text-fg">{t.title}</span>
      </nav>

      <header className="mt-3 grid gap-6 border-b border-line pb-8 md:grid-cols-[minmax(0,1fr)_220px] md:items-start">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            <StatusBadge status={t.status} registrationOpen={t.registrationOpen} full={full} />
            <span>{FORMAT_LABEL[t.format]}</span>
            <span aria-hidden>·</span>
            <Link href={`/games/${t.game.slug}`} className="text-fg hover:text-accent">{t.game.title}</Link>
          </div>
          <h1 className="font-display text-[2.25rem] font-bold leading-[1.05] sm:text-5xl">{t.title}</h1>
          <p className="mt-3 max-w-2xl whitespace-pre-line text-muted">{t.description}</p>
        </div>
        {t.game.thumbnailUrl && (
          <Link href={`/games/${t.game.slug}`} className="hidden overflow-hidden rounded-md border border-line md:block" aria-label={`About ${t.game.title}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t.game.thumbnailUrl} alt="" className="aspect-[16/10] w-full object-cover" />
          </Link>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3 md:col-span-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-subtle">Players</dt>
            <dd className="mt-1 font-display text-3xl font-semibold leading-none tabular-nums">{t.participantCount}<span className="text-lg text-muted">/{t.maxParticipants}</span></dd>
            <dd className="mt-2 max-w-40"><ProgressBar value={t.participantCount / Math.max(1, t.maxParticipants)} label="Places taken" /></dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-subtle">Starts</dt>
            <dd className="mt-1 font-medium"><LocalTime iso={t.startsAt} /></dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs font-medium uppercase tracking-wide text-subtle">Sign-up</dt>
            <dd className="mt-1 font-medium">{regText}</dd>
          </div>
        </dl>
      </header>

      {t.status === "COMPLETED" && t.winner && (
        <div className="flex items-center gap-4 border-b border-line py-6">
          <Avatar src={t.winner.avatarUrl} name={t.winner.displayName} size={48} />
          <div className="min-w-0">
            <p className="text-sm text-muted">Winner{t.endedAt && <>, <LocalTime iso={t.endedAt} mode="date" /></>}</p>
            <p className="truncate font-display text-3xl font-semibold leading-tight text-accent">{t.winner.displayName}{t.winner.id === viewerId && <span className="text-fg"> (that&apos;s you)</span>}</p>
          </div>
        </div>
      )}
      {t.status === "CANCELLED" && <div className="mt-6"><Alert>The organisers cancelled this tournament.</Alert></div>}

      <div className="space-y-3 py-6">
        {reg.error && <Alert>{reg.error instanceof Error ? reg.error.message : "That didn't work. Try again."}</Alert>}
        {ready.length > 0 && (
          <div className="rounded-md border border-line border-l-[3px] border-l-accent bg-bg-2 p-4">
            <p className="mb-3 font-semibold">{ready.length > 1 ? "You have matches ready" : "Your match is ready"}</p>
            <ul className="flex flex-wrap gap-2">
              {ready.map((m) => {
                const opp = m.playerA?.id === viewerId ? m.playerB : m.playerA;
                return (
                  <li key={m.id} className="max-w-full">
                    <LinkButton href={`/tournaments/${t.slug}/play/${m.id}`} className="max-w-full"><Play size={16} aria-hidden /> <span className="truncate">Play {opp?.displayName ?? "your opponent"} <span className="font-normal">· {m.label}</span></span></LinkButton>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {t.status === "REGISTRATION" && (
          meLoading ? <div className="skeleton h-11 w-48 rounded" /> : !me ? (
            <div className="flex flex-wrap items-center gap-3">
              <LinkButton href={`/login?next=${encodeURIComponent(`/tournaments/${t.slug}`)}`}>Log in to sign up</LinkButton>
              <span className="text-sm text-muted">You need an account so results can be recorded.</span>
            </div>
          ) : registered ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="success">You&apos;re in</Badge>
              <Button variant="secondary" loading={reg.isPending} onClick={() => reg.mutate(false)}>Withdraw</Button>
            </div>
          ) : t.registrationOpen ? (
            <Button loading={reg.isPending} onClick={() => reg.mutate(true)}>Sign up</Button>
          ) : (
            <p className="text-sm text-muted">{full ? "This tournament is full." : "Sign-up has closed."}</p>
          )
        )}
        {t.status === "IN_PROGRESS" && registered && ready.length === 0 && myResult && (
          <p className="text-sm text-muted">{myResult.eliminated ? "You're out. Thanks for playing." : t.format === "ROUND_ROBIN" ? "You've played all your matches. Final standings appear when everyone's done." : "Your next match isn't ready yet. We'll send you a notification once your opponent is known."}</p>
        )}
      </div>

      {t.matches.length > 0 ? (
        t.format === "ROUND_ROBIN" ? (
          <div className="mb-12 space-y-10">
            <section aria-labelledby="t-standings">
              <h2 id="t-standings" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">Standings</h2>
              {t.standings && <StandingsTable rows={t.standings} viewerId={viewerId} done={t.status === "COMPLETED"} />}
              <p className="mt-2 text-xs text-muted">Win 3, draw 1, loss 0. Ties go to head-to-head points between the tied players, then wins, then the random seed drawn at the start.</p>
            </section>
            <section aria-labelledby="t-fixtures">
              <h2 id="t-fixtures" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">Fixtures</h2>
              <Fixtures matches={t.matches} viewerId={viewerId} slug={t.slug} canPlay={canPlay} />
            </section>
          </div>
        ) : (
          <section className="mb-12" aria-labelledby="t-bracket">
            <h2 id="t-bracket" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">Bracket</h2>
            <Bracket matches={t.matches} rounds={t.rounds} viewerId={viewerId} slug={t.slug} canPlay={canPlay} champion={t.winner} />
          </section>
        )
      ) : (
        <section className="mb-12" aria-labelledby="t-bracket">
          <h2 id="t-bracket" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">{t.format === "ROUND_ROBIN" ? "Standings" : "Bracket"}</h2>
          <EmptyState mascot="wave" compact title={t.status === "CANCELLED" ? "No matches were played" : "The draw happens when it starts"} description={t.status === "CANCELLED" ? undefined : "The server seeds players at random when the organisers start the tournament."} />
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-labelledby="t-rules">
          <h2 id="t-rules" className="mb-3 font-display text-[1.75rem] font-semibold leading-none">Rules</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-fg/90">{t.rules}</p>
          <h3 className="mb-2 mt-6 text-sm font-semibold">Same for every tournament</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>The PlayNexus game server decides every result. Players can&apos;t submit scores.</li>
            <li>Resigning, leaving a live game or staying disconnected for 30 seconds loses that game{t.game.turnTimeMs ? `, and so does running out of turn time (${Math.round(t.game.turnTimeMs / 1000)} seconds a turn)` : ""}.</li>
            {t.format === "SINGLE_ELIMINATION"
              ? <li>A draw doesn&apos;t settle a knockout match. Play again (Rematch) until someone wins.</li>
              : <li>A draw counts and is worth one point to each player.</li>}
            <li>The server draws the seeding at random when the tournament starts{t.format === "SINGLE_ELIMINATION" ? ". If the field isn't a power of two, the top seeds get byes" : ""}.</li>
          </ul>
        </section>
        <section aria-labelledby="t-players">
          <h2 id="t-players" className="mb-3 flex items-baseline gap-2.5 font-display text-[1.75rem] font-semibold leading-none">Players <span className="font-sans text-sm font-medium tabular-nums text-subtle">{t.participantCount}</span></h2>
          {t.participants.length === 0 ? (
            <p className="border-t border-line py-5 text-sm text-muted">{t.status === "REGISTRATION" ? "Nobody has signed up yet." : "No players."}</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {t.participants.map((p) => (
                <li key={p.user.id} className={cn("flex items-center gap-3 px-1 py-2.5", p.user.id === viewerId && "bg-accent-soft")}>
                  <Avatar src={p.user.avatarUrl} name={p.user.displayName} size={30} />
                  <Link href={`/u/${p.user.username}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-accent pointer-coarse:py-2">{p.user.displayName}</Link>
                  {p.finalRank === 1 ? <Badge tone="accent">1st</Badge>
                    : p.finalRank ? <span className="text-xs tabular-nums text-muted">{ordinal(p.finalRank)}</span>
                    : p.eliminated ? <span className="text-xs text-muted">Out</span>
                    : p.seed ? <span className="text-xs tabular-nums text-muted">Seed {p.seed}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
