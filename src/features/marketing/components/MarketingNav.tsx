"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import styles from "../marketing.module.css";

const LINKS = [
  { href: "#platform", label: "Platform" },
  { href: "#how", label: "How it works" },
  { href: "#roles", label: "Who it's for" },
  { href: "#faq", label: "FAQ" },
] as const;

export function MarketingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
      if (window.scrollY < 200) setActiveId(null);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Highlight the link of the section that currently crosses the middle of the viewport.
  useEffect(() => {
    const sections = LINKS.map((l) => document.querySelector(l.href)).filter(
      (el): el is Element => el !== null,
    );
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActiveId(hit.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    sections.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={`${styles.nav} ${scrolled || open ? styles.navSolid : ""}`}>
      <div className={`${styles.container} ${styles.navInner}`}>
        <Link href="/" className={styles.brand} aria-label="GrainHubb home">
          <Image src="/brand/logo-white.png" alt="" width={69} height={46} priority />
        </Link>

        <nav aria-label="Primary" className={styles.navLinks}>
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              aria-current={activeId === l.href.slice(1) ? "location" : undefined}
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className={styles.navActions}>
          <Link href="/login" className={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}>
            Sign in
          </Link>
          <button
            ref={toggleRef}
            type="button"
            className={styles.menuBtn}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            <span aria-hidden className={`${styles.burger} ${open ? styles.burgerOpen : ""}`} />
          </button>
        </div>
      </div>

      <div id="mobile-menu" className={styles.mobileMenu} hidden={!open}>
        <nav aria-label="Mobile" className={styles.container}>
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
          <Link href="/login" onClick={() => setOpen(false)}>
            Sign in
          </Link>
          <Link
            href="/register"
            className={`${styles.btn} ${styles.btnGold}`}
            onClick={() => setOpen(false)}
          >
            Create account
          </Link>
        </nav>
      </div>
    </header>
  );
}
