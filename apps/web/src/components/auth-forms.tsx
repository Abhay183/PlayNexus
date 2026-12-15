"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/format";
import { safeNext } from "@/lib/safe-next";
import { Button, LinkButton } from "@/components/ui/button";
import { Alert, Input } from "@/components/ui/primitives";
import { GoogleSignIn, useAuthProviders } from "@/components/google-sign-in";
import { useMe } from "@/lib/hooks";

/* ------------------------------------------------------------------ shared form helpers (also used by settings) */

export const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
export const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PASSWORD_RULE = "At least 8 characters, with a letter and a number.";

/** Readable text for any error thrown by api(). Network failures and rate limits get their own wording. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "Too many attempts. Wait a few minutes and try again.";
    if (e.status >= 500) return "The server had a problem. Try again in a minute.";
    return e.message;
  }
  if (e instanceof TypeError) return "Can't reach PlayNexus. Check your connection and try again.";
  return e instanceof Error && e.message ? e.message : "Something went wrong. Try again.";
}

/** ids for a field's hint and error, so the input can point at them with aria-describedby. */
export const describedBy = (id: string, error?: string | null, hint?: ReactNode) =>
  [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;

/** Label + control + hint + error. The control must set id={htmlFor} and aria-describedby={describedBy(...)}. */
export function FormField({ label, htmlFor, error, hint, children, aside }: {
  label: ReactNode; htmlFor: string; error?: string | null; hint?: ReactNode; children: ReactNode; aside?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-sm font-medium text-fg">{label}</label>
        {aside}
      </div>
      {children}
      {hint && <p id={`${htmlFor}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${htmlFor}-error`} className="text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}

/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(function PasswordInput({ className, id, ...p }, ref) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} id={id} type={show ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn("pr-12", className)} {...p} />
      <button
        type="button" onClick={() => setShow((s) => !s)} aria-controls={id} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r text-muted transition-colors duration-150 hover:text-fg"
      >
        {show ? <EyeOff size={18} strokeWidth={1.75} aria-hidden /> : <Eye size={18} strokeWidth={1.75} aria-hidden />}
      </button>
    </div>
  );
});

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-[2.25rem] font-semibold leading-none">{title}</h1>
      {children && <p className="mt-2 text-sm text-muted">{children}</p>}
    </div>
  );
}

const textLink = "font-medium text-fg underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-accent";

/** Focus the first field that has an error after a failed submit. */
function focusFirst(form: HTMLFormElement | null) {
  form?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
}

function useAfterAuth(to?: (next: string) => string) {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  return async () => {
    await qc.invalidateQueries({ queryKey: ["me"] });
    qc.removeQueries({ queryKey: ["favorites"] });
    const next = safeNext(params.get("next"));
    router.replace(to ? to(next) : next);
    router.refresh();
  };
}

/* ------------------------------------------------------------------ log in */

export function LoginForm() {
  const after = useAfterAuth();
  const params = useSearchParams();
  const form = useRef<HTMLFormElement>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    identifier: identifier.trim().length >= 3 ? null : identifier.trim() ? "That's too short for an email or username." : "Enter your email or username.",
    password: password ? null : "Enter your password.",
  };
  const m = useMutation({ mutationFn: () => api("/auth/login", { json: { identifier: identifier.trim(), password } }), onSuccess: after });
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : null);
  const apiError = m.error
    ? m.error instanceof ApiError && m.error.status === 401 ? "That email or username and password don't match. Check them and try again." : errorMessage(m.error)
    : null;
  const next = params.get("next");
  return (
    <form ref={form} noValidate onSubmit={(e) => {
      e.preventDefault(); setSubmitted(true);
      if (errors.identifier || errors.password) return requestAnimationFrame(() => focusFirst(form.current));
      m.mutate();
    }}>
      <Heading title="Log in">Scores, XP and friends are saved to your account.</Heading>
      <GoogleSignIn label="Continue with Google" />
      <div className="space-y-4">
        {apiError && <Alert>{apiError}</Alert>}
        <FormField label="Email or username" htmlFor="identifier" error={show("identifier")}>
          <Input id="identifier" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" maxLength={254}
            value={identifier} onChange={(e) => setIdentifier(e.target.value)} aria-invalid={!!show("identifier")} aria-describedby={describedBy("identifier", show("identifier"))} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={show("password")} aside={<Link href="/forgot-password" className="text-sm text-muted underline-offset-4 hover:text-accent hover:underline">Forgot it?</Link>}>
          <PasswordInput id="password" name="password" autoComplete="current-password" maxLength={128}
            value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!show("password")} aria-describedby={describedBy("password", show("password"))} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={m.isPending || m.isSuccess}>{m.isPending ? "Logging in…" : "Log in"}</Button>
      </div>
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">
        No account yet? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className={textLink}>Sign up</Link>
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ sign up */

export function RegisterForm() {
  // New accounts land on "check your inbox" first; it forwards straight on when the server doesn't send email.
  const after = useAfterAuth((next) => `/check-email?next=${encodeURIComponent(next)}`);
  const params = useSearchParams();
  const form = useRef<HTMLFormElement>(null);
  const [f, setF] = useState({ email: "", username: "", password: "", confirm: "" });
  const [touched, setTouched] = useState<Partial<Record<keyof typeof f, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  // Server-side conflicts ("Email is already registered", "Username is taken") are shown on their field.
  const [taken, setTaken] = useState<{ email?: string; username?: string }>({});
  const errors = {
    email: !f.email.trim() ? "Enter your email address." : EMAIL_RE.test(f.email.trim()) ? (taken.email ?? null) : "That doesn't look like an email address.",
    username: !f.username.trim() ? "Pick a username." : USERNAME_RE.test(f.username.trim()) ? (taken.username ?? null) : "Use 3–20 letters, numbers or underscores (no spaces).",
    password: !f.password ? "Choose a password." : PASSWORD_RE.test(f.password) ? null : PASSWORD_RULE,
    confirm: !f.confirm ? "Type the password again." : f.confirm === f.password ? null : "The two passwords don't match.",
  };
  const valid = Object.values(errors).every((e) => !e);
  const m = useMutation({
    mutationFn: () => api("/auth/register", { json: { email: f.email.trim(), username: f.username.trim(), password: f.password } }),
    onSuccess: after,
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        setTaken(/email/i.test(e.message) ? { email: "There's already an account with this email. Log in instead?" } : { username: "That username is taken. Try another." });
        requestAnimationFrame(() => focusFirst(form.current));
      }
    },
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setF((s) => ({ ...s, [k]: v }));
    if (k === "email" || k === "username") setTaken((t) => ({ ...t, [k]: undefined }));
  };
  const blur = (k: keyof typeof f) => () => setTouched((t) => ({ ...t, [k]: true }));
  const show = (k: keyof typeof errors) => (submitted || touched[k] || (k === "email" && taken.email) || (k === "username" && taken.username) ? errors[k] : null);
  const conflict = m.error instanceof ApiError && m.error.status === 409;
  const props = (k: keyof typeof errors, hint?: string) => ({ id: k, value: f[k], onChange: set(k), onBlur: blur(k), "aria-invalid": !!show(k), "aria-describedby": describedBy(k, show(k), hint) });
  const next = params.get("next");
  const usernameHint = "Shown on leaderboards and your profile. 3–20 letters, numbers or underscores.";

  return (
    <form ref={form} noValidate onSubmit={(e) => {
      e.preventDefault(); setSubmitted(true);
      if (!valid) return requestAnimationFrame(() => focusFirst(form.current));
      m.mutate();
    }}>
      <Heading title="Create an account">Free. You can play every single-player game without one; an account keeps your scores.</Heading>
      <GoogleSignIn label="Sign up with Google" />
      <div className="space-y-4">
        {m.error && !conflict && <Alert>{errorMessage(m.error)}</Alert>}
        <FormField label="Email" htmlFor="email" error={show("email")}>
          <Input {...props("email")} type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} />
        </FormField>
        {taken.email && <p className="-mt-2 text-xs"><Link href="/login" className={textLink}>Go to log in</Link></p>}
        <FormField label="Username" htmlFor="username" error={show("username")} hint={usernameHint}>
          <Input {...props("username", usernameHint)} name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={show("password")} hint={show("password") ? undefined : PASSWORD_RULE}>
          <PasswordInput {...props("password", show("password") ? undefined : PASSWORD_RULE)} name="new-password" autoComplete="new-password" maxLength={128} />
        </FormField>
        <FormField label="Confirm password" htmlFor="confirm" error={show("confirm")}>
          <PasswordInput {...props("confirm")} name="confirm-password" autoComplete="new-password" maxLength={128} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={m.isPending || m.isSuccess}>{m.isPending ? "Creating account…" : "Sign up"}</Button>
        <p className="text-xs text-muted">By signing up you agree to the <Link href="/terms" className={textLink}>terms</Link> and the <Link href="/privacy" className={textLink}>privacy policy</Link>.</p>
      </div>
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">
        Already have an account? <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className={textLink}>Log in</Link>
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ forgot password */

export function ForgotForm() {
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const error = !email.trim() ? "Enter the email you signed up with." : EMAIL_RE.test(email.trim()) ? null : "That doesn't look like an email address.";
  const show = submitted ? error : null;
  const m = useMutation({ mutationFn: () => api<{ message: string }>("/auth/forgot-password", { json: { email: email.trim() } }) });

  if (m.isSuccess) {
    return (
      <div>
        <Heading title="Check your email" />
        <div role="status" className="space-y-3 text-sm text-muted">
          <p>{m.data.message}</p>
          <p>The link expires after a while. If nothing arrives in a few minutes, check spam, or try again with the address you signed up with.</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <LinkButton href="/login" variant="secondary">Back to log in</LinkButton>
          <Button variant="ghost" onClick={() => { m.reset(); setSubmitted(false); }}>Use a different email</Button>
        </div>
      </div>
    );
  }
  return (
    <form ref={form} noValidate onSubmit={(e) => {
      e.preventDefault(); setSubmitted(true);
      if (error) return requestAnimationFrame(() => focusFirst(form.current));
      m.mutate();
    }}>
      <Heading title="Reset your password">Enter your email and we&apos;ll send you a link to choose a new one.</Heading>
      <div className="space-y-4">
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <FormField label="Email" htmlFor="email" error={show}>
          <Input id="email" type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254}
            value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!show} aria-describedby={describedBy("email", show)} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={m.isPending}>{m.isPending ? "Sending…" : "Send reset link"}</Button>
      </div>
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">Remembered it? <Link href="/login" className={textLink}>Log in</Link></p>
    </form>
  );
}

/* ------------------------------------------------------------------ reset password */

export function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const form = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState({ password: false, confirm: false });
  const m = useMutation({ mutationFn: () => api("/auth/reset-password", { json: { token, password } }) });
  const errors = {
    password: !password ? "Choose a new password." : PASSWORD_RE.test(password) ? null : PASSWORD_RULE,
    confirm: !confirm ? "Type the new password again." : confirm === password ? null : "The two passwords don't match.",
  };
  const show = (k: keyof typeof errors) => (submitted || touched[k] ? errors[k] : null);

  if (!token) {
    return (
      <div>
        <Heading title="This link is incomplete" />
        <Alert>The reset link is missing part of its address. Open it again from the email, or request a new one.</Alert>
        <LinkButton href="/forgot-password" className="mt-6">Request a new link</LinkButton>
      </div>
    );
  }
  if (m.isSuccess) {
    return (
      <div>
        <Heading title="Password changed" />
        <p role="status" className="text-sm text-muted">You&apos;ve been logged out on every device. Log in again with the new password.</p>
        <LinkButton href="/login" className="mt-6">Log in</LinkButton>
      </div>
    );
  }
  const expired = m.error instanceof ApiError && m.error.status === 400 && /invalid|expired/i.test(m.error.message);
  return (
    <form ref={form} noValidate onSubmit={(e) => {
      e.preventDefault(); setSubmitted(true);
      if (errors.password || errors.confirm) return requestAnimationFrame(() => focusFirst(form.current));
      m.mutate();
    }}>
      <Heading title="Choose a new password">Changing it logs you out everywhere else.</Heading>
      <div className="space-y-4">
        {m.error && (
          <Alert>{expired ? <>This reset link has expired or was already used. <Link href="/forgot-password" className={textLink}>Request a new one</Link>.</> : errorMessage(m.error)}</Alert>
        )}
        <FormField label="New password" htmlFor="pw" error={show("password")} hint={show("password") ? undefined : PASSWORD_RULE}>
          <PasswordInput id="pw" name="new-password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))} aria-invalid={!!show("password")} aria-describedby={describedBy("pw", show("password"), show("password") ? undefined : PASSWORD_RULE)} />
        </FormField>
        <FormField label="Confirm new password" htmlFor="pw2" error={show("confirm")}>
          <PasswordInput id="pw2" name="confirm-password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, confirm: true }))} aria-invalid={!!show("confirm")} aria-describedby={describedBy("pw2", show("confirm"))} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={m.isPending}>{m.isPending ? "Saving…" : "Save new password"}</Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ verify email */

export function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const qc = useQueryClient();
  // A button, not an automatic request on load: mail scanners that pre-open links shouldn't use up the token.
  const m = useMutation({ mutationFn: () => api("/auth/verify-email", { json: { token } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  if (!token) {
    return (
      <div>
        <Heading title="This link is incomplete" />
        <Alert>The verification link is missing part of its address. Open it again from the email, or send a new one from Settings.</Alert>
        <LinkButton href="/settings" variant="secondary" className="mt-6">Go to settings</LinkButton>
      </div>
    );
  }
  if (m.isSuccess) {
    return (
      <div>
        <Heading title="Email confirmed" />
        <p role="status" className="text-sm text-muted">Thanks. Your address is verified.</p>
        <LinkButton href="/" className="mt-6">Go to the games</LinkButton>
      </div>
    );
  }
  return (
    <div>
      <Heading title="Confirm your email">One click and your address is verified for your PlayNexus account.</Heading>
      <div className="space-y-4">
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <Button size="lg" className="w-full" onClick={() => m.mutate()} loading={m.isPending}>{m.isPending ? "Confirming…" : "Confirm email"}</Button>
      </div>
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">Link expired? Send a new one from <Link href="/settings" className={textLink}>settings</Link>.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ check your inbox (after sign-up) */

export function CheckEmail() {
  const params = useSearchParams();
  const router = useRouter();
  const next = safeNext(params.get("next"));
  const me = useMe();
  const providers = useAuthProviders();
  const [cooldown, setCooldown] = useState(0);
  const resend = useMutation({
    mutationFn: () => api<{ ok: boolean; alreadyVerified?: boolean }>("/auth/resend-verification", { method: "POST" }),
    onSuccess: () => setCooldown(60),
  });
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  // Nothing to wait for: not signed in, already verified, or this server doesn't send email.
  const skip = me.isSuccess && (!me.data || !!me.data.emailVerifiedAt || providers.data?.email === false);
  useEffect(() => { if (skip) router.replace(me.data ? next : "/login"); }, [skip, me.data, next, router]);
  if (!me.data || skip) return <p role="status" className="text-sm text-muted">Loading…</p>;
  return (
    <div>
      <Heading title="Check your inbox">
        We sent a confirmation link to <span className="font-semibold text-fg break-all">{me.data.email}</span>. Open it to confirm your address{me.data.verificationRequired ? " and unlock online play" : ""}.
      </Heading>
      <ol className="mb-6 space-y-2 text-sm text-muted">
        <li>1. Open the email from PlayNexus (check spam or promotions if you don&apos;t see it).</li>
        <li>2. Click <span className="font-medium text-fg">Confirm email address</span>. The link works for 48 hours.</li>
      </ol>
      <div className="space-y-3">
        {resend.error && <Alert>{errorMessage(resend.error)}</Alert>}
        {resend.isSuccess && !resend.error && <Alert tone="success">{resend.data?.alreadyVerified ? "Your email is already confirmed." : "A new link is on its way. Older links no longer work."}</Alert>}
        <LinkButton href={next} size="lg" className="w-full">Continue to PlayNexus</LinkButton>
        <Button variant="secondary" size="lg" className="w-full" onClick={() => resend.mutate()} loading={resend.isPending} disabled={cooldown > 0}>
          {cooldown > 0 ? `Resend available in ${cooldown}s` : "Resend the email"}
        </Button>
      </div>
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">Single-player games work right away. Typed the wrong address? <Link href="/contact" className={textLink}>Contact us</Link> and we&apos;ll fix it.</p>
    </div>
  );
}
