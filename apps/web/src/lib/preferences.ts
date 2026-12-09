/**
 * Device-local comfort preferences (performance, motion, effects, bandwidth, text size, touch).
 *
 * Stored in localStorage under a versioned key, SSR-safe (every browser access is guarded), and
 * applied to <html> as data-attributes so plain CSS in globals.css can react site-wide.
 * The inline boot script in preferences-boot.ts applies the same attributes before first paint;
 * keep the two in sync (see resolveAttributes / BOOT_SCRIPT).
 *
 * Nothing here is sent to the server: preferences belong to the device, not the account.
 */

export type QualityChoice = "auto" | "high" | "balanced" | "performance";
export type Quality = Exclude<QualityChoice, "auto">;
export type MotionChoice = "auto" | "reduce" | "full";
export type TextSize = 100 | 112 | 125;
/** 3D cricket match: renderer quality ("auto" follows the site-wide quality + a frame-time probe). */
export type MatchQuality = "auto" | "high" | "medium" | "low";
export const MATCH_CAMERAS = ["auto", "broadcast", "bowler", "batter", "ball", "boundary", "overview", "side", "spider"] as const;
export type MatchCamera = (typeof MATCH_CAMERAS)[number];

export interface Preferences {
  quality: QualityChoice;
  motion: MotionChoice;
  reduceEffects: boolean;
  lowBandwidth: boolean;
  largeTouch: boolean;
  textSize: TextSize;
  /** Cricket match centre (additive keys – device-local like everything else here). */
  matchQuality: MatchQuality;
  matchCamera: MatchCamera;
  /** 0..1 levels for the match audio channels (multiplied by the site master volume / mute). */
  matchCrowd: number;
  matchEffects: number;
  matchCommentary: number;
  /** Read the text commentary aloud with the browser's built-in SpeechSynthesis (off by default). */
  matchSpeech: boolean;
  /** Simulations: show wickets / boundaries as 3D highlights instead of skipping straight to the result. */
  matchSimHighlights: boolean;
}

export const PREFS_KEY = "pn:prefs:v1";
export const DEFAULT_PREFS: Preferences = {
  quality: "auto", motion: "auto", reduceEffects: false, lowBandwidth: false, largeTouch: false, textSize: 100,
  matchQuality: "auto", matchCamera: "auto", matchCrowd: 0.7, matchEffects: 0.9, matchCommentary: 0.8, matchSpeech: false, matchSimHighlights: false,
};
const MATCH_QUALITIES: MatchQuality[] = ["auto", "high", "medium", "low"];
const level = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 100) / 100)) : d);

const QUALITIES: QualityChoice[] = ["auto", "high", "balanced", "performance"];
const MOTIONS: MotionChoice[] = ["auto", "reduce", "full"];
const SIZES: TextSize[] = [100, 112, 125];

/** Validates untrusted JSON from storage, falling back field-by-field to defaults. */
export function sanitize(raw: unknown): Preferences {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    quality: QUALITIES.includes(o.quality as QualityChoice) ? (o.quality as QualityChoice) : DEFAULT_PREFS.quality,
    motion: MOTIONS.includes(o.motion as MotionChoice) ? (o.motion as MotionChoice) : DEFAULT_PREFS.motion,
    reduceEffects: typeof o.reduceEffects === "boolean" ? o.reduceEffects : DEFAULT_PREFS.reduceEffects,
    lowBandwidth: typeof o.lowBandwidth === "boolean" ? o.lowBandwidth : DEFAULT_PREFS.lowBandwidth,
    largeTouch: typeof o.largeTouch === "boolean" ? o.largeTouch : DEFAULT_PREFS.largeTouch,
    textSize: SIZES.includes(o.textSize as TextSize) ? (o.textSize as TextSize) : DEFAULT_PREFS.textSize,
    matchQuality: MATCH_QUALITIES.includes(o.matchQuality as MatchQuality) ? (o.matchQuality as MatchQuality) : DEFAULT_PREFS.matchQuality,
    matchCamera: (MATCH_CAMERAS as readonly string[]).includes(o.matchCamera as string) ? (o.matchCamera as MatchCamera) : DEFAULT_PREFS.matchCamera,
    matchCrowd: level(o.matchCrowd, DEFAULT_PREFS.matchCrowd),
    matchEffects: level(o.matchEffects, DEFAULT_PREFS.matchEffects),
    matchCommentary: level(o.matchCommentary, DEFAULT_PREFS.matchCommentary),
    matchSpeech: typeof o.matchSpeech === "boolean" ? o.matchSpeech : DEFAULT_PREFS.matchSpeech,
    matchSimHighlights: typeof o.matchSimHighlights === "boolean" ? o.matchSimHighlights : DEFAULT_PREFS.matchSimHighlights,
  };
}

/* ------------------------------------------------------------------ device signals */

export interface DeviceSignals {
  /** Logical CPU cores (navigator.hardwareConcurrency). */
  cores: number | null;
  /** Approximate RAM in GB (navigator.deviceMemory – Chromium only, capped at 8 by the browser). */
  memoryGb: number | null;
  /** Primary pointer is coarse (touch screen). */
  coarsePointer: boolean | null;
  /** Data Saver is on (navigator.connection.saveData – Chromium only). */
  saveData: boolean | null;
  /** Network Information effective type: slow-2g | 2g | 3g | 4g (Chromium only). */
  effectiveType: string | null;
  /** OS-level "reduce motion" setting. */
  prefersReducedMotion: boolean | null;
}

interface NetInfo { saveData?: boolean; effectiveType?: string }

export function readSignals(): DeviceSignals {
  if (typeof window === "undefined") return { cores: null, memoryGb: null, coarsePointer: null, saveData: null, effectiveType: null, prefersReducedMotion: null };
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: NetInfo };
  const mq = (q: string) => (typeof window.matchMedia === "function" ? window.matchMedia(q).matches : null);
  const conn = nav.connection;
  return {
    cores: typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : null,
    memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    coarsePointer: mq("(pointer: coarse)"),
    saveData: conn && typeof conn.saveData === "boolean" ? conn.saveData : null,
    effectiveType: conn && typeof conn.effectiveType === "string" ? conn.effectiveType : null,
    prefersReducedMotion: mq("(prefers-reduced-motion: reduce)"),
  };
}

export interface Recommendation {
  quality: Quality;
  reduceEffects: boolean;
  lowBandwidth: boolean;
  reasons: string[];
}

/**
 * Heuristic recommendation from browser-exposed hints only (no benchmark is run).
 * Must stay in sync with the tier logic inside BOOT_SCRIPT (preferences-boot.ts).
 */
export function recommend(s: DeviceSignals): Recommendation {
  const reasons: string[] = [];
  const slowNet = s.effectiveType === "slow-2g" || s.effectiveType === "2g";
  let quality: Quality = "high";
  if ((s.memoryGb !== null && s.memoryGb <= 2) || (s.cores !== null && s.cores <= 2) || s.saveData === true) {
    quality = "performance";
    if (s.memoryGb !== null && s.memoryGb <= 2) reasons.push(`about ${s.memoryGb} GB of memory reported`);
    if (s.cores !== null && s.cores <= 2) reasons.push(`${s.cores} CPU core${s.cores === 1 ? "" : "s"} reported`);
    if (s.saveData) reasons.push("Data Saver is on");
  } else if ((s.memoryGb !== null && s.memoryGb <= 4) || (s.cores !== null && s.cores <= 4) || s.coarsePointer === true) {
    quality = "balanced";
    if (s.memoryGb !== null && s.memoryGb <= 4) reasons.push(`about ${s.memoryGb} GB of memory reported`);
    if (s.cores !== null && s.cores <= 4) reasons.push(`${s.cores} CPU cores reported`);
    if (s.coarsePointer) reasons.push("touch device (usually a phone or tablet)");
  } else {
    reasons.push(s.cores !== null || s.memoryGb !== null ? "no low-power signals detected" : "your browser exposes few hardware hints, so we assume a capable device");
  }
  if (slowNet) reasons.push(`slow connection reported (${s.effectiveType})`);
  return { quality, reduceEffects: quality === "performance", lowBandwidth: s.saveData === true || slowNet, reasons };
}

/* ------------------------------------------------------------------ effective values */

export interface Effective {
  quality: Quality;
  reducedMotion: boolean;
  reducedEffects: boolean;
  lowBandwidth: boolean;
  textSize: TextSize;
  largeTouch: boolean;
}

export function resolve(p: Preferences, s: DeviceSignals = readSignals()): Effective {
  const quality = p.quality === "auto" ? recommend(s).quality : p.quality;
  const reducedMotion = p.motion === "reduce" || (p.motion === "auto" && s.prefersReducedMotion === true);
  return { quality, reducedMotion, reducedEffects: p.reduceEffects || quality === "performance", lowBandwidth: p.lowBandwidth, textSize: p.textSize, largeTouch: p.largeTouch };
}

/** The exact attribute values written to <html>. */
export function resolveAttributes(e: Effective): Record<string, string> {
  return {
    "data-quality": e.quality,
    "data-motion": e.reducedMotion ? "reduce" : "full",
    "data-effects": e.reducedEffects ? "reduced" : "full",
    "data-bandwidth": e.lowBandwidth ? "low" : "normal",
    "data-text": String(e.textSize),
    "data-touch": e.largeTouch ? "large" : "normal",
  };
}

/* ------------------------------------------------------------------ store */

const listeners = new Set<() => void>();
let cached: Preferences | null = null;
let effectiveCache: { key: string; value: Effective } | null = null;

function read(): Preferences {
  if (cached) return cached;
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    cached = raw ? sanitize(JSON.parse(raw)) : DEFAULT_PREFS;
  } catch {
    cached = DEFAULT_PREFS;
  }
  return cached;
}

function applyToDocument() {
  if (typeof document === "undefined") return;
  const attrs = resolveAttributes(preferences.effective());
  const el = document.documentElement;
  for (const [k, v] of Object.entries(attrs)) if (el.getAttribute(k) !== v) el.setAttribute(k, v);
}

function emit() {
  effectiveCache = null;
  applyToDocument();
  listeners.forEach((l) => l());
}

let wired = false;
/** Follow OS motion changes and edits made in other tabs. */
function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  window.addEventListener("storage", (e) => { if (e.key === PREFS_KEY || e.key === null) { cached = null; emit(); } });
  const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  mq?.addEventListener?.("change", emit);
}

export const preferences = {
  get: read,
  getServer: () => DEFAULT_PREFS,
  set(patch: Partial<Preferences>) {
    cached = sanitize({ ...read(), ...patch });
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(cached)); } catch { /* private mode / quota: keep in memory */ }
    emit();
  },
  reset() {
    cached = DEFAULT_PREFS;
    try { localStorage.removeItem(PREFS_KEY); } catch { /* ignore */ }
    emit();
  },
  /** Effective values (auto resolved against current device signals). Referentially stable between changes. */
  effective(): Effective {
    const p = read();
    const value = resolve(p);
    const key = JSON.stringify(value);
    if (effectiveCache?.key !== key) effectiveCache = { key, value };
    return effectiveCache.value;
  },
  subscribe(fn: () => void) {
    wire();
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
  /** Re-apply attributes (e.g. after hydration). */
  apply: applyToDocument,
};

export const SERVER_EFFECTIVE: Effective = { quality: "high", reducedMotion: false, reducedEffects: false, lowBandwidth: false, textSize: 100, largeTouch: false };
