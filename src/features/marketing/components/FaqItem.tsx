"use client";

import { useId, useState } from "react";
import styles from "../marketing.module.css";

/** One accordion row. The answer slides open and closed instead of snapping. */
export function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={styles.faqItem} data-open={open || undefined}>
      <button
        type="button"
        className={styles.faqQ}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        {q}
      </button>
      <div id={id} role="region" aria-label={q} className={styles.faqA}>
        <div>
          <p>{a}</p>
        </div>
      </div>
    </div>
  );
}
