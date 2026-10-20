import type { ReactNode } from "react";
import { AuthAside } from "./AuthAside";
import { AuthTopBar } from "./AuthTopBar";
import styles from "./auth.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.stage}>
      <div className={styles.frame}>
        <AuthAside />
        <main className={styles.panel}>
          <AuthTopBar />
          {children}
        </main>
      </div>
    </div>
  );
}
