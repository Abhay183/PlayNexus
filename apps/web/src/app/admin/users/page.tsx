"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { errorText, ROLE_LABEL, ROLE_RANK, useAdminMe, type Paged, type StaffRole } from "@/lib/admin";
import { useMe } from "@/lib/hooks";
import { Alert, Badge, Input, Select, Skeleton, Textarea } from "@/components/ui/primitives";
import { useConfirm } from "@/components/social/confirm";
import { Button } from "@/components/ui/button";
import { AdminHeading, PageButtons } from "@/components/admin/admin-shell";

type Status = "ACTIVE" | "SUSPENDED" | "BANNED";
interface AdminUser {
  id: string; email: string; username: string; role: StaffRole; status: Status; createdAt: string; lastSeenAt: string | null; emailVerifiedAt: string | null;
  stats: { xp: number; level: number; gamesPlayed: number } | null; _count: { reportsAgainst: number };
}
const STATUS_TONE = { ACTIVE: "success", SUSPENDED: "warning", BANNED: "danger" } as const;

export default function AdminUsersPage() {
  const [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [status, setStatus] = useState(""), [role, setRole] = useState(""), [page, setPage] = useState(1);
  const params = new URLSearchParams({ q: query, page: String(page), ...(status && { status }), ...(role && { role }) });
  const users = useQuery({ queryKey: ["admin", "users", params.toString()], queryFn: () => api<Paged<AdminUser>>(`/admin/users?${params}`), placeholderData: keepPreviousData });

  return (
    <div>
      <AdminHeading title="Users" subtitle="Find an account, suspend or ban it, or change a staff role." />
      <form role="search" className="mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }}>
        <div className="space-y-1.5">
          <label htmlFor="u-q" className="block text-sm font-medium">Search</label>
          <Input id="u-q" type="search" placeholder="Username or email" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} autoComplete="off" spellCheck={false} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:contents">
          <div className="space-y-1.5">
            <label htmlFor="u-status" className="block text-sm font-medium">Status</label>
            <Select id="u-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="BANNED">Banned</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="u-role" className="block text-sm font-medium">Role</label>
            <Select id="u-role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
              <option value="">All</option>{(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </Select>
          </div>
        </div>
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {users.error && <Alert>{errorText(users.error)}</Alert>}
      {users.isLoading ? <Skeleton className="h-96" /> : users.data && (
        <>
          <p className="mb-2 text-sm tabular-nums text-muted" aria-live="polite">{users.data.total} {users.data.total === 1 ? "account" : "accounts"}</p>
          <ul className="divide-y divide-line border-y border-line">
            {users.data.items.map((u) => <UserRow key={u.id} user={u} />)}
            {users.data.items.length === 0 && <li className="py-6 text-sm text-muted">No accounts match those filters.</li>}
          </ul>
          <PageButtons page={page} totalPages={users.data.totalPages} onPage={setPage} busy={users.isFetching} />
        </>
      )}
    </div>
  );
}

function UserRow({ user }: { user: AdminUser }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: staff } = useAdminMe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const myRank = staff ? ROLE_RANK[staff.role] : 0;
  const isSelf = me?.id === user.id;
  const outranked = ROLE_RANK[user.role] >= myRank;
  const canModerate = !!staff?.permissions.includes("users.moderate") && !isSelf && !outranked;
  const canRole = !!staff?.permissions.includes("users.roles") && !isSelf && !outranked;
  const done = (text: string) => { setMsg({ tone: "success", text }); qc.invalidateQueries({ queryKey: ["admin", "users"] }); };
  const fail = (e: unknown) => setMsg({ tone: "danger", text: errorText(e) });

  const setStatus = useMutation({
    mutationFn: (s: Status) => api(`/admin/users/${user.id}/status`, { method: "PATCH", json: { status: s, reason: reason.trim() || undefined } }),
    onSuccess: (_, s) => { setReason(""); done(s === "ACTIVE" ? "Account reactivated." : `Account ${s.toLowerCase()}. Their sessions were signed out.`); },
    onError: fail,
  });
  const setRole = useMutation({
    mutationFn: (r: StaffRole) => api(`/admin/users/${user.id}/role`, { method: "PATCH", json: { role: r } }),
    onSuccess: () => done("Role updated."), onError: fail,
  });
  const grantable = (Object.keys(ROLE_RANK) as StaffRole[]).filter((r) => ROLE_RANK[r] < myRank);
  const [confirmUi, confirm] = useConfirm();

  return (
    <li className="py-3">
      {confirmUi}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            <Link href={`/u/${user.username}`} className="hover:text-accent">{user.username}</Link>
            {user.role !== "USER" && <Badge tone="info" className="ml-2">{ROLE_LABEL[user.role]}</Badge>}
            <Badge tone={STATUS_TONE[user.status]} className="ml-2">{user.status.toLowerCase()}</Badge>
            {!user.emailVerifiedAt && <Badge className="ml-2">unverified</Badge>}
          </p>
          <p className="break-words text-xs text-muted">
            {user.email} · joined {timeAgo(user.createdAt)} · {user.lastSeenAt ? `seen ${timeAgo(user.lastSeenAt)}` : "never seen"} ·
            Lv {user.stats?.level ?? 1}, {user.stats?.gamesPlayed ?? 0} games{user._count.reportsAgainst ? ` · ${user._count.reportsAgainst} ${user._count.reportsAgainst === 1 ? "report" : "reports"}` : ""}
          </p>
        </div>
        {(canModerate || canRole) ? (
          <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => { setOpen((o) => !o); setMsg(null); }}>{open ? "Close" : "Manage"}</Button>
        ) : (
          <span className="text-xs text-subtle">{isSelf ? "This is you" : outranked ? "Same or higher role" : "View only"}</span>
        )}
      </div>
      {open && (
        <div className="mt-3 grid gap-4 border-t border-line pt-3 md:grid-cols-2">
          {canModerate && (
            <div className="space-y-2">
              <label htmlFor={`reason-${user.id}`} className="block text-sm font-medium">Reason <span className="font-normal text-muted">(goes in the audit log)</span></label>
              <Textarea id={`reason-${user.id}`} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Harassment in chat, report #123" />
              <div className="flex flex-wrap gap-2">
                {user.status !== "ACTIVE" && <Button size="sm" variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate("ACTIVE")}>Reactivate</Button>}
                {user.status !== "SUSPENDED" && <Button size="sm" variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate("SUSPENDED")}>Suspend</Button>}
                {user.status !== "BANNED" && <Button size="sm" variant="danger" disabled={setStatus.isPending}
                  onClick={async () => { if (await confirm({ title: `Ban ${user.username}?`, body: "They're logged out everywhere and can't log in again until an admin reactivates the account. The reason goes in the audit log.", confirmLabel: "Ban account", danger: true })) setStatus.mutate("BANNED"); }}>Ban</Button>}
              </div>
            </div>
          )}
          {canRole && (
            <div className="space-y-2">
              <label htmlFor={`role-${user.id}`} className="block text-sm font-medium">Role</label>
              <Select id={`role-${user.id}`} value={user.role} disabled={setRole.isPending}
                onChange={async (e) => { const r = e.target.value as StaffRole; if (await confirm({ title: `Make ${user.username} ${ROLE_LABEL[r]}?`, body: "Their permissions change straight away. This is recorded in the audit log.", confirmLabel: "Change role" })) setRole.mutate(r); }}>
                {grantable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
              <p className="text-xs text-muted">You can only give roles below your own.</p>
            </div>
          )}
          {msg && <div className="md:col-span-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
        </div>
      )}
    </li>
  );
}
