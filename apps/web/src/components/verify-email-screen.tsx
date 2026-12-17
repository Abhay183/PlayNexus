"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { Check, Loader2, Mail, MailWarning, RotateCw } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { Button, LinkButton } from "@/components/ui/button";
import type { MascotPose } from "@/components/ui/mascot";
import { cn } from "@/lib/format";

type Result = { ok: true; alreadyVerified: boolean; username: string };

/**
 * Landing page for the link in the confirmation email. It confirms on its own as soon as it opens: no extra click.
 * Opening the link twice (or a mail app scanning it first) is harmless: the API answers "already confirmed".
 */
export function VerifyEmailScreen() {
  const token = useSearchParams().get("token") ?? "";
  const qc = useQueryClient();
  const { data: me } = useMe();
  const verify = useMutation({
    mutationFn: () => api<Result>("/auth/verify-email", { json: { token } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const resend = useMutation({ mutationFn: () => api("/auth/resend-verification", { method: "POST" }) });

  // Once per page view (React dev mode mounts effects twice).
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verify.mutate();
  }, [token, verify]);

  const play = me ? { href: "/multiplayer", label: "Find an online match" } : { href: "/login?next=%2Fmultiplayer", label: "Log in and play" };

  if (!token) {
    return (
      <Screen pose="oops" eyebrow="Email confirmation" title="This link is missing a piece">
        <p>The address got cut off somewhere – it happens with some mail apps. Open the email again and tap the button instead of copying the link.</p>
        <Resend me={me} resend={resend} />
      </Screen>
    );
  }

  if (verify.isIdle || verify.isPending) {
    return (
      <Screen pose="play" eyebrow="Email confirmation" title="Confirming your email…" busy>
        <p>Hang on a second while we check your link.</p>
        <div className="mx-auto mt-6 h-1 w-48 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Confirming your email">
          <div className="h-full w-1/3 animate-[verify-slide_1.1s_ease-in-out_infinite] rounded-full bg-accent motion-reduce:animate-none" />
        </div>
      </Screen>
    );
  }

  if (verify.isSuccess) {
    const { alreadyVerified, username } = verify.data;
    return (
      <Screen pose={alreadyVerified ? "wave" : "cheer"} eyebrow={alreadyVerified ? "Already done" : "Email confirmed"} title={alreadyVerified ? "You're already confirmed" : `You're in, ${username}!`} done>
        <p>
          {alreadyVerified
            ? "This link has already done its job – your email was confirmed earlier. Nothing else to do."
            : "Thanks for confirming. Online matches, quick match and tournaments are unlocked, and your results now count on the leaderboards."}
        </p>
        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <LinkButton href={play.href} size="lg">{play.label}</LinkButton>
          <LinkButton href="/games" size="lg" variant="secondary">Browse games</LinkButton>
        </div>
      </Screen>
    );
  }

  // Failed: an expired/used link (400) or the network.
  const expired = verify.error instanceof ApiError && verify.error.status === 400;
  if (!expired) {
    return (
      <Screen pose="lost" eyebrow="Email confirmation" title="We couldn't reach PlayNexus">
        <p>Your link is probably fine – the connection dropped before we could check it. Give it another go.</p>
        <div className="mt-7 flex justify-center">
          <Button size="lg" onClick={() => verify.mutate()} loading={verify.isPending}><RotateCw size={16} aria-hidden /> Try again</Button>
        </div>
      </Screen>
    );
  }
  if (me?.emailVerifiedAt) {
    return (
      <Screen pose="wave" eyebrow="Already done" title="Your email is already confirmed" done>
        <p>That link has expired, but it doesn&apos;t matter – this account was confirmed already. You&apos;re good to go.</p>
        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <LinkButton href="/multiplayer" size="lg">Find an online match</LinkButton>
          <LinkButton href="/games" size="lg" variant="secondary">Browse games</LinkButton>
        </div>
      </Screen>
    );
  }
  return (
    <Screen pose="oops" eyebrow="Email confirmation" title="This link has expired">
      <p>Confirmation links work once and for 48 hours, and sending a new one switches off the old ones. Grab a fresh link and you&apos;ll be set.</p>
      <Resend me={me} resend={resend} />
    </Screen>
  );
}

function Resend({ me, resend }: { me: ReturnType<typeof useMe>["data"]; resend: UseMutationResult<unknown, Error, void> }) {
  if (!me) {
    return (
      <div className="mt-7 flex flex-col items-center gap-3">
        <LinkButton href="/login?next=%2Fcheck-email" size="lg">Log in to get a new link</LinkButton>
        <p className="text-xs text-subtle">We&apos;ll send it to the address on your account.</p>
      </div>
    );
  }
  if (resend.isSuccess) {
    return (
      <p role="status" className="mx-auto mt-7 flex max-w-sm items-start gap-2 rounded-md border border-success/30 bg-success/10 px-4 py-3 text-left text-sm text-fg">
        <Check size={16} className="mt-0.5 shrink-0 text-success" aria-hidden />
        <span>New link sent to <span className="font-semibold break-all">{me.email}</span>. It can take a minute – check spam if it doesn&apos;t show up.</span>
      </p>
    );
  }
  return (
    <div className="mt-7 flex flex-col items-center gap-3">
      <Button size="lg" onClick={() => resend.mutate()} loading={resend.isPending}>Send me a new link</Button>
      <p className="text-xs text-subtle">Goes to <span className="break-all text-muted">{me.email}</span></p>
      {resend.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-danger">
          <MailWarning size={15} aria-hidden /> {resend.error instanceof ApiError ? resend.error.message : "Couldn't send it just now. Try again in a minute."}
        </p>
      )}
    </div>
  );
}

function Screen({ pose, eyebrow, title, busy, done, children }: { pose: MascotPose; eyebrow: string; title: string; busy?: boolean; done?: boolean; children: ReactNode }) {
  return (
    <section className="mx-auto flex min-h-[calc(100vh-12rem)] max-w-xl flex-col items-center justify-center px-5 py-14 text-center" aria-busy={busy || undefined}>
      <div key={title} className="flex w-full flex-col items-center animate-[rise_.35s_ease-out] motion-reduce:animate-none">
        <span className={cn("grid h-16 w-16 place-items-center rounded-full border",
          done ? "border-success/40 bg-success/10 text-success animate-[pop_.4s_ease-out_both] motion-reduce:animate-none"
            : pose === "oops" || pose === "lost" ? "border-danger/40 bg-danger/10 text-danger" : "border-line-strong bg-card text-muted")} aria-hidden>
          {done ? <Check size={28} strokeWidth={2.5} /> : busy ? <Loader2 size={26} strokeWidth={1.75} className="animate-spin" /> : pose === "oops" || pose === "lost" ? <MailWarning size={26} strokeWidth={1.75} /> : <Mail size={26} strokeWidth={1.75} />}
        </span>
        <p className="mt-6 text-sm font-semibold text-accent">{eyebrow}</p>
        <h1 className="mt-2 font-display text-[2rem] font-bold leading-tight tracking-[-0.02em] sm:text-[2.5rem]" aria-live="polite">{title}</h1>
        <div className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">{children}</div>
        <p className="mt-10 text-xs text-subtle">
          Not your account? <Link href="/contact" className="underline underline-offset-4 hover:text-fg">Let us know</Link>
        </p>
      </div>
    </section>
  );
}
