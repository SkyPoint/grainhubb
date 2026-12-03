"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Empty, Popconfirm, Space, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag, humanize } from "@/components/ui/StatusTag";
import { OFFER_STATUSES, type OfferStatus } from "@/lib/constants/enums";
import { formatDate, formatQtyFor, formatPriceFor } from "@/lib/format";
import { cancelOfferAction, respondOfferAction } from "@/features/orders/actions";
import { hideBelow } from "@/components/ui/table-columns";

export interface OfferRowView {
  offer: {
    id: string;
    proposedPricePerBushel: string;
    requestedQuantity: string;
    status: OfferStatus;
    createdAt: Date;
  };
  listing: {
    id: string;
    commodityType: string;
    gradeQuality: string;
    askingPricePerBushel: string;
  };
  party: string;
  orderId: string | null;
}

interface Props {
  role: "buyer" | "farmer";
  rows: OfferRowView[];
  total: number;
  page: number;
  pageSize: number;
  status?: OfferStatus;
  counts: Record<OfferStatus, number>;
}

export function OffersView({ role, rows, total, page, pageSize, status, counts }: Props) {
  const router = useRouter();
  const { message } = App.useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/${role}/offers`;

  function go(next: { status?: string; page?: number }) {
    const params = new URLSearchParams();
    const st = "status" in next ? next.status : status;
    if (st) params.set("status", st);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `${base}?${qs}` : base);
  }

  async function respond(offerId: string, decision: "ACCEPT" | "DECLINE") {
    setBusy(offerId);
    const r = await respondOfferAction({ offerId, decision });
    setBusy(null);
    if (r.ok) {
      message.success(
        decision === "ACCEPT"
          ? "Offer accepted: quantity reserved for the buyer"
          : "Offer declined",
      );
      router.refresh();
    } else {
      message.error(r.error);
      router.refresh();
    }
  }

  async function cancel(offerId: string) {
    setBusy(offerId);
    const r = await cancelOfferAction({ offerId });
    setBusy(null);
    if (r.ok) {
      message.success("Offer cancelled");
      router.refresh();
    } else message.error(r.error);
  }

  const columns: ColumnsType<OfferRowView> = [
    {
      title: "Grain",
      render: (_: unknown, r) => (
        <div>
          <strong>{r.listing.commodityType}</strong>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>{r.listing.gradeQuality}</div>
        </div>
      ),
    },
    { title: role === "buyer" ? "Seller" : "Buyer", dataIndex: "party", ...hideBelow("md") },
    {
      title: "Offer",
      render: (_: unknown, r) => (
        <div>
          <strong>{formatPriceFor(r.listing.commodityType, r.offer.proposedPricePerBushel)}</strong>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
            asking {formatPriceFor(r.listing.commodityType, r.listing.askingPricePerBushel)}
          </div>
        </div>
      ),
    },
    {
      title: "Quantity",
      render: (_: unknown, r) => formatQtyFor(r.listing.commodityType, r.offer.requestedQuantity),
    },
    { title: "Status", render: (_: unknown, r) => <StatusTag status={r.offer.status} /> },
    { title: "Sent", ...hideBelow("lg"), render: (_: unknown, r) => formatDate(r.offer.createdAt) },
    {
      title: "Actions",
      key: "a",
      align: "right",
      render: (_: unknown, r) => {
        if (role === "farmer" && r.offer.status === "PENDING") {
          return (
            <Space>
              <Popconfirm
                title="Accept this offer?"
                description="The quantity is reserved for the buyer at their price."
                okText="Accept"
                onConfirm={() => respond(r.offer.id, "ACCEPT")}
              >
                <Button type="primary" size="small" loading={busy === r.offer.id}>
                  Accept
                </Button>
              </Popconfirm>
              <Popconfirm
                title="Decline this offer?"
                okText="Decline"
                okButtonProps={{ danger: true }}
                onConfirm={() => respond(r.offer.id, "DECLINE")}
              >
                <Button danger size="small" loading={busy === r.offer.id}>
                  Decline
                </Button>
              </Popconfirm>
            </Space>
          );
        }
        if (role === "buyer" && r.offer.status === "PENDING") {
          return (
            <Popconfirm
              title="Cancel this offer?"
              okText="Cancel offer"
              okButtonProps={{ danger: true }}
              onConfirm={() => cancel(r.offer.id)}
            >
              <Button danger size="small" loading={busy === r.offer.id}>
                Cancel
              </Button>
            </Popconfirm>
          );
        }
        if (r.offer.status === "ACCEPTED" && r.orderId) {
          return (
            <Link href={`/${role}/orders/${r.orderId}`}>
              <Button size="small">View order</Button>
            </Link>
          );
        }
        return null;
      },
    },
  ];

  const all = OFFER_STATUSES.reduce((n, s) => n + counts[s], 0);

  return (
    <>
      <PageHeader
        title={role === "buyer" ? "My offers" : "Offers"}
        subtitle={
          role === "buyer"
            ? "Offers you have made below asking price."
            : "Offers on your listings. Accept or decline: counteroffers are not part of GrainHubb."
        }
      />
      <Tabs
        activeKey={status ?? "ALL"}
        onChange={(k) => go({ status: k === "ALL" ? undefined : k, page: 1 })}
        items={[
          { key: "ALL", label: `All (${all})` },
          ...OFFER_STATUSES.map((s) => ({ key: s, label: `${humanize(s)} (${counts[s]})` })),
        ]}
      />
      <Table<OfferRowView>
        rowKey={(r) => r.offer.id}
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No offers yet" /> }}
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
