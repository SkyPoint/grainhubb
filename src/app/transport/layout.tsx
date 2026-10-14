import type { ReactNode } from "react";
import { RoleLayout } from "@/components/navigation/RoleLayout";

export default function TransportLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="TRANSPORT">{children}</RoleLayout>;
}
