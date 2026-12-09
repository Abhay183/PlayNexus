"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { MessageCircle, Search, UserMinus } from "lucide-react";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import { Alert, Card, EmptyState, Input, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { UserRow } from "./user-row";
import type { Requests, UserCard } from "./types";

type Tab = "friends" | "requests" | "find" | "following" | "blocked";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function FriendsView({ initialTab }: { initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const requests = useQuery({ queryKey: ["social", "requests"], queryFn: () => api<Requests>("/me/friend-requests") });
  const incoming = requests.data?.incoming.length ?? 0;
  const tabs: [Tab, string][] = [["friends", "Friends"], ["requests", incoming ? `Requests (${incoming})` : "Requests"], ["find", "Find players"], ["following", "Following"], ["blocked", "Blocked"]];
  const select = (t: Tab) => { setTab(t); window.history.replaceState(null, "", t === "friends" ? "/friends" : `/friends?tab=${t}`); };
  return (
    <div>
      <h1 className="mb-4 font-display text-2xl font-bold sm:text-3xl">Friends</h1>
      <div role="tablist" aria-label="Friends sections" className="no-scrollbar -mx-4 mb-5 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => select(t)}
            className={cn("shrink-0 rounded-lg px-3 py-2 text-sm font-medium", tab === t ? "bg-violet/15 text-fg" : "text-muted hover:bg-white/5 hover:text-fg")}>{label}</button>
        ))}
      </div>
      {tab === "friends" && <FriendsList onFind={() => select("find")} />}
      {tab === "requests" && <RequestsList data={requests.data} loading={requests.isLoading} />}
      {tab === "find" && <FindPlayers />}
      {tab === "following" && <Following />}
      {tab === "blocked" && <Blocked />}
    </div>
  );
}

function useSocialAction() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onMutate: () => setError(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["social"] }),
    onError: (e) => setError(errorText(e)),
  });
  return { run: (fn: () => Promise<unknown>) => m.mutate(fn), pending: m.isPending, error };
}

function FriendsList({ onFind }: { onFind: () => void }) {
  const router = useRouter();
  const friends = useQuery({ queryKey: ["social", "friends"], queryFn: () => api<(UserCard & { since: string })[]>("/me/friends"), refetchInterval: 60_000 });
  const act = useSocialAction();
  if (friends.isLoading) return <Skeleton className="h-48" />;
  if (friends.error) return <Alert>{errorText(friends.error)}</Alert>;
  if (!friends.data?.length) return <EmptyState mascot="wave" tone="cyan" title="No friends yet" description="Find players you've met in matches or on leaderboards and send them a request." action={<Button onClick={onFind}>Find players</Button>} />;
  const online = friends.data.filter((f) => f.online).length;
  return (
    <>
      <p className="mb-2 text-xs text-muted">{friends.data.length} friend{friends.data.length === 1 ? "" : "s"}{online ? ` · ${online} online` : ""}</p>
      {act.error && <div className="mb-2"><Alert>{act.error}</Alert></div>}
      <Card className="divide-y divide-line">
        {friends.data.map((f) => (
          <UserRow key={f.id} user={f} meta={`friends ${timeAgo(f.since)}`} actions={<>
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => act.run(async () => { const { id } = await api<{ id: string }>(`/users/${f.username}/conversation`, { method: "POST" }); router.push(`/messages?c=${id}`); })}><MessageCircle size={14} /> Message</Button>
            <Button size="sm" variant="ghost" aria-label={`Remove ${f.username}`} disabled={act.pending} onClick={() => { if (window.confirm(`Remove ${f.username} from your friends?`)) act.run(() => api(`/me/friends/${f.username}`, { method: "DELETE" })); }}><UserMinus size={14} /></Button>
          </>} />
        ))}
      </Card>
    </>
  );
}

function RequestsList({ data, loading }: { data?: Requests; loading: boolean }) {
  const act = useSocialAction();
  if (loading || !data) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-6">
      {act.error && <Alert>{act.error}</Alert>}
      <section>
        <h2 className="mb-2 text-sm font-semibold text-muted">Received</h2>
        {data.incoming.length === 0 ? <Card className="p-5 text-center text-sm text-muted">No pending requests.</Card> : (
          <Card className="divide-y divide-line">
            {data.incoming.map((r) => (
              <UserRow key={r.id} user={r.user} meta={timeAgo(r.createdAt)} actions={<>
                <Button size="sm" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}/accept`, { method: "POST" }))}>Accept</Button>
                <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}/decline`, { method: "POST" }))}>Decline</Button>
              </>} />
            ))}
          </Card>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-muted">Sent</h2>
        {data.outgoing.length === 0 ? <Card className="p-5 text-center text-sm text-muted">You have no requests waiting.</Card> : (
          <Card className="divide-y divide-line">
            {data.outgoing.map((r) => (
              <UserRow key={r.id} user={r.user} meta={`sent ${timeAgo(r.createdAt)}`} actions={
                <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}`, { method: "DELETE" }))}>Cancel</Button>
              } />
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

function FindPlayers() {
  const [q, setQ] = useState(""), [query, setQuery] = useState("");
  const results = useQuery({
    queryKey: ["social", "search", query],
    queryFn: () => api<UserCard[]>(`/users/search?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2,
  });
  const act = useSocialAction();
  const [sent, setSent] = useState<Set<string>>(new Set());
  return (
    <div>
      <form className="mb-4 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input aria-label="Search players" placeholder="Search by username or name" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 pl-9" minLength={2} maxLength={40} />
        </div>
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {act.error && <div className="mb-2"><Alert>{act.error}</Alert></div>}
      {query.length >= 2 && (results.isLoading ? <Skeleton className="h-32" /> : results.data?.length ? (
        <Card className="divide-y divide-line">
          {results.data.map((u) => (
            <UserRow key={u.id} user={{ ...u, online: null, lastSeenAt: null }} actions={
              sent.has(u.username)
                ? <span className="text-xs text-success">Request sent</span>
                : <Button size="sm" disabled={act.pending} onClick={() => act.run(async () => { await api(`/users/${u.username}/friend-request`, { method: "POST" }); setSent((s) => new Set(s).add(u.username)); })}>Add friend</Button>
            } />
          ))}
        </Card>
      ) : <Card className="p-5 text-center text-sm text-muted">No players match “{query}”.</Card>)}
    </div>
  );
}

function Following() {
  const [kind, setKind] = useState<"following" | "followers">("following");
  const list = useQuery({ queryKey: ["social", kind], queryFn: () => api<UserCard[]>(`/me/${kind}`) });
  const act = useSocialAction();
  return (
    <div>
      <div className="mb-3 flex gap-2">
        {(["following", "followers"] as const).map((k) => <Button key={k} size="sm" variant={kind === k ? "secondary" : "ghost"} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "following" ? "Following" : "Followers"}</Button>)}
      </div>
      {act.error && <div className="mb-2"><Alert>{act.error}</Alert></div>}
      {list.isLoading ? <Skeleton className="h-32" /> : list.data?.length ? (
        <Card className="divide-y divide-line">
          {list.data.map((u) => <UserRow key={u.id} user={u} actions={kind === "following" ? <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/users/${u.username}/follow`, { method: "DELETE" }))}>Unfollow</Button> : undefined} />)}
        </Card>
      ) : <Card className="p-5 text-center text-sm text-muted">{kind === "following" ? "You're not following anyone yet." : "No followers yet."}</Card>}
    </div>
  );
}

function Blocked() {
  const list = useQuery({ queryKey: ["social", "blocks"], queryFn: () => api<(UserCard & { blockedAt: string })[]>("/me/blocks") });
  const act = useSocialAction();
  if (list.isLoading) return <Skeleton className="h-32" />;
  return (
    <div>
      <p className="mb-3 text-sm text-muted">{"Blocked players can't message you, send requests, follow you or see your profile."}</p>
      {act.error && <div className="mb-2"><Alert>{act.error}</Alert></div>}
      {list.data?.length ? (
        <Card className="divide-y divide-line">
          {list.data.map((u) => <UserRow key={u.id} user={u} meta={`blocked ${timeAgo(u.blockedAt)}`} actions={<Button size="sm" variant="secondary" disabled={act.pending} onClick={() => act.run(() => api(`/users/${u.username}/block`, { method: "DELETE" }))}>Unblock</Button>} />)}
        </Card>
      ) : <Card className="p-5 text-center text-sm text-muted">{"You haven't blocked anyone."}</Card>}
    </div>
  );
}
