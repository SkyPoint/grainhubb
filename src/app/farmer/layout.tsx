import type { ReactNode } from "react";
import { RoleLayout } from "@/components/navigation/RoleLayout";

export default function FarmerLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="FARMER">{children}</RoleLayout>;
}
