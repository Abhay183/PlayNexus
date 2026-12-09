"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, Check, Clock, Copy, Flag, Globe, Handshake, Link2, Loader2, Lock, RotateCcw, Swords, Trophy, Wifi, WifiOff, X } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { emitAck, useSocket } from "@/lib/socket";
import { cn, formatDuration } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Avatar, Card, EmptyState } from "@/components/ui/primitives";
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
      "relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl border p-3 transition-all duration-300 sm:p-4",
      align === "right" && "flex-row-reverse text-right",
      active ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] shadow-[0_0_0_1px_var(--accent),0_12px_40px_-12px_var(--accent)]" : "border-line bg-card/70",
    )}>
      <div className="relative hidden shrink-0 sm:block">
        {p ? <Avatar src={p.avatarUrl} name={p.username} size={48} /> : <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-line text-muted"><Loader2 size={18} className="animate-spin" /></span>}
        {p && <span className={cn("absolute -bottom-0.5 h-3.5 w-3.5 rounded-full border-2 border-bg", align === "right" ? "-left-0.5" : "-right-0.5", p.connected ? "bg-success" : "bg-warning")} title={p.connected ? "Online" : "Reconnecting"} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-base font-bold">{p ? p.displayName : "Waiting for player…"}</p>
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
  const colors = ["#805cff", "#00d4ff", "#22c98a", "#ffb547", "#ff4d6d"];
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
  const { socket, state: conn } = useSocket(!!me);
  const [snap, setSnap] = useState<{ room: RoomState; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => { if (!isLoading && !me) router.replace(`/login?next=/multiplayer/room/${code}`); }, [isLoading, me, code, router]);

  useEffect(() => {
    if (!socket) return;
    const onState = (s: RoomState) => { if (s.code === code) setSnap({ room: s, at: Date.now() }); };
    const onClosed = (p: { code: string }) => { if (p.code === code) setFatal("This room was closed."); };
    socket.on("room:state", onState);
    socket.on("room:closed", onClosed);
    // (Re)join on every connect so reconnects restore our seat.
    const join = () => {
      emitAck<RoomState>(socket, "room:join", { code }).then((res) => {
        if (!res.ok) setFatal(res.error ?? "Couldn't join the room");
        else if (res.data) setSnap({ room: res.data, at: Date.now() });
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

  if (fatal) return <EmptyState mascot="oops" title={fatal} description="Rooms close when everyone leaves or after a period of inactivity." action={<LinkButton href="/multiplayer">Back to lobby</LinkButton>} />;
  if (!me || !room) {
    return (
      <div className="grid place-items-center py-28 text-center">
        <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-violet/10"><Loader2 className="animate-spin text-violet-soft" size={28} /></div>
        <p className="font-display text-lg font-semibold">Joining room</p>
        <p className="font-gaming text-xl tracking-[0.3em] text-muted">{code}</p>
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
        : iWon ? "You win!" : "You lost"
      : ui?.simultaneous
        ? myTurn ? "Make your pick" : `Locked in – waiting for ${oppName}`
        : myTurn ? "Your turn" : `${oppName} is thinking…`;
  const statusTone = m?.finished ? (iWon ? "success" : draw ? "warning" : "danger") : myTurn ? "accent" : "muted";
  const reasonText = m?.finished && !draw && m.endReason && REASON[m.endReason] ? REASON[m.endReason][iWon ? "win" : "loss"] : null;
  const showResult = !!m?.finished && dismissed !== m.id;
  const accent = room.game.accentColor || "#805cff";

  return (
    <div style={{ ["--accent" as string]: accent }}>
      {/* Top bar */}
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card/60 p-2.5 pr-3 backdrop-blur">
        <Button variant="ghost" size="sm" onClick={leave} aria-label="Leave room"><ArrowLeft size={16} /> <span className="hidden sm:inline">Leave</span></Button>
        <span className="h-6 w-px bg-line" />
        {room.game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={room.game.thumbnailUrl} alt="" className="hidden h-9 w-16 rounded-lg object-cover ring-1 ring-line sm:block" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-bold leading-tight">{room.game.title}</h1>
          <p className="flex items-center gap-2 whitespace-nowrap text-xs text-muted">
            {room.isPrivate ? <><Lock size={12} /> Private room</> : <><Globe size={12} /> Public room</>}
            {m && !m.finished && <><span className="hidden sm:inline">·</span><span className="hidden items-center gap-1 sm:inline-flex"><Swords size={12} /> Move {m.moveCount + 1}</span></>}
          </p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", conn === "connected" ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>
          {conn === "connected" ? <Wifi size={13} /> : <WifiOff size={13} />}<span className="hidden sm:inline">{conn === "connected" ? "Live" : conn === "unavailable" ? "Offline" : "Reconnecting…"}</span>
        </span>
        <button onClick={() => copy("code", code)} data-tip="Copy room code" data-tip-align="end"
          className="inline-flex items-center gap-2 rounded-xl border border-line bg-bg-2 px-3 py-1.5 font-gaming text-base font-bold tracking-[0.15em] sm:text-lg sm:tracking-[0.25em] transition hover:border-[var(--accent)]" aria-label={`Copy room code ${code}`}>
          {code} {copied === "code" ? <Check size={15} className="text-success" /> : <Copy size={15} className="text-muted" />}
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {/* Versus strip */}
          <div className="flex items-stretch gap-2 sm:gap-3">
            <PlayerCard p={mine} you ui={ui} view={m?.view} active={!!mine && acting.includes(mine.seat)} endsAt={endsAt} totalMs={m?.turnTimeMs ?? null} />
            <div className="grid shrink-0 place-items-center"><span className="font-gaming text-lg font-bold text-muted">VS</span></div>
            <PlayerCard p={opponent} you={false} ui={ui} view={m?.view} active={!!opponent && acting.includes(opponent.seat)} endsAt={endsAt} totalMs={m?.turnTimeMs ?? null} align="right" />
          </div>

          {/* Status */}
          <div className="flex justify-center" aria-live="polite">
            <span className={cn(
              "inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold",
              statusTone === "success" && "border-success/40 bg-success/10 text-success",
              statusTone === "warning" && "border-warning/40 bg-warning/10 text-warning",
              statusTone === "danger" && "border-danger/40 bg-danger/10 text-danger",
              statusTone === "accent" && "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-fg",
              statusTone === "muted" && "border-line bg-card/70 text-muted",
            )}>
              {statusTone === "accent" && <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />}
              {statusTone === "muted" && !m?.finished && <Loader2 size={14} className="animate-spin" />}
              {status}
            </span>
          </div>

          {/* Stage */}
          <div className="relative rounded-3xl border border-line bg-[radial-gradient(90%_70%_at_50%_0%,color-mix(in_srgb,var(--accent)_12%,transparent),transparent_70%)] p-3 sm:p-6">
            {m ? (
              ui ? (
                <ui.Board view={m.view} mySeat={mySeat} canMove={myTurn && conn === "connected"} finished={m.finished} players={room.players} onMove={(move) => void act("game:move", { move })} />
              ) : <Alert>This game&apos;s board isn&apos;t available in this version.</Alert>
            ) : (
              <div className="mx-auto max-w-md py-8 text-center">
                <div className="relative mx-auto mb-5 grid h-20 w-20 place-items-center">
                  <span className="absolute inset-0 animate-ping rounded-full bg-[var(--accent)] opacity-20" />
                  <span className="relative grid h-16 w-16 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] ring-1 ring-[var(--accent)]"><Swords className="text-fg" /></span>
                </div>
                <h2 className="font-display text-2xl font-bold">Invite an opponent</h2>
                <p className="mt-1 text-sm text-muted">Share the room code or link. The match starts as soon as they join.</p>
                <div className="mt-5 flex flex-col items-center gap-3">
                  <p className="font-gaming text-5xl font-bold tracking-[0.35em] text-fg">{code}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => copy("code", code)}>{copied === "code" ? <Check size={15} className="text-success" /> : <Copy size={15} />} Copy code</Button>
                    <Button size="sm" onClick={() => copy("link", shareUrl)}>{copied === "link" ? <Check size={15} /> : <Link2 size={15} />} Copy invite link</Button>
                  </div>
                </div>
                {mine && room.players.length < room.seats && <InviteFriends code={code} />}
              </div>
            )}

            {/* Result overlay */}
            {showResult && m && (
              <div className="absolute inset-0 z-20 grid place-items-center overflow-hidden rounded-3xl bg-bg/75 p-4 backdrop-blur-sm animate-fade" role="dialog" aria-label="Match result">
                {iWon && <Confetti />}
                <div className="relative w-full max-w-sm animate-zoom rounded-3xl border border-line bg-card p-6 text-center shadow-2xl">
                  <button onClick={() => setDismissed(m.id)} className="absolute right-3 top-3 rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-fg" aria-label="Show the board"><X size={18} /></button>
                  <div className={cn("mx-auto mb-3 grid h-16 w-16 place-items-center rounded-2xl", iWon ? "bg-warning/15 text-warning" : draw ? "bg-cyan/10 text-cyan" : "bg-white/5 text-muted")}>
                    {iWon ? <Trophy size={30} /> : draw ? <Handshake size={30} /> : <Flag size={28} />}
                  </div>
                  <p className={cn("font-display text-3xl font-extrabold tracking-tight", iWon ? "text-gradient" : draw ? "text-cyan" : "text-fg")}>{iWon ? "Victory" : draw ? "Draw" : "Defeat"}</p>
                  <p className="mt-1 text-sm text-muted">{reasonText ?? (draw ? "Honours even this time." : iWon ? `You beat ${oppName}.` : `${oppName} took this one.`)}</p>
                  <p className="mt-1 text-xs text-muted">{m.moveCount} moves · {formatDuration(Math.max(1, Math.round(m.elapsedMs / 1000)))} · saved to your match history</p>
                  <div className="mt-5 grid gap-2">
                    {room?.tournamentDecided ? (
                      <p className="text-sm text-muted">Result recorded for the tournament. Head back to the tournament page for your next match.</p>
                    ) : opponent ? (
                      mine?.rematch
                        ? <Button variant="secondary" disabled><Loader2 size={16} className="animate-spin" /> Waiting for {oppName}…</Button>
                        : <Button onClick={() => act("game:rematch")}><RotateCcw size={16} /> {opponent.rematch ? "Accept rematch" : "Rematch"}</Button>
                    ) : <p className="text-sm text-muted">Your opponent left the room.</p>}
                    <Button variant="ghost" onClick={leave}>Back to lobby</Button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {error && <Alert>{error}</Alert>}
        </div>

        {/* Side panel */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card className="p-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">Match</p>
            {m && !m.finished ? (
              confirmResign ? (
                <div className="space-y-2 rounded-xl border border-danger/30 bg-danger/10 p-3">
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
          </Card>

          {ui?.panel && m && (
            <Card className="p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{ui.panel.title}</p>
              {ui.panel.render(m.view, room.players, mySeat)}
            </Card>
          )}

          {ui && (
            <Card className="p-4">
              <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><BookOpen size={13} /> How to play</p>
              <ul className="space-y-2 text-sm text-fg/85">
                {ui.rules.map((r) => <li key={r} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />{r}</li>)}
              </ul>
            </Card>
          )}

          <Link href="/multiplayer" className="block text-center text-sm text-muted hover:text-fg">Back to lobby</Link>
        </aside>
      </div>
    </div>
  );
}
