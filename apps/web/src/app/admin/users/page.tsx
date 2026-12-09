"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { errorText, ROLE_LABEL, ROLE_RANK, useAdminMe, type Paged, type StaffRole } from "@/lib/admin";
import { useMe } from "@/lib/hooks";
import { Alert, Badge, Card, Input, Select, Skeleton, Textarea } from "@/components/ui/primitives";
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
      <AdminHeading title="Users" subtitle="Search players, suspend or ban accounts, and manage staff roles." />
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }}>
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input aria-label="Search users" placeholder="Username or email" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 pl-9" maxLength={80} />
        </div>
        <div className="w-40 shrink-0"><Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="BANNED">Banned</option>
        </Select></div>
        <div className="w-40 shrink-0"><Select aria-label="Filter by role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>{(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select></div>
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {users.error && <Alert>{errorText(users.error)}</Alert>}
      {users.isLoading ? <Skeleton className="h-96" /> : users.data && (
        <>
          <p className="mb-2 text-xs text-muted">{users.data.total} user{users.data.total === 1 ? "" : "s"}</p>
          <div className="space-y-2">
            {users.data.items.map((u) => <UserRow key={u.id} user={u} />)}
            {users.data.items.length === 0 && <Card className="p-6 text-center text-sm text-muted">No users match.</Card>}
          </div>
          <PageButtons page={page} totalPages={users.data.totalPages} onPage={setPage} />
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

  return (
    <Card className="p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            <Link href={`/u/${user.username}`} className="hover:text-violet-soft">{user.username}</Link>
            {user.role !== "USER" && <Badge tone="violet" className="ml-2">{ROLE_LABEL[user.role]}</Badge>}
            <Badge tone={STATUS_TONE[user.status]} className="ml-2">{user.status.toLowerCase()}</Badge>
            {!user.emailVerifiedAt && <Badge className="ml-2">unverified</Badge>}
          </p>
          <p className="truncate text-xs text-muted">
            {user.email} · joined {timeAgo(user.createdAt)} · {user.lastSeenAt ? `seen ${timeAgo(user.lastSeenAt)}` : "never seen"} ·
            Lv {user.stats?.level ?? 1}, {user.stats?.gamesPlayed ?? 0} games{user._count.reportsAgainst ? ` · ${user._count.reportsAgainst} reports` : ""}
          </p>
        </div>
        {(canModerate || canRole) ? (
          <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => { setOpen((o) => !o); setMsg(null); }}>{open ? "Close" : "Manage"}</Button>
        ) : (
          <span className="text-xs text-muted">{isSelf ? "You" : outranked ? "Equal or higher role" : "View only"}</span>
        )}
      </div>
      {open && (
        <div className="mt-3 grid gap-4 border-t border-line pt-3 md:grid-cols-2">
          {canModerate && (
            <div className="space-y-2">
              <label htmlFor={`reason-${user.id}`} className="block text-sm font-medium">Moderation reason <span className="text-muted">(recorded in the audit log)</span></label>
              <Textarea id={`reason-${user.id}`} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Harassment in chat, report #123" />
              <div className="flex flex-wrap gap-2">
                {user.status !== "ACTIVE" && <Button size="sm" variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate("ACTIVE")}>Reactivate</Button>}
                {user.status !== "SUSPENDED" && <Button size="sm" variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate("SUSPENDED")}>Suspend</Button>}
                {user.status !== "BANNED" && <Button size="sm" variant="danger" disabled={setStatus.isPending}
                  onClick={() => { if (window.confirm(`Ban ${user.username}? They will be signed out and unable to log in.`)) setStatus.mutate("BANNED"); }}>Ban</Button>}
              </div>
            </div>
          )}
          {canRole && (
            <div className="space-y-2">
              <label htmlFor={`role-${user.id}`} className="block text-sm font-medium">Role</label>
              <Select id={`role-${user.id}`} value={user.role} disabled={setRole.isPending}
                onChange={(e) => { const r = e.target.value as StaffRole; if (window.confirm(`Change ${user.username}'s role to ${ROLE_LABEL[r]}?`)) setRole.mutate(r); }}>
                {grantable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
              <p className="text-xs text-muted">You can only grant roles below your own.</p>
            </div>
          )}
          {msg && <div className="md:col-span-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
        </div>
      )}
    </Card>
  );
}
