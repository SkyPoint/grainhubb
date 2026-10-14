import type { ReactNode } from "react";
import { RoleLayout } from "@/components/navigation/RoleLayout";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="ADMIN">{children}</RoleLayout>;
}
