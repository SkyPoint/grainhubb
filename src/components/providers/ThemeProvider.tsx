"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { ThemeMode } from "@/theme/antd-theme";
import { THEME_COOKIE } from "@/theme/constants";

interface ThemeContextValue {
  theme: ThemeMode;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** The <html data-theme> attribute is the single source of truth; React just subscribes to it. */
function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
const read = (): ThemeMode =>
  document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

export function ThemeProvider({ initial, children }: { initial: ThemeMode; children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, read, () => initial);

  const toggle = useCallback(() => {
    const next: ThemeMode = read() === "dark" ? "light" : "dark";
    const root = document.documentElement;
    // Let every colour glide for a moment instead of snapping (see globals.css).
    root.classList.add("gh-theme-switching");
    root.setAttribute("data-theme", next);
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
    window.setTimeout(() => root.classList.remove("gh-theme-switching"), 450);
  }, []);

  const value = useMemo(() => ({ theme, toggle }), [theme, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
