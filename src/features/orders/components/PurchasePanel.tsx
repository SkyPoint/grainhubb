"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Descriptions, Form, InputNumber, Tabs, Typography } from "antd";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { calculateCheckout } from "@/lib/domain/rules";
import { FEE_TIER_LABEL, perTonFee, shortTons, type FeeTier } from "@/lib/domain/pricing";
import { formatPricePerUnit, formatQty } from "@/lib/format";
import { directPurchaseAction, submitOfferAction } from "../actions";

interface Props {
  listingId: string;
  askingPricePerBushel: string;
  availableQuantity: string;
  commodity: string;
  /** The buyer's per-ton rate. For the preview only: the server recomputes everything. */
  fee: { tier: FeeTier; ratePerTon: string };
  standardRatePerTon: string;
  subscriberRatePerTon: string;
  /** Seller-set minimum bushels per purchase (null = none). */
  minPurchaseQuantity: string | null;
  /** Grain is sold by the bushel, hay by the ton. */
  unit?: "BUSHEL" | "TON";
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function PurchasePanel({
  listingId,
  askingPricePerBushel,
  unit = "BUSHEL",
  availableQuantity,
  commodity,
  fee,
  standardRatePerTon,
  subscriberRatePerTon,
  minPurchaseQuantity,
}: Props) {
  const router = useRouter();
  const [buyForm] = Form.useForm<{ quantity?: number }>();
  const unitWord =
    unit === "TON"
      ? { plural: "tons", singular: "ton", short: "tons" }
      : { plural: "bushels", singular: "bushel", short: "bu" };
  const [offerForm] = Form.useForm<{ pricePerBushel?: number; quantity?: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buyQty = Form.useWatch("quantity", buyForm);
  const offerPrice = Form.useWatch("pricePerBushel", offerForm);
  const offerQty = Form.useWatch("quantity", offerForm);

  const preview = (qty: number, price: number | string) => {
    const tons = shortTons(commodity, qty, unit);
    return { tons, ...calculateCheckout(qty, price, perTonFee(tons, fee.ratePerTon)) };
  };
  const buyTotals = buyQty && buyQty > 0 ? preview(buyQty, askingPricePerBushel) : null;
  const offerTotals =
    offerQty && offerPrice && offerQty > 0 && offerPrice > 0 ? preview(offerQty, offerPrice) : null;
  const feeLabel = (tons: string) =>
    `${Number(tons).toLocaleString("en-US", { maximumFractionDigits: 3 })} short tons x ${usd(fee.ratePerTon)}/ton (${FEE_TIER_LABEL[fee.tier].toLowerCase()})`;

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
                  Asking price {formatPricePerUnit(askingPricePerBushel, unit)}. You can buy all or
                  part of the {formatQty(availableQuantity, unit)} available. The {unitWord.plural}{" "}
                  are reserved for you while you complete checkout.
                  {minPurchaseQuantity &&
                    ` Minimum purchase: ${formatQty(minPurchaseQuantity, unit)}, or everything that is left.`}
                </Typography.Paragraph>
                <Form.Item
                  name="quantity"
                  label={`Quantity (${unitWord.plural})`}
                  rules={[{ required: true, message: "Enter a quantity" }]}
                >
                  <InputNumber
                    min={0}
                    max={Number(availableQuantity)}
                    precision={3}
                    suffix={unitWord.short}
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
                      {
                        key: "t",
                        label: "Platform fee (paid to GrainHubb at checkout)",
                        children: (
                          <span>
                            <strong>{usd(buyTotals.platformFeeAmount)}</strong>
                            <br />
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {feeLabel(buyTotals.tons)}
                            </Typography.Text>
                          </span>
                        ),
                      },
                    ]}
                  />
                )}
                {fee.tier === "STANDARD" &&
                  Number(subscriberRatePerTon) < Number(standardRatePerTon) && (
                    <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
                      Subscribers pay {usd(subscriberRatePerTon)} per ton instead of{" "}
                      {usd(standardRatePerTon)}. See your plan on the dashboard.
                    </Typography.Paragraph>
                  )}
                <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
                  At checkout you pay only the platform fee. The seller then invoices you for the
                  grain and you pay them directly. Transportation is separate and optional: carriers
                  quote the haul once the fee is paid, and you pay the carrier directly.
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
                  Offer below the {formatPricePerUnit(askingPricePerBushel, unit)} asking price.
                  Nothing is reserved until the seller accepts. There are no counteroffers: the
                  seller accepts or declines.
                </Typography.Paragraph>
                <Form.Item
                  name="pricePerBushel"
                  label={`Your price per ${unitWord.singular}`}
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
                  label={`Quantity (${unitWord.plural})`}
                  rules={[{ required: true, message: "Enter a quantity" }]}
                >
                  <InputNumber
                    min={0}
                    max={Number(availableQuantity)}
                    precision={3}
                    suffix={unitWord.short}
                    style={{ width: "100%" }}
                    inputMode="decimal"
                  />
                </Form.Item>
                {offerTotals && (
                  <Typography.Paragraph>
                    If accepted, commodity total: <strong>{usd(offerTotals.commodityTotal)}</strong>
                    , platform fee about <strong>{usd(offerTotals.platformFeeAmount)}</strong> (
                    {feeLabel(offerTotals.tons)})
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
