import Link from "next/link";
import { ROLE_DASHBOARD_LABEL, ROLE_HOME } from "@/lib/permissions/roles";
import styles from "../marketing.module.css";
import type { Viewer } from "../viewer";

const JOIN = [
  { role: "farmer", label: "Farmer" },
  { role: "buyer", label: "Buyer" },
  { role: "carrier", label: "Carrier" },
] as const;

/** Role-based call to action used by the hero and the closing section. Signed-in visitors get their dashboard instead. */
export function JoinButtons({
  labelId,
  viewer,
  variant = "default",
}: {
  labelId: string;
  viewer?: Viewer;
  /** "hero": one bright primary action (Farmer) with glass pills for the other roles. */
  variant?: "default" | "hero";
}) {
  if (variant === "hero") {
    return (
      <div className={styles.heroCtas} role="group" aria-labelledby={labelId}>
        <span id={labelId} className={styles.srOnly}>
          {viewer ? "Your account" : "Join GrainHubb as a"}
        </span>
        {viewer ? (
          <Link href={ROLE_HOME[viewer.role]} className={styles.ctaPrimary}>
            Open your {ROLE_DASHBOARD_LABEL[viewer.role].toLowerCase()}
            <span aria-hidden>&rarr;</span>
          </Link>
        ) : (
          <>
            <Link href="/register?role=farmer" className={styles.ctaPrimary}>
              Join as a Farmer <span aria-hidden>&rarr;</span>
            </Link>
            <Link href="/register?role=buyer" className={styles.ctaGlass}>
              Buyer
            </Link>
            <Link href="/register?role=carrier" className={styles.ctaGlass}>
              Carrier
            </Link>
          </>
        )}
      </div>
    );
  }
  if (viewer) {
    return (
      <div className={styles.join}>
        <p id={labelId} className={styles.joinLabel}>
          You&apos;re signed in
        </p>
        <Link href={ROLE_HOME[viewer.role]} className={`${styles.btn} ${styles.btnGold}`}>
          Open your {ROLE_DASHBOARD_LABEL[viewer.role].toLowerCase()}
          <span aria-hidden className={styles.navArrow}>
            &rarr;
          </span>
        </Link>
      </div>
    );
  }
  return (
    <div className={styles.join}>
      <p id={labelId} className={styles.joinLabel}>
        Join GrainHubb as a
      </p>
      <div className={styles.joinBtns} role="group" aria-labelledby={labelId}>
        {JOIN.map((j) => (
          <Link
            key={j.role}
            href={`/register?role=${j.role}`}
            className={`${styles.btn} ${styles.joinBtn}`}
          >
            {j.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
