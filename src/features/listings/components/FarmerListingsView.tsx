"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Empty, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PlusOutlined } from "@ant-design/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag, humanize } from "@/components/ui/StatusTag";
import { LISTING_STATUSES, type ListingStatus } from "@/lib/constants/enums";
import { formatDate, formatQty, formatPricePerUnit } from "@/lib/format";
import { imageUrl } from "@/lib/media";
import { hideBelow } from "@/components/ui/table-columns";

export interface FarmerListingRow {
  id: string;
  commodityType: string;
  gradeQuality: string;
  totalQuantity: string;
  availableQuantity: string;
  askingPricePerBushel: string;
  location: string;
  status: ListingStatus;
  createdAt: Date;
  quantityUnit?: "BUSHEL" | "TON";
  coverPhotoUrl?: string | null;
}

interface Props {
  rows: FarmerListingRow[];
  total: number;
  page: number;
  pageSize: number;
  status?: ListingStatus;
  counts: Record<ListingStatus, number>;
}

export function FarmerListingsView({ rows, total, page, pageSize, status, counts }: Props) {
  const router = useRouter();

  function go(next: { status?: string; page?: number }) {
    const params = new URLSearchParams();
    const st = "status" in next ? next.status : status;
    if (st) params.set("status", st);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `/farmer/listings?${qs}` : "/farmer/listings");
  }

  const columns: ColumnsType<FarmerListingRow> = [
    {
      title: "Commodity",
      dataIndex: "commodityType",
      render: (v: string, r) => (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {r.coverPhotoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl(r.coverPhotoUrl, "thumb")}
              alt=""
              width={40}
              height={40}
              style={{ borderRadius: 6, objectFit: "cover", flex: "none" }}
            />
          )}
          <div>
            <Link href={`/farmer/listings/${r.id}`}>
              <strong>{v}</strong>
            </Link>
            <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>{r.gradeQuality}</div>
          </div>
        </div>
      ),
    },
    {
      title: "Available / Total",
      ...hideBelow("sm"),
      render: (_: unknown, r) =>
        `${formatQty(r.availableQuantity, r.quantityUnit)} / ${formatQty(r.totalQuantity, r.quantityUnit)}`,
    },
    {
      title: "Price",
      dataIndex: "askingPricePerBushel",
      render: (v: string, r) => formatPricePerUnit(v, r.quantityUnit),
    },
    { title: "Location", dataIndex: "location", ...hideBelow("lg") },
    { title: "Status", dataIndex: "status", render: (v: string) => <StatusTag status={v} /> },
    {
      title: "Listed",
      dataIndex: "createdAt",
      ...hideBelow("md"),
      render: (v: Date) => formatDate(v),
    },
    {
      title: "Actions",
      key: "actions",
      align: "right",
      render: (_: unknown, r) => (
        <Link href={`/farmer/listings/${r.id}`}>
          <Button size="small">View</Button>
        </Link>
      ),
    },
  ];

  const allCount = LISTING_STATUSES.reduce((n, s) => n + counts[s], 0);

  return (
    <>
      <PageHeader
        title="My listings"
        subtitle="Create and manage your grain listings."
        extra={
          <Link href="/farmer/listings/new">
            <Button type="primary" icon={<PlusOutlined aria-hidden />}>
              New listing
            </Button>
          </Link>
        }
      />
      <Tabs
        activeKey={status ?? "ALL"}
        onChange={(key) => go({ status: key === "ALL" ? undefined : key, page: 1 })}
        items={[
          { key: "ALL", label: `All (${allCount})` },
          ...LISTING_STATUSES.map((s) => ({ key: s, label: `${humanize(s)} (${counts[s]})` })),
        ]}
      />
      <Table<FarmerListingRow>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty
              description={status ? "No listings with this status" : "You have no listings yet"}
            >
              <Link href="/farmer/listings/new">
                <Button type="primary">Create your first listing</Button>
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
