/**
 * Fetch wrapper used by both server and client components.
 * - Browser: same-origin `/api/*` (proxied to the API by Next rewrites), cookies included,
 *   CSRF header added on mutations.
 * - Server: talks to API_INTERNAL_URL directly.
 */
export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

const isServer = typeof window === "undefined";

function baseUrl() {
  if (!isServer) return "";
  return (process.env.API_INTERNAL_URL?.trim() || "http://localhost:4000").replace(/\/+$/, "");
}

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "message" in body) {
    const m = (body as { message: unknown }).message;
    if (Array.isArray(m)) return m.join(". ");
    if (typeof m === "string") return m;
  }
  return fallback;
}

/* Browser only: how many requests have been waiting longer than SLOW_MS (the hosted API sleeps when idle and can take
 * up to a minute to wake). ServerWakeNotice shows a "waking up" note while this is above 0, so a tap never looks ignored. */
const SLOW_MS = 4000;
let slowCount = 0;
const slowListeners = new Set<() => void>();
export const slowRequests = {
  get: () => slowCount,
  subscribe(fn: () => void) { slowListeners.add(fn); return () => { slowListeners.delete(fn); }; },
};
function bumpSlow(by: 1 | -1) { slowCount = Math.max(0, slowCount + by); for (const fn of slowListeners) fn(); }

/**
 * `revalidate`/`tags` (server only) put the response in Next's shared data cache. Only use them for anonymous,
 * non-personalised reads – never together with a forwarded `cookie` header (see lib/server-api.ts).
 */
export async function api<T>(path: string, init: RequestInit & { json?: unknown; revalidate?: number; tags?: string[] } = {}): Promise<T> {
  const { json, revalidate, tags, headers, ...rest } = init;
  const method = (rest.method ?? (json !== undefined ? "POST" : "GET")).toUpperCase();
  const h = new Headers(headers);
  if (json !== undefined) h.set("Content-Type", "application/json");
  if (method !== "GET" && method !== "HEAD") h.set("x-playnexus-client", "web");
  // Safety net: a request carrying the visitor's identity (or a mutation) is never put in the shared cache.
  const cacheable = revalidate !== undefined && (method === "GET" || method === "HEAD") && !h.has("cookie") && !h.has("authorization");

  let slow = false;
  // Only the visitor's own actions (mutations) raise the note; background reads already show their own placeholders.
  const timer = isServer || method === "GET" || method === "HEAD" ? undefined : setTimeout(() => { slow = true; bumpSlow(1); }, SLOW_MS);
  let res: Response, text: string;
  try {
    res = await fetch(`${baseUrl()}/api${path}`, {
      ...rest,
      method,
      headers: h,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: "include",
      ...(isServer ? (cacheable ? { next: { revalidate, ...(tags ? { tags } : {}) } } : { cache: "no-store" as const }) : {}),
    });
    text = await res.text();
  } finally {
    clearTimeout(timer);
    if (slow) bumpSlow(-1);
  }
  const body = text ? safeJson(text) : null;
  if (!res.ok) throw new ApiError(res.status, messageFrom(body, res.statusText || "Request failed"), body);
  return body as T;
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}

// Server components: use publicGet() from lib/server-api.ts for cached public reads.
