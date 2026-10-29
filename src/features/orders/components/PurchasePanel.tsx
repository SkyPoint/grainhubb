"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Descriptions, Form, InputNumber, Tabs, Typography } from "antd";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { calculateCheckout } from "@/lib/domain/rules";
import { formatBushels, formatPricePerBushel } from "@/lib/format";
import { directPurchaseAction, submitOfferAction } from "../actions";

interface Props {
  listingId: string;
  askingPricePerBushel: string;
  availableQuantity: string;
  /** For the preview only: the server recomputes everything. */
  platformFeePercent: number;
  /** Seller-set minimum bushels per purchase (null = none). */
  minPurchaseQuantity: string | null;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function PurchasePanel({
  listingId,
  askingPricePerBushel,
  availableQuantity,
  platformFeePercent,
  minPurchaseQuantity,
}: Props) {
  const router = useRouter();
  const [buyForm] = Form.useForm<{ quantity?: number }>();
  const [offerForm] = Form.useForm<{ pricePerBushel?: number; quantity?: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buyQty = Form.useWatch("quantity", buyForm);
  const offerPrice = Form.useWatch("pricePerBushel", offerForm);
  const offerQty = Form.useWatch("quantity", offerForm);

  const buyTotals =
    buyQty && buyQty > 0
      ? calculateCheckout(buyQty, askingPricePerBushel, platformFeePercent)
      : null;
  const offerTotals =
    offerQty && offerPrice && offerQty > 0 && offerPrice > 0
      ? calculateCheckout(offerQty, offerPrice, platformFeePercent)
      : null;

  async function buy(v: { quantity?: number }) {
    setBusy(true);
    setError(null);
    const result = await directPurchaseAction({ listingId, quantity: v.quantity });
    if (result.ok) {
      router.push(`/buyer/orders/${result.data.orderId}`);
      return;
    }
    setBusy(false);
    applyFieldErrors(buyForm, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
    router.refresh(); // quantities may have changed while the buyer was looking
  }

  async function offer(v: { pricePerBushel?: number; quantity?: number }) {
    setBusy(true);
    setError(null);
    const result = await submitOfferAction({
      listingId,
      pricePerBushel: v.pricePerBushel,
      quantity: v.quantity,
    });
    if (result.ok) {
      router.push("/buyer/offers");
      return;
    }
    setBusy(false);
    applyFieldErrors(offerForm, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
  }

  return (
    <Card title="Purchase" data-testid="purchase-panel" style={{ marginBottom: 16 }}>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Tabs
        items={[
          {
            key: "buy",
            label: "Buy at asking price",
            children: (
              <Form
                name="buy"
                form={buyForm}
                layout="vertical"
                requiredMark={false}
                onFinish={buy}
                style={{ maxWidth: 460 }}
              >
                <Typography.Paragraph type="secondary">
                  Asking price {formatPricePerBushel(askingPricePerBushel)}. You can buy all or part
                  of the {formatBushels(availableQuantity)} available. The bushels are reserved for
                  you while you complete checkout.
                  {minPurchaseQuantity &&
                    ` Minimum purchase: ${formatBushels(minPurchaseQuantity)}, or everything that is left.`}
                </Typography.Paragraph>
                <Form.Item
                  name="quantity"
                  label="Quantity (bushels)"
                  rules={[{ required: true, message: "Enter a quantity" }]}
                >
                  <InputNumber
                    min={0}
                    max={Number(availableQuantity)}
                    precision={3}
                    suffix="bu"
                    style={{ width: "100%" }}
                    inputMode="decimal"
                  />
                </Form.Item>
                {buyTotals && (
                  <Descriptions
                    size="small"
                    column={1}
                    style={{ marginBottom: 16 }}
                    items={[
                      {
                        key: "c",
                        label: "Commodity total",
                        children: usd(buyTotals.commodityTotal),
                      },
                      ...(platformFeePercent > 0
                        ? [
                            {
                              key: "f",
                              label: "Platform fee",
                              children: usd(buyTotals.platformFeeAmount),
                            },
                          ]
                        : []),
                      {
                        key: "t",
                        label: "GrainHubb checkout total",
                        children: <strong>{usd(buyTotals.checkoutTotal)}</strong>,
                      },
                    ]}
                  />
                )}
                <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
                  Transportation is separate and optional: once you have paid, carriers quote the
                  haul to your destination. It is paid directly to the carrier and is not included
                  in the GrainHubb total.
                </Typography.Paragraph>
                <Button type="primary" htmlType="submit" loading={busy}>
                  Reserve and continue
                </Button>
              </Form>
            ),
          },
          {
            key: "offer",
            label: "Make an offer",
            children: (
              <Form
                name="offer"
                form={offerForm}
                layout="vertical"
                requiredMark={false}
                onFinish={offer}
                style={{ maxWidth: 460 }}
              >
                <Typography.Paragraph type="secondary">
                  Offer below the {formatPricePerBushel(askingPricePerBushel)} asking price. Nothing
                  is reserved until the seller accepts. There are no counteroffers: the seller
                  accepts or declines.
                </Typography.Paragraph>
                <Form.Item
                  name="pricePerBushel"
                  label="Your price per bushel"
                  rules={[{ required: true, message: "Enter your price" }]}
                >
                  <InputNumber
                    min={0}
                    max={Number(askingPricePerBushel)}
                    precision={4}
                    step={0.05}
                    prefix="$"
                    style={{ width: "100%" }}
                    inputMode="decimal"
                  />
                </Form.Item>
                <Form.Item
                  name="quantity"
                  label="Quantity (bushels)"
                  rules={[{ required: true, message: "Enter a quantity" }]}
                >
                  <InputNumber
                    min={0}
                    max={Number(availableQuantity)}
                    precision={3}
                    suffix="bu"
                    style={{ width: "100%" }}
                    inputMode="decimal"
                  />
                </Form.Item>
                {offerTotals && (
                  <Typography.Paragraph>
                    If accepted, commodity total: <strong>{usd(offerTotals.commodityTotal)}</strong>
                  </Typography.Paragraph>
                )}
                <Button type="primary" htmlType="submit" loading={busy}>
                  Submit offer
                </Button>
              </Form>
            ),
          },
        ]}
      />
    </Card>
  );
}
