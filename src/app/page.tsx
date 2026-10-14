import Image from "next/image";
import Link from "next/link";
import { Button } from "antd";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/guards";
import { ROLE_HOME } from "@/lib/permissions/roles";
import styles from "./landing.module.css";

export default async function Home() {
  // SRS 10.1: "/" routes an authenticated account to its role dashboard.
  const user = await getCurrentUser();
  if (user) redirect(ROLE_HOME[user.role]);

  return (
    <main className={styles.hero}>
      <Image
        src="/photos/truck-sunset.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.bg}
      />
      <div className={styles.overlay} />
      <section className={styles.content}>
        <Image src="/brand/logo-white.png" alt="GrainHubb" width={360} height={240} priority />
        <h1 className={styles.title}>Grain moves forward.</h1>
        <p className={styles.sub}>
          The marketplace where farmers, buyers and transportation companies meet.
        </p>
        <div className={styles.actions}>
          <Link href="/register">
            <Button type="primary" size="large">
              Create an account
            </Button>
          </Link>
          <Link href="/login">
            <Button size="large" ghost>
              Sign in
            </Button>
          </Link>
        </div>
      </section>
    </main>
  );
}
