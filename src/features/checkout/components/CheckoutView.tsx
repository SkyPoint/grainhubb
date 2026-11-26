"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Col, Descriptions, Row, Space, Tag, Typography } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatQtyFor, formatPriceFor } from "@/lib/format";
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
  currency: string;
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
          <Card title="Pay the GrainHubb platform fee" data-testid="checkout-summary">
            <Descriptions
              size="small"
              column={1}
              bordered
              items={[
                { key: "g", label: "Commodity", children: `${data.commodity} (${data.grade})` },
                {
                  key: "q",
                  label: "Quantity",
                  children: formatQtyFor(data.commodity, data.quantity),
                },
                {
                  key: "p",
                  label: "Agreed price",
                  children: formatPriceFor(data.commodity, data.pricePerBushel),
                },
                {
                  key: "s",
                  label: "Grain total (paid to the seller)",
                  children: usd(data.commodityTotal),
                },
                {
                  key: "t",
                  label: <strong>Platform fee (pay now)</strong>,
                  children: (
                    <strong data-testid="checkout-total" style={{ fontSize: 20 }}>
                      {usd(data.platformFeeAmount)} {data.currency}
                    </strong>
                  ),
                },
              ]}
            />
            <Alert
              type="info"
              showIcon
              style={{ margin: "12px 0" }}
              title="You only pay the platform fee here. After that you get the seller's contact details, the seller sends you an invoice for the grain, and you pay them directly."
            />
            <Button
              type="primary"
              size="large"
              block
              loading={paying}
              disabled={!data.payable}
              onClick={pay}
            >
              Pay {usd(data.platformFeeAmount)} platform fee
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
            <Typography.Paragraph style={{ marginBottom: 0 }}>
              After you pay, tell us where the grain is going and transportation companies will
              quote the haul. Choose one of their quotes, or use your own carrier. A choice is
              final: it cannot be changed or cancelled.
            </Typography.Paragraph>
          </Card>
        </Col>
      </Row>
    </>
  );
}
