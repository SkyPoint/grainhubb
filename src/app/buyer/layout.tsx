import type { ReactNode } from "react";
import { RoleLayout } from "@/components/navigation/RoleLayout";

export default function BuyerLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="BUYER">{children}</RoleLayout>;
}
