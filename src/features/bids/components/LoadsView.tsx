"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Descriptions, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatDate, formatQtyFor } from "@/lib/format";
import type { TransportLoadView } from "@/server/services/transport-selection";
import { hideBelow } from "@/components/ui/table-columns";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const place = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ");

export function LoadsView({
  rows,
  total,
  page,
  pageSize,
}: {
  rows: TransportLoadView[];
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const columns: ColumnsType<TransportLoadView> = [
    {
      title: "Load",
      render: (_: unknown, r) => (
        <Link href={`/transport/loads/${r.orderId}`}>
          <strong>GH-{r.orderNumber}</strong>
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
    {
      title: "Quantity",
      ...hideBelow("sm"),
      render: (_: unknown, r) => formatQtyFor(r.listing.commodityType, r.quantity),
    },
    { title: "Pickup", ...hideBelow("md"), render: (_: unknown, r) => r.listing.location },
    {
      title: "Delivery",
      ...hideBelow("md"),
      render: (_: unknown, r) => place(r.destination.city, r.destination.state) || "-",
    },
    {
      title: "Buyer",
      ...hideBelow("md"),
      render: (_: unknown, r) => r.buyer?.name ?? "-",
    },
    { title: "My quote", render: (_: unknown, r) => <strong>{usd(r.quotedAmount)}</strong> },
    {
      title: "Actions",
      key: "a",
      align: "right",
      render: (_: unknown, r) => (
        <Link href={`/transport/loads/${r.orderId}`}>
          <Button size="small">View</Button>
        </Link>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Awarded loads" subtitle="Loads where a buyer selected your bid." />
      <Table<TransportLoadView>
        rowKey="orderId"
        columns={columns}
        dataSource={rows}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No awarded loads yet" /> }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (p) => router.push(p > 1 ? `/transport/loads?page=${p}` : "/transport/loads"),
        }}
      />
    </>
  );
}

export function LoadDetail({ load }: { load: TransportLoadView }) {
  const pickupAddress = place(load.farmer.addressLine, load.farmer.city, load.farmer.state);
  const deliveryAddress = place(
    load.destination.addressLine,
    load.destination.city,
    load.destination.state,
    load.destination.postalCode,
  );
  return (
    <>
      <PageHeader
        title={`Load GH-${load.orderNumber}`}
        subtitle={`${load.listing.commodityType} - ${load.listing.gradeQuality}`}
        extra={
          <Link href="/transport/loads">
            <Button>All loads</Button>
          </Link>
        }
      />
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <Card title="Cargo and route" data-testid="load-cargo">
          <Descriptions
            bordered
            size="small"
            column={{ xs: 1, md: 2 }}
            items={[
              {
                key: "q",
                label: "Quantity purchased",
                children: formatQtyFor(load.listing.commodityType, load.quantity),
              },
              { key: "l", label: "Pickup location", children: load.listing.location },
              { key: "a", label: "Pickup availability", children: load.listing.pickupAvailability },
              { key: "d", label: "Delivery address", children: deliveryAddress || "-" },
              {
                key: "quote",
                label: "Your quote",
                children: <strong>{usd(load.quotedAmount)}</strong>,
              },
              ...(load.selectedAt
                ? [{ key: "s", label: "Selected", children: formatDate(load.selectedAt) }]
                : []),
            ]}
          />
          <p style={{ color: "var(--gh-text-2)", marginBottom: 0, marginTop: 12 }}>
            You bill the buyer after delivery; GrainHubb does not process transportation payments or
            track delivery.
          </p>
        </Card>

        <Card title="Seller (pickup contact)" data-testid="farmer-contact">
          <Descriptions
            size="small"
            column={1}
            items={[
              {
                key: "n",
                label: "Name",
                children: load.farmer.farmName
                  ? `${load.farmer.name} (${load.farmer.farmName})`
                  : load.farmer.name,
              },
              {
                key: "p",
                label: "Phone",
                children: <a href={`tel:${load.farmer.phone}`}>{load.farmer.phone}</a>,
              },
              ...(pickupAddress ? [{ key: "ad", label: "Address", children: pickupAddress }] : []),
            ]}
          />
        </Card>

        <Card title="Buyer contact (destination and billing)" data-testid="buyer-contact">
          {load.buyer && (
            <Descriptions
              size="small"
              column={1}
              items={[
                { key: "n", label: "Name", children: load.buyer.name },
                ...(load.buyer.company
                  ? [{ key: "co", label: "Company", children: load.buyer.company }]
                  : []),
                {
                  key: "p",
                  label: "Phone",
                  children: <a href={`tel:${load.buyer.phone}`}>{load.buyer.phone}</a>,
                },
              ]}
            />
          )}
        </Card>
      </div>
    </>
  );
}
