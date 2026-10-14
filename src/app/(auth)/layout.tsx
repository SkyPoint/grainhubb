import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AuthAside } from "./AuthAside";
import styles from "./auth.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.stage}>
      <div className={styles.frame}>
        <AuthAside />
        <main className={styles.panel}>
          <Link href="/" className={styles.mobileLogo} aria-label="GrainHubb home">
            <Image src="/brand/logo-white.png" alt="GrainHubb" width={120} height={80} priority />
          </Link>
          {children}
        </main>
      </div>
    </div>
  );
}
