"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { MailCheck, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";

const HIDDEN_ON = ["/check-email", "/verify-email", "/login", "/register"];

/** Thin reminder under the header for accounts that still need to confirm their email (only when the server requires it). */
export function VerifyBanner() {
  const { data: me } = useMe();
  const path = usePathname();
  const [hidden, setHidden] = useState(false);
  const resend = useMutation({ mutationFn: () => api("/auth/resend-verification", { method: "POST" }) });
  if (!me || me.emailVerifiedAt || !me.verificationRequired || hidden || HIDDEN_ON.some((p) => path.startsWith(p))) return null;
  const err = resend.error instanceof ApiError ? resend.error.message : resend.error ? "Couldn't send the email. Try again shortly." : null;
  return (
    <div role="region" aria-label="Confirm your email" className="border-b border-warning/30 bg-warning/10">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6 lg:px-8">
        <MailCheck size={18} className="shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Confirm your email to play online.</span>{" "}
          <span className="text-muted">We sent a link to <span className="break-all text-fg">{me.email}</span>.</span>
          {err && <span className="ml-2 text-danger">{err}</span>}
        </p>
        <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending || resend.isSuccess}
          className="rounded-md border border-line-strong px-3 py-1 font-medium transition-colors hover:border-fg disabled:opacity-60">
          {resend.isSuccess ? "Sent – check your inbox" : resend.isPending ? "Sending…" : "Resend link"}
        </button>
        <button type="button" onClick={() => setHidden(true)} aria-label="Hide this reminder" className="rounded p-1 text-muted hover:text-fg"><X size={16} /></button>
      </div>
    </div>
  );
}
