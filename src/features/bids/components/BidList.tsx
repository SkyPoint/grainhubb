"use client";

import { Card, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { StatusTag } from "@/components/ui/StatusTag";
import { RatingStars } from "@/components/ui/RatingStars";

export interface PublicBidView {
  id: string;
  companyName: string;
  quotedAmount: string;
  notes: string | null;
  status: "ACTIVE" | "SELECTED" | "WITHDRAWN";
  rating: { average: string | null; count: number };
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

/** Read-only list of transportation options. Never includes contact details. */
export function BidList({ bids, footnote }: { bids: PublicBidView[]; footnote?: string }) {
  const columns: ColumnsType<PublicBidView> = [
    { title: "Transportation company", dataIndex: "companyName" },
    {
      title: "Rating",
      responsive: ["sm"],
      render: (_: unknown, r) => <RatingStars average={r.rating.average} count={r.rating.count} />,
    },
    {
      title: "Quoted amount",
      dataIndex: "quotedAmount",
      render: (v: string) => <strong>{usd(v)}</strong>,
    },
    {
      title: "Notes",
      dataIndex: "notes",
      responsive: ["md"],
      render: (v: string | null) => v || "-",
    },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
  ];

  return (
    <Card title="Transportation options" data-testid="bid-list">
      <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>
        {footnote ??
          "Paid separately to the transportation provider - not included in GrainHubb checkout."}
      </p>
      <Table<PublicBidView>
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={bids}
        pagination={false}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No transportation bids yet" /> }}
      />
    </Card>
  );
}
