/**
 * Server-safe half of lib/theme.ts (no React): the storage key and the inline <head> script that applies
 * the saved theme before first paint, so a dark-theme visitor never sees a white flash.
 */
export const THEME_KEY = "pn:theme";
export const DARK_MQ = "(prefers-color-scheme: dark)";

export const THEME_BOOT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)});
var d=c==="dark"||(c!=="light"&&window.matchMedia&&window.matchMedia(${JSON.stringify(DARK_MQ)}).matches);
document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;
