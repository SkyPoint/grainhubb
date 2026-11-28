"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Col, Form, InputNumber, Row, Switch, Typography } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import type { PricingSettings } from "@/server/services/settings";
import { setPricingAction } from "../actions";

interface FormValues {
  standardFeePerTon: number;
  subscriberFeePerTon: number;
  foundingFeePerTon: number;
  buyerSubscriptionMonthly: number;
  transportSubscriptionMonthly: number | null;
  transportSubscriptionRequired: boolean;
  foundingProgramOpen: boolean;
  foundingMonths: number;
}

const money = (name: keyof FormValues, label: string, suffix: string, extra?: string) => (
  <Form.Item
    name={name}
    label={label}
    extra={extra}
    rules={[{ required: true, message: "Enter an amount" }]}
  >
    <InputNumber
      min={0}
      max={10_000}
      precision={2}
      step={0.25}
      prefix="$"
      suffix={suffix}
      style={{ width: 220 }}
      inputMode="decimal"
      data-testid={`price-${name}`}
    />
  </Form.Item>
);

export function SettingsView({ pricing }: { pricing: PricingSettings }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(v: FormValues) {
    setBusy(true);
    setError(null);
    const r = await setPricingAction({
      ...v,
      transportSubscriptionMonthly: v.transportSubscriptionMonthly ?? null,
    });
    setBusy(false);
    if (r.ok) {
      message.success("Pricing updated");
      router.refresh();
    } else {
      applyFieldErrors(form, r.fieldErrors);
      setError(r.error);
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Pricing: transaction fees, subscriptions and the founding member program"
      />
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Form<FormValues>
        name="pricing"
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={save}
        initialValues={{
          standardFeePerTon: Number(pricing.standardFeePerTon),
          subscriberFeePerTon: Number(pricing.subscriberFeePerTon),
          foundingFeePerTon: Number(pricing.foundingFeePerTon),
          buyerSubscriptionMonthly: Number(pricing.buyerSubscriptionMonthly),
          transportSubscriptionMonthly:
            pricing.transportSubscriptionMonthly === null
              ? null
              : Number(pricing.transportSubscriptionMonthly),
          transportSubscriptionRequired: pricing.transportSubscriptionRequired,
          foundingProgramOpen: pricing.foundingProgramOpen,
          foundingMonths: pricing.foundingMonths,
        }}
      >
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <Card title="Buyer transaction fee (per short ton)" style={{ height: "100%" }}>
              <Typography.Paragraph type="secondary">
                Buyers pay GrainHubb this fee at checkout for each short ton (2,000 lb) they buy.
                Grain in bushels is converted with its standard bushel weight. The grain itself is
                paid for directly between buyer and seller. Changes apply to new orders only.
              </Typography.Paragraph>
              {money("standardFeePerTon", "No subscription", "/ ton")}
              {money("subscriberFeePerTon", "With a buyer subscription", "/ ton")}
              {money(
                "foundingFeePerTon",
                "Founding members, during their free months",
                "/ ton",
                "Set to $0 to waive the fee: those orders are confirmed without a card payment.",
              )}
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Subscriptions (monthly)" style={{ height: "100%" }}>
              <Typography.Paragraph type="secondary">
                Shown to buyers and transportation companies. Billing is handled outside GrainHubb
                for now: record each subscriber&apos;s paid-through date under Users → Plan.
              </Typography.Paragraph>
              {money("buyerSubscriptionMonthly", "Buyer subscription", "/ month")}
              <Form.Item
                name="transportSubscriptionMonthly"
                label="Transportation company subscription"
                extra="Leave empty while the price is not announced yet."
              >
                <InputNumber
                  min={0}
                  max={10_000}
                  precision={2}
                  prefix="$"
                  suffix="/ month"
                  style={{ width: 220 }}
                  inputMode="decimal"
                  data-testid="price-transportSubscriptionMonthly"
                />
              </Form.Item>
              <Form.Item
                name="transportSubscriptionRequired"
                label="Transportation companies must subscribe to bid"
                valuePropName="checked"
                extra="Off: any carrier can bid. On: only carriers with an active subscription or founding period can place new bids."
              >
                <Switch data-testid="transport-required" />
              </Form.Item>
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Founding member program">
              <Typography.Paragraph type="secondary">
                Founding buyers and transportation companies get the subscription free for their
                first months. While the program is open, everyone who signs up becomes a founding
                member automatically. You can also grant or remove it per account under Users →
                Plan. Close the program at launch.
              </Typography.Paragraph>
              <Form.Item
                name="foundingProgramOpen"
                label="Program open to new sign-ups"
                valuePropName="checked"
              >
                <Switch data-testid="founding-open" />
              </Form.Item>
              <Form.Item
                name="foundingMonths"
                label="Free period"
                rules={[{ required: true, message: "Enter a number of months" }]}
              >
                <InputNumber
                  min={1}
                  max={24}
                  precision={0}
                  suffix="months"
                  style={{ width: 160 }}
                />
              </Form.Item>
            </Card>
          </Col>
        </Row>
        <div style={{ marginTop: 16 }}>
          <Button type="primary" htmlType="submit" loading={busy} data-testid="save-pricing">
            Save pricing
          </Button>
          {pricing.updatedAt && (
            <Typography.Text type="secondary" style={{ marginLeft: 12 }}>
              Last changed {new Date(pricing.updatedAt).toLocaleString("en-US")}.
            </Typography.Text>
          )}
        </div>
      </Form>
    </>
  );
}
