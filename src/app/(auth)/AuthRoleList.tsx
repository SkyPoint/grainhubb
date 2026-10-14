"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { LeafIcon, TagIcon, TruckIcon } from "@/components/ui/icons";
import styles from "./auth.module.css";

const ROLES: { key: string; icon: ReactNode; title: string; text: string }[] = [
  {
    key: "farmer",
    icon: <LeafIcon />,
    title: "Farmers",
    text: "List your grain and set your price",
  },
  {
    key: "buyer",
    icon: <TagIcon />,
    title: "Buyers",
    text: "Buy at the asking price or make an offer",
  },
  {
    key: "carrier",
    icon: <TruckIcon />,
    title: "Truckers",
    text: "Bid on loads that need hauling",
  },
];

/**
 * The role list in the photo panel. Each item opens signup with that role selected; on the signup
 * page it also shows which role is currently chosen. The form itself reads the same ?role= value.
 */
export function AuthRoleList() {
  const pathname = usePathname();
  const params = useSearchParams();
  const onRegister = pathname.startsWith("/register");
  const current = params.get("role")?.toLowerCase() ?? "buyer";

  return (
    <ul className={styles.roles} aria-label={onRegister ? "Choose your role" : "Join as"}>
      {ROLES.map((r) => {
        const selected = onRegister && current === r.key;
        return (
          <li key={r.key}>
            <Link
              href={`/register?role=${r.key}`}
              replace={onRegister}
              scroll={false}
              className={`${styles.roleLink} ${selected ? styles.roleSelected : ""}`}
              aria-current={selected ? "true" : undefined}
            >
              <span className={styles.roleIcon}>{r.icon}</span>
              <span className={styles.roleCopy}>
                <b>{r.title}</b>
                <span>{r.text}</span>
              </span>
              <span className={styles.roleCheck} aria-hidden>
                {selected ? "Selected" : onRegister ? "Choose" : "Join"}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
