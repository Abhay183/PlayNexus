"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send } from "lucide-react";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { getSocket, realtimeAvailable } from "@/lib/socket";
import { Alert, Avatar, EmptyState, Skeleton, Textarea } from "@/components/ui/primitives";
import { Button, IconButton, LinkButton } from "@/components/ui/button";
import { errorMessage } from "@/components/auth-forms";
import { PresenceDot, presenceText } from "./user-row";
import type { UserCard } from "./types";

interface ConversationItem { id: string; other: UserCard | null; last: { body: string; at: string; mine: boolean }; unread: number }
interface Msg { id: string; body: string; createdAt: string; senderId: string }
interface Thread { id: string; other: UserCard | null; canSend: boolean; cannotSendReason: string | null; items: Msg[]; hasMore: boolean }

export function MessagesView({ initial }: { initial: string | null }) {
  const [selected, setSelected] = useState<string | null>(initial);
  const list = useQuery({ queryKey: ["conversations", "list"], queryFn: () => api<ConversationItem[]>("/me/conversations"), refetchInterval: 120_000 });
  const open = (id: string | null) => { setSelected(id); window.history.replaceState(null, "", id ? `/messages?c=${id}` : "/messages"); };

  return (
    <div>
      <h1 className={cn("mb-6 font-display text-[2.25rem] font-semibold leading-none", selected && "hidden lg:block")}>Messages</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className={cn(selected && "hidden lg:block")}>
          {list.isLoading ? <Skeleton className="h-64" /> : list.error ? <Alert>{errorMessage(list.error)}</Alert> : !list.data?.length ? (
            <EmptyState compact mascot="wave" title="No conversations yet" description="Start one from a friend's profile or your friends list." action={<LinkButton href="/friends" variant="secondary">Go to friends</LinkButton>} />
          ) : (
            <nav aria-label="Conversations" className="divide-y divide-line border-y border-line">
              {list.data.map((c) => (
                <button key={c.id} onClick={() => open(c.id)} aria-current={selected === c.id ? "true" : undefined}
                  className={cn("flex min-h-16 w-full items-center gap-3 border-l-[3px] px-3 py-2.5 text-left transition-colors duration-150 hover:bg-card", selected === c.id ? "border-l-accent bg-card" : "border-l-transparent")}>
                  <span className="relative shrink-0"><Avatar src={c.other?.avatarUrl} name={c.other?.username ?? "?"} size={40} />{c.other && <PresenceDot online={c.other.online} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-sm", c.unread ? "font-bold" : "font-medium")}>{c.other?.displayName ?? "Former player"}</span>
                      <span className="shrink-0 text-xs text-subtle">{timeAgo(c.last.at)}</span>
                    </span>
                    <span className={cn("block truncate text-xs", c.unread ? "text-fg" : "text-muted")}>{c.last.mine ? "You: " : ""}{c.last.body}</span>
                  </span>
                  {c.unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded bg-accent px-1.5 text-xs font-semibold tabular-nums text-accent-ink"><span className="sr-only">Unread: </span>{c.unread}</span>}
                </button>
              ))}
            </nav>
          )}
        </div>
        <div className={cn(!selected && "hidden lg:block")}>
          {selected ? <ThreadView key={selected} id={selected} livePeer={list.data?.find((c) => c.id === selected)?.other ?? null} onBack={() => open(null)} /> : (
            <div className="grid h-full min-h-80 place-items-center rounded-md border border-dashed border-line p-8 text-center text-sm text-muted">Pick a conversation on the left to read it.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function ThreadView({ id, onBack, livePeer }: { id: string; onBack: () => void; livePeer: UserCard | null }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const key = ["conversations", "thread", id];
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [draft, setDraft] = useState("");
  const [olderError, setOlderError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const thread = useQuery({
    queryKey: key,
    queryFn: async () => {
      const t = await api<Thread>(`/conversations/${id}/messages`);
      void api(`/conversations/${id}/read`, { method: "POST" }).then(() => {
        void qc.invalidateQueries({ queryKey: ["conversations", "list"] });
        void qc.invalidateQueries({ queryKey: ["conversations", "unread"] });
        void qc.invalidateQueries({ queryKey: ["notifications"] });
      });
      return t;
    },
    staleTime: Infinity,
    retry: false,
    // Without a realtime server, poll the open thread so new messages still arrive.
    refetchInterval: realtimeAvailable ? false : 10_000,
  });

  const append = (m: Msg) => qc.setQueryData<Thread>(key, (t) => (t && !t.items.some((x) => x.id === m.id) ? { ...t, items: [...t.items, m] } : t));

  useEffect(() => {
    const s = getSocket();
    if (!s) return; // realtime off: the thread query's polling keeps it fresh
    const threadKey = ["conversations", "thread", id];
    const onMessage = (p: { conversationId: string; message: Msg }) => {
      if (p.conversationId !== id) return;
      qc.setQueryData<Thread>(threadKey, (t) => (t && !t.items.some((x) => x.id === p.message.id) ? { ...t, items: [...t.items, p.message] } : t));
      if (p.message.senderId === me?.id) return;
      // Viewing this thread: keep it marked as read.
      void api(`/conversations/${id}/read`, { method: "POST" }).then(() => {
        void qc.invalidateQueries({ queryKey: ["conversations", "list"] });
        void qc.invalidateQueries({ queryKey: ["conversations", "unread"] });
        void qc.invalidateQueries({ queryKey: ["notifications"] });
      });
    };
    s.on("message:new", onMessage);
    return () => { s.off("message:new", onMessage); };
  }, [id, me?.id, qc]);

  const count = thread.data?.items.length ?? 0;
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [count]);

  const send = useMutation({
    mutationFn: (body: string) => api<Msg>(`/conversations/${id}/messages`, { json: { body } }),
    onSuccess: (m) => { append(m); setDraft(""); stick.current = true; void qc.invalidateQueries({ queryKey: ["conversations", "list"] }); },
  });

  const loadOlder = async () => {
    const first = thread.data?.items[0];
    if (!first) return;
    setLoadingOlder(true); setOlderError(null);
    const el = scroller.current, prevHeight = el?.scrollHeight ?? 0;
    try {
      const older = await api<Thread>(`/conversations/${id}/messages?before=${first.id}`);
      stick.current = false;
      qc.setQueryData<Thread>(key, (t) => t && { ...t, items: [...older.items, ...t.items], hasMore: older.hasMore });
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - prevHeight; });
    } catch (e) { setOlderError(e instanceof Error ? e.message : "Couldn't load earlier messages"); }
    finally { setLoadingOlder(false); }
  };

  if (thread.isLoading) return <Skeleton className="h-[60dvh]" />;
  if (thread.error || !thread.data) return <div className="space-y-3"><Alert>{thread.error ? errorMessage(thread.error) : "We couldn't find that conversation."}</Alert><Button variant="secondary" onClick={onBack}><ArrowLeft size={16} aria-hidden /> All conversations</Button></div>;
  const t = thread.data;
  const peer = livePeer ?? t.other;
  const presence = peer ? presenceText(peer) : null;
  const submit = () => { const body = draft.trim(); if (body && !send.isPending) send.mutate(body); };

  return (
    <section aria-label="Conversation" className="flex h-[calc(100dvh-var(--mobile-nav-h)-10rem)] min-h-[22rem] flex-col overflow-hidden rounded-md border border-line bg-bg-2 lg:h-[calc(100dvh-13rem)]">
      <div className="flex items-center gap-2 border-b border-line px-2 py-2 sm:px-3">
        <IconButton className="lg:hidden" aria-label="Back to conversations" onClick={onBack}><ArrowLeft size={18} /></IconButton>
        {t.other ? (
          <Link href={`/u/${t.other.username}`} className="flex min-w-0 items-center gap-3 rounded py-1 hover:text-accent">
            <span className="relative shrink-0"><Avatar src={t.other.avatarUrl} name={t.other.username} size={36} /><PresenceDot online={peer?.online ?? null} /></span>
            <span className="min-w-0"><span className="block truncate font-semibold">{t.other.displayName}</span>{presence && <span className="block text-xs text-muted">{presence}</span>}</span>
          </Link>
        ) : <span className="font-semibold">Former player</span>}
      </div>
      <div ref={scroller} className="flex-1 space-y-1.5 overflow-y-auto overscroll-contain bg-bg p-3 sm:p-4" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} aria-live="polite">
        {t.hasMore && <div className="mb-2 text-center"><Button size="sm" variant="ghost" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</Button>{olderError && <p className="text-xs text-danger">{olderError}</p>}</div>}
        {t.items.length === 0 && <p className="py-10 text-center text-sm text-muted">No messages yet. Say hello.</p>}
        {t.items.map((m, i) => {
          const mine = m.senderId === me?.id;
          const prev = t.items[i - 1];
          const gap = !prev || +new Date(m.createdAt) - +new Date(prev.createdAt) > 10 * 60_000;
          return (
            <div key={m.id}>
              {gap && <p className="my-3 text-center text-xs text-subtle">{new Date(m.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>}
              <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <p className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-md px-3 py-2 text-sm sm:max-w-[75%]", mine ? "bg-accent text-accent-ink" : "border border-line bg-card")}><span className="sr-only">{mine ? "You: " : `${peer?.displayName ?? "They"}: `}</span>{m.body}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line p-3">
        {t.canSend ? (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <label htmlFor="msg" className="sr-only">Message</label>
            <Textarea id="msg" rows={Math.min(5, draft.split("\n").length)} maxLength={2000} value={draft} placeholder="Write a message" className="resize-none" style={{ minHeight: 44 }}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
            <Button type="submit" aria-label="Send message" className="h-11 shrink-0 px-3 sm:px-4" disabled={!draft.trim() || send.isPending} aria-busy={send.isPending || undefined}><Send size={17} aria-hidden /><span className="hidden sm:inline">Send</span></Button>
          </form>
        ) : <p className="text-center text-sm text-muted">{t.cannotSendReason ?? "You can't reply to this conversation."}</p>}
        {send.error && <div className="mt-2"><Alert>{errorMessage(send.error)}</Alert></div>}
      </div>
    </section>
  );
}
