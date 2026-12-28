"use client";
import { useEffect, useSyncExternalStore } from "react";
import { slowRequests } from "@/lib/api";

const WARM_KEY = "pn.serverWarm";

/**
 * The hosted API sleeps after a quiet spell and needs up to a minute to wake. Two things keep that from looking like
 * broken buttons:
 *  - a warm-up ping (no database work) on the first page of a visit, so the server is waking before the first tap;
 *  - a small note whenever a request has been waiting more than a few seconds, saying the tap was received.
 * It never blocks input (pointer-events: none). The league match has its own server pill, so the note stays out of it.
 */
export function ServerWakeNotice() {
  const slow = useSyncExternalStore(slowRequests.subscribe, slowRequests.get, () => 0);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(WARM_KEY)) return;
      sessionStorage.setItem(WARM_KEY, "1");
    } catch { /* private mode: ping anyway */ }
    void fetch("/api/health/live", { cache: "no-store" }).catch(() => { /* offline: the note covers real requests */ });
  }, []);

  if (slow === 0) return null;
  if (typeof document !== "undefined" && document.querySelector("[data-testid='match-centre']")) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1100] flex justify-center px-3 lg:bottom-5" role="status" aria-live="polite" data-testid="server-wake">
      <div className="animate-rise flex max-w-sm items-center gap-3 rounded-md border border-line-strong bg-bg-2/95 px-3.5 py-2.5 text-sm text-fg shadow-[var(--shadow-float)] backdrop-blur">
        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-hidden />
        <span className="min-w-0">
          <b className="block font-semibold">Waking up the game server…</b>
          <span className="block text-xs text-muted">After a quiet spell this can take up to a minute. Your tap went through, no need to tap again.</span>
        </span>
      </div>
    </div>
  );
}
