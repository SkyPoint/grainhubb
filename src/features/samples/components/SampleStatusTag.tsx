import { Tag } from "antd";
import type { SampleStatus } from "@/lib/constants/enums";

const META: Record<SampleStatus, { label: string; color: string }> = {
  REQUESTED: { label: "Kit requested", color: "default" },
  SHIPPED: { label: "Shipped", color: "blue" },
  RECEIVED: { label: "Received", color: "cyan" },
  TESTED: { label: "Tested (in review)", color: "gold" },
  PUBLISHED: { label: "Results posted", color: "green" },
  REJECTED: { label: "Rejected", color: "red" },
};

export function SampleStatusTag({ status }: { status: SampleStatus }) {
  const m = META[status];
  return <Tag color={m.color}>{m.label}</Tag>;
}
