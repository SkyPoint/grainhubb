"use client";

import { useContext, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/components/navigation/nav-config";
import { HomeHrefContext } from "@/components/navigation/shell-context";
import styles from "./page-header.module.css";

const ALL_ITEMS = Object.values(NAV_ITEMS).flat();

/** Finds the sidebar section for the current URL, e.g. "Marketplace" for /admin/listings. */
function useSection() {
  const pathname = usePathname();
  const hit = ALL_ITEMS.filter(
    (i) => pathname === i.href || pathname.startsWith(`${i.href}/`),
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return hit && hit.group !== "Overview" ? hit.group : null;
}

/** Quiet page heading: a small trail back to the section, then the title. */
export function PageHeader({
  title,
  subtitle,
  extra,
}: {
  title: string;
  subtitle?: string;
  extra?: ReactNode;
}) {
  const section = useSection();
  const home = useContext(HomeHrefContext);
  return (
    <header className={styles.wrap}>
      {section && (
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <Link href={home} className={styles.home} aria-label="Dashboard home">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="m3 11 9-7 9 7" />
              <path d="M5 10v9h14v-9" />
            </svg>
          </Link>
          <span className={styles.sep} aria-hidden>
            ›
          </span>
          <span className={styles.crumb}>{section}</span>
        </nav>
      )}
      <div className={styles.row}>
        <div>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </div>
        {extra}
      </div>
    </header>
  );
}
