"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { safeNext } from "@/lib/safe-next";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

function useAfterAuth() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  return async () => {
    await qc.invalidateQueries({ queryKey: ["me"] });
    qc.removeQueries({ queryKey: ["favorites"] });
    router.replace(safeNext(params.get("next")));
    router.refresh();
  };
}

export function LoginForm() {
  const after = useAfterAuth();
  const params = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const m = useMutation({ mutationFn: () => api("/auth/login", { json: { identifier: identifier.trim(), password } }), onSuccess: after });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate>
      <div><h1 className="font-display text-2xl font-bold">Welcome back</h1><p className="mt-1 text-sm text-muted">Log in to save scores and climb the ranks.</p></div>
      {m.error && <Alert>{errMsg(m.error)}</Alert>}
      <Field label="Email or username" htmlFor="identifier">
        <Input id="identifier" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div className="flex justify-end"><Link href="/forgot-password" className="text-sm text-violet-soft hover:underline">Forgot password?</Link></div>
      <Button type="submit" size="lg" className="w-full" loading={m.isPending} disabled={!identifier.trim() || !password}>Log in</Button>
      <p className="text-center text-sm text-muted">New to PlayNexus? <Link href={`/register${params.get("next") ? `?next=${encodeURIComponent(params.get("next")!)}` : ""}`} className="font-semibold text-violet-soft hover:underline">Create an account</Link></p>
    </form>
  );
}

export function RegisterForm() {
  const after = useAfterAuth();
  const [f, setF] = useState({ email: "", username: "", password: "", confirm: "" });
  const [touched, setTouched] = useState(false);
  const errors = {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) ? null : "Enter a valid email",
    username: USERNAME_RE.test(f.username.trim()) ? null : "3–20 letters, numbers or underscores",
    password: PASSWORD_RE.test(f.password) ? null : "At least 8 characters, including a letter and a number",
    confirm: f.confirm === f.password ? null : "Passwords don't match",
  };
  const valid = Object.values(errors).every((e) => !e);
  const m = useMutation({ mutationFn: () => api("/auth/register", { json: { email: f.email.trim(), username: f.username.trim(), password: f.password } }), onSuccess: after });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const show = (k: keyof typeof errors) => (touched ? errors[k] : null);
  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); setTouched(true); if (valid) m.mutate(); }}>
      <div><h1 className="font-display text-2xl font-bold">Create your account</h1><p className="mt-1 text-sm text-muted">Free forever. Save scores, earn XP and unlock achievements.</p></div>
      {m.error && <Alert>{errMsg(m.error)}</Alert>}
      <Field label="Email" htmlFor="email" error={show("email")}><Input id="email" type="email" autoComplete="email" value={f.email} onChange={set("email")} maxLength={254} /></Field>
      <Field label="Username" htmlFor="username" error={show("username")} hint="Shown on leaderboards. 3–20 letters, numbers or underscores."><Input id="username" autoComplete="username" value={f.username} onChange={set("username")} maxLength={20} /></Field>
      <Field label="Password" htmlFor="password" error={show("password")} hint="At least 8 characters with a letter and a number."><Input id="password" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} maxLength={128} /></Field>
      <Field label="Confirm password" htmlFor="confirm" error={show("confirm")}><Input id="confirm" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} maxLength={128} /></Field>
      <Button type="submit" size="lg" className="w-full" loading={m.isPending}>Create account</Button>
      <p className="text-center text-xs text-muted">By signing up you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.</p>
      <p className="text-center text-sm text-muted">Already have an account? <Link href="/login" className="font-semibold text-violet-soft hover:underline">Log in</Link></p>
    </form>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const m = useMutation({ mutationFn: () => api<{ message: string }>("/auth/forgot-password", { json: { email: email.trim() } }) });
  return m.isSuccess ? (
    <div className="space-y-4 text-center">
      <h1 className="font-display text-2xl font-bold">Check your inbox</h1>
      <p className="text-sm text-muted">{m.data.message}</p>
      <Link href="/login" className="text-sm text-violet-soft hover:underline">Back to login</Link>
    </div>
  ) : (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div><h1 className="font-display text-2xl font-bold">Reset your password</h1><p className="mt-1 text-sm text-muted">We&apos;ll email you a link to choose a new password.</p></div>
      {m.error && <Alert>{errMsg(m.error)}</Alert>}
      <Field label="Email" htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Button type="submit" size="lg" className="w-full" loading={m.isPending} disabled={!email.includes("@")}>Send reset link</Button>
      <p className="text-center text-sm"><Link href="/login" className="text-violet-soft hover:underline">Back to login</Link></p>
    </form>
  );
}

export function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const m = useMutation({ mutationFn: () => api("/auth/reset-password", { json: { token, password } }) });
  const err = password && !PASSWORD_RE.test(password) ? "At least 8 characters, including a letter and a number" : confirm && confirm !== password ? "Passwords don't match" : null;
  if (!token) return <Alert>This reset link is missing its token. Please request a new one.</Alert>;
  return m.isSuccess ? (
    <div className="space-y-4 text-center">
      <h1 className="font-display text-2xl font-bold">Password updated</h1>
      <p className="text-sm text-muted">You&apos;ve been logged out everywhere. Log in with your new password.</p>
      <Link href="/login" className="text-sm font-semibold text-violet-soft hover:underline">Log in</Link>
    </div>
  ) : (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!err) m.mutate(); }}>
      <h1 className="font-display text-2xl font-bold">Choose a new password</h1>
      {m.error && <Alert>{errMsg(m.error)}</Alert>}
      <Field label="New password" htmlFor="pw"><Input id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Field label="Confirm password" htmlFor="pw2" error={err}><Input id="pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      <Button type="submit" size="lg" className="w-full" loading={m.isPending} disabled={!password || !!err || password !== confirm}>Update password</Button>
    </form>
  );
}

export function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: () => api("/auth/verify-email", { json: { token } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  if (!token) return <Alert>This verification link is missing its token.</Alert>;
  return (
    <div className="space-y-4 text-center">
      <h1 className="font-display text-2xl font-bold">Verify your email</h1>
      {m.isSuccess ? <Alert tone="success">Your email is verified. Thanks!</Alert> : m.error ? <Alert>{errMsg(m.error)}</Alert> : <p className="text-sm text-muted">Confirm this email address for your PlayNexus account.</p>}
      {!m.isSuccess && <Button size="lg" className="w-full" onClick={() => m.mutate()} loading={m.isPending}>Verify email</Button>}
      <Link href="/" className="block text-sm text-violet-soft hover:underline">Go to homepage</Link>
    </div>
  );
}
