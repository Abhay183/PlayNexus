/**
 * Server-side reads of PUBLIC, non-personalised API data (server components only).
 *
 * These requests never carry the visitor's cookie, so the response is the same for everyone and is safe to
 * keep in Next's shared data cache and in ISR page output. Anything personalised must keep using `api()`
 * with the forwarded cookie (uncached) or be fetched client-side after hydration.
 */
import { connection } from "next/server";
import { api, ApiError } from "./api";

/** Data-cache lifetimes in seconds. Pages that use ISR export the same numbers as `revalidate`. */
export const REVALIDATE = {
  /** Live-ish blocks: weekly leaders, community highlights, daily challenges, announcements. */
  live: 60,
  /** Game catalogue: lists, categories, discovery metadata, similar games. */
  catalogue: 120,
  /** Category list (changes only when an admin edits categories or games). */
  categories: 300,
  /** Historical IPL data: only changes when an admin runs a Cricsheet import. */
  history: 86_400,
} as const;

/** Cache tags, so a future admin hook can call `revalidateTag()` instead of waiting for expiry. */
export const TAGS = { games: "games", categories: "categories", leaderboards: "leaderboards", community: "community", history: "history" } as const;

/**
 * Called when the API is unreachable or errors. If this render is a prerender (`next build` or a background
 * ISR regeneration) it aborts it, so an error state is never written to the page cache: at build time the
 * page falls back to per-request rendering, at runtime Next keeps serving the last good copy. During a
 * normal per-request render it is a no-op and the caller renders its error state as before.
 */
export async function bailOutOfStaticOnOutage(): Promise<void> {
  await connection();
}

/** Cached anonymous GET. 404/400 → null (cacheable "not found"); outage → null, never cached (see above). */
export async function publicGet<T>(path: string, revalidate: number, tags: string[] = []): Promise<T | null> {
  try {
    return await api<T>(path, { revalidate, tags });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    await bailOutOfStaticOnOutage();
    return null;
  }
}

/**
 * Historical IPL data (Cricsheet). It changes only when an admin runs an import, so it is kept in the data cache for
 * a day (tag "history"). 404/400 → null; other errors throw (error boundary) – after aborting any prerender, so an
 * outage is never cached.
 */
export async function histGet<T>(path: string): Promise<T | null> {
  try {
    return await api<T>(`/history${path}`, { revalidate: REVALIDATE.history, tags: [TAGS.history] });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    await bailOutOfStaticOnOutage();
    throw e;
  }
}
