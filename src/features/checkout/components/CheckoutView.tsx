"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Col, Descriptions, Row, Space, Tag, Typography } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatBushels, formatPricePerBushel } from "@/lib/format";
import { startCheckoutAction } from "../actions";

export interface CheckoutData {
  orderId: string;
  orderNumber: number | null;
  commodity: string;
  grade: string;
  quantity: string;
  pricePerBushel: string;
  commodityTotal: string;
  platformFeeAmount: string;
  checkoutTotal: string;
  currency: string;
  /** Quotes so far: informational only. A carrier is chosen AFTER payment. */
  options: { bidId: string; companyName: string; quotedAmount: string; notes: string | null }[];
  payable: boolean;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function CheckoutView({ data }: { data: CheckoutData }) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setPaying(true);
    setError(null);
    const r = await startCheckoutAction({ orderId: data.orderId });
    if (r.ok) {
      window.location.assign(r.data.redirectUrl);
      return;
    }
    setPaying(false);
    setError(r.error);
  }

  return (
    <>
      <PageHeader
        title="Checkout"
        subtitle={`Order GH-${data.orderNumber} - ${data.commodity}`}
        extra={
          <Link href={`/buyer/orders/${data.orderId}`}>
            <Button>Back to order</Button>
          </Link>
        }
      />
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      {!data.payable && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="This order can no longer be paid. It may have expired or already been paid."
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={13}>
          <Card title="Pay GrainHubb for the grain" data-testid="checkout-summary">
            <Descriptions
              size="small"
              column={1}
              bordered
              items={[
                { key: "g", label: "Commodity", children: `${data.commodity} (${data.grade})` },
                { key: "q", label: "Quantity", children: formatBushels(data.quantity) },
                {
                  key: "p",
                  label: "Agreed price",
                  children: formatPricePerBushel(data.pricePerBushel),
                },
                { key: "s", label: "Commodity subtotal", children: usd(data.commodityTotal) },
                ...(Number(data.platformFeeAmount) > 0
                  ? [{ key: "f", label: "Platform fee", children: usd(data.platformFeeAmount) }]
                  : []),
                {
                  key: "t",
                  label: <strong>GrainHubb checkout total</strong>,
                  children: (
                    <strong data-testid="checkout-total" style={{ fontSize: 20 }}>
                      {usd(data.checkoutTotal)} {data.currency}
                    </strong>
                  ),
                },
              ]}
            />
            <Typography.Paragraph type="secondary" style={{ margin: "12px 0" }}>
              This is the only amount GrainHubb charges. You cannot complete the purchase without
              paying.
            </Typography.Paragraph>
            <Button
              type="primary"
              size="large"
              block
              loading={paying}
              disabled={!data.payable}
              onClick={pay}
            >
              Pay {usd(data.checkoutTotal)} securely
            </Button>
          </Card>
        </Col>

        <Col xs={24} lg={11}>
          <Card
            title={
              <Space>
                Transportation <Tag>Optional</Tag>
              </Space>
            }
            data-testid="transport-panel"
            styles={{ body: { background: "var(--gh-surface-2)" } }}
          >
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              title="Paid separately to transportation provider - not included in GrainHubb checkout."
            />
            <Typography.Paragraph>
              After you pay, you can choose one of the transportation companies below, or use your
              own carrier. A choice is final: it cannot be changed or cancelled.
            </Typography.Paragraph>
            {data.options.length === 0 ? (
              <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                No transportation companies have quoted this load yet.
              </Typography.Paragraph>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {data.options.map((o) => (
                  <div key={o.bidId}>
                    <strong>{o.companyName}</strong>: {usd(o.quotedAmount)} (whole load)
                    {o.notes && (
                      <div style={{ color: "var(--gh-text-2)", fontSize: 13 }}>{o.notes}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>
    </>
  );
}
