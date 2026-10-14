import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./auth.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <aside className={styles.hero}>
        <Image
          src="/photos/truck-filling.webp"
          alt=""
          fill
          sizes="50vw"
          className={styles.heroImg}
          priority
        />
        <div className={styles.heroOverlay} />
        <div className={styles.heroContent}>
          <Image src="/brand/logo-white.png" alt="GrainHubb" width={260} height={174} priority />
          <p className={styles.tagline}>Buy · Sell · Ship</p>
          <p className={styles.blurb}>
            One marketplace connecting farmers, buyers and transportation companies.
          </p>
        </div>
      </aside>
      <main className={styles.panel}>
        <Link href="/" className={styles.mobileLogo} aria-label="GrainHubb home">
          <Image src="/brand/logo-primary.png" alt="GrainHubb" width={150} height={100} priority />
        </Link>
        <div className={styles.card}>{children}</div>
      </main>
    </div>
  );
}
