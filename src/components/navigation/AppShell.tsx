"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dropdown } from "antd";
import {
  AuditOutlined,
  BellOutlined,
  CarOutlined,
  DashboardOutlined,
  DollarOutlined,
  DownOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  LogoutOutlined,
  MailOutlined,
  MenuOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  StarOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  UserOutlined,
} from "@ant-design/icons";
import type { UserRole } from "@/lib/constants/enums";
import { ROLE_LABEL } from "@/lib/permissions/roles";
import { logoutAction } from "@/features/auth/actions";
import { NAV_ITEMS, type NavIcon, type NavItem } from "./nav-config";
import styles from "./shell.module.css";

const ICONS: Record<NavIcon, ReactNode> = {
  dashboard: <DashboardOutlined />,
  user: <UserOutlined />,
  listings: <UnorderedListOutlined />,
  market: <ShopOutlined />,
  loads: <CarOutlined />,
  bids: <DollarOutlined />,
  orders: <ShoppingCartOutlined />,
  offers: <FileTextOutlined />,
  lab: <ExperimentOutlined />,
  users: <TeamOutlined />,
  reviews: <StarOutlined />,
  mail: <MailOutlined />,
  audit: <AuditOutlined />,
};

interface AppShellProps {
  user: { email: string; role: UserRole };
  extraNav?: NavItem[];
  unread?: number;
  children: ReactNode;
}

const DESKTOP = "(min-width: 992px)";
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(DESKTOP);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
/** Server and first client render assume desktop so markup matches; CSS does the real layout. */
const useIsDesktop = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );

const noopSubscribe = () => () => {};
/** Today's date, rendered only in the browser so server and client time zones can never disagree. */
const useToday = () =>
  useSyncExternalStore(
    noopSubscribe,
    () =>
      new Date().toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    () => "",
  );
/** "admin@grainhubb.local" becomes "Admin"; the shell has no real name to show. */
function displayName(email: string) {
  const first = email.split("@")[0].split(/[._-]/)[0] || "there";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export function AppShell({ user, extraNav = [], unread = 0, children }: AppShellProps) {
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const today = useToday();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const items = [...NAV_ITEMS[user.role], ...extraNav];
  const active = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const groups = items.reduce<{ name: string; items: NavItem[] }[]>((acc, i) => {
    const g = acc.find((x) => x.name === i.group);
    if (g) g.items.push(i);
    else acc.push({ name: i.group, items: [i] });
    return acc;
  }, []);
  const name = displayName(user.email);
  const navOpen = isDesktop ? !hidden : drawerOpen;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const toggle = () => (isDesktop ? setHidden((v) => !v) : setDrawerOpen((v) => !v));

  return (
    <div
      className={styles.root}
      data-hidden={hidden || undefined}
      data-open={drawerOpen || undefined}
    >
      <aside id="app-sidebar" className={styles.sidebar} aria-label="Sidebar">
        <div className={styles.brand}>
          <Image src="/brand/logo-white.png" alt="GrainHubb" width={112} height={75} priority />
        </div>

        <nav aria-label="Main" className={styles.nav}>
          {groups.map((g) => (
            <div key={g.name} className={styles.group}>
              <p className={styles.groupLabel}>{g.name}</p>
              {g.items.map((i) => (
                <Link
                  key={i.key}
                  href={i.href}
                  className={`${styles.link} ${active?.key === i.key ? styles.linkActive : ""}`}
                  aria-current={active?.key === i.key ? "page" : undefined}
                  onClick={() => setDrawerOpen(false)}
                >
                  <span className={styles.linkIcon}>{ICONS[i.icon]}</span>
                  {i.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <Link
          href="/account/profile"
          className={styles.userCard}
          onClick={() => setDrawerOpen(false)}
        >
          <span className={styles.initials}>{name.slice(0, 2).toUpperCase()}</span>
          <span className={styles.userText}>
            <b>{name}</b>
            <span>{ROLE_LABEL[user.role]}</span>
          </span>
        </Link>
      </aside>

      {drawerOpen && (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="Close menu"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.topLeft}>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label={navOpen ? "Close menu" : "Open menu"}
              aria-expanded={navOpen}
              aria-controls="app-sidebar"
              onClick={toggle}
            >
              <MenuOutlined />
            </button>
            <div className={styles.greeting}>
              <strong>Hello, {name}</strong>
              <span suppressHydrationWarning>{today || " "}</span>
            </div>
          </div>

          <div className={styles.topRight}>
            <Link
              href="/account/notifications"
              className={styles.iconBtn}
              aria-label={`Notifications (${unread} unread)`}
              data-testid="notification-bell"
            >
              <BellOutlined />
              {unread > 0 && (
                <span className={styles.badge} aria-hidden>
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              menu={{
                items: [
                  {
                    key: "who",
                    disabled: true,
                    label: (
                      <span style={{ display: "block", lineHeight: 1.3 }}>
                        <strong style={{ display: "block", color: "#0F2E23" }}>
                          {ROLE_LABEL[user.role]}
                        </strong>
                        <span style={{ fontSize: 12, color: "#4a5a52" }}>{user.email}</span>
                      </span>
                    ),
                  },
                  { type: "divider" },
                  {
                    key: "profile",
                    icon: <UserOutlined />,
                    label: <Link href="/account/profile">Profile</Link>,
                  },
                  {
                    key: "logout",
                    icon: <LogoutOutlined />,
                    label: "Sign out",
                    onClick: () => void logoutAction(),
                  },
                ],
              }}
            >
              <button type="button" className={styles.chip} aria-label="Account menu">
                <span className={styles.initials}>{name.slice(0, 2).toUpperCase()}</span>
                <span className={styles.chipText}>
                  <b>{name}</b>
                  <span>{ROLE_LABEL[user.role]}</span>
                </span>
                <DownOutlined className={styles.chipCaret} />
              </button>
            </Dropdown>
          </div>
        </header>

        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}
