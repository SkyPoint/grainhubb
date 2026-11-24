"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Empty, Form, Input, Modal, Select, Table } from "antd";
import { formatDate } from "@/lib/format";
import type { SampleStatus } from "@/lib/constants/enums";
import { markShippedAction, requestSampleAction } from "../actions";
import { SampleStatusTag } from "./SampleStatusTag";

export interface SampleItem {
  id: string;
  code: string;
  commodity: string;
  location: string;
  status: SampleStatus;
  requestedAt: string;
  trackingNumber: string | null;
}

export function FarmerSamples({
  samples,
  listings,
}: {
  samples: SampleItem[];
  listings: { id: string; label: string }[];
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [listingId, setListingId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shipFor, setShipFor] = useState<SampleItem | null>(null);
  const [tracking, setTracking] = useState("");

  async function request() {
    if (!listingId) return;
    setBusy(true);
    setError(null);
    const r = await requestSampleAction({ listingId });
    setBusy(false);
    if (r.ok) {
      message.success(`Kit ${r.data.code} created. Print the label and send your sample.`);
      router.push(`/farmer/samples/${r.data.code}/label`);
    } else setError(r.error);
  }

  async function ship() {
    if (!shipFor) return;
    const r = await markShippedAction({ sampleId: shipFor.id, trackingNumber: tracking });
    if (r.ok) {
      message.success("Marked as shipped");
      setShipFor(null);
      setTracking("");
      router.refresh();
    } else message.error(r.error);
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Card title="Request a sample kit">
        <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>
          Pick the listing the sample is for. You get a unique sample number and a printable bag
          label with a QR code that ties your sample to that listing. Mail your sample to GrainHubb;
          once it is tested and reviewed, the results appear on your listing as{" "}
          <strong>Sample tested</strong>.
        </p>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Select
            style={{ minWidth: 280 }}
            placeholder="Choose a listing"
            value={listingId}
            onChange={setListingId}
            options={listings.map((l) => ({ value: l.id, label: l.label }))}
            aria-label="Listing"
          />
          <Button type="primary" onClick={request} loading={busy} disabled={!listingId}>
            Create kit
          </Button>
        </div>
      </Card>
      <Card title="My samples">
        {samples.length === 0 ? (
          <Empty description="No samples yet" />
        ) : (
          <Table
            rowKey="id"
            pagination={false}
            dataSource={samples}
            scroll={{ x: true }}
            columns={[
              { title: "Sample", render: (_: unknown, r: SampleItem) => <strong>{r.code}</strong> },
              { title: "Commodity", dataIndex: "commodity" },
              {
                title: "Status",
                render: (_: unknown, r: SampleItem) => <SampleStatusTag status={r.status} />,
              },
              {
                title: "Requested",
                render: (_: unknown, r: SampleItem) => formatDate(r.requestedAt),
              },
              {
                title: "",
                align: "right" as const,
                render: (_: unknown, r: SampleItem) => (
                  <>
                    <Link href={`/farmer/samples/${r.code}/label`}>
                      <Button size="small">Label</Button>
                    </Link>{" "}
                    {r.status === "REQUESTED" && (
                      <Button size="small" onClick={() => setShipFor(r)}>
                        Mark shipped
                      </Button>
                    )}
                  </>
                ),
              },
            ]}
          />
        )}
      </Card>
      <Modal
        open={!!shipFor}
        title={`Sample ${shipFor?.code} shipped`}
        okText="Mark shipped"
        onOk={ship}
        onCancel={() => setShipFor(null)}
        destroyOnHidden
      >
        <Form layout="vertical">
          <Form.Item label="Tracking number (optional)">
            <Input
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
              maxLength={60}
              aria-label="Tracking number (optional)"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
