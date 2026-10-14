"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, Badge, Button, Dropdown, Grid, Layout, Menu, Tag, Typography } from "antd";
import {
  AuditOutlined,
  BellOutlined,
  CarOutlined,
  DashboardOutlined,
  DollarOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  MailOutlined,
  StarOutlined,
  TeamOutlined,
  ShoppingCartOutlined,
  LogoutOutlined,
  MenuOutlined,
  ShopOutlined,
  UnorderedListOutlined,
  UserOutlined,
} from "@ant-design/icons";
import type { UserRole } from "@/lib/constants/enums";
import { ROLE_LABEL } from "@/lib/permissions/roles";
import { logoutAction } from "@/features/auth/actions";
import { NAV_ITEMS, type NavIcon, type NavItem } from "./nav-config";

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

export function AppShell({ user, extraNav = [], unread = 0, children }: AppShellProps) {
  const pathname = usePathname();
  const screens = Grid.useBreakpoint();
  const isMobile = screens.lg === false;
  // Desktop: always-visible sidebar. Mobile: overlay drawer opened from the header.
  const [mobileOpen, setMobileOpen] = useState(false);
  const collapsed = isMobile ? !mobileOpen : false;
  const items = [...NAV_ITEMS[user.role], ...extraNav];
  const selected = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));

  return (
    <Layout style={{ minHeight: "100vh", background: "var(--gh-bg)" }}>
      <Layout.Sider
        breakpoint="lg"
        collapsedWidth={0}
        trigger={null}
        collapsed={collapsed}
        width={236}
        theme="dark"
        style={
          isMobile
            ? { position: "fixed", insetBlock: 0, left: 0, zIndex: 100, overflowY: "auto" }
            : { overflowY: "auto", maxHeight: "100vh", position: "sticky", top: 0 }
        }
      >
        <div style={{ padding: "20px 16px 12px", textAlign: "center" }}>
          <Image
            src="/brand/logo-white.png"
            alt="GrainHubb"
            width={150}
            height={100}
            priority
            style={{ width: 150, height: "auto" }}
          />
        </div>
        <Menu
          theme="dark"
          mode="inline"
          onClick={() => setMobileOpen(false)}
          selectedKeys={selected ? [selected.key] : []}
          items={items.map((i) => ({
            key: i.key,
            icon: ICONS[i.icon],
            label: <Link href={i.href}>{i.label}</Link>,
          }))}
        />
      </Layout.Sider>

      <Layout>
        <Layout.Header
          style={{
            background: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "0 16px",
            borderBottom: "1px solid #e6efe7",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {isMobile && (
              <Button
                aria-label="Open menu"
                type="text"
                icon={<MenuOutlined />}
                onClick={() => setMobileOpen((o) => !o)}
              />
            )}
            {!isMobile && (
              <Tag color="green" style={{ margin: 0 }}>
                {ROLE_LABEL[user.role]}
              </Tag>
            )}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Link
              href="/account/notifications"
              aria-label={`Notifications (${unread} unread)`}
              data-testid="notification-bell"
            >
              <Badge count={unread} size="small" overflowCount={99}>
                <BellOutlined style={{ fontSize: 20, color: "#0F2E23" }} />
              </Badge>
            </Link>
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  {
                    key: "profile",
                    icon: <UserOutlined />,
                    label: <Link href="/account/profile">Profile</Link>,
                  },
                  { type: "divider" },
                  {
                    key: "logout",
                    icon: <LogoutOutlined />,
                    label: "Sign out",
                    onClick: () => void logoutAction(),
                  },
                ],
              }}
            >
              <span style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
                <Avatar style={{ background: "#2E7D32" }} icon={<UserOutlined />} />
                <Typography.Text style={{ maxWidth: isMobile ? 130 : 180 }} ellipsis>
                  {user.email}
                </Typography.Text>
              </span>
            </Dropdown>
          </span>
        </Layout.Header>

        <Layout.Content
          style={{ padding: "24px 16px", maxWidth: 1200, width: "100%", margin: "0 auto" }}
        >
          {children}
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
