import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { AuthAside } from "./AuthAside";
import styles from "./auth.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.stage}>
      <div className={styles.frame}>
        <AuthAside />
        <main className={styles.panel}>
          <div className={styles.panelBar}>
            <Link href="/" className={styles.mobileLogo} aria-label="GrainHubb home">
              <Image
                src="/brand/logo-color.png"
                unoptimized
                alt="GrainHubb"
                width={96}
                height={65}
                priority
                className={styles.logoColor}
              />
              <Image
                src="/brand/logo-on-dark.png"
                unoptimized
                alt="GrainHubb"
                width={96}
                height={61}
                priority
                className={styles.logoDark}
              />
            </Link>
            <ThemeToggle />
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
