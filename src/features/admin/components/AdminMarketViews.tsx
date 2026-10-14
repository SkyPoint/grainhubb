"use client";

import { Empty, Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatBushels, formatDate } from "@/lib/format";
import type { AdminBidRow, AdminOfferRow, AdminOrderRow } from "@/server/services/admin";
import { cancelOfferAdminAction, cancelOrderAdminAction, withdrawBidAdminAction } from "../actions";
import { ReasonButton } from "./ReasonButton";
import { useFilters } from "./useFilters";

interface Paged {
  total: number;
  page: number;
  pageSize: number;
}

const money = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

function StatusFilter({
  base,
  value,
  options,
  label,
}: {
  base: string;
  value?: string;
  options: string[];
  label: string;
}) {
  const go = useFilters(base, { status: value });
  return (
    <Select
      allowClear
      placeholder="Status"
      aria-label={label}
      value={value}
      style={{ width: 190, marginBottom: 16 }}
      onChange={(v) => go({ status: v })}
      options={options.map((o) => ({ value: o, label: o.replace("_", " ") }))}
    />
  );
}

export function OrdersAdminView({
  rows,
  status,
  ...p
}: Paged & { rows: AdminOrderRow[]; status?: string }) {
  const go = useFilters("/admin/orders", { status });
  const columns: ColumnsType<AdminOrderRow> = [
    { title: "Order", render: (_: unknown, r) => `GH-${r.orderNumber}` },
    {
      title: "Trade",
      render: (_: unknown, r) => (
        <div>
          <strong>{r.commodity}</strong>
          <div style={{ color: "#4a5a52", fontSize: 12 }}>
            {r.farmerName} to {r.buyerName}
          </div>
        </div>
      ),
    },
    { title: "Quantity", render: (_: unknown, r) => formatBushels(r.quantity) },
    { title: "Total", render: (_: unknown, r) => money(r.checkoutTotal) },
    { title: "Carrier", responsive: ["md"], render: (_: unknown, r) => r.carrier ?? "-" },
    { title: "Order", dataIndex: "orderStatus", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Payment",
      dataIndex: "paymentStatus",
      render: (v: string) => <StatusTag status={v} />,
    },
    {
      title: "Date",
      dataIndex: "createdAt",
      responsive: ["lg"],
      render: (v: Date) => formatDate(v),
    },
    {
      title: "",
      align: "right",
      render: (_: unknown, r) =>
        r.orderStatus === "PENDING_PAYMENT" && r.paymentStatus === "PENDING" ? (
          <ReasonButton
            label="Cancel"
            title={`Cancel order GH-${r.orderNumber}?`}
            okText="Cancel order"
            danger
            successMessage="Order cancelled"
            run={(reason) => cancelOrderAdminAction({ orderId: r.id, reason })}
          >
            The reserved bushels return to the listing and the buyer is told why. Paid orders cannot
            be cancelled here.
          </ReasonButton>
        ) : null,
    },
  ];
  return (
    <>
      <PageHeader title="Orders" subtitle="Every order and its payment state." />
      <StatusFilter
        base="/admin/orders"
        value={status}
        label="Filter by order status"
        options={["PENDING_PAYMENT", "PAID", "CANCELLED", "COMPLETED"]}
      />
      <Table<AdminOrderRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={{
          current: p.page,
          pageSize: p.pageSize,
          total: p.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (page) => go({ page }),
        }}
        locale={{ emptyText: <Empty description="No orders" /> }}
      />
    </>
  );
}

export function OffersAdminView({
  rows,
  status,
  ...p
}: Paged & { rows: AdminOfferRow[]; status?: string }) {
  const go = useFilters("/admin/offers", { status });
  const columns: ColumnsType<AdminOfferRow> = [
    { title: "Listing", dataIndex: "commodity" },
    { title: "Buyer", dataIndex: "buyerName", responsive: ["sm"] },
    { title: "Quantity", render: (_: unknown, r) => formatBushels(r.quantity) },
    { title: "Offered", render: (_: unknown, r) => `${money(r.price)} / bu` },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Date",
      dataIndex: "createdAt",
      responsive: ["md"],
      render: (v: Date) => formatDate(v),
    },
    {
      title: "",
      align: "right",
      render: (_: unknown, r) =>
        r.status === "PENDING" ? (
          <ReasonButton
            label="Close"
            title="Close this offer?"
            okText="Close offer"
            danger
            successMessage="Offer closed"
            run={(reason) => cancelOfferAdminAction({ offerId: r.id, reason })}
          />
        ) : null,
    },
  ];
  return (
    <>
      <PageHeader title="Offers" subtitle="All buyer offers across listings." />
      <StatusFilter
        base="/admin/offers"
        value={status}
        label="Filter by offer status"
        options={["PENDING", "ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"]}
      />
      <Table<AdminOfferRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={{
          current: p.page,
          pageSize: p.pageSize,
          total: p.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (page) => go({ page }),
        }}
        locale={{ emptyText: <Empty description="No offers" /> }}
      />
    </>
  );
}

export function BidsAdminView({
  rows,
  status,
  ...p
}: Paged & { rows: AdminBidRow[]; status?: string }) {
  const go = useFilters("/admin/bids", { status });
  const columns: ColumnsType<AdminBidRow> = [
    { title: "Listing", dataIndex: "commodity" },
    { title: "Company", dataIndex: "company", responsive: ["sm"] },
    { title: "Quote", render: (_: unknown, r) => money(r.amount) },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Date",
      dataIndex: "createdAt",
      responsive: ["md"],
      render: (v: Date) => formatDate(v),
    },
    {
      title: "",
      align: "right",
      render: (_: unknown, r) =>
        r.status === "ACTIVE" ? (
          <ReasonButton
            label="Withdraw"
            title="Withdraw this bid?"
            okText="Withdraw bid"
            danger
            successMessage="Bid withdrawn"
            run={(reason) => withdrawBidAdminAction({ bidId: r.id, reason })}
          >
            Selected bids are locked and cannot be withdrawn.
          </ReasonButton>
        ) : null,
    },
  ];
  return (
    <>
      <PageHeader title="Transportation bids" subtitle="All carrier quotes." />
      <StatusFilter
        base="/admin/bids"
        value={status}
        label="Filter by bid status"
        options={["ACTIVE", "SELECTED", "WITHDRAWN"]}
      />
      <Table<AdminBidRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={{
          current: p.page,
          pageSize: p.pageSize,
          total: p.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (page) => go({ page }),
        }}
        locale={{ emptyText: <Empty description="No bids" /> }}
      />
    </>
  );
}
