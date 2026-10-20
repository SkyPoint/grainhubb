"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import styles from "./auth.module.css";

/** The "switch page" prompt for each auth page. Reset has none: the link in the email is the way in. */
const PROMPTS: Record<string, { text: string; cta: string; href: string }> = {
  "/login": { text: "New to GrainHubb?", cta: "Create account", href: "/register" },
  "/register": { text: "Already have an account?", cta: "Sign in", href: "/login" },
  "/forgot-password": { text: "Remembered it?", cta: "Sign in", href: "/login" },
};

/** One row above the form: a round "back to website" button, and a pill with the prompt and theme. */
export function AuthTopBar() {
  const prompt = PROMPTS[usePathname()];
  return (
    <div className={styles.panelBar}>
      <div className={styles.barLeft}>
        <Link href="/" className={styles.backLink} title="Back to website">
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          <span className={styles.srOnly}>Back to website</span>
        </Link>
        <Link href="/" className={styles.mobileLogo} aria-label="GrainHubb home">
          <Image
            src="/brand/logo-color.png"
            unoptimized
            alt="GrainHubb"
            width={96}
            height={65}
            priority
          />
        </Link>
      </div>
      <div className={styles.barPill}>
        {prompt && (
          <p className={styles.prompt}>
            <span className={styles.promptText}>{prompt.text}</span>
            <Link href={prompt.href} className={styles.promptCta}>
              {prompt.cta}
            </Link>
          </p>
        )}
        {prompt && <span className={styles.barDivider} aria-hidden />}
        <ThemeToggle />
      </div>
    </div>
  );
}
