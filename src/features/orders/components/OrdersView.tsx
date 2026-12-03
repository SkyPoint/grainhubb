"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Empty, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag, humanize } from "@/components/ui/StatusTag";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/constants/enums";
import { formatDate, formatQtyFor } from "@/lib/format";
import { hideBelow } from "@/components/ui/table-columns";

export interface OrderRowView {
  order: {
    id: string;
    orderNumber: number | null;
    purchasedQuantity: string;
    checkoutTotal: string;
    commodityTotal: string;
    orderStatus: OrderStatus;
    paymentStatus: string;
    createdAt: Date;
  };
  listing: { commodityType: string; gradeQuality: string };
  party: string;
}

interface Props {
  role: "buyer" | "farmer";
  rows: OrderRowView[];
  total: number;
  page: number;
  pageSize: number;
  status?: OrderStatus;
  counts: Record<OrderStatus, number>;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function OrdersView({ role, rows, total, page, pageSize, status, counts }: Props) {
  const router = useRouter();
  const base = `/${role}/orders`;

  function go(next: { status?: string; page?: number }) {
    const params = new URLSearchParams();
    const st = "status" in next ? next.status : status;
    if (st) params.set("status", st);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `${base}?${qs}` : base);
  }

  const columns: ColumnsType<OrderRowView> = [
    {
      title: "Order",
      render: (_: unknown, r) => (
        <Link href={`${base}/${r.order.id}`}>
          <strong>GH-{r.order.orderNumber}</strong>
        </Link>
      ),
    },
    {
      title: "Grain",
      render: (_: unknown, r) => (
        <div>
          {r.listing.commodityType}
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>{r.listing.gradeQuality}</div>
        </div>
      ),
    },
    { title: role === "buyer" ? "Seller" : "Buyer", dataIndex: "party", ...hideBelow("md") },
    {
      title: "Quantity",
      ...hideBelow("sm"),
      render: (_: unknown, r) => formatQtyFor(r.listing.commodityType, r.order.purchasedQuantity),
    },
    { title: "Total", render: (_: unknown, r) => <strong>{usd(r.order.checkoutTotal)}</strong> },
    { title: "Order", render: (_: unknown, r) => <StatusTag status={r.order.orderStatus} /> },
    {
      title: "Payment",
      ...hideBelow("lg"),
      render: (_: unknown, r) => <StatusTag status={r.order.paymentStatus} />,
    },
    {
      title: "Created",
      ...hideBelow("lg"),
      render: (_: unknown, r) => formatDate(r.order.createdAt),
    },
    {
      title: "Actions",
      key: "a",
      align: "right",
      render: (_: unknown, r) => (
        <Link href={`${base}/${r.order.id}`}>
          <Button size="small">View</Button>
        </Link>
      ),
    },
  ];

  const all = ORDER_STATUSES.reduce((n, s) => n + counts[s], 0);

  return (
    <>
      <PageHeader
        title={role === "buyer" ? "My orders" : "Orders"}
        subtitle={
          role === "buyer" ? "Your purchases and their progress." : "Paid purchases of your grain."
        }
      />
      {/* Farmers only ever see paid orders, so status tabs are for the buyer's own list. */}
      {role === "buyer" && (
        <Tabs
          activeKey={status ?? "ALL"}
          onChange={(k) => go({ status: k === "ALL" ? undefined : k, page: 1 })}
          items={[
            { key: "ALL", label: `All (${all})` },
            ...ORDER_STATUSES.map((s) => ({ key: s, label: `${humanize(s)} (${counts[s]})` })),
          ]}
        />
      )}
      <Table<OrderRowView>
        rowKey={(r) => r.order.id}
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty description={role === "buyer" ? "No orders yet" : "No paid orders yet"}>
              {role === "buyer" && (
                <Link href="/buyer/marketplace">
                  <Button type="primary">Browse the marketplace</Button>
                </Link>
              )}
            </Empty>
          ),
        }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (p) => go({ page: p }),
        }}
      />
    </>
  );
}
