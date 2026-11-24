import type { ReactNode } from "react";
import { AnyRoleLayout } from "@/components/navigation/RoleLayout";

/** Pages every signed-in role shares (discussion, messages, map) render in that role's shell. */
export default function SharedLayout({ children }: { children: ReactNode }) {
  return <AnyRoleLayout>{children}</AnyRoleLayout>;
}
