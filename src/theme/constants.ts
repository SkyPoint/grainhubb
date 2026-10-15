export const THEME_COOKIE = "gh-theme";

/**
 * Runs in <head> before first paint. With no saved choice it follows the OS setting and saves it,
 * so the next server render already knows the theme (no flash of the wrong one).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);var t=m?m[1]:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",t);if(!m)document.cookie="${THEME_COOKIE}="+t+"; path=/; max-age=31536000; SameSite=Lax"}catch(e){}})()`;
