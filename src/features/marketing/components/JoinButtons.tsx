import Link from "next/link";
import styles from "../marketing.module.css";

const JOIN = [
  { role: "farmer", label: "Farmer" },
  { role: "buyer", label: "Buyer" },
  { role: "carrier", label: "Carrier" },
] as const;

/** Role-based call to action used by the hero and the closing section. */
export function JoinButtons({ labelId }: { labelId: string }) {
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
