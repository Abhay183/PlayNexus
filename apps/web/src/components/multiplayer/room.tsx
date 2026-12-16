"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Clock, Copy, Flag, Globe, Link2, Loader2, Lock, RotateCcw, Swords, Wifi, WifiOff, X } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { emitAck, useSocket } from "@/lib/socket";
import { cn, formatDuration } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Avatar, EmptyState } from "@/components/ui/primitives";
import { InviteFriends } from "./invite-friends";
import { getGameUi, type GameUi } from "./game-ui";
import { TurnTimer } from "./turn-timer";
import type { Player, RoomState } from "./types";

const REASON: Record<string, { win: string; loss: string }> = {
  resign: { win: "Your opponent resigned.", loss: "You resigned." },
  disconnect: { win: "Your opponent left the match.", loss: "You were disconnected for too long." },
  timeout: { win: "Your opponent ran out of time.", loss: "You ran out of time." },
};

function PlayerCard({ p, you, ui, view, active, endsAt, totalMs, align = "left" }: {
  p?: Player; you: boolean; ui?: GameUi; view: unknown; active: boolean; endsAt: number | null; totalMs: number | null; align?: "left" | "right";
}) {
  return (
    <div className={cn(
      "relative flex min-w-0 flex-1 items-center gap-3 rounded-md border p-3 transition-colors duration-150 sm:p-4",
      align === "right" && "flex-row-reverse text-right",
      active ? "border-accent bg-accent-soft" : "border-line bg-bg-2",
    )}>
      <div className="relative hidden shrink-0 sm:block">
        {p ? <Avatar src={p.avatarUrl} name={p.username} size={48} /> : <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-line text-muted"><Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden /></span>}
        {p && <span className={cn("absolute -bottom-0.5 h-3.5 w-3.5 rounded-full border-2 border-bg", align === "right" ? "-left-0.5" : "-right-0.5", p.connected ? "bg-success" : "bg-warning")} title={p.connected ? "Online" : "Reconnecting"} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold">{p ? p.displayName : "Waiting for a player"}</p>
        <p className="truncate text-xs text-muted">
          {you ? "You" : p ? `@${p.username}` : "Seat open"}
          {p && ui && <> · {ui.seatLabel(p.seat)}</>}
          {p && !p.connected && <span className="text-warning"> · reconnecting</span>}
        </p>
        {p && ui?.playerExtra && view != null && <div className={cn("mt-1 flex", align === "right" && "justify-end")}>{ui.playerExtra(view, p.seat)}</div>}
        {active && <TurnTimer endsAt={endsAt} totalMs={totalMs} className="mt-2" />}
      </div>
      {p && ui && <div className="hidden shrink-0 sm:block">{ui.seatBadge(p.seat)}</div>}
    </div>
  );
}

function Confetti() {
  const colors = ["#ffb000", "#f2efe9", "#3dbb78", "#6ea8ff", "#ff5a4e"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {Array.from({ length: 48 }, (_, i) => (
        <span key={i} className="confetti-piece" style={{
          left: `${(i * 37) % 100}%`, background: colors[i % colors.length],
          ["--delay" as string]: `${(i % 12) * 0.06}s`, ["--dx" as string]: `${((i * 53) % 160) - 80}px`,
          ["--dy" as string]: `${380 + ((i * 29) % 160)}px`, ["--dur" as string]: `${1.6 + (i % 5) * 0.2}s`,
        }} />
      ))}
    </div>
  );
}

export function Room({ code }: { code: string }) {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const { socket, state: conn, retry } = useSocket(!!me);
  const [snap, setSnap] = useState<{ room: RoomState; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => { if (!isLoading && !me) router.replace(`/login?next=/multiplayer/room/${code}`); }, [isLoading, me, code, router]);

  useEffect(() => {
    if (!socket) return;
    let tries = 0;
    let gotState = false;
    const onState = (s: RoomState) => { if (s.code === code) { gotState = true; setSnap({ room: s, at: Date.now() }); } };
    const onClosed = (p: { code: string }) => { if (p.code === code) setFatal("This room was closed."); };
    socket.on("room:state", onState);
    socket.on("room:closed", onClosed);
    // (Re)join on every connect so reconnects restore our seat.
    // A missing ack (slow first connection) is retried instead of ending the room; real refusals are fatal.
    const join = () => {
      emitAck<RoomState>(socket, "room:join", { code }).then((res) => {
        if (res.ok) { if (res.data) { gotState = true; setSnap({ room: res.data, at: Date.now() }); } return; }
        const noAnswer = res.error === "The server didn't respond. Check your connection.";
        if (noAnswer && (gotState || tries++ < 2)) { if (!gotState && socket.connected) join(); return; }
        setFatal(res.error ?? "Couldn't join the room");
      });
    };
    socket.on("connect", join);
    if (socket.connected) join();
    return () => { socket.off("room:state", onState); socket.off("room:closed", onClosed); socket.off("connect", join); };
  }, [socket, code]);

  const room = snap?.room ?? null;
  // Refresh stats/notifications after a match finishes.
  const finishedId = room?.match?.finished ? room.match.id : null;
  useEffect(() => {
    if (finishedId) { void qc.invalidateQueries({ queryKey: ["me"] }); void qc.invalidateQueries({ queryKey: ["notifications"] }); }
  }, [finishedId, qc]);

  const act = async (event: string, body: Record<string, unknown> = {}) => {
    if (!socket) return;
    setError(null);
    const res = await emitAck(socket, event, { code, ...body });
    if (!res.ok) setError(res.error ?? "Action failed");
  };

  const leave = async () => {
    if (socket) await emitAck(socket, "room:leave", { code });
    router.push("/multiplayer");
  };

  const copy = async (what: "code" | "link", text: string) => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  if (fatal) {
    const verify = /confirm your email/i.test(fatal);
    return <EmptyState mascot="oops" title={fatal} description={verify ? "Open the link we emailed you, then open this room again. Single-player games work in the meantime." : "Rooms close when everyone leaves or after a period of inactivity."} action={<LinkButton href={verify ? "/check-email?next=/multiplayer" : "/multiplayer"}>{verify ? "Resend the email" : "Back to lobby"}</LinkButton>} />;
  }
  if (me && !room && (conn === "error" || conn === "unavailable")) {
    return (
      <EmptyState mascot="oops" title="Can't reach the game server"
        description={conn === "unavailable" ? "Live multiplayer isn't running on this server." : "Check your connection and try again. If it keeps happening, the game server may be restarting – give it a minute."}
        action={<div className="flex flex-wrap justify-center gap-2">{conn === "error" && <Button onClick={retry}>Try again</Button>}<LinkButton href="/multiplayer" variant="secondary">Back to lobby</LinkButton></div>} />
    );
  }
  if (!me || !room) {
    return (
      <div className="grid place-items-center py-28 text-center">
        <Loader2 className="mb-4 animate-spin text-accent motion-reduce:animate-none" size={28} aria-hidden />
        <p className="font-display text-2xl font-semibold">Joining room</p>
        <p className="font-display text-xl tracking-[0.3em] text-muted">{code}</p>
      </div>
    );
  }

  const ui = getGameUi(room.game.moduleKey);
  const mine = room.players.find((p) => p.userId === me.id);
  const opponent = room.players.find((p) => p.userId !== me.id);
  const m = room.match;
  const mySeat = mine?.seat ?? null;
  const acting = m && !m.finished ? m.actingSeats : [];
  const myTurn = mySeat !== null && acting.includes(mySeat);
  const iWon = !!m?.finished && m.outcome?.winnerSeat === mySeat;
  const draw = !!m?.finished && m.outcome?.winnerSeat === null;
  const endsAt = m?.turnRemainingMs != null && snap ? snap.at + m.turnRemainingMs : null;
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/multiplayer/room/${code}` : "";
  const oppName = opponent?.displayName ?? "Opponent";

  const status = !m
    ? room.players.length < room.seats ? "Waiting for an opponent to join" : "Waiting for both players to connect"
    : m.finished
      ? draw ? (m.endReason === "timeout" ? "Draw – both players ran out of time" : "It's a draw")
        : iWon ? "You won" : "You lost"
      : ui?.simultaneous
        ? myTurn ? "Make your pick" : `Locked in – waiting for ${oppName}`
        : myTurn ? "Your turn" : `Waiting for ${oppName}`;
  const statusTone = m?.finished ? (iWon ? "success" : draw ? "warning" : "danger") : myTurn ? "accent" : "muted";
  const reasonText = m?.finished && !draw && m.endReason && REASON[m.endReason] ? REASON[m.endReason][iWon ? "win" : "loss"] : null;
  const showResult = !!m?.finished && dismissed !== m.id;

  return (
    <div>
      {/* Top bar */}
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-line bg-bg-2 p-2.5 pr-3">
        <Button variant="ghost" size="sm" onClick={leave} aria-label="Leave room"><ArrowLeft size={16} /> <span className="hidden sm:inline">Leave</span></Button>
        <span className="h-6 w-px bg-line" />
        {room.game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={room.game.thumbnailUrl} alt="" className="hidden h-9 w-14 rounded border border-line object-cover sm:block" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-xl font-semibold leading-tight">{room.game.title}</h1>
          <p className="flex items-center gap-2 whitespace-nowrap text-xs text-muted">
            {room.isPrivate ? <><Lock size={12} /> Private room</> : <><Globe size={12} /> Public room</>}
            {m && !m.finished && <><span className="hidden sm:inline">·</span><span className="hidden items-center gap-1 sm:inline-flex"><Swords size={12} /> Move {m.moveCount + 1}</span></>}
          </p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium", conn === "connected" ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>
          {conn === "connected" ? <Wifi size={13} /> : <WifiOff size={13} />}<span className="hidden sm:inline">{conn === "connected" ? "Live" : conn === "unavailable" ? "Offline" : "Reconnecting…"}</span>
        </span>
        <button onClick={() => copy("code", code)} data-tip="Copy room code" data-tip-align="end"
          className="inline-flex min-h-10 items-center gap-2 rounded border border-line-strong bg-bg px-3 font-display text-lg font-semibold tracking-[0.15em] transition-colors duration-150 hover:border-accent sm:tracking-[0.25em] pointer-coarse:min-h-11" aria-label={`Copy room code ${code}`}>
          {code} {copied === "code" ? <Check size={15} className="text-success" /> : <Copy size={15} className="text-muted" />}
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {/* Versus strip */}
          <div className="flex items-stretch gap-2 sm:gap-3">
            <PlayerCard p={mine} you ui={ui} view={m?.view} active={!!mine && acting.includes(mine.seat)} endsAt={endsAt} totalMs={m?.turnTimeMs ?? null} />
            <div className="grid shrink-0 place-items-center"><span className="font-display text-lg font-semibold text-subtle">vs</span></div>
            <PlayerCard p={opponent} you={false} ui={ui} view={m?.view} active={!!opponent && acting.includes(opponent.seat)} endsAt={endsAt} totalMs={m?.turnTimeMs ?? null} align="right" />
          </div>

          {/* Status */}
          <div className="flex justify-center" aria-live="polite">
            <span className={cn(
              "inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm font-semibold",
              statusTone === "success" && "border-success/40 bg-success/10 text-success",
              statusTone === "warning" && "border-warning/40 bg-warning/10 text-warning",
              statusTone === "danger" && "border-danger/40 bg-danger/10 text-danger",
              statusTone === "accent" && "border-accent bg-accent-soft text-fg",
              statusTone === "muted" && "border-line bg-bg-2 text-muted",
            )}>
              {statusTone === "accent" && <span className="h-2 w-2 rounded-full bg-accent" aria-hidden />}
              {statusTone === "muted" && !m?.finished && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />}
              {status}
            </span>
          </div>

          {/* Stage */}
          <div className="theme-dark relative rounded-[var(--radius-card)] border border-line bg-bg p-3 shadow-[var(--shadow-lift)] sm:p-6">
            {m ? (
              ui ? (
                <ui.Board view={m.view} mySeat={mySeat} canMove={myTurn && conn === "connected"} finished={m.finished} players={room.players} onMove={(move) => void act("game:move", { move })} />
              ) : <Alert>This game&apos;s board isn&apos;t available in this version.</Alert>
            ) : (
              <div className="mx-auto max-w-md py-8 text-center">
                <h2 className="font-display text-3xl font-semibold">Waiting for an opponent</h2>
                <p className="mt-1 text-sm text-muted">Send them the code or the link. The game starts as soon as they join.</p>
                <div className="mt-5 flex flex-col items-center gap-3">
                  <p className="font-display text-5xl font-semibold tracking-[0.3em] text-fg sm:text-6xl">{code}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => copy("code", code)}>{copied === "code" ? <Check size={15} className="text-success" /> : <Copy size={15} />} Copy code</Button>
                    <Button size="sm" onClick={() => copy("link", shareUrl)}>{copied === "link" ? <Check size={15} /> : <Link2 size={15} />} Copy link</Button>
                  </div>
                </div>
                {mine && room.players.length < room.seats && <InviteFriends code={code} />}
              </div>
            )}

            {/* Result overlay */}
            {showResult && m && (
              <div className="absolute inset-0 z-20 grid place-items-center overflow-hidden rounded-md bg-black/75 p-4 animate-fade" role="dialog" aria-label="Match result">
                {iWon && <Confetti />}
                <div className="relative w-full max-w-sm animate-zoom rounded-md border border-line-strong bg-bg-2 p-6 text-center shadow-[var(--shadow-float)]">
                  <button onClick={() => setDismissed(m.id)} className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded text-muted hover:bg-fg/[0.06] hover:text-fg pointer-coarse:h-11 pointer-coarse:w-11" aria-label="Show the board"><X size={18} /></button>
                  <p className={cn("font-display text-5xl font-bold leading-none", iWon ? "text-accent" : "text-fg")}>{iWon ? "You won" : draw ? "Draw" : "You lost"}</p>
                  <p className="mt-1 text-sm text-muted">{reasonText ?? (draw ? "Nobody won this one." : iWon ? `You beat ${oppName}.` : `${oppName} won this one.`)}</p>
                  <p className="mt-1 text-xs text-muted">{m.moveCount} moves · {formatDuration(Math.max(1, Math.round(m.elapsedMs / 1000)))} · saved to your history</p>
                  <div className="mt-5 grid gap-2">
                    {room?.tournamentDecided ? (
                      <p className="text-sm text-muted">Result recorded for the tournament. Head back to the tournament page for your next match.</p>
                    ) : opponent ? (
                      mine?.rematch
                        ? <Button variant="secondary" disabled><Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> Waiting for {oppName}</Button>
                        : <Button onClick={() => act("game:rematch")}><RotateCcw size={16} /> {opponent.rematch ? "Accept rematch" : "Rematch"}</Button>
                    ) : <p className="text-sm text-muted">Your opponent left the room.</p>}
                    <Button variant="ghost" onClick={leave}>Leave room</Button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {error && <Alert>{error}</Alert>}
        </div>

        {/* Side panel */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-md border border-line bg-bg-2 p-4">
            <h2 className="mb-3 text-sm font-semibold">Match</h2>
            {m && !m.finished ? (
              confirmResign ? (
                <div className="space-y-2 rounded border border-danger/40 bg-danger/10 p-3">
                  <p className="text-sm font-medium">Resign this match? It counts as a loss.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setConfirmResign(false)}>Keep playing</Button>
                    <Button size="sm" variant="danger" onClick={() => { setConfirmResign(false); void act("game:resign"); }}>Resign</Button>
                  </div>
                </div>
              ) : <Button variant="danger" className="w-full" onClick={() => setConfirmResign(true)}><Flag size={16} /> Resign</Button>
            ) : m?.finished ? (
              <div className="space-y-2">
                <p className={cn("text-sm font-semibold", iWon ? "text-success" : draw ? "text-warning" : "text-danger")}>{iWon ? "You won" : draw ? "Draw" : "You lost"}{reasonText ? ` – ${reasonText.toLowerCase().replace(/\.$/, "")}` : ""}</p>
                {opponent && !mine?.rematch && !room?.tournamentDecided && <Button className="w-full" onClick={() => act("game:rematch")}><RotateCcw size={16} /> {opponent.rematch ? "Accept rematch" : "Rematch"}</Button>}
                {mine?.rematch && !room?.tournamentDecided && <p className="text-sm text-muted">Rematch requested – waiting for {oppName}.</p>}
                {dismissed === m.id && <Button variant="ghost" size="sm" className="w-full" onClick={() => setDismissed(null)}>Show result</Button>}
              </div>
            ) : <p className="text-sm text-muted">The match starts automatically when both seats are filled.</p>}
            {m?.turnTimeMs && <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Clock size={13} /> {Math.round(m.turnTimeMs / 1000)}s per {ui?.simultaneous ? "pick" : "move"} – running out forfeits</p>}
          </section>

          {ui?.panel && m && (
            <section className="rounded-md border border-line bg-bg-2 p-4">
              <h2 className="mb-3 text-sm font-semibold">{ui.panel.title}</h2>
              {ui.panel.render(m.view, room.players, mySeat)}
            </section>
          )}

          {ui && (
            <section className="rounded-md border border-line bg-bg-2 p-4">
              <h2 className="mb-3 text-sm font-semibold">How to play</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg/85 marker:text-subtle">
                {ui.rules.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </section>
          )}

          <Link href="/multiplayer" className="block py-2 text-center text-sm text-muted hover:text-fg">Back to the lobby</Link>
        </aside>
      </div>
    </div>
  );
}
