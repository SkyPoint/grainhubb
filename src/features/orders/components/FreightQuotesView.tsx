"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Empty, Pagination, Table, Tabs, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { RatingStars } from "@/components/ui/RatingStars";
import { formatDate, formatQtyFor } from "@/lib/format";
import type {
  BuyerFreightLoad,
  BuyerFreightQuote,
  FreightQuotesView as View,
} from "@/server/services/transport-selection";
import { ChooseCarrierButton } from "./ChooseCarrierButton";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const place = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ");

const VIEWS: { key: View; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Awaiting your choice" },
  { key: "chosen", label: "Carrier chosen" },
];

interface Props {
  rows: BuyerFreightLoad[];
  total: number;
  page: number;
  pageSize: number;
  view: View;
  counts: Record<View, number>;
  notRequested: number;
}

function QuotesTable({ load }: { load: BuyerFreightLoad }) {
  const open = !load.selectedBidId;
  const columns: ColumnsType<BuyerFreightQuote> = [
    {
      title: "Transportation company",
      render: (_: unknown, q) => (
        <div>
          <strong>{q.companyName}</strong>
          <div>
            <RatingStars average={q.rating.average} count={q.rating.count} />
          </div>
        </div>
      ),
    },
    { title: "Quote", render: (_: unknown, q) => <strong>{usd(q.quotedAmount)}</strong> },
    {
      title: "Notes",
      responsive: ["md"],
      render: (_: unknown, q) => q.notes || "-",
    },
    {
      title: "Received",
      responsive: ["lg"],
      render: (_: unknown, q) => formatDate(q.createdAt),
    },
    {
      title: "",
      key: "a",
      align: "right",
      render: (_: unknown, q) =>
        q.status === "SELECTED" ? (
          <Tag color="purple">Chosen</Tag>
        ) : q.status === "NOT_SELECTED" ? (
          <Tag>Not chosen</Tag>
        ) : open ? (
          <ChooseCarrierButton orderId={load.orderId} bidId={q.bidId} companyName={q.companyName} />
        ) : null,
    },
  ];
  return (
    <Table<BuyerFreightQuote>
      rowKey="bidId"
      size="small"
      columns={columns}
      dataSource={load.quotes}
      pagination={false}
      scroll={{ x: "max-content" }}
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Waiting for quotes. Carriers have been told about this load."
          />
        ),
      }}
    />
  );
}

/**
 * Every paid load the buyer sent out for freight quotes, with all quotes on each, so carriers can
 * be compared across orders. Choosing is final and can be done here or on the order page.
 */
export function FreightQuotesView({
  rows,
  total,
  page,
  pageSize,
  view,
  counts,
  notRequested,
}: Props) {
  const router = useRouter();

  function go(next: { view?: View; page?: number }) {
    const params = new URLSearchParams();
    const v = next.view ?? view;
    if (v !== "all") params.set("view", v);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `/buyer/freight?${qs}` : "/buyer/freight");
  }

  return (
    <>
      <PageHeader
        title="Freight quotes"
        subtitle="Quotes from transportation companies for your paid loads. Transportation is paid directly to the carrier, never through GrainHubb."
      />
      {notRequested > 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={`${notRequested} paid ${notRequested === 1 ? "order has" : "orders have"} no freight request yet.`}
          description="Open the order and enter where the grain is going to get quotes, or skip it if you use your own carrier."
          action={
            <Link href="/buyer/orders?status=PAID">
              <Button size="small">Paid orders</Button>
            </Link>
          }
        />
      )}
      <Tabs
        activeKey={view}
        onChange={(k) => go({ view: k as View, page: 1 })}
        items={VIEWS.map((v) => ({ key: v.key, label: `${v.label} (${counts[v.key]})` }))}
      />
      {rows.length === 0 ? (
        <Empty
          description={
            view === "open"
              ? "Nothing waiting for your choice"
              : "No freight requests yet. After you pay for an order, request quotes from its page."
          }
        />
      ) : (
        <div
          // minmax(0, 1fr): without it the scrollable tables and the grid resize each other forever
          style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}
          data-testid="freight-quotes"
        >
          {rows.map((load) => (
            <Card
              key={load.orderId}
              data-testid="freight-load-card"
              title={
                <div style={{ whiteSpace: "normal" }}>
                  GH-{load.orderNumber} · {load.commodityType} ({load.gradeQuality}) ·{" "}
                  {formatQtyFor(load.commodityType, load.quantity)}
                  <div style={{ color: "var(--gh-text-2)", fontSize: 13, fontWeight: 400 }}>
                    {load.pickupLocation} to{" "}
                    {place(
                      load.destination.city,
                      load.destination.state,
                      load.destination.postalCode,
                    )}
                  </div>
                </div>
              }
              extra={
                <Link href={`/buyer/orders/${load.orderId}`}>
                  <Button size="small">View order</Button>
                </Link>
              }
            >
              <QuotesTable load={load} />
            </Card>
          ))}
        </div>
      )}
      {total > pageSize && (
        <Pagination
          style={{ marginTop: 16, textAlign: "right" }}
          current={page}
          pageSize={pageSize}
          total={total}
          showSizeChanger={false}
          onChange={(p) => go({ page: p })}
        />
      )}
    </>
  );
}
