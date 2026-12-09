"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Crown, Gamepad2, LogIn, Play, ScrollText, Swords, Timer, UserMinus, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { FORMAT_LABEL, type TournamentDetail } from "@/lib/tournaments";
import { Alert, Avatar, Badge, Card, EmptyState, ProgressBar } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";
import { Bracket } from "./bracket";
import { LocalTime } from "./local-time";
import { Fixtures, StandingsTable } from "./standings";
import { StatusBadge } from "./status-badge";

const noopSubscribe = () => () => {};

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
  const accent = t.game.accentColor || "#805CFF";
  const full = t.participantCount >= t.maxParticipants;
  const myResult = viewerId ? t.participants.find((p) => p.user.id === viewerId) : undefined;

  return (
    <div className="pb-12">
      {/* Hero */}
      <section className="relative -mx-4 mb-6 overflow-hidden border-white/[0.07] bg-bg-2/70 px-5 py-8 sm:mx-0 sm:mt-6 sm:rounded-3xl sm:border sm:px-8">
        {t.game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.game.thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-20" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/90 to-bg/40" />
        <div className="relative">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <StatusBadge status={t.status} registrationOpen={t.registrationOpen} full={full} />
            <Badge><Swords size={12} /> {FORMAT_LABEL[t.format]}</Badge>
            <Link href={`/games/${t.game.slug}`} className="relative z-[1]"><Badge className="hover:text-fg"><Gamepad2 size={12} /> <span style={{ color: accent }}>{t.game.title}</span></Badge></Link>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{t.title}</h1>
          <p className="mt-2 max-w-2xl whitespace-pre-line text-muted">{t.description}</p>
          <dl className="mt-5 grid max-w-2xl grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-card/70 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted"><Users size={13} /> Players</dt>
              <dd className="mt-1 font-display text-lg font-bold tabular-nums">{t.participantCount}<span className="text-sm text-muted">/{t.maxParticipants}</span></dd>
              <ProgressBar value={t.participantCount / Math.max(1, t.maxParticipants)} className="mt-1.5 h-1" />
            </div>
            <div className="rounded-xl border border-line bg-card/70 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted"><CalendarClock size={13} /> Scheduled start</dt>
              <dd className="mt-1 font-medium"><LocalTime iso={t.startsAt} /></dd>
            </div>
            <div className="col-span-2 rounded-xl border border-line bg-card/70 p-3 sm:col-span-1">
              <dt className="flex items-center gap-1.5 text-xs text-muted"><Timer size={13} /> Registration</dt>
              <dd className="mt-1 font-medium">
                {t.status === "REGISTRATION" ? (t.registrationOpen ? (t.registrationClosesAt ? <>Closes <LocalTime iso={t.registrationClosesAt} /></> : "Open until start") : full ? "Full" : "Closed") : "Closed"}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Winner banner */}
      {t.status === "COMPLETED" && t.winner && (
        <div className="relative mb-6 overflow-hidden rounded-2xl border border-warning/40 bg-gradient-to-r from-warning/20 via-card to-card p-5">
          <div className="flex items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-warning/20 text-warning"><Crown size={28} /></span>
            <Avatar src={t.winner.avatarUrl} name={t.winner.displayName} size={44} />
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-widest text-warning">Champion</p>
              <p className="truncate font-display text-xl font-bold sm:text-2xl">{t.winner.displayName}{t.winner.id === viewerId && " – that's you!"}</p>
              {t.endedAt && <p className="text-sm text-muted">Crowned <LocalTime iso={t.endedAt} /></p>}
            </div>
          </div>
        </div>
      )}
      {t.status === "CANCELLED" && <div className="mb-6"><Alert>This tournament was cancelled by the organisers.</Alert></div>}

      {/* Viewer actions */}
      <div className="mb-8 space-y-3">
        {reg.error && <Alert>{reg.error instanceof Error ? reg.error.message : "Something went wrong"}</Alert>}
        {ready.length > 0 && (
          <Card className="border-cyan/40 bg-gradient-to-r from-cyan/10 to-card p-4">
            <p className="mb-3 font-display font-bold">Your match {ready.length > 1 ? "es are" : "is"} ready</p>
            <ul className="flex flex-wrap gap-2">
              {ready.map((m) => {
                const opp = m.playerA?.id === viewerId ? m.playerB : m.playerA;
                return (
                  <li key={m.id}>
                    <LinkButton href={`/tournaments/${t.slug}/play/${m.id}`}><Play size={16} /> Play your match vs {opp?.displayName ?? "opponent"} <span className="font-normal opacity-80">· {m.label}</span></LinkButton>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {t.status === "REGISTRATION" && (
          meLoading ? <div className="skeleton h-11 w-48 rounded-lg" /> : !me ? (
            <LinkButton href={`/login?next=${encodeURIComponent(`/tournaments/${t.slug}`)}`}><LogIn size={16} /> Sign in to register</LinkButton>
          ) : registered ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="success">You&apos;re registered</Badge>
              <Button variant="secondary" loading={reg.isPending} onClick={() => reg.mutate(false)}><UserMinus size={16} /> Withdraw</Button>
            </div>
          ) : t.registrationOpen ? (
            <Button loading={reg.isPending} onClick={() => reg.mutate(true)}><UserPlus size={16} /> Register</Button>
          ) : (
            <p className="text-sm text-muted">{full ? "This tournament is full." : "Registration has closed."}</p>
          )
        )}
        {t.status === "IN_PROGRESS" && registered && ready.length === 0 && myResult && (
          <p className="text-sm text-muted">{myResult.eliminated ? "You've been knocked out – thanks for playing!" : t.format === "ROUND_ROBIN" ? "You've played all your matches. Final standings appear when everyone is done." : "Your next match isn't ready yet – we'll notify you when your opponent is decided."}</p>
        )}
      </div>

      {/* Bracket / standings */}
      {t.matches.length > 0 ? (
        t.format === "ROUND_ROBIN" ? (
          <div className="mb-10 space-y-6">
            <section>
              <h2 className="mb-3 font-display text-xl font-bold">Standings</h2>
              {t.standings && <StandingsTable rows={t.standings} viewerId={viewerId} done={t.status === "COMPLETED"} />}
              <p className="mt-2 text-xs text-muted">Win 3 · Draw 1 · Loss 0. Ties are broken by head-to-head points between the tied players, then wins, then the random seed drawn at the start.</p>
            </section>
            <section>
              <h2 className="mb-3 font-display text-xl font-bold">Fixtures</h2>
              <Fixtures matches={t.matches} viewerId={viewerId} slug={t.slug} canPlay={canPlay} />
            </section>
          </div>
        ) : (
          <section className="mb-10">
            <h2 className="mb-3 font-display text-xl font-bold">Bracket</h2>
            <Bracket matches={t.matches} rounds={t.rounds} viewerId={viewerId} slug={t.slug} canPlay={canPlay} champion={t.winner} />
          </section>
        )
      ) : (
        <section className="mb-10">
          <h2 className="mb-3 font-display text-xl font-bold">{t.format === "ROUND_ROBIN" ? "Standings" : "Bracket"}</h2>
          <EmptyState mascot="wave" title={t.status === "CANCELLED" ? "No matches were played" : "The draw happens at kick-off"} description={t.status === "CANCELLED" ? undefined : "Seeding is randomised by the server when the organisers start the tournament."} />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold"><ScrollText size={18} className="text-violet-soft" /> Rules</h2>
          <Card className="p-5">
            <p className="whitespace-pre-line text-sm leading-relaxed text-fg/90">{t.rules}</p>
            <ul className="mt-4 list-disc space-y-1 border-t border-line pt-4 pl-5 text-sm text-muted">
              <li>Every result is decided by the PlayNexus game server – scores can&apos;t be submitted by players.</li>
              <li>Resigning, leaving a live game or staying disconnected for 30 seconds forfeits the game{t.game.turnTimeMs ? `; so does running out of turn time (${Math.round(t.game.turnTimeMs / 1000)} s per turn)` : ""}.</li>
              {t.format === "SINGLE_ELIMINATION"
                ? <li>A draw doesn&apos;t decide a knockout match: play again (Rematch) until there&apos;s a winner.</li>
                : <li>A draw counts as a result and is worth 1 point to each player.</li>}
              <li>Seeding is drawn at random by the server when the tournament starts{t.format === "SINGLE_ELIMINATION" ? "; if the field isn't a power of two, the top seeds receive byes" : ""}.</li>
            </ul>
          </Card>
        </section>
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold"><Users size={18} className="text-violet-soft" /> Players <span className="text-sm font-normal text-muted">({t.participantCount})</span></h2>
          {t.participants.length === 0 ? (
            <EmptyState mascot="sleep" tone="cyan" title="No players yet" description={t.status === "REGISTRATION" ? "Be the first to register." : undefined} />
          ) : (
            <Card>
              <ul className="divide-y divide-line/60">
                {t.participants.map((p) => (
                  <li key={p.user.id} className={cn("flex items-center gap-3 px-4 py-2.5", p.user.id === viewerId && "bg-cyan/5")}>
                    <Avatar src={p.user.avatarUrl} name={p.user.displayName} size={30} />
                    <Link href={`/u/${p.user.username}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-violet-soft">{p.user.displayName}</Link>
                    {p.finalRank === 1 ? <Badge tone="warning"><Crown size={11} /> 1st</Badge>
                      : p.finalRank ? <span className="text-xs text-muted">#{p.finalRank}</span>
                      : p.eliminated ? <span className="text-xs text-muted">Out</span>
                      : p.seed ? <span className="text-xs text-muted">Seed {p.seed}</span> : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
