"use client";

import { Empty, Segmented, Select, Table, Tag } from "antd";
import { perUnit } from "@/lib/domain/units";
import { CloseCircleOutlined, CloseOutlined, RollbackOutlined } from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { RowTile } from "@/components/ui/RowTile";
import { Toolbar } from "@/components/ui/Toolbar";
import { ListIcon, TagIcon, TruckIcon } from "@/components/ui/icons";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatDate, formatQtyFor } from "@/lib/format";
import { SETTLEMENT_COLOR, SETTLEMENT_LABEL } from "@/lib/domain/settlement";
import type { AdminBidRow, AdminOfferRow, AdminOrderRow } from "@/server/services/admin";
import { cancelOfferAdminAction, cancelOrderAdminAction, withdrawBidAdminAction } from "../actions";
import { ReasonButton } from "./ReasonButton";
import { useFilters } from "./useFilters";
import { hideBelow } from "@/components/ui/table-columns";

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
  count,
  noun,
}: {
  base: string;
  value?: string;
  options: string[];
  label: string;
  count: number;
  noun: string;
}) {
  const go = useFilters(base, { status: value });
  return (
    <Toolbar count={count} noun={noun}>
      <Select
        allowClear
        placeholder="Status"
        aria-label={label}
        value={value}
        style={{ width: 210 }}
        onChange={(v) => go({ status: v })}
        options={options.map((o) => ({ value: o, label: o.replace("_", " ") }))}
      />
    </Toolbar>
  );
}
const day = (d: Date | null) => (d ? formatDate(d) : "-");

export function OrdersAdminView({
  rows,
  status,
  view,
  ...p
}: Paged & { rows: AdminOrderRow[]; status?: string; view?: string }) {
  const go = useFilters("/admin/orders", { status, view });
  const columns: ColumnsType<AdminOrderRow> = [
    {
      title: "Order",
      render: (_: unknown, r) => (
        <RowTile
          tone="blue"
          icon={<ListIcon />}
          title={`GH-${r.orderNumber}`}
          sub={formatDate(r.createdAt)}
        />
      ),
    },
    {
      title: "Trade",
      render: (_: unknown, r) => (
        <div>
          <strong>{r.commodity}</strong>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
            {r.farmerName} to {r.buyerName}
          </div>
        </div>
      ),
    },
    { title: "Quantity", render: (_: unknown, r) => formatQtyFor(r.commodity, r.quantity) },
    {
      title: "Grain total",
      render: (_: unknown, r) => (
        <div>
          {money(r.commodityTotal)}
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>paid seller directly</div>
        </div>
      ),
    },
    {
      title: "Platform fee",
      render: (_: unknown, r) => (
        <div>
          {money(r.platformFeeAmount)}
          <div style={{ fontSize: 12 }}>
            <StatusTag status={r.paymentStatus} />
          </div>
        </div>
      ),
    },
    {
      title: "Grain payment (buyer and seller)",
      render: (_: unknown, r) => (
        <div data-testid={`settlement-${r.orderNumber}`}>
          <Tag color={SETTLEMENT_COLOR[r.settlement]}>{SETTLEMENT_LABEL[r.settlement]}</Tag>
          {r.paymentStatus === "SUCCEEDED" && (
            <div style={{ color: "var(--gh-text-2)", fontSize: 12, lineHeight: 1.6 }}>
              <div>Invoice sent: {day(r.invoiceSentAt)}</div>
              <div>Buyer paid: {day(r.buyerConfirmedPaidAt)}</div>
              <div>Seller received: {day(r.sellerConfirmedPaidAt)}</div>
            </div>
          )}
        </div>
      ),
    },
    { title: "Carrier", ...hideBelow("md"), render: (_: unknown, r) => r.carrier ?? "-" },
    { title: "Order", dataIndex: "orderStatus", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Date",
      dataIndex: "createdAt",
      ...hideBelow("lg"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) =>
        r.orderStatus === "PENDING_PAYMENT" && r.paymentStatus === "PENDING" ? (
          <ReasonButton
            label="Cancel"
            icon={<CloseCircleOutlined aria-hidden />}
            title={`Cancel order GH-${r.orderNumber}?`}
            okText="Cancel order"
            danger
            successMessage="Order cancelled"
            run={(reason) => cancelOrderAdminAction({ orderId: r.id, reason })}
          >
            The reserved quantity returns to the listing and the buyer is told why. Paid orders
            cannot be cancelled here.
          </ReasonButton>
        ) : null,
    },
  ];
  return (
    <>
      <PageHeader
        title="Orders"
        subtitle="Platform fee status, and where buyer and seller are on paying for the grain."
      />
      <Toolbar count={p.total} noun="orders">
        <Segmented
          aria-label="Filter by settlement"
          value={view ?? "all"}
          onChange={(v) => go({ view: v === "all" ? undefined : String(v) })}
          options={[
            { value: "all", label: "All" },
            { value: "in_process", label: "In process" },
            { value: "settled", label: "Settled" },
            { value: "fee_unpaid", label: "Fee unpaid" },
          ]}
        />
        <Select
          allowClear
          placeholder="Order status"
          aria-label="Filter by order status"
          value={status}
          style={{ width: 210 }}
          onChange={(v) => go({ status: v })}
          options={["PENDING_PAYMENT", "PAID", "CANCELLED", "COMPLETED"].map((o) => ({
            value: o,
            label: o.replace("_", " "),
          }))}
        />
      </Toolbar>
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
    {
      title: "Listing",
      render: (_: unknown, r) => (
        <RowTile tone="purple" icon={<TagIcon />} title={r.commodity} sub="Buyer offer" />
      ),
    },
    { title: "Buyer", dataIndex: "buyerName", ...hideBelow("sm") },
    { title: "Quantity", render: (_: unknown, r) => formatQtyFor(r.commodity, r.quantity) },
    { title: "Offered", render: (_: unknown, r) => `${money(r.price)} / ${perUnit(r.commodity)}` },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Date",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) =>
        r.status === "PENDING" ? (
          <ReasonButton
            label="Close"
            icon={<CloseOutlined aria-hidden />}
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
        count={p.total}
        noun="offers"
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
    {
      title: "Load",
      render: (_: unknown, r) => (
        <RowTile
          tone="teal"
          icon={<TruckIcon />}
          title={r.orderNumber ? `GH-${r.orderNumber} · ${r.commodity}` : r.commodity}
          sub={r.company}
        />
      ),
    },
    { title: "Company", dataIndex: "company", ...hideBelow("sm") },
    { title: "Quote", render: (_: unknown, r) => money(r.amount) },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Date",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) =>
        r.status === "ACTIVE" ? (
          <ReasonButton
            label="Withdraw"
            icon={<RollbackOutlined aria-hidden />}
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
        count={p.total}
        noun="bids"
        value={status}
        label="Filter by bid status"
        options={["ACTIVE", "SELECTED", "NOT_SELECTED", "WITHDRAWN"]}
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
