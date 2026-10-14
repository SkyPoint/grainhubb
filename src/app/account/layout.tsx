import type { ReactNode } from "react";
import { AnyRoleLayout } from "@/components/navigation/RoleLayout";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return <AnyRoleLayout>{children}</AnyRoleLayout>;
}
