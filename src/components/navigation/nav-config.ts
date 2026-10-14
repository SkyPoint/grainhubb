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
  | "audit";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: NavIcon;
}

/** Only routes that exist are listed; later phases append Listings, Offers, Orders, Bids... */
export const NAV_ITEMS: Record<UserRole, NavItem[]> = {
  FARMER: [
    { key: "dashboard", label: "Dashboard", href: ROLE_HOME.FARMER, icon: "dashboard" },
    { key: "listings", label: "My listings", href: "/farmer/listings", icon: "listings" },
    { key: "offers", label: "Offers", href: "/farmer/offers", icon: "offers" },
    { key: "orders", label: "Orders", href: "/farmer/orders", icon: "orders" },
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user" },
  ],
  BUYER: [
    { key: "dashboard", label: "Dashboard", href: ROLE_HOME.BUYER, icon: "dashboard" },
    { key: "marketplace", label: "Marketplace", href: "/buyer/marketplace", icon: "market" },
    { key: "offers", label: "My offers", href: "/buyer/offers", icon: "offers" },
    { key: "orders", label: "My orders", href: "/buyer/orders", icon: "orders" },
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user" },
  ],
  TRANSPORT: [
    { key: "dashboard", label: "Dashboard", href: ROLE_HOME.TRANSPORT, icon: "dashboard" },
    { key: "loads", label: "Available loads", href: "/transport/listings", icon: "loads" },
    { key: "bids", label: "My bids", href: "/transport/bids", icon: "bids" },
    { key: "awarded", label: "Awarded loads", href: "/transport/loads", icon: "orders" },
    { key: "profile", label: "Profile", href: "/account/profile", icon: "user" },
  ],
  ADMIN: [
    { key: "dashboard", label: "Dashboard", href: ROLE_HOME.ADMIN, icon: "dashboard" },
    { key: "users", label: "Users", href: "/admin/users", icon: "users" },
    { key: "listings", label: "Listings", href: "/admin/listings", icon: "listings" },
    { key: "orders", label: "Orders", href: "/admin/orders", icon: "orders" },
    { key: "offers", label: "Offers", href: "/admin/offers", icon: "offers" },
    { key: "bids", label: "Bids", href: "/admin/bids", icon: "bids" },
    { key: "reviews", label: "Reviews", href: "/admin/reviews", icon: "reviews" },
    { key: "payments", label: "Payments", href: "/admin/payments", icon: "market" },
    { key: "emails", label: "Failed emails", href: "/admin/emails", icon: "mail" },
    { key: "audit", label: "Audit log", href: "/admin/audit", icon: "audit" },
    { key: "profile", label: "Account", href: "/account/profile", icon: "user" },
  ],
};

/** Shown only when the Inventory Lab is enabled (never in production by default). */
export const LAB_NAV_ITEM: NavItem = {
  key: "lab",
  label: "Inventory lab",
  href: "/admin/lab",
  icon: "lab",
};
