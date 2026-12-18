"use client";

import { useEffect, useState } from "react";
import styles from "./legal.module.css";

export interface TocItem {
  id: string;
  label: string;
}

/**
 * "On this page" list. Clicking scrolls smoothly and highlights the section without ever putting a
 * #fragment in the address bar; the href stays as a fallback for browsers without JavaScript.
 */
export function LegalToc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const els = items
      .map((i) => document.getElementById(i.id))
      .filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-90px 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  function go(e: React.MouseEvent, id: string) {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    setActive(id);
    el.focus({ preventScroll: true });
  }

  return (
    <nav aria-label="On this page">
      <h2>On this page</h2>
      <ol>
        {items.map((i) => (
          <li key={i.id}>
            <a
              href={`#${i.id}`}
              onClick={(e) => go(e, i.id)}
              className={active === i.id ? styles.tocActive : undefined}
              aria-current={active === i.id ? "location" : undefined}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
