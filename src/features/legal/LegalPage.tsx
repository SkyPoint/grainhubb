import Image from "next/image";
import Link from "next/link";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LEGAL_UPDATED, type LegalSection } from "./content";
import styles from "./legal.module.css";

const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Splits "Account and business details. When you..." into a lead-in label and the rest. */
function splitLead(p: string): { lead: string; rest: string } | null {
  const m = /^([A-Z][^.]{3,60})\. ([\s\S]+)$/.exec(p);
  return m && m[1].split(" ").length <= 7 && p.length > 80 ? { lead: m[1], rest: m[2] } : null;
}

/** Public document page (readable signed in or out), styled with the app's theme tokens. */
export function LegalPage({
  title,
  intro,
  sections,
  other,
  leadIns = false,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
  other: { href: string; label: string; blurb: string };
  /** Bold the "Topic." that starts a paragraph (used by the privacy policy). */
  leadIns?: boolean;
}) {
  return (
    <div className={styles.page}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <header className={styles.top}>
        <div className={styles.topInner}>
          <Link href="/" aria-label="GrainHubb home" className={styles.logo}>
            <Image
              src="/brand/logo-white-trim.png"
              unoptimized
              alt="GrainHubb"
              width={219}
              height={140}
              priority
            />
          </Link>
          <nav aria-label="Legal" className={styles.nav}>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/" className={styles.back}>
              Back to site
            </Link>
            <ThemeToggle tone="onDark" />
          </nav>
        </div>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>Legal</p>
          <h1>{title}</h1>
          <p className={styles.updated}>Last updated {LEGAL_UPDATED}</p>
        </div>
      </header>

      <div className={styles.layout}>
        <aside className={styles.toc}>
          <nav aria-label="On this page">
            <h2>On this page</h2>
            <ol>
              {sections.map((s) => (
                <li key={s.heading}>
                  <a href={`#${slug(s.heading)}`}>{s.heading}</a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <main id="main" className={styles.doc}>
          <p className={styles.intro}>{intro}</p>
          {sections.map((s) => (
            <section key={s.heading} id={slug(s.heading)} className={styles.section}>
              <h2>{s.heading}</h2>
              {s.paragraphs.map((p) => {
                const parts = leadIns ? splitLead(p) : null;
                return (
                  <p key={p.slice(0, 40)}>
                    {parts ? (
                      <>
                        <strong>{parts.lead}.</strong> {parts.rest}
                      </>
                    ) : (
                      p
                    )}
                  </p>
                );
              })}
            </section>
          ))}
          <Link href={other.href} className={styles.other}>
            <span>
              <b>{other.label}</b>
              <small>{other.blurb}</small>
            </span>
            <span aria-hidden>&rarr;</span>
          </Link>
        </main>
      </div>

      <footer className={styles.foot}>
        <span>&copy; {new Date().getFullYear()} GrainHubb</span>
        <nav aria-label="Footer">
          <Link href="/terms">Terms &amp; Conditions</Link>
          <Link href="/privacy">Privacy Policy</Link>
        </nav>
      </footer>
    </div>
  );
}
