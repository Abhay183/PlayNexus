/**
 * Colour theme: "light", "dark" or "system" (follow the operating system). Device-local, stored in
 * localStorage, applied as data-theme="light|dark" on <html>. THEME_BOOT in lib/theme-boot.ts (inlined in <head>
 * by app/layout.tsx) applies the saved choice before first paint so a dark-theme visitor never sees a white flash.
 */
import { useSyncExternalStore } from "react";
import { DARK_MQ, DEFAULT_THEME, THEME_KEY } from "./theme-boot";

export type ThemeChoice = "light" | "dark" | "system";
export type Theme = "light" | "dark";

const CHOICES: ThemeChoice[] = ["light", "dark", "system"];

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY) as ThemeChoice | null;
    return v && CHOICES.includes(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function systemTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia?.(DARK_MQ).matches ? "dark" : "light";
}

const listeners = new Set<() => void>();
let choice: ThemeChoice | null = null;

function apply() {
  const c = choice ?? readChoice();
  const t: Theme = c === "system" ? systemTheme() : c;
  const html = document.documentElement;
  if (html.getAttribute("data-theme") === t) return;
  // Suppress transitions for one frame so the whole page recolours at once.
  html.classList.add("theme-switching");
  html.setAttribute("data-theme", t);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", t === "dark" ? "#0b0c10" : "#f5f5f2"));
  requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove("theme-switching")));
}

let wired = false;
function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  window.matchMedia?.(DARK_MQ).addEventListener("change", () => { if ((choice ?? readChoice()) === "system") { apply(); emit(); } });
  // Keep other open tabs in step.
  window.addEventListener("storage", (e) => { if (e.key === THEME_KEY) { choice = readChoice(); apply(); emit(); } });
}

function emit() { listeners.forEach((l) => l()); }

export function setTheme(next: ThemeChoice) {
  choice = next;
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: still applies for this page */ }
  apply();
  emit();
}

function subscribe(l: () => void) {
  wire();
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The saved choice (the default on the server and before hydration). */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, () => choice ?? readChoice(), () => DEFAULT_THEME);
}

/** The theme actually showing right now. */
export function useResolvedTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"),
    () => DEFAULT_THEME,
  );
}
