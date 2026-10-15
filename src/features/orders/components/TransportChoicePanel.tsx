"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Popconfirm, Rate, Typography } from "antd";
import { selectTransportAction } from "@/features/checkout/actions";

export interface TransportOption {
  bidId: string;
  companyName: string;
  quotedAmount: string;
  notes: string | null;
  rating: { average: string | null; count: number };
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

/**
 * Shown AFTER payment. Choosing a carrier is optional and FINAL (it cannot be changed or cancelled,
 * and the carrier cannot decline). The carrier then receives the buyer's name and phone.
 */
export function TransportChoicePanel({
  orderId,
  options,
}: {
  orderId: string;
  options: TransportOption[];
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [busy, setBusy] = useState<string | null>(null);

  async function choose(bidId: string) {
    setBusy(bidId);
    const r = await selectTransportAction({ orderId, bidId });
    setBusy(null);
    if (r.ok) {
      message.success("Carrier selected");
      router.refresh();
    } else {
      message.error(r.error);
    }
  }

  return (
    <Card
      title="Choose transportation (optional)"
      style={{ marginBottom: 16 }}
      data-testid="transport-choice"
    >
      <Typography.Paragraph type="secondary">
        Transportation is paid separately to the carrier after delivery and is not part of your
        GrainHubb payment. The quotes cover the whole load; if you bought only part of it, agree the
        adjusted cost with the carrier directly. If you have your own carrier, simply skip this. A
        choice is final.
      </Typography.Paragraph>
      {options.length === 0 ? (
        <Typography.Text type="secondary">
          No transportation companies have quoted this load.
        </Typography.Text>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {options.map((o) => (
            <div
              key={o.bidId}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                padding: "10px 12px",
                border: "1px solid var(--gh-border)",
                borderRadius: 10,
              }}
            >
              <div>
                <strong>{o.companyName}</strong>{" "}
                {o.rating.count > 0 && (
                  <span style={{ fontSize: 13 }}>
                    <Rate
                      disabled
                      allowHalf
                      value={Number(o.rating.average)}
                      style={{ fontSize: 12 }}
                    />{" "}
                    ({o.rating.count})
                  </span>
                )}
                <div>
                  Quote <strong>{usd(o.quotedAmount)}</strong> (whole load)
                </div>
                {o.notes && (
                  <div style={{ color: "var(--gh-text-2)", fontSize: 13 }}>{o.notes}</div>
                )}
              </div>
              <Popconfirm
                title={`Choose ${o.companyName}?`}
                description="This is final: it cannot be changed or cancelled. They will receive your name and phone."
                okText="Choose carrier"
                onConfirm={() => choose(o.bidId)}
              >
                <Button type="primary" loading={busy === o.bidId} disabled={busy !== null}>
                  Choose
                </Button>
              </Popconfirm>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
