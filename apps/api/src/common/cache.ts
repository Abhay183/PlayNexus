/**
 * Minimal in-process TTL cache. Good enough for a single free-tier instance;
 * swap for Redis only when running multiple instances.
 */
export class TtlCache {
  private store = new Map<string, { value: unknown; expires: number }>();
  constructor(private maxEntries = 500) {}

  async wrap<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const hit = this.store.get(key);
    if (hit && hit.expires > Date.now()) return hit.value as T;
    const value = await fn();
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expires: Date.now() + ttlMs });
    return value;
  }

  invalidate(prefix: string) {
    for (const k of this.store.keys()) if (k.startsWith(prefix)) this.store.delete(k);
  }
}

export const appCache = new TtlCache();
