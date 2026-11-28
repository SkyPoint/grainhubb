import Link from "next/link";
import type { ReactNode } from "react";
import {
  BellIcon,
  CardIcon,
  CheckCircleIcon,
  LeafIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  TagIcon,
  TruckIcon,
} from "./icons";
import { StatusTag } from "./StatusTag";
import styles from "./dashboard.module.css";

export type StatIcon = "listings" | "offers" | "payment" | "paid" | "loads" | "bids";
export type ActionIcon = "plus" | "search" | "loads" | "offers";

const STAT_ICONS: Record<StatIcon, ReactNode> = {
  listings: <LeafIcon />,
  offers: <TagIcon />,
  payment: <CardIcon />,
  paid: <CheckCircleIcon />,
  loads: <TruckIcon />,
  bids: <ListIcon />,
};

const ACTION_ICONS: Record<ActionIcon, ReactNode> = {
  plus: <PlusIcon />,
  search: <SearchIcon />,
  loads: <TruckIcon />,
  offers: <TagIcon />,
};

interface RoleDashboardProps {
  title: string;
  subtitle: string;
  accountStatus: string;
  stats: { label: string; value?: number; href: string; icon: StatIcon; hint?: string }[];
  /** Shown in the banner; the first is the main call to action. */
  actions: { label: string; href: string; icon: ActionIcon }[];
  emptyTitle: string;
  emptyHint: string;
  /** Optional panel between the stats and the activity feed (e.g. the user's plan). */
  extra?: ReactNode;
  /** Latest notifications, newest first. */
  activity?: { id: string; title: string; body: string | null; createdAt: Date; href?: string }[];
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "5 minutes ago", "yesterday", or the date once it is older than a week. */
function ago(d: Date): string {
  const secs = Math.round((new Date(d).getTime() - Date.now()) / 1000);
  const abs = Math.abs(secs);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(secs / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(secs / 3600), "hour");
  if (abs < 7 * 86_400) return rtf.format(Math.round(secs / 86_400), "day");
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

/** Shared dashboard frame: welcome banner, quick actions, linked stat cards and recent activity. */
export function RoleDashboard({
  title,
  subtitle,
  accountStatus,
  stats,
  actions,
  emptyTitle,
  emptyHint,
  activity = [],
  extra,
}: RoleDashboardProps) {
  const [primary, ...secondary] = actions;
  return (
    <div className={styles.page}>
      <section className={styles.banner} aria-labelledby="dash-title">
        <div className={styles.bannerText}>
          <p className={styles.eyebrow}>
            {greeting()} <span aria-hidden>·</span> <StatusTag status={accountStatus} />
          </p>
          <h1 id="dash-title">{title}</h1>
          <p className={styles.sub}>{subtitle}</p>
        </div>
        <div className={styles.bannerActions}>
          {primary && (
            <Link href={primary.href} className={`${styles.btn} ${styles.btnGold}`}>
              {ACTION_ICONS[primary.icon]}
              {primary.label}
            </Link>
          )}
          {secondary.map((a) => (
            <Link key={a.href} href={a.href} className={`${styles.btn} ${styles.btnOutline}`}>
              {ACTION_ICONS[a.icon]}
              {a.label}
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="Overview">
        <ul className={styles.stats}>
          {stats.map((s) => (
            <li key={s.label}>
              <Link href={s.href} className={styles.stat}>
                <span className={styles.statIcon}>{STAT_ICONS[s.icon]}</span>
                <span className={styles.statValue}>{(s.value ?? 0).toLocaleString("en-US")}</span>
                <span className={styles.statLabel}>{s.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {extra}

      <section className={styles.panel} aria-labelledby="activity-title">
        <header className={styles.panelHead}>
          <h2 id="activity-title">Recent activity</h2>
          <Link href="/account/notifications" className={styles.panelLink}>
            View all
          </Link>
        </header>
        {activity.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyIcon}>
              <BellIcon />
            </span>
            <p className={styles.emptyTitle}>{emptyTitle}</p>
            <p className={styles.emptyHint}>{emptyHint}</p>
          </div>
        ) : (
          <ul className={styles.feed}>
            {activity.map((a) => (
              <li key={a.id}>
                <span className={styles.feedDot} aria-hidden />
                <div className={styles.feedText}>
                  <b>
                    {/* a plain link: opening marks it read, then forwards to what it is about */}
                    <a href={`/account/notifications/${a.id}/open`}>{a.title}</a>
                  </b>
                  {a.body && <span>{a.body}</span>}
                </div>
                <time dateTime={new Date(a.createdAt).toISOString()}>{ago(a.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
