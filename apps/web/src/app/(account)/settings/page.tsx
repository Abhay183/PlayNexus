"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import type { Me } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Alert, Avatar, Card, Field, Input, Select, Textarea } from "@/components/ui/primitives";

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong");
const NOTIF_TYPES: [string, string][] = [
  ["ACHIEVEMENT", "Achievement unlocked"], ["LEVEL_UP", "Level up"], ["FRIEND_REQUEST", "Friend requests"], ["FRIEND_ACCEPTED", "Friend request accepted"],
  ["GAME_INVITE", "Game invitations"], ["CHALLENGE", "Challenges"], ["MESSAGE", "Private messages"], ["TOURNAMENT", "Tournament updates"], ["ANNOUNCEMENT", "Platform announcements"],
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {description && <p className="mb-4 mt-0.5 text-sm text-muted">{description}</p>}
      <div className={description ? "" : "mt-4"}>{children}</div>
    </Card>
  );
}

function ProfileSection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const p = me.profile!;
  const [f, setF] = useState({ displayName: p.displayName, bio: p.bio ?? "", country: p.country ?? "" });
  const save = useMutation({
    mutationFn: () => api("/me/profile", { method: "PATCH", json: { displayName: f.displayName.trim(), bio: f.bio.trim(), country: f.country.trim().toUpperCase() } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append("file", file); return api("/me/avatar", { method: "POST", body: fd }); },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const remove = useMutation({ mutationFn: () => api("/me/avatar", { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  const [fileErr, setFileErr] = useState<string | null>(null);

  return (
    <Section title="Profile" description="How other players see you.">
      <div className="mb-5 flex items-center gap-4">
        <Avatar src={p.avatarUrl} name={me.username} size={72} />
        <div className="space-y-2">
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} loading={upload.isPending}>Upload avatar</Button>
            {p.avatarUrl && <Button size="sm" variant="ghost" onClick={() => remove.mutate()} loading={remove.isPending}>Remove</Button>}
          </div>
          <p className="text-xs text-muted">PNG, JPEG or WebP, up to 512 KB.</p>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 512 * 1024) return setFileErr("Image must be 512 KB or smaller");
            setFileErr(null);
            upload.mutate(file);
          }} />
        </div>
      </div>
      {(fileErr || upload.error) && <div className="mb-4"><Alert>{fileErr ?? errMsg(upload.error)}</Alert></div>}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Display name" htmlFor="dn"><Input id="dn" maxLength={40} required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Bio" htmlFor="bio" hint={`${f.bio.length}/280`}><Textarea id="bio" maxLength={280} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        <Field label="Country code" htmlFor="cc" hint="Two letters, e.g. IN, US. Optional."><Input id="cc" maxLength={2} className="w-24 uppercase" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value.replace(/[^a-zA-Z]/g, "") })} /></Field>
        {save.error && <Alert>{errMsg(save.error)}</Alert>}
        {save.isSuccess && <Alert tone="success">Profile saved.</Alert>}
        <Button type="submit" loading={save.isPending} disabled={!f.displayName.trim()}>Save profile</Button>
      </form>
    </Section>
  );
}

function UsernameSection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const [u, setU] = useState(me.username);
  const valid = /^[a-zA-Z0-9_]{3,20}$/.test(u);
  const m = useMutation({ mutationFn: () => api("/me/username", { method: "PATCH", json: { username: u } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  return (
    <Section title="Username" description="Your unique handle and profile URL.">
      <form className="flex flex-col gap-3 sm:flex-row sm:items-start" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="flex-1"><Input aria-label="Username" value={u} maxLength={20} onChange={(e) => setU(e.target.value)} />{!valid && <p className="mt-1 text-xs text-danger">3–20 letters, numbers or underscores</p>}</div>
        <Button type="submit" variant="secondary" loading={m.isPending} disabled={!valid || u === me.username}>Change</Button>
      </form>
      {m.error && <div className="mt-3"><Alert>{errMsg(m.error)}</Alert></div>}
      {m.isSuccess && <div className="mt-3"><Alert tone="success">Username updated.</Alert></div>}
    </Section>
  );
}

function PrivacySection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const p = me.profile!;
  const [f, setF] = useState({ isPrivate: p.isPrivate, showOnlineStatus: p.showOnlineStatus, allowMessagesFrom: p.allowMessagesFrom, prefs: p.notificationPrefs ?? {} });
  const m = useMutation({
    mutationFn: () => api("/me/profile", { method: "PATCH", json: { isPrivate: f.isPrivate, showOnlineStatus: f.showOnlineStatus, allowMessagesFrom: f.allowMessagesFrom, notificationPrefs: f.prefs } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const toggle = (label: string, checked: boolean, onChange: (v: boolean) => void, hint?: string) => (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2.5">
      <span><span className="block text-sm font-medium">{label}</span>{hint && <span className="text-xs text-muted">{hint}</span>}</span>
      <input type="checkbox" className="mt-1 h-5 w-5 accent-[#805CFF]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
  return (
    <Section title="Privacy & notifications">
      <div className="divide-y divide-line">
        {toggle("Private profile", f.isPrivate, (v) => setF({ ...f, isPrivate: v }), "Only friends can see your stats, scores and achievements. You still appear on leaderboards.")}
        {toggle("Show when I'm online", f.showOnlineStatus, (v) => setF({ ...f, showOnlineStatus: v }))}
        <div className="flex items-center justify-between gap-4 py-2.5">
          <span className="text-sm font-medium">Who can message me</span>
          <div className="w-40 shrink-0">
            <Select aria-label="Who can message me" value={f.allowMessagesFrom} onChange={(e) => setF({ ...f, allowMessagesFrom: e.target.value })}>
              <option value="everyone">Everyone</option><option value="friends">Friends only</option><option value="none">Nobody</option>
            </Select>
          </div>
        </div>
      </div>
      <h3 className="mb-1 mt-5 text-sm font-semibold uppercase tracking-wider text-muted">In-app notifications</h3>
      <div className="grid sm:grid-cols-2 sm:gap-x-8">
        {NOTIF_TYPES.map(([k, label]) => <div key={k}>{toggle(label, f.prefs[k] !== false, (v) => setF({ ...f, prefs: { ...f.prefs, [k]: v } }))}</div>)}
      </div>
      {m.error && <div className="mt-3"><Alert>{errMsg(m.error)}</Alert></div>}
      {m.isSuccess && <div className="mt-3"><Alert tone="success">Preferences saved.</Alert></div>}
      <Button className="mt-4" onClick={() => m.mutate()} loading={m.isPending}>Save preferences</Button>
    </Section>
  );
}

function SecuritySection({ me }: { me: Me }) {
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const m = useMutation({ mutationFn: () => api("/auth/change-password", { json: { currentPassword: f.current, newPassword: f.next } }), onSuccess: () => setF({ current: "", next: "", confirm: "" }) });
  const resend = useMutation({ mutationFn: () => api("/auth/resend-verification", { method: "POST" }) });
  const err = f.next && !/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(f.next) ? "At least 8 characters with a letter and a number" : f.confirm && f.confirm !== f.next ? "Passwords don't match" : null;
  return (
    <Section title="Account security">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3 text-sm">
        <span>{me.email} · {me.emailVerifiedAt ? <span className="text-success">Verified</span> : <span className="text-warning">Not verified</span>}</span>
        {!me.emailVerifiedAt && <Button size="sm" variant="secondary" onClick={() => resend.mutate()} loading={resend.isPending} disabled={resend.isSuccess}>{resend.isSuccess ? "Email sent" : "Resend verification"}</Button>}
      </div>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!err) m.mutate(); }}>
        <Field label="Current password" htmlFor="cur"><Input id="cur" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="New password" htmlFor="np"><Input id="np" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        <Field label="Confirm new password" htmlFor="cp" error={err}><Input id="cp" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
        {m.error && <Alert>{errMsg(m.error)}</Alert>}
        {m.isSuccess && <Alert tone="success">Password changed. Other devices have been logged out.</Alert>}
        <Button type="submit" variant="secondary" loading={m.isPending} disabled={!f.current || !f.next || !!err || f.next !== f.confirm}>Change password</Button>
      </form>
    </Section>
  );
}

export default function SettingsPage() {
  const { data: me } = useMe();
  if (!me?.profile) return null;
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="font-display text-3xl font-bold">Settings</h1>
      <ProfileSection me={me} />
      <UsernameSection me={me} />
      <PrivacySection me={me} />
      <SecuritySection me={me} />
      <Link href="/preferences" className="group flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-card/80 p-5 transition-colors hover:border-violet/50 sm:p-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet/15 text-violet-soft"><SlidersHorizontal size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-semibold">Comfort &amp; device preferences</span>
          <span className="block text-sm text-muted">Performance mode, reduced motion, audio mix, text size and touch controls. Saved per device.</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
