/**
 * "Continue on this device": games recently played in this browser, kept only in localStorage.
 * Written by the launcher when a run starts and when it ends; read by the home page rail.
 * `bestScore` is the best final score this browser saw for the game (never invented: only
 * set from real game-over results recorded by the launcher).
 */

export interface RecentLocal {
  slug: string;
  title: string;
  thumbnailUrl: string | null;
  accentColor: string | null;
  lastPlayedAt: string; // ISO
  bestScore: number | null;
}

export const RECENT_KEY = "pn:recent:v1";
const MAX = 12;
const EMPTY: RecentLocal[] = [];
const listeners = new Set<() => void>();
let cached: RecentLocal[] | null = null;

const str = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 ? v.slice(0, max) : null);

function sanitize(raw: unknown): RecentLocal[] {
  if (!Array.isArray(raw)) return EMPTY;
  const out: RecentLocal[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const slug = str(o.slug, 80);
    const title = str(o.title, 120);
    const at = str(o.lastPlayedAt, 40);
    if (!slug || !/^[a-z0-9-]+$/.test(slug) || !title || !at || Number.isNaN(Date.parse(at))) continue;
    const thumb = str(o.thumbnailUrl, 500);
    out.push({
      slug, title, lastPlayedAt: at,
      // Only same-origin paths or http(s) URLs are rendered as images.
      thumbnailUrl: thumb && (thumb.startsWith("/") || /^https?:\/\//.test(thumb)) ? thumb : null,
      accentColor: typeof o.accentColor === "string" && /^#[0-9a-fA-F]{3,8}$/.test(o.accentColor) ? o.accentColor : null,
      bestScore: typeof o.bestScore === "number" && Number.isFinite(o.bestScore) && o.bestScore >= 0 ? Math.floor(o.bestScore) : null,
    });
    if (out.length >= MAX) break;
  }
  return out;
}

function read(): RecentLocal[] {
  if (cached) return cached;
  if (typeof window === "undefined") return EMPTY;
  try { cached = sanitize(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")); } catch { cached = EMPTY; }
  return cached;
}

function write(list: RecentLocal[]) {
  cached = list;
  try {
    if (list.length) localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    else localStorage.removeItem(RECENT_KEY);
  } catch { /* storage unavailable */ }
  listeners.forEach((l) => l());
}

let wired = false;

export const recentLocal = {
  get: read,
  getServer: () => EMPTY,
  /** Record that a run started (moves the game to the front). */
  touch(game: { slug: string; title: string; thumbnailUrl: string | null; accentColor?: string | null }) {
    const list = read();
    const prev = list.find((r) => r.slug === game.slug);
    const entry: RecentLocal = { slug: game.slug, title: game.title, thumbnailUrl: game.thumbnailUrl, accentColor: game.accentColor ?? null, lastPlayedAt: new Date().toISOString(), bestScore: prev?.bestScore ?? null };
    write(sanitize([entry, ...list.filter((r) => r.slug !== game.slug)]));
  },
  /** Record a finished run's real final score. */
  finish(slug: string, score: number) {
    const list = read();
    const i = list.findIndex((r) => r.slug === slug);
    if (i < 0 || !Number.isFinite(score) || score < 0) return;
    const r = list[i];
    const next = { ...r, lastPlayedAt: new Date().toISOString(), bestScore: r.bestScore === null ? Math.floor(score) : Math.max(r.bestScore, Math.floor(score)) };
    write([next, ...list.filter((_, k) => k !== i)]);
  },
  remove(slug: string) { write(read().filter((r) => r.slug !== slug)); },
  clear() { write(EMPTY); },
  subscribe(fn: () => void) {
    if (!wired && typeof window !== "undefined") {
      wired = true;
      window.addEventListener("storage", (e) => { if (e.key === RECENT_KEY || e.key === null) { cached = null; listeners.forEach((l) => l()); } });
    }
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};
