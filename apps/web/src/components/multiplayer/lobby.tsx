"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Clock, DoorOpen, Gamepad2, Globe, KeyRound, Loader2, Lock, RotateCcw, ShieldCheck, Swords, UserPlus, Users, Wifi, X, Zap } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { emitAck, useSocket } from "@/lib/socket";
import { cn, timeAgo } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Avatar, Card, EmptyState, Input } from "@/components/ui/primitives";
import type { MpGame, OpenRoom } from "./types";

function Stat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number | string; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-card/70 p-4">
      <span className={cn("grid h-11 w-11 place-items-center rounded-xl", tone)}>{icon}</span>
      <div>
        <p className="font-gaming text-2xl font-bold leading-none tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted">{label}</p>
      </div>
    </div>
  );
}

function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since) return "0:00";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function GameCard({ g, selected, onSelect }: { g: MpGame; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button" onClick={onSelect} aria-pressed={selected}
      style={{ ["--accent" as string]: g.accentColor }}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border bg-card text-left transition-all duration-200 hover:-translate-y-0.5",
        selected ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent),0_18px_40px_-18px_var(--accent)]" : "border-line hover:border-white/20",
      )}
    >
      <div className="relative aspect-video overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={g.thumbnailUrl ?? ""} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/10 to-transparent" />
        <div className="absolute left-2.5 top-2.5 flex gap-1.5">
          {g.liveMatches > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />{g.liveMatches} live</span>}
          {g.inQueue > 0 && <span className="rounded-full bg-bg/80 px-2 py-0.5 text-[10px] font-semibold text-fg backdrop-blur">{g.inQueue} searching</span>}
        </div>
        {selected && <span className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full bg-[var(--accent)] text-bg shadow-lg"><Check size={16} strokeWidth={3} /></span>}
      </div>
      <div className="flex flex-1 flex-col p-4 pt-1">
        <p className="font-display text-lg font-bold leading-tight">{g.title}</p>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-muted">{g.shortDescription}</p>
        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium text-fg/75">
          <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1"><Users size={12} /> {g.seats} players</span>
          {g.turnTimeMs && <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1"><Clock size={12} /> {Math.round(g.turnTimeMs / 1000)}s / turn</span>}
          <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1"><DoorOpen size={12} /> {g.openRooms} open</span>
        </div>
      </div>
    </button>
  );
}

export function Lobby() {
  const { data: me, isLoading: meLoading } = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const { data: games } = useQuery({ queryKey: ["mp-games"], queryFn: () => api<MpGame[]>("/multiplayer/games"), refetchInterval: 10_000 });
  const { data: stats } = useQuery({ queryKey: ["mp-stats"], queryFn: () => api<{ playersOnline: number; liveMatches: number; openRooms: number }>("/multiplayer/stats"), refetchInterval: 10_000 });
  const [selected, setSelected] = useState<string | null>(params.get("game"));
  const [roomScope, setRoomScope] = useState<"game" | "all">("game");
  const game = games?.find((g) => g.slug === selected) ?? games?.[0];
  const roomsFor = roomScope === "all" ? null : game?.slug ?? null;
  const { data: rooms, isLoading: roomsLoading } = useQuery({
    queryKey: ["mp-rooms", roomsFor],
    queryFn: () => api<OpenRoom[]>(roomsFor ? `/multiplayer/rooms?game=${roomsFor}` : "/multiplayer/rooms"),
    enabled: !!game, refetchInterval: 5_000,
  });

  const { socket, state } = useSocket(!!me);
  const [queuedAt, setQueuedAt] = useState<number | null>(null);
  const queued = queuedAt !== null;
  const searching = useElapsed(queuedAt);
  const [error, setError] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");

  useEffect(() => {
    if (!socket) return;
    const onMatched = ({ code }: { code: string }) => { setQueuedAt(null); router.push(`/multiplayer/room/${code}`); };
    socket.on("queue:matched", onMatched);
    return () => { socket.off("queue:matched", onMatched); };
  }, [socket, router]);
  // Leave the queue when navigating away.
  useEffect(() => () => { if (queued) socket?.emit("queue:leave"); }, [queued, socket]);

  const pick = (slug: string) => {
    if (queued) { socket?.emit("queue:leave"); setQueuedAt(null); }
    setSelected(slug);
    setError(null);
    router.replace(`/multiplayer?game=${slug}`, { scroll: false });
  };

  const create = useMutation({
    mutationFn: (isPrivate: boolean) => api<{ code: string }>("/multiplayer/rooms", { json: { gameSlug: game!.slug, isPrivate } }),
    onSuccess: ({ code }) => router.push(`/multiplayer/room/${code}`),
    onError: (e) => setError(e instanceof ApiError ? e.message : "Couldn't create a room"),
  });

  const quickMatch = async () => {
    if (!socket || !game) return;
    setError(null);
    setQueuedAt(Date.now());
    const res = await emitAck<{ matched: boolean }>(socket, "queue:join", { gameSlug: game.slug });
    if (!res.ok) { setQueuedAt(null); setError(res.error ?? "Couldn't join the queue"); }
  };

  return (
    <div className="space-y-8 pb-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" /><span className="relative inline-flex h-3 w-3 rounded-full bg-success" /></span>} label="Players online" value={stats?.playersOnline ?? "–"} tone="bg-success/10" />
        <Stat icon={<Swords size={20} className="text-danger" />} label="Live matches" value={stats?.liveMatches ?? "–"} tone="bg-danger/10" />
        <Stat icon={<DoorOpen size={20} className="text-cyan" />} label="Open rooms" value={stats?.openRooms ?? "–"} tone="bg-cyan/10" />
        <Stat icon={<Gamepad2 size={20} className="text-violet-soft" />} label="Online games" value={games?.length ?? "–"} tone="bg-violet/10" />
      </div>

      {!meLoading && !me && (
        <div className="relative overflow-hidden rounded-2xl border border-violet/30 bg-gradient-to-r from-violet/20 via-violet/10 to-cyan/10 p-5 sm:p-6">
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="hidden h-12 w-12 place-items-center rounded-xl bg-violet/20 text-violet-soft sm:grid"><ShieldCheck /></span>
              <div>
                <p className="font-display text-lg font-bold">Log in to play online</p>
                <p className="text-sm text-muted">An account keeps results, rankings and match history fair. It&apos;s free.</p>
              </div>
            </div>
            <div className="flex gap-2"><LinkButton href="/login?next=/multiplayer">Log in</LinkButton><LinkButton href="/register?next=/multiplayer" variant="secondary">Sign up free</LinkButton></div>
          </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr]">
          <section className="min-w-0 lg:col-start-1 lg:row-start-1">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">Choose a game</h2>
                <p className="text-sm text-muted">Board classics and live sports duels – every move checked by our servers.</p>
              </div>
            </div>
            {!games ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton aspect-[4/3] rounded-2xl" />)}</div>
            ) : games.length === 0 ? (
              <EmptyState icon={<Gamepad2 />} title="No multiplayer games available" description="Check back soon." />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {games.map((g) => <GameCard key={g.slug} g={g} selected={game?.slug === g.slug} onSelect={() => pick(g.slug)} />)}
              </div>
            )}
          </section>


        {/* Play panel */}
        {game && (
          <aside className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" style={{ ["--accent" as string]: game.accentColor }}>
            <Card className="overflow-hidden">
              <div className="relative h-28 overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={game.thumbnailUrl ?? ""} alt="" className="h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-card to-card/20" />
                <div className="absolute bottom-3 left-4 right-4">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--accent)]">Play online</p>
                  <p className="truncate font-display text-xl font-bold">{game.title}</p>
                </div>
              </div>

              <div className="space-y-5 p-4 pt-3">
                {me ? (
                  <>
                    <div>
                      {queued ? (
                        <div className="rounded-2xl border border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] p-4 text-center">
                          <Loader2 className="mx-auto mb-2 animate-spin text-[var(--accent)]" />
                          <p className="font-semibold">Finding an opponent…</p>
                          <p className="font-gaming text-lg tabular-nums text-muted">{searching}</p>
                          <Button size="sm" variant="ghost" className="mt-2" onClick={() => { socket?.emit("queue:leave"); setQueuedAt(null); }}><X size={14} /> Cancel search</Button>
                        </div>
                      ) : (
                        <Button size="lg" className="w-full" onClick={quickMatch} disabled={state !== "connected"}><Zap size={18} /> Quick match</Button>
                      )}
                      <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted">
                        <Wifi size={12} className={state === "connected" ? "text-success" : "text-warning"} />
                        {state === "connected" ? "Connected to game server" : state === "unavailable" ? "Live multiplayer isn't available on this server yet" : state === "error" ? "Can't reach the game server" : "Connecting…"}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-muted"><span className="h-px flex-1 bg-line" />or play a friend<span className="h-px flex-1 bg-line" /></div>

                    <div>
                      <p className="mb-2 text-sm font-semibold">Create a room</p>
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="secondary" onClick={() => create.mutate(false)} loading={create.isPending && create.variables === false}><Globe size={15} /> Public</Button>
                        <Button variant="secondary" onClick={() => create.mutate(true)} loading={create.isPending && create.variables === true}><Lock size={15} /> Private</Button>
                      </div>
                      <p className="mt-1.5 text-xs text-muted">Public rooms are listed in the lobby. Private rooms are joined by code or invite.</p>
                    </div>

                    <form onSubmit={(e) => { e.preventDefault(); if (/^[A-Z0-9]{6}$/.test(joinCode)) router.push(`/multiplayer/room/${joinCode}`); }}>
                      <label htmlFor="join-code" className="mb-2 block text-sm font-semibold">Join with a code</label>
                      <div className="flex gap-2">
                        <Input id="join-code" placeholder="ABC123" maxLength={6} autoComplete="off" value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} className="font-gaming text-lg tracking-[0.3em]" />
                        <Button type="submit" disabled={joinCode.length !== 6}><KeyRound size={15} /> Join</Button>
                      </div>
                    </form>
                    {error && <Alert>{error}</Alert>}
                  </>
                ) : (
                  <div className="space-y-3 text-center">
                    <p className="text-sm text-muted">Log in to find a match, open a room or join a friend.</p>
                    <LinkButton href={`/login?next=/multiplayer?game=${game.slug}`} className="w-full">Log in to play</LinkButton>
                  </div>
                )}
              </div>
            </Card>

            <ul className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted">
              {[
                [<ShieldCheck key="a" size={14} />, "Server-verified moves"],
                [<Clock key="b" size={14} />, "Turn timers – no stalling"],
                [<RotateCcw key="c" size={14} />, "Instant rematch"],
                [<UserPlus key="d" size={14} />, "Invite friends"],
              ].map(([icon, text]) => (
                <li key={text as string} className="flex items-center gap-2 rounded-xl border border-line bg-card/50 px-3 py-2"><span className="text-[var(--accent)]">{icon}</span>{text}</li>
              ))}
            </ul>
          </aside>
        )}

          {game && (
            <section className="min-w-0 lg:col-start-1 lg:row-start-2">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">Open rooms</h2>
                  <p className="text-sm text-muted">Public rooms waiting for an opponent. Updates live.</p>
                </div>
                <div className="inline-flex rounded-xl border border-line bg-bg-2 p-1 text-sm" role="tablist">
                  {(["game", "all"] as const).map((s) => (
                    <button key={s} role="tab" aria-selected={roomScope === s} onClick={() => setRoomScope(s)}
                      className={cn("rounded-lg px-3 py-1.5 font-medium transition", roomScope === s ? "bg-card text-fg shadow" : "text-muted hover:text-fg")}>
                      {s === "game" ? game.title : "All games"}
                    </button>
                  ))}
                </div>
              </div>
              {roomsLoading ? <div className="skeleton h-20 rounded-2xl" /> : !rooms?.length ? (
                <EmptyState mascot="play" title="No open rooms right now" description={me ? "Create a public room and it will appear here for other players – or try Quick match." : "Log in to create a room."} />
              ) : (
                <div className="overflow-hidden rounded-2xl border border-line bg-card/70">
                  <div className="hidden grid-cols-[110px_1fr_140px_90px_96px] gap-4 border-b border-line px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted md:grid">
                    <span>Room</span><span>Host</span><span>Game</span><span>Players</span><span />
                  </div>
                  <ul className="divide-y divide-line">
                    {rooms.map((r) => (
                      <li key={r.code} className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02] md:grid-cols-[110px_1fr_140px_90px_96px] md:gap-4">
                        <span className="font-gaming text-lg font-bold tracking-widest text-violet-soft">{r.code}</span>
                        <span className="col-span-2 row-start-2 flex min-w-0 items-center gap-2 text-sm md:col-span-1 md:row-start-auto">
                          <Avatar name={r.host} size={26} /><span className="truncate"><b className="font-semibold">{r.host}</b> <span className="text-muted">· {timeAgo(r.createdAt)}</span></span>
                        </span>
                        <span className="hidden truncate text-sm text-fg/80 md:block">{r.game.title}</span>
                        <span className="hidden text-sm md:block"><span className="font-semibold">{r.players}</span><span className="text-muted">/{r.seats}</span></span>
                        <span className="row-start-1 justify-self-end md:row-start-auto">
                          {me ? <LinkButton href={`/multiplayer/room/${r.code}`} size="sm">Join</LinkButton> : <Link href="/login?next=/multiplayer" className="text-sm font-medium text-violet-soft hover:underline">Log in</Link>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
      </div>
    </div>
  );
}
