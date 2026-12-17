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
const MAX = 5_000;
const store = new Map<string, { at: number; value: CachedSession | null }>();

/** undefined = not cached; null = cached "no such session". */
export function getCachedSession(sid: string): CachedSession | null | undefined {
  const hit = store.get(sid);
  if (!hit) return undefined;
  if (Date.now() - hit.at > SESSION_TTL_MS) { store.delete(sid); return undefined; }
  return hit.value;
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
