"use client";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import type { Me } from "@/lib/types";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Avatar, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { describedBy, errorMessage, FormField, PASSWORD_RE, PASSWORD_RULE, PasswordInput, USERNAME_RE } from "@/components/auth-forms";

const NOTIF_TYPES: [string, string][] = [
  ["ACHIEVEMENT", "Achievement unlocked"], ["LEVEL_UP", "Level up"], ["FRIEND_REQUEST", "Friend requests"], ["FRIEND_ACCEPTED", "Friend request accepted"],
  ["GAME_INVITE", "Game invitations"], ["CHALLENGE", "Challenges"], ["MESSAGE", "Private messages"], ["TOURNAMENT", "Tournament updates"], ["ANNOUNCEMENT", "Site announcements"],
];

/** Settings group: title and description on the left, controls on the right (stacked on phones). */
function Section({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-5 border-t border-line py-8 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 id={id} className="font-display text-[1.375rem] font-semibold leading-tight">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      <div className="min-w-0 max-w-xl">{children}</div>
    </section>
  );
}

function ProfileSection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const toast = useToast();
  const p = me.profile!;
  const initial = { displayName: p.displayName, bio: p.bio ?? "", country: p.country ?? "" };
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const errors = {
    displayName: f.displayName.trim() ? null : "Enter a display name.",
    country: f.country === "" || /^[a-zA-Z]{2}$/.test(f.country) ? null : "Use a two-letter code such as IN or GB, or leave it empty.",
  };
  const dirty = f.displayName !== saved.displayName || f.bio !== saved.bio || f.country.toUpperCase() !== saved.country.toUpperCase();
  const save = useMutation({
    mutationFn: () => api("/me/profile", { method: "PATCH", json: { displayName: f.displayName.trim(), bio: f.bio.trim(), country: f.country.trim().toUpperCase() } }),
    onSuccess: () => { setSaved(f); toast.show("Profile saved", { tone: "success" }); return qc.invalidateQueries({ queryKey: ["me"] }); },
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append("file", file); return api("/me/avatar", { method: "POST", body: fd }); },
    onSuccess: () => { toast.show("Avatar updated", { tone: "success" }); return qc.invalidateQueries({ queryKey: ["me"] }); },
  });
  const remove = useMutation({ mutationFn: () => api("/me/avatar", { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  const ccHint = "Optional. Two-letter code, for example IN, GB or US.";
  const avatarError = fileErr ?? (upload.error ? errorMessage(upload.error) : remove.error ? errorMessage(remove.error) : null);

  return (
    <Section id="s-profile" title="Profile" description="What other players see on your profile and next to your scores.">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar src={p.avatarUrl} name={me.username} size={64} />
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} loading={upload.isPending} aria-describedby="avatar-hint">
              {p.avatarUrl ? "Change avatar" : "Upload avatar"}
            </Button>
            {p.avatarUrl && <Button size="sm" variant="ghost" onClick={() => remove.mutate()} loading={remove.isPending}>Remove</Button>}
          </div>
          <p id="avatar-hint" className="text-xs text-muted">PNG, JPEG or WebP, 512 KB at most.</p>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return setFileErr("That file isn't a PNG, JPEG or WebP image.");
            if (file.size > 512 * 1024) return setFileErr(`That image is ${Math.round(file.size / 1024)} KB. The limit is 512 KB.`);
            setFileErr(null);
            upload.mutate(file);
          }} />
        </div>
      </div>
      {avatarError && <div className="mb-5"><Alert>{avatarError}</Alert></div>}
      <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); if (!errors.displayName && !errors.country) save.mutate(); }}>
        <FormField label="Display name" htmlFor="dn" error={errors.displayName}>
          <Input id="dn" name="nickname" autoComplete="nickname" maxLength={40} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })}
            aria-invalid={!!errors.displayName} aria-describedby={describedBy("dn", errors.displayName)} />
        </FormField>
        <FormField label="Bio" htmlFor="bio" hint={`${f.bio.length} of 280 characters`}>
          <Textarea id="bio" maxLength={280} rows={3} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} aria-describedby="bio-hint" />
        </FormField>
        <FormField label="Country" htmlFor="cc" error={errors.country} hint={errors.country ? undefined : ccHint}>
          <Input id="cc" name="country" autoComplete="country" maxLength={2} className="w-24 uppercase" value={f.country}
            onChange={(e) => setF({ ...f, country: e.target.value.replace(/[^a-zA-Z]/g, "") })}
            aria-invalid={!!errors.country} aria-describedby={describedBy("cc", errors.country, errors.country ? undefined : ccHint)} />
        </FormField>
        {save.error && <Alert>{errorMessage(save.error)}</Alert>}
        <Button type="submit" loading={save.isPending} disabled={!dirty || !!errors.displayName || !!errors.country}>Save profile</Button>
      </form>
    </Section>
  );
}

function UsernameSection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [u, setU] = useState(me.username);
  const trimmed = u.trim();
  const format = USERNAME_RE.test(trimmed) ? null : "Use 3–20 letters, numbers or underscores (no spaces).";
  const m = useMutation({
    mutationFn: () => api("/me/username", { method: "PATCH", json: { username: trimmed } }),
    onSuccess: () => { toast.show("Username changed", { tone: "success" }); return qc.invalidateQueries({ queryKey: ["me"] }); },
  });
  const apiErr = m.error ? (m.error instanceof ApiError && m.error.status === 409 ? "That username is taken. Try another." : errorMessage(m.error)) : null;
  const error = format ?? apiErr;
  const hint = `Your profile lives at /u/${USERNAME_RE.test(trimmed) ? trimmed : me.username}.`;
  return (
    <Section id="s-username" title="Username" description="Your handle on leaderboards. Changing it changes your profile link.">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!format && trimmed !== me.username) m.mutate(); }}>
        <FormField label="Username" htmlFor="un" error={error} hint={hint}>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input id="un" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={u} maxLength={20}
              onChange={(e) => { setU(e.target.value); m.reset(); }} aria-invalid={!!error} aria-describedby={describedBy("un", error, hint)} className="sm:flex-1" />
            <Button type="submit" variant="secondary" loading={m.isPending} disabled={!!format || trimmed === me.username}>Change username</Button>
          </div>
        </FormField>
      </form>
    </Section>
  );
}

function PrivacySection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const toast = useToast();
  const p = me.profile!;
  const initial = { isPrivate: p.isPrivate, showOnlineStatus: p.showOnlineStatus, allowMessagesFrom: p.allowMessagesFrom, prefs: p.notificationPrefs ?? {} };
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const dirty = JSON.stringify(f) !== saved;
  const m = useMutation({
    mutationFn: () => api("/me/profile", { method: "PATCH", json: { isPrivate: f.isPrivate, showOnlineStatus: f.showOnlineStatus, allowMessagesFrom: f.allowMessagesFrom, notificationPrefs: f.prefs } }),
    onSuccess: () => { setSaved(JSON.stringify(f)); toast.show("Privacy and notification settings saved", { tone: "success" }); return qc.invalidateQueries({ queryKey: ["me"] }); },
  });
  return (
    <>
      <Section id="s-privacy" title="Privacy" description="Who can see your stats and reach you.">
        <div className="divide-y divide-line border-y border-line">
          <Switch id="sw-private" className="py-3" label="Private profile" checked={f.isPrivate} onChange={(v) => setF({ ...f, isPrivate: v })}
            description="Only friends see your stats, scores and achievements. You still appear on leaderboards." />
          <Switch id="sw-online" className="py-3" label="Show when I'm online" checked={f.showOnlineStatus} onChange={(v) => setF({ ...f, showOnlineStatus: v })}
            description="Turn off to hide your online dot and when you were last seen." />
          <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <label htmlFor="msg-from" className="text-sm font-medium">Who can message me</label>
            <Select id="msg-from" className="sm:w-44" value={f.allowMessagesFrom} onChange={(e) => setF({ ...f, allowMessagesFrom: e.target.value })}>
              <option value="everyone">Everyone</option><option value="friends">Friends only</option><option value="none">Nobody</option>
            </Select>
          </div>
        </div>
      </Section>
      <Section id="s-notif" title="Notifications" description="What shows up under the bell. Nothing here sends email.">
        <fieldset>
          <legend className="sr-only">Notify me about</legend>
          <div className="grid border-t border-line sm:grid-cols-2 sm:gap-x-8">
            {NOTIF_TYPES.map(([k, label]) => (
              <Switch key={k} id={`sw-n-${k}`} className="border-b border-line py-2.5" label={label} checked={f.prefs[k] !== false} onChange={(v) => setF({ ...f, prefs: { ...f.prefs, [k]: v } })} />
            ))}
          </div>
        </fieldset>
        {m.error && <div className="mt-4"><Alert>{errorMessage(m.error)}</Alert></div>}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!dirty}>Save privacy and notifications</Button>
          {dirty && <span className="text-xs text-muted" aria-live="polite">You have unsaved changes.</span>}
        </div>
      </Section>
    </>
  );
}

function SecuritySection({ me }: { me: Me }) {
  const toast = useToast();
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [submitted, setSubmitted] = useState(false);
  const m = useMutation({
    mutationFn: () => api("/auth/change-password", { json: { currentPassword: f.current, newPassword: f.next } }),
    onSuccess: () => { setF({ current: "", next: "", confirm: "" }); setSubmitted(false); toast.show("Password changed. Other devices were logged out.", { tone: "success" }); },
  });
  const resend = useMutation({ mutationFn: () => api("/auth/resend-verification", { method: "POST" }) });
  const wrongCurrent = m.error instanceof ApiError && m.error.status === 400 && /current password/i.test(m.error.message);
  const errors = {
    current: !f.current ? "Enter your current password." : wrongCurrent ? "That isn't your current password." : null,
    next: !f.next ? "Choose a new password." : PASSWORD_RE.test(f.next) ? null : PASSWORD_RULE,
    confirm: !f.confirm ? "Type the new password again." : f.confirm === f.next ? null : "The two passwords don't match.",
  };
  const show = (k: keyof typeof errors) => (submitted || (k === "current" && wrongCurrent) || (k !== "current" && f[k]) ? errors[k] : null);
  return (
    <Section id="s-security" title="Email and password" description="Changing your password logs you out on every other device.">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3 text-sm">
        <span className="min-w-0 break-all">{me.email} <span className="whitespace-nowrap">· {me.emailVerifiedAt ? <span className="text-success">verified</span> : <span className="text-warning">not verified</span>}</span></span>
        {!me.emailVerifiedAt && (
          <Button size="sm" variant="secondary" onClick={() => resend.mutate()} loading={resend.isPending} disabled={resend.isSuccess}>
            {resend.isSuccess ? "Email sent" : "Send verification email"}
          </Button>
        )}
      </div>
      {resend.error && <div className="-mt-3 mb-5"><Alert>{errorMessage(resend.error)}</Alert></div>}
      {me.googleLinked && <p className="-mt-2 mb-5 text-sm text-muted">Google sign-in is linked to this account.</p>}
      {me.hasPassword === false ? (
        <div className="rounded-md border border-line bg-bg-2 p-4 text-sm">
          <p>You sign in with Google, so this account has no password yet.</p>
          <p className="mt-1 text-muted">To log in with your email and a password as well, set one with a reset link sent to {me.email}.</p>
          <LinkButton href="/forgot-password" variant="secondary" size="sm" className="mt-3">Set a password</LinkButton>
        </div>
      ) : (<>
      {/* Hidden username field so password managers file the new password under the right account. */}
      <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); setSubmitted(true); if (!errors.next && !errors.confirm && f.current) m.mutate(); }}>
        <input type="text" name="username" autoComplete="username" value={me.username} readOnly hidden />
        <FormField label="Current password" htmlFor="cur" error={show("current")}>
          <PasswordInput id="cur" name="current-password" autoComplete="current-password" maxLength={128} value={f.current}
            onChange={(e) => { setF({ ...f, current: e.target.value }); if (wrongCurrent) m.reset(); }} aria-invalid={!!show("current")} aria-describedby={describedBy("cur", show("current"))} />
        </FormField>
        <FormField label="New password" htmlFor="np" error={show("next")} hint={show("next") ? undefined : PASSWORD_RULE}>
          <PasswordInput id="np" name="new-password" autoComplete="new-password" maxLength={128} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })}
            aria-invalid={!!show("next")} aria-describedby={describedBy("np", show("next"), show("next") ? undefined : PASSWORD_RULE)} />
        </FormField>
        <FormField label="Confirm new password" htmlFor="cp" error={show("confirm")}>
          <PasswordInput id="cp" name="confirm-password" autoComplete="new-password" maxLength={128} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })}
            aria-invalid={!!show("confirm")} aria-describedby={describedBy("cp", show("confirm"))} />
        </FormField>
        {m.error && !wrongCurrent && <Alert>{errorMessage(m.error)}</Alert>}
        <Button type="submit" variant="secondary" loading={m.isPending}>Change password</Button>
      </form>
      </>)}
    </Section>
  );
}

export default function SettingsPage() {
  const { data: me } = useMe();
  if (!me?.profile) return null;
  return (
    <div className="max-w-4xl">
      <header className="mb-8">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none">Settings</h1>
        <p className="mt-2 text-sm text-muted">Account settings follow you to every device. Sound, motion and performance are set per device in <Link href="/preferences" className="font-medium text-fg underline decoration-line-strong underline-offset-4 hover:text-accent">Preferences</Link>.</p>
      </header>
      <ProfileSection me={me} />
      <UsernameSection me={me} />
      <PrivacySection me={me} />
      <SecuritySection me={me} />
    </div>
  );
}
