"use client";

import { useTheme } from "@/components/providers/ThemeProvider";
import styles from "./theme-toggle.module.css";

/** Sun/moon switch. `onDark` is for controls over photos; `nav` follows the marketing nav colours. */
export function ThemeToggle({ tone = "auto" }: { tone?: "auto" | "onDark" | "nav" }) {
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className={`${styles.btn} ${tone === "onDark" ? styles.onDark : ""} ${tone === "nav" ? styles.nav : ""}`}
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      data-testid="theme-toggle"
    >
      <span className={styles.icons} data-dark={dark || undefined} aria-hidden>
        <svg viewBox="0 0 24 24" className={styles.sun}>
          <circle cx="12" cy="12" r="4.2" fill="currentColor" />
          <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7" />
          </g>
        </svg>
        <svg viewBox="0 0 24 24" className={styles.moon}>
          <path d="M20.4 14.6A8.4 8.4 0 0 1 9.4 3.6a8.4 8.4 0 1 0 11 11Z" fill="currentColor" />
        </svg>
      </span>
    </button>
  );
}
