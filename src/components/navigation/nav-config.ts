import type { UserRole } from "@/lib/constants/enums";
import { ROLE_HOME } from "@/lib/permissions/roles";

export type NavIcon =
  | "dashboard"
  | "user"
  | "users"
  | "listings"
  | "market"
  | "loads"
  | "bids"
  | "orders"
  | "offers"
  | "lab"
  | "reviews"
  | "mail"
  | "audit"
  | "site"
  | "map"
  | "help"
  | "samples"
  | "reports"
  | "prospects";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: NavIcon;
  /** Section label shown above the item in the sidebar. */
  group: string;
}

/** Same for every role: leads to the public website. Never highlighted as the active page. */
export const SITE_NAV_ITEM: NavItem = {
  key: "site",
  label: "Visit website",
  href: "/",
  icon: "site",
  group: "Website",
};

const COMMUNITY: NavItem[] = [
  { key: "map", label: "Map", href: "/map", icon: "map", group: "Community" },
  { key: "help", label: "How it works", href: "/help", icon: "help", group: "Community" },
];

/** Only routes that exist are listed; later phases append Listings, Offers, Orders, Bids... */
export const NAV_ITEMS: Record<UserRole, NavItem[]> = {
  FARMER: [
    {
      key: "dashboard",
      label: "Dashboard",
      href: ROLE_HOME.FARMER,
      icon: "dashboard",
      group: "Overview",
    },
    {
      key: "listings",
      label: "My listings",
      href: "/farmer/listings",
      icon: "listings",
      group: "Selling",
    },
    { key: "offers", label: "Offers", href: "/farmer/offers", icon: "offers", group: "Selling" },
    { key: "orders", label: "Orders", href: "/farmer/orders", icon: "orders", group: "Selling" },
    ...COMMUNITY,
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user", group: "Account" },
  ],
  BUYER: [
    {
      key: "dashboard",
      label: "Dashboard",
      href: ROLE_HOME.BUYER,
      icon: "dashboard",
      group: "Overview",
    },
    {
      key: "marketplace",
      label: "Marketplace",
      href: "/buyer/marketplace",
      icon: "market",
      group: "Buying",
    },
    { key: "offers", label: "My offers", href: "/buyer/offers", icon: "offers", group: "Buying" },
    { key: "orders", label: "My orders", href: "/buyer/orders", icon: "orders", group: "Buying" },
    {
      key: "freight",
      label: "Freight quotes",
      href: "/buyer/freight",
      icon: "loads",
      group: "Buying",
    },
    ...COMMUNITY,
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user", group: "Account" },
  ],
  TRANSPORT: [
    {
      key: "dashboard",
      label: "Dashboard",
      href: ROLE_HOME.TRANSPORT,
      icon: "dashboard",
      group: "Overview",
    },
    {
      key: "loads",
      label: "Available loads",
      href: "/transport/freight",
      icon: "loads",
      group: "Hauling",
    },
    { key: "bids", label: "My bids", href: "/transport/bids", icon: "bids", group: "Hauling" },
    {
      key: "awarded",
      label: "Awarded loads",
      href: "/transport/loads",
      icon: "orders",
      group: "Hauling",
    },
    ...COMMUNITY,
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user", group: "Account" },
  ],
  ADMIN: [
    {
      key: "dashboard",
      label: "Dashboard",
      href: ROLE_HOME.ADMIN,
      icon: "dashboard",
      group: "Overview",
    },
    { key: "users", label: "Users", href: "/admin/users", icon: "users", group: "Marketplace" },
    {
      key: "listings",
      label: "Listings",
      href: "/admin/listings",
      icon: "listings",
      group: "Marketplace",
    },
    { key: "orders", label: "Orders", href: "/admin/orders", icon: "orders", group: "Marketplace" },
    { key: "offers", label: "Offers", href: "/admin/offers", icon: "offers", group: "Marketplace" },
    { key: "bids", label: "Bids", href: "/admin/bids", icon: "bids", group: "Marketplace" },
    {
      key: "reviews",
      label: "Reviews",
      href: "/admin/reviews",
      icon: "reviews",
      group: "Marketplace",
    },
    {
      key: "reports",
      label: "Reports",
      href: "/admin/reports",
      icon: "reports",
      group: "Marketplace",
    },
    {
      key: "prospects",
      label: "Outreach tracker",
      href: "/admin/prospects",
      icon: "prospects",
      group: "Marketplace",
    },
    ...COMMUNITY,
    {
      key: "payments",
      label: "Payments",
      href: "/admin/payments",
      icon: "market",
      group: "Money & safety",
    },
    {
      key: "settings",
      label: "Pricing",
      href: "/admin/settings",
      icon: "market",
      group: "Money & safety",
    },
    {
      key: "emails",
      label: "Failed emails",
      href: "/admin/emails",
      icon: "mail",
      group: "Money & safety",
    },
    {
      key: "audit",
      label: "Audit log",
      href: "/admin/audit",
      icon: "audit",
      group: "Money & safety",
    },
    { key: "profile", label: "Account", href: "/account/profile", icon: "user", group: "Account" },
  ],
};

/** Shown only when the Inventory Lab is enabled (never in production by default). */
export const LAB_NAV_ITEM: NavItem = {
  key: "lab",
  label: "Inventory lab",
  href: "/admin/lab",
  icon: "lab",
  group: "Money & safety",
};

/**
 * Sample kits, shown only while an administrator has them switched on (Settings; off by default).
 * Appended to the role's items; the sidebar files it under its group.
 */
export const SAMPLES_NAV_ITEM: Partial<Record<UserRole, NavItem>> = {
  FARMER: {
    key: "samples",
    label: "Sample kits",
    href: "/farmer/samples",
    icon: "samples",
    group: "Selling",
  },
  ADMIN: {
    key: "samples",
    label: "Sample kits",
    href: "/admin/samples",
    icon: "samples",
    group: "Marketplace",
  },
};
