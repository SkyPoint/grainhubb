import type { UserRole } from "../constants/enums";

export const ROLE_HOME: Record<UserRole, string> = {
  FARMER: "/farmer/dashboard",
  BUYER: "/buyer/dashboard",
  TRANSPORT: "/transport/dashboard",
  ADMIN: "/admin/dashboard",
};

export const ROLE_PREFIX: Record<UserRole, string> = {
  FARMER: "/farmer",
  BUYER: "/buyer",
  TRANSPORT: "/transport",
  ADMIN: "/admin",
};

export const ROLE_LABEL: Record<UserRole, string> = {
  FARMER: "Farmer / Seller",
  BUYER: "Buyer",
  TRANSPORT: "Transportation Company",
  ADMIN: "Administrator",
};

/** Short role name for compact buttons. */
export const ROLE_SHORT: Record<UserRole, string> = {
  FARMER: "Farmer",
  BUYER: "Buyer",
  TRANSPORT: "Carrier",
  ADMIN: "Admin",
};

/** Label for the "go to my dashboard" buttons on the public website. */
export const ROLE_DASHBOARD_LABEL: Record<UserRole, string> = {
  FARMER: "Farmer dashboard",
  BUYER: "Buyer dashboard",
  TRANSPORT: "Carrier dashboard",
  ADMIN: "Admin dashboard",
};

/** Roles that can self-register publicly. Admins are created by seed/CLI only. */
export const SELF_REGISTER_ROLES = [
  "FARMER",
  "BUYER",
  "TRANSPORT",
] as const satisfies readonly UserRole[];

/** Which role owns a URL path (null for shared routes like /account or /api). */
export function roleForPath(pathname: string): UserRole | null {
  for (const role of Object.keys(ROLE_PREFIX) as UserRole[]) {
    const prefix = ROLE_PREFIX[role];
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return role;
  }
  return null;
}

export const canAccessPath = (role: UserRole, pathname: string): boolean => {
  const owner = roleForPath(pathname);
  return owner === null || owner === role;
};
