/**
 * Server-safe half of lib/theme.ts (no React): the storage key and the inline <head> script that applies
 * the saved theme before first paint, so a dark-theme visitor never sees a white flash.
 */
export const THEME_KEY = "pn:theme";
export const DARK_MQ = "(prefers-color-scheme: dark)";

/** What a visitor gets before choosing: the site is designed dark-first. */
export const DEFAULT_THEME = "dark";

export const THEME_BOOT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)})||${JSON.stringify(DEFAULT_THEME)};
var d=c==="dark"||(c==="system"&&window.matchMedia&&window.matchMedia(${JSON.stringify(DARK_MQ)}).matches);
document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;
