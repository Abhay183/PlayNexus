"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Loader2, Lock, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { emitAck, useSocket } from "@/lib/socket";
import { cn, timeAgo } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Avatar, EmptyState, Input, StatBlock, StatGroup } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useViewer } from "@/components/games/use-viewer";
import type { MpGame, OpenRoom } from "./types";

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

function GameRow({ g, selected, onSelect }: { g: MpGame; selected: boolean; onSelect: () => void }) {
  const facts = [
    `${g.seats} players`,
    g.turnTimeMs ? `${Math.round(g.turnTimeMs / 1000)}s a turn` : null,
    g.liveMatches > 0 ? `${g.liveMatches} playing now` : null,
    g.openRooms > 0 ? `${g.openRooms} open ${g.openRooms === 1 ? "room" : "rooms"}` : null,
    g.inQueue > 0 ? `${g.inQueue} searching` : null,
  ].filter(Boolean).join(" · ");
  return (
    <button
      type="button" onClick={onSelect} aria-pressed={selected}
      className={cn(
        "group flex w-full items-center gap-4 border-l-[3px] py-3 pl-3 pr-2 text-left transition-colors duration-150",
        selected ? "border-l-accent bg-accent-soft" : "border-l-transparent hover:bg-card-hover",
      )}
    >
      <span className="block aspect-[16/10] w-24 shrink-0 overflow-hidden rounded border border-line sm:w-28" style={{ backgroundColor: `${g.accentColor}1f` }} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {g.thumbnailUrl && <img src={g.thumbnailUrl} alt="" className="h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block font-semibold", selected ? "text-fg" : "group-hover:text-accent")}>{g.title}</span>
        <span className="mt-0.5 line-clamp-1 block text-sm text-muted">{g.shortDescription}</span>
        <span className="mt-1 block text-xs tabular-nums text-subtle">{facts}</span>
      </span>
    </button>
  );
}

export function Lobby() {
  const { me, loading: meLoading } = useViewer();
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

  const { socket, state, retry } = useSocket(!!me);
  // Server-side rule: online play needs a confirmed email when the server requires it.
  const needsVerify = !!me && !me.emailVerifiedAt && !!me.verificationRequired;
  const resend = useMutation({ mutationFn: () => api("/auth/resend-verification", { method: "POST" }) });
  // Our own connection changes the online count: refresh it now rather than at the next 10 s poll.
  const qc = useQueryClient();
  useEffect(() => { if (state === "connected") void qc.invalidateQueries({ queryKey: ["mp-stats"] }); }, [state, qc]);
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
    // On one-column layouts the play panel sits below the list: bring it into view.
    if (window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => document.getElementById("mp-panel")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
    }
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
    <div className="pb-12">
      {/* An empty lobby is a sentence, not three big zeros. */}
      {stats && stats.playersOnline + stats.liveMatches + stats.openRooms === 0 && (
        <p className="mb-8 flex items-start gap-2.5 border-y border-line py-4 text-sm text-muted" data-testid="lobby-quiet">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-subtle" aria-hidden />
          Quiet right now. Quick match pairs you with the next player who joins, or open a room and send a friend the code.
        </p>
      )}
      {stats && stats.playersOnline + stats.liveMatches + stats.openRooms > 0 && (
        <StatGroup className="mb-8 grid-cols-3! border-y border-line py-5 [&_dt]:text-[0.6875rem] sm:[&_dt]:text-xs">
          <StatBlock label="Players online" value={stats.playersOnline} accent />
          <StatBlock label="Games being played" value={stats.liveMatches} />
          <StatBlock label="Open rooms" value={stats.openRooms} />
        </StatGroup>
      )}

      {!meLoading && !me && (
        <div className="mb-8 flex flex-col gap-3 rounded-md border border-line border-l-[3px] border-l-accent bg-bg-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm"><span className="font-semibold">You need an account to play online.</span> <span className="text-muted">It keeps results and rankings honest. Free, and it takes a minute.</span></p>
          <div className="flex shrink-0 gap-2"><LinkButton href="/register?next=/multiplayer">Sign up</LinkButton><LinkButton href="/login?next=/multiplayer" variant="secondary">Log in</LinkButton></div>
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <section className="min-w-0 lg:col-start-1 lg:row-start-1" aria-labelledby="mp-games">
          <h2 id="mp-games" className="mb-1 font-display text-[1.75rem] font-semibold leading-none">Pick a game</h2>
          <p className="mb-4 text-sm text-muted">The server checks every move, so nobody can cheat their way to a win.</p>
          {!games ? (
            <div className="space-y-px">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-[84px] rounded-none" />)}</div>
          ) : games.length === 0 ? (
            <EmptyState mascot="sleep" title="No online games right now" description="Check back a bit later." />
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {games.map((g) => <li key={g.slug}><GameRow g={g} selected={game?.slug === g.slug} onSelect={() => pick(g.slug)} /></li>)}
            </ul>
          )}
        </section>

        {game && (
          <aside id="mp-panel" className="scroll-mt-20 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" aria-labelledby="mp-play">
            <div className="rounded-md border border-line bg-bg-2">
              <div className="border-b border-line p-4">
                <p className="text-sm text-muted">Play online</p>
                <h2 id="mp-play" className="truncate font-display text-[1.75rem] font-semibold leading-tight">{game.title}</h2>
              </div>
              <div className="space-y-6 p-4">
                {me && needsVerify ? (
                  <div className="space-y-3" role="status">
                    <p className="font-semibold">Confirm your email to play online</p>
                    <p className="text-sm text-muted">We sent a link to <span className="break-all text-fg">{me.email}</span>. Open it, then come back here – quick match, rooms and tournaments unlock straight away.</p>
                    {resend.error && <Alert>{resend.error instanceof ApiError ? resend.error.message : "Couldn't send the email. Try again shortly."}</Alert>}
                    <Button variant="secondary" className="w-full" onClick={() => resend.mutate()} loading={resend.isPending} disabled={resend.isSuccess}>
                      {resend.isSuccess ? "Sent – check your inbox" : "Resend the link"}
                    </Button>
                  </div>
                ) : me ? (
                  <>
                    <div>
                      {queued ? (
                        <div className="rounded border border-accent bg-accent-soft p-4 text-center" role="status">
                          <Loader2 className="mx-auto mb-2 animate-spin text-accent motion-reduce:animate-none" aria-hidden />
                          <p className="font-semibold">Looking for an opponent</p>
                          <p className="font-display text-2xl tabular-nums text-muted">{searching}</p>
                          <Button size="sm" variant="ghost" className="mt-2" onClick={() => { socket?.emit("queue:leave"); setQueuedAt(null); }}><X size={14} aria-hidden /> Stop looking</Button>
                        </div>
                      ) : (
                        <Button size="lg" className="w-full" onClick={quickMatch} disabled={state !== "connected"}>Quick match</Button>
                      )}
                      <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted">
                        <span className={cn("h-2 w-2 rounded-full", state === "connected" ? "bg-success" : state === "error" || state === "unavailable" ? "bg-danger" : "bg-line-strong")} aria-hidden />
                        {state === "connected" ? "Connected to the game server" : state === "unavailable" ? "Live multiplayer isn't running on this server" : state === "error" ? "Can't reach the game server" : "Connecting…"}
                        {state === "error" && <button type="button" onClick={retry} className="ml-1 font-semibold text-fg underline underline-offset-2 hover:text-accent">Try again</button>}
                      </p>
                    </div>

                    <div className="border-t border-line pt-5">
                      <p className="mb-2 text-sm font-semibold">Or open a room for a friend</p>
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="secondary" onClick={() => create.mutate(false)} loading={create.isPending && create.variables === false}><Globe size={15} aria-hidden /> Public</Button>
                        <Button variant="secondary" onClick={() => create.mutate(true)} loading={create.isPending && create.variables === true}><Lock size={15} aria-hidden /> Private</Button>
                      </div>
                      <p className="mt-1.5 text-xs text-muted">Public rooms are listed below for anyone to join. Private ones only by code or invite.</p>
                    </div>

                    <form className="border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); if (/^[A-Z0-9]{6}$/.test(joinCode)) router.push(`/multiplayer/room/${joinCode}`); }}>
                      <label htmlFor="join-code" className="mb-2 block text-sm font-semibold">Got a code?</label>
                      <div className="flex gap-2">
                        <Input id="join-code" placeholder="ABC123" maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} className="font-display text-xl tracking-[0.3em]" />
                        <Button type="submit" variant="secondary" disabled={joinCode.length !== 6}>Join</Button>
                      </div>
                    </form>
                    {error && <Alert>{error}</Alert>}
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">Log in to find a match, open a room or join a friend.</p>
                    <LinkButton href={`/login?next=${encodeURIComponent(`/multiplayer?game=${game.slug}`)}`} variant="secondary" className="w-full">Log in to play</LinkButton>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}

        {game && (
          <section className="min-w-0 lg:col-start-1 lg:row-start-2" aria-labelledby="mp-rooms">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div>
                <h2 id="mp-rooms" className="font-display text-[1.75rem] font-semibold leading-none">Open rooms</h2>
                <p className="mt-1.5 text-sm text-muted">Public rooms waiting for a second player. Refreshes every few seconds.</p>
              </div>
              <Tabs items={[{ value: "game", label: game.title }, { value: "all", label: "All games" }]} value={roomScope} onChange={(v) => setRoomScope(v as "game" | "all")} label="Which rooms" />
            </div>
            {roomsLoading ? <div className="skeleton h-20 rounded-md" /> : !rooms?.length ? (
              <EmptyState mascot="play" compact title="No open rooms" description={me ? "Open a public room and it shows up here, or try quick match." : "Log in to open a room."} />
            ) : (
              <Table caption="Open rooms">
                <thead><tr><Th>Code</Th><Th>Host</Th><Th className="hidden md:table-cell">Game</Th><Th numeric className="hidden sm:table-cell">Players</Th><Th><span className="sr-only">Join</span></Th></tr></thead>
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.code}>
                      <Td className="font-display text-lg font-semibold tracking-widest">{r.code}</Td>
                      <Td className="w-full max-w-0">
                        <span className="flex min-w-0 items-center gap-2"><Avatar name={r.host} size={24} /><span className="truncate"><span className="font-medium">{r.host}</span> <span className="text-muted">· {timeAgo(r.createdAt)}</span></span></span>
                      </Td>
                      <Td className="hidden whitespace-nowrap text-muted md:table-cell">{r.game.title}</Td>
                      <Td numeric className="hidden sm:table-cell">{r.players}/{r.seats}</Td>
                      <Td className="text-right">
                        {me ? <LinkButton href={`/multiplayer/room/${r.code}`} size="sm" variant="secondary">Join</LinkButton> : <Link href="/login?next=/multiplayer" className="text-sm font-medium underline underline-offset-4 hover:text-accent">Log in</Link>}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
