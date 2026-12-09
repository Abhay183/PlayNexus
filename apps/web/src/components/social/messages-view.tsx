"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send } from "lucide-react";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { getSocket, realtimeAvailable } from "@/lib/socket";
import { Alert, Avatar, Card, EmptyState, Skeleton, Textarea } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";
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
      <h1 className={cn("mb-4 font-display text-2xl font-bold sm:text-3xl", selected && "hidden lg:block")}>Messages</h1>
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className={cn(selected && "hidden lg:block")}>
          {list.isLoading ? <Skeleton className="h-64" /> : list.error ? <Alert>{(list.error as Error).message}</Alert> : !list.data?.length ? (
            <EmptyState mascot="wave" title="No conversations yet" description="Message a friend from their profile or your friends list." action={<LinkButton href="/friends">Go to friends</LinkButton>} />
          ) : (
            <Card className="divide-y divide-line overflow-hidden">
              {list.data.map((c) => (
                <button key={c.id} onClick={() => open(c.id)} aria-current={selected === c.id ? "true" : undefined}
                  className={cn("flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-white/5", selected === c.id && "bg-violet/10")}>
                  <span className="relative shrink-0"><Avatar src={c.other?.avatarUrl} name={c.other?.username ?? "?"} size={40} />{c.other && <PresenceDot online={c.other.online} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-sm", c.unread ? "font-bold" : "font-medium")}>{c.other?.displayName ?? "Former player"}</span>
                      <span className="shrink-0 text-[11px] text-muted">{timeAgo(c.last.at)}</span>
                    </span>
                    <span className={cn("block truncate text-xs", c.unread ? "text-fg" : "text-muted")}>{c.last.mine ? "You: " : ""}{c.last.body}</span>
                  </span>
                  {c.unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-violet px-1.5 text-[11px] font-bold text-white" aria-label={`${c.unread} unread`}>{c.unread}</span>}
                </button>
              ))}
            </Card>
          )}
        </div>
        <div className={cn(!selected && "hidden lg:block")}>
          {selected ? <ThreadView key={selected} id={selected} livePeer={list.data?.find((c) => c.id === selected)?.other ?? null} onBack={() => open(null)} /> : (
            <Card className="grid h-full min-h-80 place-items-center p-8 text-center text-sm text-muted">Select a conversation</Card>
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

  if (thread.isLoading) return <Skeleton className="h-[60vh]" />;
  if (thread.error || !thread.data) return <Card className="p-6"><Alert>{thread.error instanceof Error ? thread.error.message : "Conversation not found"}</Alert><Button className="mt-3" variant="ghost" onClick={onBack}><ArrowLeft size={16} /> Back</Button></Card>;
  const t = thread.data;
  const peer = livePeer ?? t.other;
  const presence = peer ? presenceText(peer) : null;
  const submit = () => { const body = draft.trim(); if (body && !send.isPending) send.mutate(body); };

  return (
    <Card className="flex h-[calc(100dvh-13rem)] min-h-96 flex-col overflow-hidden lg:h-[calc(100dvh-11rem)]">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Back to conversations" onClick={onBack}><ArrowLeft size={18} /></Button>
        {t.other ? (
          <Link href={`/u/${t.other.username}`} className="flex min-w-0 items-center gap-3">
            <span className="relative shrink-0"><Avatar src={t.other.avatarUrl} name={t.other.username} size={36} /><PresenceDot online={peer?.online ?? null} /></span>
            <span className="min-w-0"><span className="block truncate font-semibold">{t.other.displayName}</span>{presence && <span className="block text-xs text-muted">{presence}</span>}</span>
          </Link>
        ) : <span className="font-semibold">Former player</span>}
      </div>
      <div ref={scroller} className="flex-1 space-y-1.5 overflow-y-auto p-4" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} aria-live="polite">
        {t.hasMore && <div className="mb-2 text-center"><Button size="sm" variant="ghost" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</Button>{olderError && <p className="text-xs text-danger">{olderError}</p>}</div>}
        {t.items.length === 0 && <p className="py-10 text-center text-sm text-muted">Say hi 👋</p>}
        {t.items.map((m, i) => {
          const mine = m.senderId === me?.id;
          const prev = t.items[i - 1];
          const gap = !prev || +new Date(m.createdAt) - +new Date(prev.createdAt) > 10 * 60_000;
          return (
            <div key={m.id}>
              {gap && <p className="my-3 text-center text-[11px] text-muted">{new Date(m.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>}
              <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <p className={cn("max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm", mine ? "rounded-br-md bg-violet text-white" : "rounded-bl-md bg-bg-2")}>{m.body}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line p-3">
        {t.canSend ? (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <label htmlFor="msg" className="sr-only">Message</label>
            <Textarea id="msg" rows={Math.min(5, draft.split("\n").length)} maxLength={2000} value={draft} placeholder="Write a message…" className="resize-none" style={{ minHeight: 44 }}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
            <Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim() || send.isPending}><Send size={17} /></Button>
          </form>
        ) : <p className="text-center text-sm text-muted">{t.cannotSendReason ?? "You can't reply to this conversation."}</p>}
        {send.error && <div className="mt-2"><Alert>{(send.error as Error).message}</Alert></div>}
      </div>
    </Card>
  );
}
