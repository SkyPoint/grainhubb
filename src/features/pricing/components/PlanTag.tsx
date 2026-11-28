"use client";

import { Tag } from "antd";
import { formatDate } from "@/lib/format";

/** Short plan label: founding member / subscriber / free plan, with the date it runs to. */
export function PlanTag({
  foundingUntil,
  subscribedUntil,
  founding,
  subscribed,
}: {
  foundingUntil: Date | string | null;
  subscribedUntil: Date | string | null;
  /** Worked out on the server against one clock. */
  founding: boolean;
  subscribed: boolean;
}) {
  return (
    <>
      {subscribed && <Tag color="green">Subscriber to {formatDate(subscribedUntil!)}</Tag>}
      {founding && <Tag color="gold">Founding member to {formatDate(foundingUntil!)}</Tag>}
      {!subscribed && !founding && (
        <Tag>{foundingUntil || subscribedUntil ? "Expired" : "No subscription"}</Tag>
      )}
    </>
  );
}
