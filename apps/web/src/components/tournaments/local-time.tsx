"use client";
import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * Renders a timestamp in the viewer's own time zone. The server doesn't know that zone,
 * so the server render shows a neutral placeholder and the real value appears after hydration.
 */
export function LocalTime({ iso, mode = "datetime", className }: { iso: string; mode?: "datetime" | "date"; className?: string }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const d = new Date(iso);
  const text = mounted
    ? d.toLocaleString(undefined, mode === "date" ? { day: "numeric", month: "short", year: "numeric" } : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "—";
  return <time dateTime={iso} className={className}>{text}</time>;
}
