/**
 * Minimal in-process TTL cache with stale-while-revalidate and request coalescing.
 * Good enough for a single always-on instance; swap for Redis only when running multiple instances.
 *
 * - Fresh hit: returned immediately.
 * - Stale hit (expired, but younger than `ttl × STALE_FACTOR`): returned immediately while one background
 *   refresh runs, so visitors never wait on the database for data the API has served recently.
 * - Miss: concurrent callers for the same key share a single in-flight load.
 */
const STALE_FACTOR = 20;

export class TtlCache {
  private store = new Map<string, { value: unknown; expires: number; staleUntil: number }>();
  private inflight = new Map<string, Promise<unknown>>();
  constructor(private maxEntries = 500) {}

  async wrap<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const hit = this.store.get(key);
    if (hit && hit.expires > now) return hit.value as T;
    if (hit && hit.staleUntil > now) {
      // Refresh in the background; a failed refresh keeps serving the stale value until it ages out.
      this.load(key, ttlMs, fn).catch(() => undefined);
      return hit.value as T;
    }
    return this.load(key, ttlMs, fn);
  }

  private load<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key);
    if (running) return running as Promise<T>;
    const p: Promise<T> = fn()
      .then((value) => {
        // Skip the write if invalidate() ran while this load was in flight: the value may predate the change.
        if (this.inflight.get(key) === p) this.set(key, value, ttlMs);
        return value;
      })
      .finally(() => { if (this.inflight.get(key) === p) this.inflight.delete(key); });
    this.inflight.set(key, p);
    return p;
  }

  private set(key: string, value: unknown, ttlMs: number) {
    this.store.delete(key); // re-insert so Map order tracks recency
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    const now = Date.now();
    this.store.set(key, { value, expires: now + ttlMs, staleUntil: now + ttlMs * STALE_FACTOR });
  }

  /** Drops matching entries entirely (no stale serving), e.g. after an admin edit. */
  invalidate(prefix: string) {
    for (const k of this.store.keys()) if (k.startsWith(prefix)) this.store.delete(k);
    for (const k of this.inflight.keys()) if (k.startsWith(prefix)) this.inflight.delete(k);
  }
}

export const appCache = new TtlCache();
