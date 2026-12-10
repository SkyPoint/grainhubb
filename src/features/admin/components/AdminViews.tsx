"use client";

import {
  Button,
  Card,
  Empty,
  Input,
  Popconfirm,
  Rate,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  App,
} from "antd";
import {
  CheckCircleOutlined,
  CheckOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  ReloadOutlined,
  RollbackOutlined,
  StopOutlined,
} from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { RowTile } from "@/components/ui/RowTile";
import { Toolbar } from "@/components/ui/Toolbar";
import { LeafIcon, StarIcon, UserIcon } from "@/components/ui/icons";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatDate } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/permissions/roles";
import type {
  AdminEmailRow,
  AdminListingRow,
  AdminPaymentRow,
  AdminReviewRow,
  AdminUserRow,
  AuditRow,
  PaymentIssueRow,
} from "@/server/services/admin";
import {
  moderateReviewAction,
  approveListingAction,
  removeListingAction,
  refundIssueAction,
  resolveIssueAction,
  retryEmailAction,
  setUserStatusAction,
  setBuyerVerificationAction,
} from "../actions";
import { ReasonButton } from "./ReasonButton";
import { MembershipButton } from "./MembershipButton";
import { AddAdminButton } from "./AddAdminButton";
import { PlanTag } from "@/features/pricing/components/PlanTag";
import { SpecStatusButton } from "./SpecStatusButton";
import { SpecStatusTag } from "@/components/ui/SpecStatusTag";
import { formatQty } from "@/lib/format";
import { useFilters } from "./useFilters";
import { hideBelow } from "@/components/ui/table-columns";

interface Paged {
  total: number;
  page: number;
  pageSize: number;
}

const pagination = (p: Paged, go: (n: Record<string, string | number | undefined>) => void) => ({
  current: p.page,
  pageSize: p.pageSize,
  total: p.total,
  showSizeChanger: false,
  hideOnSinglePage: true,
  onChange: (page: number) => go({ page }),
});

const money = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const dateTime = (d: Date) => new Date(d).toLocaleString("en-US");

// ------------------------------------------------------------------ users

export function UsersView({
  rows,
  filters,
  foundingMonths,
  ...p
}: Paged & {
  rows: AdminUserRow[];
  filters: { search?: string; role?: string; status?: string };
  foundingMonths: number;
}) {
  const go = useFilters("/admin/users", filters);
  const columns: ColumnsType<AdminUserRow> = [
    {
      title: "Account",
      render: (_: unknown, r) => (
        <RowTile
          tone={
            r.role === "FARMER"
              ? "green"
              : r.role === "BUYER"
                ? "blue"
                : r.role === "TRANSPORT"
                  ? "gold"
                  : "purple"
          }
          icon={<UserIcon />}
          title={r.email}
          sub={r.name}
        />
      ),
    },
    {
      title: "Role",
      dataIndex: "role",
      render: (v: keyof typeof ROLE_LABEL, r) => (
        <>
          <Tag>{ROLE_LABEL[v]}</Tag>
          {r.verifiedBuyer && <Tag color="green">Verified buyer</Tag>}
        </>
      ),
    },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Plan",
      render: (_: unknown, r) =>
        r.role === "BUYER" || r.role === "TRANSPORT" ? (
          <PlanTag
            foundingUntil={r.foundingUntil}
            subscribedUntil={r.subscribedUntil}
            founding={r.founding}
            subscribed={r.subscribed}
          />
        ) : (
          <Typography.Text type="secondary">Free</Typography.Text>
        ),
    },
    {
      title: "Joined",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) =>
        r.role === "ADMIN" ? null : (
          <Space>
            {(r.role === "BUYER" || r.role === "TRANSPORT") && (
              <MembershipButton row={r} foundingMonths={foundingMonths} />
            )}
            {r.role === "BUYER" && <VerifyBuyer row={r} />}
            {accountAction(r)}
          </Space>
        ),
    },
  ];
  function accountAction(r: AdminUserRow) {
    return r.status === "SUSPENDED" ? (
      <ReasonButton
        label="Reactivate"
        positive
        icon={<CheckCircleOutlined aria-hidden />}
        title={`Reactivate ${r.email}?`}
        okText="Reactivate"
        required={false}
        successMessage="Account reactivated"
        run={(reason) =>
          setUserStatusAction({ userId: r.id, status: "ACTIVE", reason: reason || undefined })
        }
      />
    ) : (
      <ReasonButton
        label="Suspend"
        icon={<StopOutlined aria-hidden />}
        title={`Suspend ${r.email}?`}
        okText="Suspend"
        danger
        successMessage="Account suspended"
        run={(reason) => setUserStatusAction({ userId: r.id, status: "SUSPENDED", reason })}
      >
        They are signed out immediately and cannot sign in again until reactivated.
      </ReasonButton>
    );
  }
  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Search accounts, manage subscriptions, suspend or reactivate them."
        extra={<AddAdminButton />}
      />
      <Toolbar count={p.total} noun="users">
        <Input.Search
          allowClear
          placeholder="Search by email"
          defaultValue={filters.search}
          onSearch={(v) => go({ search: v || undefined })}
          style={{ width: 260 }}
          aria-label="Search users"
        />
        <Select
          allowClear
          placeholder="Role"
          aria-label="Filter by role"
          value={filters.role}
          style={{ width: 150 }}
          onChange={(v) => go({ role: v })}
          options={(["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const).map((r) => ({
            value: r,
            label: ROLE_LABEL[r],
          }))}
        />
        <Select
          allowClear
          placeholder="Status"
          aria-label="Filter by account status"
          value={filters.status}
          style={{ width: 150 }}
          onChange={(v) => go({ status: v })}
          options={["ACTIVE", "SUSPENDED", "PENDING"].map((v) => ({ value: v, label: v }))}
        />
      </Toolbar>
      <Table<AdminUserRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={pagination(p, go)}
        locale={{ emptyText: <Empty description="No users match" /> }}
      />
    </>
  );
}

function VerifyBuyer({ row }: { row: AdminUserRow }) {
  return row.verifiedBuyer ? (
    <ReasonButton
      label="Remove verification"
      title={`Remove verified status from ${row.email}?`}
      okText="Remove"
      danger
      successMessage="Verification removed"
      run={(reason) =>
        setBuyerVerificationAction({ userId: row.id, verified: false, scope: reason || undefined })
      }
    />
  ) : (
    <ReasonButton
      label="Verify buyer"
      positive
      icon={<CheckCircleOutlined aria-hidden />}
      title={`Verify ${row.email}?`}
      okText="Mark verified"
      successMessage="Buyer verified"
      run={(scope) => setBuyerVerificationAction({ userId: row.id, verified: true, scope })}
    >
      Describe what was checked (e.g. business registration, grain dealer licence). It is shown to
      others with the date.
    </ReasonButton>
  );
}

// ------------------------------------------------------------------ listings

export function ListingsAdminView({
  rows,
  filters,
  ...p
}: Paged & { rows: AdminListingRow[]; filters: { search?: string; status?: string } }) {
  const go = useFilters("/admin/listings", filters);
  const removable = (s: string) => s === "ACTIVE" || s === "PARTIALLY_SOLD" || s === "PENDING";
  const columns: ColumnsType<AdminListingRow> = [
    {
      title: "Listing",
      render: (_: unknown, r) => (
        <RowTile tone="green" icon={<LeafIcon />} title={r.commodityType} sub={r.farmerName} />
      ),
    },
    {
      title: "Quantity",
      ...hideBelow("sm"),
      render: (_: unknown, r) =>
        `${formatQty(r.availableQuantity, r.quantityUnit)} avail / ${formatQty(r.reservedQuantity, r.quantityUnit)} resv / ${formatQty(r.soldQuantity, r.quantityUnit)} sold`,
    },
    {
      title: "Specs",
      ...hideBelow("md"),
      render: (_: unknown, r) => <SpecStatusTag status={r.specStatus} />,
    },
    {
      title: "Price",
      dataIndex: "askingPricePerBushel",
      render: (v: string) => `$${Number(v).toFixed(2)}`,
    },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) =>
        removable(r.status) ? (
          <Space>
            <SpecStatusButton listingId={r.id} current={r.specStatus} title={r.commodityType} />
            {r.status === "PENDING" && <ApproveButton listingId={r.id} />}
            <ReasonButton
              label="Remove"
              icon={<DeleteOutlined aria-hidden />}
              title={`Remove ${r.commodityType} from sale?`}
              okText="Remove listing"
              danger
              successMessage="Listing removed"
              run={(reason) => removeListingAction({ listingId: r.id, reason })}
            >
              Only the unpurchased quantity comes off sale. Paid or reserved orders are not
              affected. The seller is emailed the reason.
            </ReasonButton>
          </Space>
        ) : null,
    },
  ];
  return (
    <>
      <PageHeader title="Listings" subtitle="Every listing on the platform." />
      <Toolbar count={p.total} noun="listings">
        <Input.Search
          allowClear
          placeholder="Commodity or seller"
          defaultValue={filters.search}
          onSearch={(v) => go({ search: v || undefined })}
          style={{ width: 260 }}
          aria-label="Search listings"
        />
        <Select
          allowClear
          placeholder="Status"
          aria-label="Filter by listing status"
          value={filters.status}
          style={{ width: 170 }}
          onChange={(v) => go({ status: v })}
          options={["PENDING", "ACTIVE", "PARTIALLY_SOLD", "SOLD", "CANCELLED"].map((v) => ({
            value: v,
            label: v.replace("_", " "),
          }))}
        />
      </Toolbar>
      <Table<AdminListingRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={pagination(p, go)}
        locale={{ emptyText: <Empty description="No listings match" /> }}
      />
    </>
  );
}

// ------------------------------------------------------------------ reviews

export function ReviewsAdminView({
  rows,
  filters,
  ...p
}: Paged & { rows: AdminReviewRow[]; filters: { status?: string } }) {
  const go = useFilters("/admin/reviews", filters);
  const columns: ColumnsType<AdminReviewRow> = [
    {
      title: "Rating",
      dataIndex: "rating",
      render: (v: number) => (
        <RowTile
          tone="gold"
          icon={<StarIcon />}
          title={<Rate disabled value={v} />}
          sub={`${v} out of 5`}
        />
      ),
    },
    {
      title: "Review",
      render: (_: unknown, r) => (
        <div style={{ maxWidth: 380 }}>
          <div>{r.comment ?? <em style={{ color: "var(--gh-text-2)" }}>No comment</em>}</div>
          <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
            {r.buyerName} about {r.targetName} ({r.targetType === "FARMER" ? "seller" : "carrier"})
          </div>
        </div>
      ),
    },
    {
      title: "Status",
      dataIndex: "moderationStatus",
      render: (v: string) => <StatusTag status={v} />,
    },
    {
      title: "Date",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) => (
        <Space>
          {r.moderationStatus === "VISIBLE" ? (
            <ReasonButton
              label="Hide"
              icon={<EyeInvisibleOutlined aria-hidden />}
              title="Hide this review?"
              okText="Hide review"
              danger
              successMessage="Review hidden"
              run={(reason) => moderateReviewAction({ reviewId: r.id, status: "HIDDEN", reason })}
            >
              It stops counting toward public ratings. You can restore it later.
            </ReasonButton>
          ) : (
            <ReasonButton
              label="Restore"
              positive
              icon={<EyeOutlined aria-hidden />}
              title="Make this review visible again?"
              okText="Restore"
              required={false}
              successMessage="Review restored"
              run={(reason) =>
                moderateReviewAction({
                  reviewId: r.id,
                  status: "VISIBLE",
                  reason: reason || undefined,
                })
              }
            />
          )}
        </Space>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Review moderation"
        subtitle="Hidden reviews do not count toward ratings."
      />
      <Toolbar count={p.total} noun="reviews">
        <Select
          allowClear
          placeholder="Status"
          aria-label="Filter by review status"
          value={filters.status}
          style={{ width: 190 }}
          onChange={(v) => go({ status: v })}
          options={["VISIBLE", "HIDDEN", "REMOVED"].map((v) => ({ value: v, label: v }))}
        />
      </Toolbar>
      <Table<AdminReviewRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={pagination(p, go)}
        locale={{ emptyText: <Empty description="No reviews yet" /> }}
      />
    </>
  );
}

// ------------------------------------------------------------------ payments

export function PaymentsAdminView({
  issues,
  rows,
  ...p
}: Paged & { issues: PaymentIssueRow[]; rows: AdminPaymentRow[] }) {
  const go = useFilters("/admin/payments", {});
  const issueColumns: ColumnsType<PaymentIssueRow> = [
    {
      title: "Problem",
      render: (_: unknown, r) => (
        <div>
          <Tag color={r.kind === "REFUND_REQUIRED" ? "red" : "orange"}>
            {r.kind === "REFUND_REQUIRED" ? "Refund required" : "Amount mismatch"}
          </Tag>
          <div style={{ fontSize: 12, color: "var(--gh-text-2)" }}>{r.detail}</div>
        </div>
      ),
    },
    { title: "Order", render: (_: unknown, r) => (r.orderNumber ? `GH-${r.orderNumber}` : "-") },
    { title: "Amount", render: (_: unknown, r) => (r.amount ? money(r.amount) : "-") },
    { title: "Received", dataIndex: "receivedAt", render: (v: Date) => dateTime(v) },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) => (
        <Space>
          {r.kind === "REFUND_REQUIRED" && (
            <ReasonButton
              label="Refund buyer"
              icon={<RollbackOutlined aria-hidden />}
              title="Refund the buyer through the payment provider?"
              okText="Issue refund"
              danger
              successMessage="Refund issued"
              run={(note) => refundIssueAction({ eventId: r.id, note })}
            >
              Send the full payment back to the buyer. Do this only on the seller&apos;s
              instruction, and record that instruction below.
            </ReasonButton>
          )}
          <ReasonButton
            label="Mark handled"
            positive
            icon={<CheckOutlined aria-hidden />}
            title="Mark this problem as handled"
            okText="Mark handled"
            successMessage="Marked as handled"
            run={(note) => resolveIssueAction({ eventId: r.id, note })}
          >
            The seller has been asked to refund the buyer (only the seller can offer a refund).
            Record here once it is done.
          </ReasonButton>
        </Space>
      ),
    },
  ];
  const columns: ColumnsType<AdminPaymentRow> = [
    { title: "Order", render: (_: unknown, r) => `GH-${r.orderNumber}` },
    { title: "Buyer", dataIndex: "buyerName", ...hideBelow("sm") },
    { title: "Amount", render: (_: unknown, r) => `${money(r.amount)} ${r.currency}` },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    { title: "Provider", dataIndex: "provider", ...hideBelow("md") },
    { title: "Date", dataIndex: "createdAt", render: (v: Date) => dateTime(v) },
  ];
  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Read-only payment history and problems needing action."
      />
      <Card
        title={`Needs attention (${issues.length})`}
        style={{ marginBottom: 16 }}
        data-testid="payment-issues"
      >
        {issues.length === 0 ? (
          <Empty description="No payment problems" />
        ) : (
          <Table<PaymentIssueRow>
            rowKey="id"
            columns={issueColumns}
            dataSource={issues}
            pagination={false}
            scroll={{ x: "max-content" }}
          />
        )}
      </Card>
      <Card title="Payment attempts">
        <Table<AdminPaymentRow>
          rowKey="id"
          columns={columns}
          dataSource={rows}
          scroll={{ x: "max-content" }}
          pagination={pagination(p, go)}
          locale={{ emptyText: <Empty description="No payments yet" /> }}
        />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ emails

export function EmailsAdminView({ rows }: { rows: AdminEmailRow[] }) {
  const router = useRouter();
  const { message } = App.useApp();
  const columns: ColumnsType<AdminEmailRow> = [
    { title: "To", dataIndex: "toEmail" },
    { title: "Template", dataIndex: "template" },
    { title: "Attempts", dataIndex: "attempts", ...hideBelow("sm") },
    {
      title: "Last error",
      dataIndex: "lastError",
      render: (v: string | null) => <Typography.Text type="danger">{v ?? "-"}</Typography.Text>,
    },
    {
      title: "Queued",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => dateTime(v),
    },
    {
      title: "Actions",
      align: "right",
      render: (_: unknown, r) => (
        <Popconfirm
          title="Send this email again?"
          okText="Retry"
          onConfirm={async () => {
            const res = await retryEmailAction({ emailId: r.id });
            if (res.ok) {
              message.success("Re-queued");
              router.refresh();
            } else message.error(res.error);
          }}
        >
          <Button size="small" icon={<ReloadOutlined aria-hidden />}>
            Retry
          </Button>
        </Popconfirm>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Failed emails"
        subtitle="Emails that could not be delivered after several attempts."
      />
      <Table<AdminEmailRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={false}
        locale={{ emptyText: <Empty description="No failed emails" /> }}
      />
    </>
  );
}

// ------------------------------------------------------------------ audit

export function AuditView({
  rows,
  filters,
  ...p
}: Paged & { rows: AuditRow[]; filters: { action?: string } }) {
  const go = useFilters("/admin/audit", filters);
  const columns: ColumnsType<AuditRow> = [
    { title: "When", dataIndex: "createdAt", render: (v: Date) => dateTime(v) },
    { title: "Action", dataIndex: "action", render: (v: string) => <Tag>{v}</Tag> },
    { title: "By", dataIndex: "actorEmail", render: (v: string | null) => v ?? "system" },
    {
      title: "Entity",
      ...hideBelow("md"),
      render: (_: unknown, r) => `${r.entityType}${r.entityId ? ` ${r.entityId.slice(0, 8)}` : ""}`,
    },
    {
      title: "Details",
      ...hideBelow("lg"),
      render: (_: unknown, r) =>
        r.metadata ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {JSON.stringify(r.metadata)}
          </Typography.Text>
        ) : (
          "-"
        ),
    },
  ];
  return (
    <>
      <PageHeader title="Audit log" subtitle="Who did what, newest first." />
      <Toolbar count={p.total} noun="events">
        <Input.Search
          allowClear
          placeholder="Filter by action, e.g. admin."
          defaultValue={filters.action}
          onSearch={(v) => go({ action: v || undefined })}
          style={{ width: 320 }}
          aria-label="Filter audit log"
        />
      </Toolbar>
      <Table<AuditRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        pagination={pagination(p, go)}
        locale={{ emptyText: <Empty description="Nothing recorded" /> }}
      />
    </>
  );
}

function ApproveButton({ listingId }: { listingId: string }) {
  const router = useRouter();
  const { message } = App.useApp();
  return (
    <Button
      size="small"
      type="primary"
      icon={<CheckOutlined aria-hidden />}
      onClick={async () => {
        const r = await approveListingAction({ listingId });
        if (r.ok) {
          message.success("Listing approved");
          router.refresh();
        } else message.error(r.error);
      }}
    >
      Approve
    </Button>
  );
}
