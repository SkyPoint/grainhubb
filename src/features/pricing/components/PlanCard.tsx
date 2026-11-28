"use client";

import { Card, Tag, Typography } from "antd";
import { formatDate } from "@/lib/format";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export interface PlanCardProps {
  role: "BUYER" | "TRANSPORT";
  foundingUntil: Date | null;
  subscribedUntil: Date | null;
  /** Worked out on the server against one clock. */
  founding: boolean;
  subscribed: boolean;
  pricing: {
    standardFeePerTon: string;
    subscriberFeePerTon: string;
    foundingFeePerTon: string;
    buyerSubscriptionMonthly: string;
    transportSubscriptionMonthly: string | null;
    transportSubscriptionRequired: boolean;
  };
}

/** The user's plan on their dashboard: founding member, subscriber, or no subscription. */
export function PlanCard({
  role,
  foundingUntil,
  subscribedUntil,
  founding,
  subscribed,
  pricing,
}: PlanCardProps) {
  const foundingEnded = !!foundingUntil && !founding;

  const price =
    role === "BUYER"
      ? `${usd(pricing.buyerSubscriptionMonthly)}/month`
      : pricing.transportSubscriptionMonthly
        ? `${usd(pricing.transportSubscriptionMonthly)}/month`
        : null;

  // Buyers: the cheapest rate they qualify for, as at checkout.
  const rates = [Number(pricing.standardFeePerTon)];
  if (subscribed) rates.push(Number(pricing.subscriberFeePerTon));
  if (founding) rates.push(Number(pricing.foundingFeePerTon));
  const buyerRate = Math.min(...rates);

  const status = subscribed ? (
    <Tag color="green">Subscriber</Tag>
  ) : founding ? (
    <Tag color="gold">Founding member</Tag>
  ) : (
    <Tag>No subscription</Tag>
  );

  return (
    <Card
      title={<>Your plan {status}</>}
      data-testid="plan-card"
      style={{ marginBottom: 16 }}
      size="small"
    >
      {subscribed && (
        <Typography.Paragraph style={{ marginBottom: 8 }}>
          Your subscription is active until <strong>{formatDate(subscribedUntil!)}</strong>.
        </Typography.Paragraph>
      )}
      {founding && (
        <Typography.Paragraph style={{ marginBottom: 8 }}>
          As a founding member your subscription is free until{" "}
          <strong>{formatDate(foundingUntil!)}</strong>. Thank you for helping build GrainHubb.
        </Typography.Paragraph>
      )}
      {foundingEnded && !subscribed && (
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          Your founding member period ended on {formatDate(foundingUntil!)}.
        </Typography.Paragraph>
      )}

      {role === "BUYER" ? (
        <Typography.Paragraph style={{ marginBottom: 8 }}>
          Your transaction fee: <strong>{usd(String(buyerRate))} per short ton</strong> purchased,
          paid at checkout.
          {!subscribed && !founding && (
            <>
              {" "}
              Subscribe for {price} and pay {usd(pricing.subscriberFeePerTon)} per ton instead of{" "}
              {usd(pricing.standardFeePerTon)}.
            </>
          )}
        </Typography.Paragraph>
      ) : (
        !subscribed &&
        !founding && (
          <Typography.Paragraph style={{ marginBottom: 8 }}>
            {pricing.transportSubscriptionRequired
              ? "A subscription is required to bid on new loads."
              : "Bidding on loads is open to all carriers for now."}{" "}
            Subscription: {price ?? "pricing to be announced"}.
          </Typography.Paragraph>
        )
      )}

      {!subscribed && (
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>
          {founding
            ? "To keep your plan after the free period, contact the GrainHubb team."
            : "To subscribe, contact the GrainHubb team."}
        </Typography.Text>
      )}
    </Card>
  );
}
