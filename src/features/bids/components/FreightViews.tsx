"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Descriptions, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatDate, formatQty } from "@/lib/format";
import type { FreightLoad, FreightLoadRow } from "@/server/services/bids";
import { hideBelow } from "@/components/ui/table-columns";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export const destinationText = (d: FreightLoad["destination"]) =>
  [d.city, d.state, d.postalCode].filter(Boolean).join(", ") || "-";

/** Fee-paid loads waiting for freight quotes. Route only: the buyer stays anonymous until selection. */
export function FreightLoadsView({
  rows,
  total,
  page,
  pageSize,
}: {
  rows: FreightLoadRow[];
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const columns: ColumnsType<FreightLoadRow> = [
    {
      title: "Load",
      render: (_: unknown, r) => (
        <Link href={`/transport/freight/${r.load.orderId}`}>
          <strong>GH-{r.load.orderNumber}</strong>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
            {r.load.commodityType} - {r.load.gradeQuality}
          </div>
        </Link>
      ),
    },
    {
      title: "Quantity",
      render: (_: unknown, r) => formatQty(r.load.quantity, r.load.quantityUnit),
    },
    {
      // The route is what carriers price, so it is shown at every screen size.
      title: "Route",
      render: (_: unknown, r) => (
        <div style={{ fontSize: 13 }}>
          <div>{r.load.pickupLocation}</div>
          <div style={{ color: "var(--gh-text-2)" }}>to {destinationText(r.load.destination)}</div>
        </div>
      ),
    },
    {
      title: "Bids",
      ...hideBelow("lg"),
      render: (_: unknown, r) => r.load.liveBidCount,
    },
    {
      title: "My bid",
      render: (_: unknown, r) =>
        r.myBid && r.myBid.status !== "WITHDRAWN" ? (
          <strong>{usd(r.myBid.quotedAmount)}</strong>
        ) : (
          "-"
        ),
    },
    {
      title: "Actions",
      key: "a",
      align: "right",
      render: (_: unknown, r) => (
        <Link href={`/transport/freight/${r.load.orderId}`}>
          <Button size="small" type={r.myBid ? "default" : "primary"}>
            {r.myBid && r.myBid.status !== "WITHDRAWN" ? "View" : "Quote"}
          </Button>
        </Link>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Available loads"
        subtitle="Paid grain purchases waiting for freight quotes. Each shows where it is picked up and where it is going."
      />
      <Table<FreightLoadRow>
        rowKey={(r) => r.load.orderId}
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No loads waiting for quotes right now" /> }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (p) =>
            router.push(p > 1 ? `/transport/freight?page=${p}` : "/transport/freight"),
        }}
      />
    </>
  );
}

/** The route and cargo a carrier needs to price the haul. */
export function FreightLoadSummary({ load }: { load: FreightLoad }) {
  return (
    <Card
      title="Route and cargo"
      extra={load.open ? <StatusTag status="ACTIVE" /> : <StatusTag status="CLOSED" />}
      data-testid="freight-load"
    >
      <Descriptions
        bordered
        size="small"
        column={{ xs: 1, md: 2 }}
        items={[
          {
            key: "c",
            label: "Grain",
            children: `${load.commodityType} (${load.gradeQuality})`,
          },
          {
            key: "q",
            label: "Quantity",
            children: `${formatQty(load.quantity, load.quantityUnit)} (about ${(load.approxWeightLb / 2000).toLocaleString("en-US", { maximumFractionDigits: 1 })} tons / ${(load.approxWeightLb / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })} cwt)`,
          },
          { key: "p", label: "Pickup", children: load.pickupLocation },
          { key: "pa", label: "Pickup availability", children: load.pickupAvailability },
          { key: "d", label: "Delivery", children: destinationText(load.destination) },
          ...(load.requestedAt
            ? [{ key: "r", label: "Posted", children: formatDate(load.requestedAt) }]
            : []),
        ]}
      />
      <p style={{ color: "var(--gh-text-2)", marginBottom: 0, marginTop: 12 }}>
        Payment for the grain is handled directly between the buyer and seller. Exact pickup and
        delivery addresses and both parties&apos; phone numbers are shared with the carrier the
        buyer selects.
      </p>
    </Card>
  );
}
