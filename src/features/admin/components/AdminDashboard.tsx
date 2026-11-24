import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertIcon,
  CardIcon,
  CheckCircleIcon,
  LeafIcon,
  ListIcon,
  MailIcon,
  StarIcon,
  TagIcon,
  TruckIcon,
  UserIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { RowTile, type Tone } from "@/components/ui/RowTile";
import { humanize } from "@/components/ui/StatusTag";
import { formatBushels } from "@/lib/format";
import type { AdminOverview, AdminRange } from "@/server/services/admin";
import styles from "./admin-dashboard.module.css";

const RANGES: { key: AdminRange; label: string }[] = [
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "all", label: "All time" },
];
const RANGE_PHRASE: Record<AdminRange, string> = {
  "7d": "in the last 7 days",
  "30d": "in the last 30 days",
  all: "since launch",
};

const money = (v: string) =>
  `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: number) => v.toLocaleString("en-US");

const ago = (d: Date) => {
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

function StatCard({
  tone,
  icon,
  value,
  label,
  note,
  href,
}: {
  tone: Tone;
  icon: ReactNode;
  value: string;
  label: string;
  note: string;
  href: string;
}) {
  return (
    <Link href={href} className={styles.stat}>
      <span className={`${styles.statIcon} ${styles[`t_${tone}`]}`}>{icon}</span>
      <span className={styles.statBody}>
        <b>{value}</b>
        <span>{label}</span>
        <small>{note}</small>
      </span>
    </Link>
  );
}

function Mini({
  icon,
  value,
  label,
  href,
}: {
  icon: ReactNode;
  value: string;
  label: string;
  href: string;
}) {
  return (
    <Link href={href} className={styles.mini}>
      <span className={styles.miniLabel}>
        <span className={styles.miniIcon} aria-hidden>
          {icon}
        </span>
        {label}
      </span>
      <b>{value}</b>
    </Link>
  );
}
export function AdminDashboard({ o }: { o: AdminOverview }) {
  const { period: p, live: l, attention: a, ordersByStatus: os } = o;
  const orderTotal = os.PAID + os.PENDING_PAYMENT + os.CANCELLED + os.COMPLETED;
  const paidPct = orderTotal ? (os.PAID / orderTotal) * 100 : 0;
  const waitPct = orderTotal ? (os.PENDING_PAYMENT / orderTotal) * 100 : 0;
  const donut = orderTotal
    ? `conic-gradient(var(--gh-accent) 0 ${paidPct}%, #f2b222 ${paidPct}% ${paidPct + waitPct}%, var(--gh-border-3) ${paidPct + waitPct}% 100%)`
    : "var(--gh-border)";
  const accounts = l.farmers + l.buyers + l.carriers;
  const pendingShare =
    l.pendingApprovals + l.activeListings
      ? (l.pendingApprovals / (l.pendingApprovals + l.activeListings)) * 100
      : 0;

  const attention: { tone: Tone; icon: ReactNode; label: string; value: number; href: string }[] = [
    {
      tone: "red",
      icon: <AlertIcon />,
      label: "Payments needing a refund",
      value: a.refundsNeeded,
      href: "/admin/payments",
    },
    {
      tone: "orange",
      icon: <MailIcon />,
      label: "Emails that failed to send",
      value: a.failedEmails,
      href: "/admin/emails",
    },
    {
      tone: "grey",
      icon: <UserIcon />,
      label: "Suspended accounts",
      value: l.suspendedUsers,
      href: "/admin/users?status=SUSPENDED",
    },
    {
      tone: "purple",
      icon: <StarIcon />,
      label: "Hidden or removed reviews",
      value: l.hiddenReviews,
      href: "/admin/reviews",
    },
  ];
  const openAttention = attention.filter((x) => x.value > 0);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h1>Overview</h1>
          <p>
            What is happening on GrainHubb <span>{RANGE_PHRASE[o.range]}</span>.
          </p>
        </div>
        <nav className={styles.ranges} aria-label="Time range">
          {RANGES.map((r) => (
            <Link
              key={r.key}
              href={`/admin/dashboard?range=${r.key}`}
              aria-current={o.range === r.key ? "true" : undefined}
              className={`${styles.range} ${o.range === r.key ? styles.rangeOn : ""}`}
            >
              {r.label}
            </Link>
          ))}
        </nav>
      </div>

      <section aria-label="Key figures" className={styles.stats}>
        <StatCard
          tone="purple"
          icon={<CardIcon />}
          value={money(p.salesVolume)}
          label="Sales volume"
          note="From paid orders"
          href="/admin/payments"
        />
        <StatCard
          tone="blue"
          icon={<ListIcon />}
          value={num(p.orders)}
          label="Orders placed"
          note={`${num(p.paidOrders)} paid`}
          href="/admin/orders"
        />
        <StatCard
          tone="green"
          icon={<UsersIcon />}
          value={num(p.newUsers)}
          label="New users"
          note={`${num(accounts)} active accounts`}
          href="/admin/users"
        />
        <StatCard
          tone="gold"
          icon={<LeafIcon />}
          value={num(p.newListings)}
          label="New listings"
          note={`${num(l.activeListings)} live now`}
          href="/admin/listings"
        />
      </section>

      <div className={styles.cols}>
        <div className={styles.colMain}>
          <section className={styles.panel} aria-labelledby="live-title">
            <header className={styles.panelHead}>
              <h2 id="live-title">The marketplace right now</h2>
              <Link href="/admin/listings" className={styles.viewAll}>
                View listings
              </Link>
            </header>
            <div className={styles.minis}>
              <Mini
                icon={<LeafIcon />}
                value={num(l.activeListings)}
                label="Live listings"
                href="/admin/listings?status=ACTIVE"
              />
              <Mini
                icon={<LeafIcon />}
                value={formatBushels(l.availableBushels)}
                label="Bushels available"
                href="/admin/listings"
              />
              <Mini
                icon={<TagIcon />}
                value={num(l.openOffers)}
                label="Open offers"
                href="/admin/offers?status=PENDING"
              />
              <Mini
                icon={<CardIcon />}
                value={num(l.awaitingPayment)}
                label="Awaiting payment"
                href="/admin/orders?status=PENDING_PAYMENT"
              />
              <Mini
                icon={<TruckIcon />}
                value={num(l.activeBids)}
                label="Active carrier bids"
                href="/admin/bids?status=ACTIVE"
              />
              <Mini
                icon={<UserIcon />}
                value={num(l.farmers)}
                label="Farmers"
                href="/admin/users?role=FARMER"
              />
              <Mini
                icon={<UserIcon />}
                value={num(l.buyers)}
                label="Buyers"
                href="/admin/users?role=BUYER"
              />
              <Mini
                icon={<TruckIcon />}
                value={num(l.carriers)}
                label="Trucking companies"
                href="/admin/users?role=TRANSPORT"
              />
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="recent-title">
            <header className={styles.panelHead}>
              <h2 id="recent-title">Recent activity</h2>
              <Link href="/admin/audit" className={styles.viewAll}>
                View audit log
              </Link>
            </header>
            {o.recent.length === 0 ? (
              <p className={styles.none}>Nothing recorded yet.</p>
            ) : (
              <ul className={styles.feed}>
                {o.recent.map((r) => (
                  <li key={r.id}>
                    <div className={styles.feedText}>
                      <b>{humanize(r.action.replace(/[.]/g, "_"))}</b>
                      <span>{r.actorEmail ?? "System"}</span>
                    </div>
                    <time dateTime={new Date(r.createdAt).toISOString()}>{ago(r.createdAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className={styles.colSide} aria-label="Needs attention">
          <section className={styles.panel} aria-labelledby="pending-title">
            <header className={styles.panelHead}>
              <h2 id="pending-title">Pending approval</h2>
            </header>
            <div className={styles.pending}>
              <b>{num(l.pendingApprovals)}</b>
              <div className={styles.pendingRow}>
                <span>Listings awaiting review</span>
                <Link href="/admin/listings?status=PENDING" className={styles.viewAll}>
                  Review
                </Link>
              </div>
              <div
                className={styles.progress}
                role="img"
                aria-label={`${Math.round(pendingShare)} percent of listings are waiting for approval`}
              >
                <i style={{ width: `${Math.max(pendingShare, l.pendingApprovals ? 4 : 0)}%` }} />
              </div>
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="state-title">
            <header className={styles.panelHead}>
              <h2 id="state-title">Orders by status</h2>
            </header>
            <div className={styles.donutRow}>
              <div
                className={styles.donut}
                style={{ background: donut }}
                role="img"
                aria-label={`${os.PAID} paid, ${os.PENDING_PAYMENT} awaiting payment, ${os.CANCELLED} cancelled`}
              >
                <span>{num(orderTotal)}</span>
              </div>
              <ul className={styles.legend}>
                <li>
                  <i style={{ background: "var(--gh-accent)" }} aria-hidden />
                  Paid <b>{num(os.PAID)}</b>
                </li>
                <li>
                  <i style={{ background: "#f2b222" }} aria-hidden />
                  Awaiting <b>{num(os.PENDING_PAYMENT)}</b>
                </li>
                <li>
                  <i style={{ background: "var(--gh-border-3)" }} aria-hidden />
                  Cancelled <b>{num(os.CANCELLED)}</b>
                </li>
              </ul>
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="attn-title">
            <header className={styles.panelHead}>
              <h2 id="attn-title">Needs attention</h2>
            </header>
            {openAttention.length === 0 ? (
              <p className={styles.clear}>
                <CheckCircleIcon /> All clear. Nothing is waiting on you.
              </p>
            ) : (
              <ul className={styles.attn}>
                {openAttention.map((x) => (
                  <li key={x.label}>
                    <Link href={x.href}>
                      <RowTile tone={x.tone} icon={x.icon} title={x.label} />
                      <b>{num(x.value)}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
