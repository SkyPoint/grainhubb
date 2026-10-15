"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Empty, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag, humanize } from "@/components/ui/StatusTag";
import { BID_STATUSES, type BidStatus, type ListingStatus } from "@/lib/constants/enums";
import { formatDate } from "@/lib/format";

export interface MyBidTableRow {
  bid: {
    id: string;
    quotedAmount: string;
    status: BidStatus;
    updatedAt: Date;
  };
  listing: {
    id: string;
    commodityType: string;
    gradeQuality: string;
    location: string;
    status: ListingStatus;
  };
}

interface Props {
  rows: MyBidTableRow[];
  total: number;
  page: number;
  pageSize: number;
  status?: BidStatus;
  counts: Record<BidStatus, number>;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function MyBidsView({ rows, total, page, pageSize, status, counts }: Props) {
  const router = useRouter();

  function go(next: { status?: string; page?: number }) {
    const params = new URLSearchParams();
    const st = "status" in next ? next.status : status;
    if (st) params.set("status", st);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `/transport/bids?${qs}` : "/transport/bids");
  }

  const columns: ColumnsType<MyBidTableRow> = [
    {
      title: "Load",
      render: (_: unknown, r) => (
        <div>
          <Link href={`/transport/bids/${r.bid.id}`}>
            <strong>{r.listing.commodityType}</strong>
          </Link>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
            {r.listing.gradeQuality} - {r.listing.location}
          </div>
        </div>
      ),
    },
    { title: "My quote", render: (_: unknown, r) => <strong>{usd(r.bid.quotedAmount)}</strong> },
    { title: "Bid", render: (_: unknown, r) => <StatusTag status={r.bid.status} /> },
    {
      title: "Listing",
      responsive: ["sm"],
      render: (_: unknown, r) => <StatusTag status={r.listing.status} />,
    },
    {
      title: "Updated",
      responsive: ["lg"],
      render: (_: unknown, r) => formatDate(r.bid.updatedAt),
    },
    {
      title: "Actions",
      key: "a",
      align: "right",
      render: (_: unknown, r) => (
        <Link href={`/transport/bids/${r.bid.id}`}>
          <Button size="small">View</Button>
        </Link>
      ),
    },
  ];

  const all = BID_STATUSES.reduce((n, s) => n + counts[s], 0);

  return (
    <>
      <PageHeader title="My bids" subtitle="Quotes you have submitted on loads." />
      <Tabs
        activeKey={status ?? "ALL"}
        onChange={(k) => go({ status: k === "ALL" ? undefined : k, page: 1 })}
        items={[
          { key: "ALL", label: `All (${all})` },
          ...BID_STATUSES.map((s) => ({ key: s, label: `${humanize(s)} (${counts[s]})` })),
        ]}
      />
      <Table<MyBidTableRow>
        rowKey={(r) => r.bid.id}
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty description="No bids yet">
              <Link href="/transport/listings">
                <Button type="primary">Browse available loads</Button>
              </Link>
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
