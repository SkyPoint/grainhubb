import type { ReactNode } from "react";
import styles from "./row-tile.module.css";

export type Tone = "green" | "gold" | "blue" | "purple" | "teal" | "red" | "orange" | "grey";

/** First column of a table row: a soft coloured icon tile with a title and a muted second line. */
export function RowTile({
  tone = "green",
  icon,
  title,
  sub,
}: {
  tone?: Tone;
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <span className={`${styles.tile} ${styles[tone]}`} aria-hidden>
        {icon}
      </span>
      <div className={styles.text}>
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
