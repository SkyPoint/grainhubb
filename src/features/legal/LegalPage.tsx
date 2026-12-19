import Image from "next/image";
import Link from "next/link";
import { HashLink } from "@/components/ui/HashLink";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LegalToc } from "./LegalToc";
import { LEGAL_UPDATED, type LegalSection } from "./content";
import styles from "./legal.module.css";

const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .replace(/^\d+-/, "");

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
  current,
  leadIns = false,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
  other: { href: string; label: string; blurb: string };
  current: "terms" | "privacy";
  /** Bold the "Topic." that starts a paragraph (used by the privacy policy). */
  leadIns?: boolean;
}) {
  return (
    <div className={styles.page}>
      <HashLink href="#main" className={styles.skip}>
        Skip to content
      </HashLink>
      <header className={styles.bar}>
        <div className={styles.barInner}>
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
          <nav aria-label="Legal documents" className={styles.tabs}>
            <Link
              href="/terms"
              aria-current={current === "terms" ? "page" : undefined}
              className={current === "terms" ? styles.tabOn : undefined}
            >
              Terms
            </Link>
            <Link
              href="/privacy"
              aria-current={current === "privacy" ? "page" : undefined}
              className={current === "privacy" ? styles.tabOn : undefined}
            >
              Privacy
            </Link>
          </nav>
          <div className={styles.actions}>
            <Link href="/" className={styles.back}>
              Back to site
            </Link>
            <ThemeToggle tone="onDark" />
          </div>
        </div>
      </header>

      <div className={styles.layout}>
        <aside className={styles.toc}>
          <LegalToc items={sections.map((x) => ({ id: slug(x.heading), label: x.heading }))} />
        </aside>

        <main id="main" className={styles.doc}>
          <p className={styles.eyebrow}>Legal</p>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.updated}>Last updated {LEGAL_UPDATED}</p>
          <p className={styles.intro}>{intro}</p>
          {sections.map((s) => (
            <section key={s.heading} id={slug(s.heading)} className={styles.section} tabIndex={-1}>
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
