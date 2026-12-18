"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dropdown } from "antd";
import {
  AuditOutlined,
  ContactsOutlined,
  EnvironmentOutlined,
  FlagOutlined,
  QuestionCircleOutlined,
  SafetyOutlined,
  BellOutlined,
  CarOutlined,
  DashboardOutlined,
  DollarOutlined,
  DownOutlined,
  GlobalOutlined,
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
import { ROLE_HOME, ROLE_LABEL } from "@/lib/permissions/roles";
import { logoutAction } from "@/features/auth/actions";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { Bone } from "@/components/ui/Skeletons";
import { imageUrl } from "@/lib/media";
import { NAV_ITEMS, SITE_NAV_ITEM, type NavIcon, type NavItem } from "./nav-config";
import { HomeHrefContext } from "./shell-context";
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
  site: <GlobalOutlined />,
  map: <EnvironmentOutlined />,
  help: <QuestionCircleOutlined />,
  samples: <ExperimentOutlined />,
  reports: <FlagOutlined />,
  prospects: <ContactsOutlined />,
};

interface AppShellProps {
  user: { email: string; role: UserRole; avatarUrl?: string | null };
  extraNav?: NavItem[];
  unread?: number;
  /** Shown while the session loads: the real sidebar with placeholder name and date. */
  pending?: boolean;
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

/** The signed-in user's picture, or their initials, in the sidebar card and account chip. */
function UserBadge({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  return (
    <span className={styles.initials} data-testid="shell-avatar">
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl(avatarUrl, "avatar")} alt="" className={styles.initialsImg} />
      ) : (
        name.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}

export function AppShell({
  user,
  extraNav = [],
  unread = 0,
  pending = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const today = useToday();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const items = [...NAV_ITEMS[user.role], ...extraNav, SITE_NAV_ITEM];
  const active = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const groups = items.reduce<{ name: string; items: NavItem[] }[]>((acc, i) => {
    const g = acc.find((x) => x.name === i.group);
    if (g) g.items.push(i);
    else acc.push({ name: i.group, items: [i] });
    return acc;
  }, []);
  const name = pending ? "" : displayName(user.email);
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
          <Link href="/" aria-label="GrainHubb website">
            <Image
              src="/brand/logo-color.png"
              unoptimized
              alt="GrainHubb"
              width={128}
              height={87}
              priority
            />
          </Link>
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
          <UserBadge name={name} avatarUrl={user.avatarUrl} />
          <span className={styles.userText}>
            <b>{pending ? <Bone w={80} h={13} /> : name}</b>
            <span>{ROLE_LABEL[user.role]}</span>
          </span>
        </Link>
      </aside>

      <button
        type="button"
        className={styles.backdrop}
        aria-label="Close menu"
        tabIndex={drawerOpen ? 0 : -1}
        aria-hidden={!drawerOpen}
        onClick={() => setDrawerOpen(false)}
      />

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
              // While the session loads this shell is replaced a moment later, so a menu opened now
              // would vanish. The real button takes over as soon as the page is ready.
              disabled={pending}
            >
              <MenuOutlined />
            </button>
            <div className={styles.greeting}>
              {pending ? (
                <>
                  <Bone w={120} h={14} />
                  <Bone w={170} h={11} style={{ marginTop: 6 }} />
                </>
              ) : (
                <>
                  <strong>Hello, {name}</strong>
                  <span suppressHydrationWarning>{today || " "}</span>
                </>
              )}
            </div>
          </div>

          <div className={styles.topRight}>
            <ThemeToggle />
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
              disabled={pending}
              trigger={["click"]}
              placement="bottomRight"
              menu={{
                items: [
                  {
                    key: "who",
                    disabled: true,
                    label: (
                      <span style={{ display: "block", lineHeight: 1.3 }}>
                        <strong className={styles.whoName}>{ROLE_LABEL[user.role]}</strong>
                        <span className={styles.whoMail}>{user.email}</span>
                      </span>
                    ),
                  },
                  { type: "divider" },
                  {
                    key: "site",
                    icon: <GlobalOutlined />,
                    label: <Link href="/">Visit website</Link>,
                  },
                  {
                    key: "profile",
                    icon: <UserOutlined />,
                    label: <Link href="/account/profile">Profile</Link>,
                  },
                  {
                    key: "terms",
                    icon: <FileTextOutlined />,
                    label: <Link href="/terms">Terms &amp; Conditions</Link>,
                  },
                  {
                    key: "privacy",
                    icon: <SafetyOutlined />,
                    label: <Link href="/privacy">Privacy Policy</Link>,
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
              <button
                type="button"
                className={styles.chip}
                aria-label="Account menu"
                disabled={pending}
              >
                <UserBadge name={name} avatarUrl={user.avatarUrl} />
                <span className={styles.chipText}>
                  <b>{pending ? <Bone w={64} h={12} /> : name}</b>
                  <span>{ROLE_LABEL[user.role]}</span>
                </span>
                <DownOutlined className={styles.chipCaret} />
              </button>
            </Dropdown>
          </div>
        </header>

        <main key={pathname} className={styles.content}>
          <HomeHrefContext.Provider value={ROLE_HOME[user.role]}>
            {children}
          </HomeHrefContext.Provider>
        </main>
      </div>
    </div>
  );
}
