/**
 * Short-lived, in-process cache of login-session lookups.
 *
 * Every request from a signed-in visitor used to read its session row before anything else ran, so each API
 * call paid one database round trip (expensive when the API and database are in different regions). Sessions
 * are now remembered for SESSION_TTL_MS. Anything that ends or downgrades a session calls forgetSession /
 * forgetUser right away, so logout, password changes, bans and role changes still apply immediately on this
 * instance. The API runs as one process (see render.yaml); with several instances, another instance could
 * honour a revoked session for at most SESSION_TTL_MS.
 */
export interface CachedSession {
  userId: string;
  username: string;
  role: string;
  status: string;
  revoked: boolean;
  expiresAt: number;
  lastSeenAt: number;
}

export const SESSION_TTL_MS = 30_000;
/**
 * A signed-in session older than SESSION_TTL_MS may still be served for up to SESSION_STALE_MS while the guard
 * re-reads it in the background (stale-while-revalidate), so an active player never waits on that read. Anything
 * that ends or downgrades a session clears it here first (forgetSession / forgetUser), so this never extends a
 * logout, ban or role change on this instance.
 */
export const SESSION_STALE_MS = 10 * 60_000;
const MAX = 5_000;
const store = new Map<string, { at: number; value: CachedSession | null }>();

/** undefined = not cached; null = cached "no such session". */
export function getCachedSession(sid: string): CachedSession | null | undefined {
  const hit = store.get(sid);
  if (!hit || Date.now() - hit.at > SESSION_TTL_MS) return undefined;
  return hit.value;
}

/** A valid session past SESSION_TTL_MS but within SESSION_STALE_MS (to serve while it is re-read), else undefined. */
export function getStaleSession(sid: string): CachedSession | undefined {
  const hit = store.get(sid);
  if (!hit) return undefined;
  const age = Date.now() - hit.at;
  if (age > SESSION_STALE_MS) { store.delete(sid); return undefined; }
  return age > SESSION_TTL_MS && hit.value ? hit.value : undefined;
}

export function cacheSession(sid: string, value: CachedSession | null) {
  if (store.size >= MAX) store.delete(store.keys().next().value as string);
  store.set(sid, { at: Date.now(), value });
}

export function forgetSession(sid: string) {
  store.delete(sid);
}

/** Drops every cached session of a user (logout everywhere, ban, role change, password reset). */
export function forgetUser(userId: string) {
  for (const [sid, hit] of store) if (hit.value?.userId === userId) store.delete(sid);
}

/** Records the presence write so the guard doesn't repeat it within the window. */
export function touchCachedSession(sid: string, at: number) {
  const hit = store.get(sid);
  if (hit?.value) hit.value.lastSeenAt = at;
}
