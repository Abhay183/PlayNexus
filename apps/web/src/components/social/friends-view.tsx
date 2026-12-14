"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { Alert, EmptyState, Input, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { errorMessage } from "@/components/auth-forms";
import { UserRow } from "./user-row";
import { useConfirm } from "./confirm";
import type { Requests, UserCard } from "./types";

type Tab = "friends" | "requests" | "find" | "following" | "blocked";
const TABS_ID = "friends-tabs";

const List = ({ children }: { children: React.ReactNode }) => <div className="divide-y divide-line border-y border-line">{children}</div>;
const Quiet = ({ children }: { children: React.ReactNode }) => <p className="border-y border-line py-5 text-sm text-muted">{children}</p>;
const Loading = ({ rows = 3 }: { rows?: number }) => (
  <div className="space-y-2" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
);

export function FriendsView({ initialTab }: { initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const requests = useQuery({ queryKey: ["social", "requests"], queryFn: () => api<Requests>("/me/friend-requests") });
  const incoming = requests.data?.incoming.length ?? 0;
  const select = (t: Tab) => { setTab(t); window.history.replaceState(null, "", t === "friends" ? "/friends" : `/friends?tab=${t}`); };
  return (
    <div className="max-w-3xl">
      <header className="mb-6">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none">Friends</h1>
        <p className="mt-2 text-sm text-muted">Friends can still see your stats if your profile is private.</p>
      </header>
      <Tabs id={TABS_ID} label="Friends sections" value={tab} onChange={select} className="mb-6" items={[
        { value: "friends", label: "Friends" },
        { value: "requests", label: "Requests", count: incoming || undefined },
        { value: "find", label: "Find players" },
        { value: "following", label: "Following" },
        { value: "blocked", label: "Blocked" },
      ]} />
      <TabPanel tabsId={TABS_ID} value={tab}>
        {tab === "friends" && <FriendsList onFind={() => select("find")} />}
        {tab === "requests" && <RequestsList data={requests.data} loading={requests.isLoading} error={requests.error} />}
        {tab === "find" && <FindPlayers />}
        {tab === "following" && <Following />}
        {tab === "blocked" && <Blocked />}
      </TabPanel>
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
    onError: (e) => setError(errorMessage(e)),
  });
  return { run: (fn: () => Promise<unknown>) => m.mutate(fn), pending: m.isPending, error };
}

function FriendsList({ onFind }: { onFind: () => void }) {
  const router = useRouter();
  const friends = useQuery({ queryKey: ["social", "friends"], queryFn: () => api<(UserCard & { since: string })[]>("/me/friends"), refetchInterval: 60_000 });
  const act = useSocialAction();
  const [confirmUi, confirm] = useConfirm();
  if (friends.isLoading) return <Loading />;
  if (friends.error) return <Alert>{errorMessage(friends.error)}</Alert>;
  if (!friends.data?.length) return <EmptyState mascot="wave" title="No friends yet" description="Look up someone you've played against or spotted on a leaderboard and send a request." action={<Button variant="secondary" onClick={onFind}>Find players</Button>} />;
  const online = friends.data.filter((f) => f.online).length;
  return (
    <>
      {confirmUi}
      <p className="mb-3 text-sm tabular-nums text-muted">{friends.data.length} {friends.data.length === 1 ? "friend" : "friends"}{online ? `, ${online} online now` : ""}</p>
      {act.error && <div className="mb-3"><Alert>{act.error}</Alert></div>}
      <List>
        {friends.data.map((f) => (
          <UserRow key={f.id} user={f} meta={`friends since ${timeAgo(f.since)}`} actions={<>
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => act.run(async () => { const { id } = await api<{ id: string }>(`/users/${f.username}/conversation`, { method: "POST" }); router.push(`/messages?c=${id}`); })}>Message</Button>
            <Button size="sm" variant="ghost" disabled={act.pending} onClick={async () => {
              if (await confirm({ title: `Remove ${f.displayName}?`, body: <>You&apos;ll stop being friends with @{f.username}. They aren&apos;t told, and either of you can send a new request later.</>, confirmLabel: "Remove friend", danger: true }))
                act.run(() => api(`/me/friends/${f.username}`, { method: "DELETE" }));
            }}>Remove</Button>
          </>} />
        ))}
      </List>
    </>
  );
}

function RequestsList({ data, loading, error }: { data?: Requests; loading: boolean; error: unknown }) {
  const act = useSocialAction();
  if (error) return <Alert>{errorMessage(error)}</Alert>;
  if (loading || !data) return <Loading />;
  return (
    <div className="space-y-8">
      {act.error && <Alert>{act.error}</Alert>}
      <section aria-labelledby="req-in">
        <h2 id="req-in" className="mb-2 font-display text-[1.375rem] font-semibold">Received</h2>
        {data.incoming.length === 0 ? <Quiet>No one is waiting on you.</Quiet> : (
          <List>
            {data.incoming.map((r) => (
              <UserRow key={r.id} user={r.user} meta={timeAgo(r.createdAt)} actions={<>
                <Button size="sm" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}/accept`, { method: "POST" }))}>Accept</Button>
                <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}/decline`, { method: "POST" }))}>Decline</Button>
              </>} />
            ))}
          </List>
        )}
      </section>
      <section aria-labelledby="req-out">
        <h2 id="req-out" className="mb-2 font-display text-[1.375rem] font-semibold">Sent</h2>
        {data.outgoing.length === 0 ? <Quiet>You haven&apos;t sent any requests that are still open.</Quiet> : (
          <List>
            {data.outgoing.map((r) => (
              <UserRow key={r.id} user={r.user} meta={`sent ${timeAgo(r.createdAt)}`} actions={
                <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/friend-requests/${r.id}`, { method: "DELETE" }))}>Cancel request</Button>
              } />
            ))}
          </List>
        )}
      </section>
    </div>
  );
}

function FindPlayers() {
  const [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const results = useQuery({
    queryKey: ["social", "search", query],
    queryFn: () => api<UserCard[]>(`/users/search?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2,
  });
  const act = useSocialAction();
  const [sent, setSent] = useState<Set<string>>(new Set());
  return (
    <div>
      <form role="search" className="mb-5 flex max-w-lg gap-2" noValidate onSubmit={(e) => { e.preventDefault(); const v = q.trim(); setTooShort(v.length < 2); if (v.length >= 2) setQuery(v); }}>
        <div className="relative min-w-0 flex-1">
          <label htmlFor="find-q" className="sr-only">Search players by username or name</label>
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
          <Input id="find-q" type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Username or display name" value={q}
            onChange={(e) => { setQ(e.target.value); setTooShort(false); }} className="pl-9" maxLength={40} aria-invalid={tooShort} aria-describedby={tooShort ? "find-q-error" : undefined} />
        </div>
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {tooShort && <p id="find-q-error" className="-mt-3 mb-4 text-xs font-medium text-danger">Type at least 2 characters.</p>}
      {act.error && <div className="mb-3"><Alert>{act.error}</Alert></div>}
      {query.length >= 2 && (results.isLoading ? <Loading rows={2} /> : results.error ? <Alert>{errorMessage(results.error)}</Alert> : results.data?.length ? (
        <List>
          {results.data.map((u) => (
            <UserRow key={u.id} user={{ ...u, online: null, lastSeenAt: null }} actions={
              sent.has(u.username)
                ? <span className="text-sm text-success" role="status">Request sent</span>
                : <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => act.run(async () => { await api(`/users/${u.username}/friend-request`, { method: "POST" }); setSent((s) => new Set(s).add(u.username)); })}>Add friend</Button>
            } />
          ))}
        </List>
      ) : <Quiet>No players match “{query}”. Check the spelling, or try part of the name.</Quiet>)}
    </div>
  );
}

function Following() {
  const [kind, setKind] = useState<"following" | "followers">("following");
  const list = useQuery({ queryKey: ["social", kind], queryFn: () => api<UserCard[]>(`/me/${kind}`) });
  const act = useSocialAction();
  return (
    <div>
      <div className="mb-4 inline-flex rounded border border-line-strong p-0.5" role="group" aria-label="Show">
        {(["following", "followers"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`h-9 rounded-sm px-3 text-sm font-medium transition-colors duration-150 pointer-coarse:h-10 ${kind === k ? "bg-accent-soft text-accent" : "text-muted hover:text-fg"}`}>
            {k === "following" ? "You follow" : "Follow you"}
          </button>
        ))}
      </div>
      {act.error && <div className="mb-3"><Alert>{act.error}</Alert></div>}
      {list.isLoading ? <Loading /> : list.error ? <Alert>{errorMessage(list.error)}</Alert> : list.data?.length ? (
        <List>
          {list.data.map((u) => <UserRow key={u.id} user={u} actions={kind === "following" ? <Button size="sm" variant="ghost" disabled={act.pending} onClick={() => act.run(() => api(`/users/${u.username}/follow`, { method: "DELETE" }))}>Unfollow</Button> : undefined} />)}
        </List>
      ) : <Quiet>{kind === "following" ? "You're not following anyone yet. Use Follow on a player's profile." : "No one follows you yet."}</Quiet>}
    </div>
  );
}

function Blocked() {
  const list = useQuery({ queryKey: ["social", "blocks"], queryFn: () => api<(UserCard & { blockedAt: string })[]>("/me/blocks") });
  const act = useSocialAction();
  if (list.isLoading) return <Loading />;
  if (list.error) return <Alert>{errorMessage(list.error)}</Alert>;
  return (
    <div>
      <p className="mb-4 text-sm text-muted">Blocked players can&apos;t message you, send requests, follow you or see your profile.</p>
      {act.error && <div className="mb-3"><Alert>{act.error}</Alert></div>}
      {list.data?.length ? (
        <List>
          {list.data.map((u) => <UserRow key={u.id} user={u} meta={`blocked ${timeAgo(u.blockedAt)}`} actions={<Button size="sm" variant="secondary" disabled={act.pending} onClick={() => act.run(() => api(`/users/${u.username}/block`, { method: "DELETE" }))}>Unblock</Button>} />)}
        </List>
      ) : <Quiet>You haven&apos;t blocked anyone.</Quiet>}
    </div>
  );
}
