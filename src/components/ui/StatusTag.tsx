import { Tag } from "antd";

const COLORS: Record<string, string> = {
  ACTIVE: "green",
  SUCCEEDED: "green",
  COMPLETED: "green",
  DELIVERED: "green",
  ACCEPTED: "green",
  VISIBLE: "green",
  PENDING: "gold",
  PENDING_PAYMENT: "gold",
  PARTIALLY_SOLD: "blue",
  SCHEDULED: "blue",
  PICKED_UP: "cyan",
  IN_TRANSIT: "geekblue",
  PAID: "green",
  SOLD: "purple",
  SELECTED: "purple",
  DECLINED: "red",
  FAILED: "red",
  SUSPENDED: "red",
  CANCELLED: "default",
  WITHDRAWN: "default",
  NOT_SELECTED: "default",
  EXPIRED: "default",
  HIDDEN: "default",
  REMOVED: "red",
};

export const humanize = (s: string) =>
  s
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** One consistent status badge for every entity status in the product. */
export function StatusTag({ status }: { status: string }) {
  return <Tag color={COLORS[status] ?? "default"}>{humanize(status)}</Tag>;
}
