import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AuthRoleList } from "./AuthRoleList";
import styles from "./auth.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <aside className={styles.hero}>
        <Image
          src="/photos/photo-3.webp"
          alt=""
          fill
          sizes="(min-width: 992px) 45vw, 0px"
          className={styles.heroImg}
          priority
        />
        <div className={styles.heroOverlay} />
        <div className={styles.heroContent}>
          <Link href="/" aria-label="GrainHubb home">
            <Image src="/brand/logo-white.png" alt="GrainHubb" width={150} height={100} priority />
          </Link>
          <div className={styles.heroCopy}>
            <p className={styles.tagline}>Buy · Sell · Ship</p>
            <h2 className={styles.headline}>
              The smarter way to trade <span>grain.</span>
            </h2>
            <Suspense fallback={null}>
              <AuthRoleList />
            </Suspense>
          </div>
          <Link href="/" className={styles.back}>
            &larr; Back to the homepage
          </Link>
        </div>
      </aside>
      <main className={styles.panel}>
        <Link href="/" className={styles.mobileLogo} aria-label="GrainHubb home">
          <Image src="/brand/logo-primary.png" alt="GrainHubb" width={130} height={87} priority />
        </Link>
        <div className={styles.card}>{children}</div>
        <p className={styles.legal}>&copy; {new Date().getFullYear()} GrainHubb</p>
      </main>
    </div>
  );
}
