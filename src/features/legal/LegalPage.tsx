import Link from "next/link";
import { LEGAL_UPDATED, type LegalSection } from "./content";
import styles from "./legal.module.css";

/** Public document page (readable signed in or out) with a link to its sibling document. */
export function LegalPage({
  title,
  intro,
  sections,
  other,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
  other: { href: string; label: string };
}) {
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          GrainHubb
        </Link>
        <nav aria-label="Legal" className={styles.nav}>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
      </header>
      <main id="main" className={styles.doc}>
        <h1>{title}</h1>
        <p className={styles.updated}>Last updated {LEGAL_UPDATED}</p>
        <p>{intro}</p>
        {sections.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.paragraphs.map((p) => (
              <p key={p.slice(0, 40)}>{p}</p>
            ))}
          </section>
        ))}
        <p className={styles.other}>
          <Link href={other.href}>{other.label}</Link>
        </p>
      </main>
    </div>
  );
}
