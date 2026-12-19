"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Result, Spin } from "antd";

interface PaymentState {
  orderStatus: string;
  paymentStatus: string;
  attemptStatus: string | null;
  deliveryStatus: string | null;
}

async function fetchState(orderId: string): Promise<PaymentState> {
  const res = await fetch(`/api/orders/${orderId}/status`, { cache: "no-store" });
  if (!res.ok) throw new Error("status unavailable");
  return res.json();
}

const isFinal = (s?: PaymentState) =>
  !!s &&
  (s.paymentStatus === "SUCCEEDED" ||
    s.orderStatus === "CANCELLED" ||
    s.attemptStatus === "FAILED" ||
    s.attemptStatus === "CANCELLED");

/** After this long without an answer the page stops looking stuck and offers a way out. */
const SLOW_AFTER_MS = 60_000;

/**
 * The browser coming back from the provider proves NOTHING. This page only reports what our own
 * database says, and keeps polling until the payment is confirmed (by the signed webhook, or by the
 * server asking the provider directly).
 */
export function ReturnView({ orderId, outcome }: { orderId: string; outcome: string | null }) {
  const { data, isError } = useQuery({
    queryKey: ["order-payment", orderId],
    queryFn: () => fetchState(orderId),
    refetchInterval: (q) => (isFinal(q.state.data) ? false : 2000),
    refetchIntervalInBackground: false,
  });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, []);

  const orderLink = (
    <Link href={`/buyer/orders/${orderId}`}>
      <Button type="primary">View order</Button>
    </Link>
  );
  const retry = (
    <Link href={`/buyer/checkout/${orderId}`}>
      <Button type="primary">Try again</Button>
    </Link>
  );

  if (data?.paymentStatus === "SUCCEEDED") {
    return (
      <Result
        status="success"
        // No payment attempt: the order had no platform fee and was confirmed without one.
        title={data.attemptStatus === null ? "Order confirmed" : "Platform fee paid"}
        subTitle={
          <span>
            {data.attemptStatus === null
              ? "Your order is confirmed (no platform fee was due)."
              : "You have paid the GrainHubb platform fee."}{" "}
            <strong>Next, pay the seller directly</strong> for the grain, outside GrainHubb. The
            seller will send you an invoice, and their contact details are on your order page.
          </span>
        }
        extra={[
          <Link key="seller" href={`/buyer/orders/${orderId}`}>
            <Button type="primary" data-testid="view-seller-contact">
              See seller contact and invoice details
            </Button>
          </Link>,
          <Link key="freight" href={`/buyer/orders/${orderId}?section=freight`}>
            <Button data-testid="get-freight-quotes">Get freight quotes (optional)</Button>
          </Link>,
        ]}
        data-testid="payment-result"
      />
    );
  }
  if (data?.orderStatus === "CANCELLED") {
    return (
      <Result
        status="warning"
        title="This order was cancelled"
        subTitle="The reservation expired or the order was cancelled, so the quantity was released."
        extra={orderLink}
        data-testid="payment-result"
      />
    );
  }
  if (data?.attemptStatus === "FAILED") {
    return (
      <Result
        status="error"
        title="Payment failed"
        subTitle="You have not been charged for this attempt. Your quantity stays reserved until the timer runs out."
        extra={retry}
        data-testid="payment-result"
      />
    );
  }
  if (data?.attemptStatus === "CANCELLED" || outcome === "cancelled") {
    return (
      <Result
        status="info"
        title="Payment cancelled"
        subTitle="No charge was made. You can return to checkout while your quantity is reserved."
        extra={retry}
        data-testid="payment-result"
      />
    );
  }
  if (isError) {
    return <Result status="warning" title="Could not check the payment status" extra={orderLink} />;
  }
  return (
    <Result
      icon={<Spin size="large" />}
      title="Payment pending verification"
      subTitle={
        slow
          ? "This is taking longer than usual. If your payment went through, your order will update on its own and you will get a notification. You will not be charged twice."
          : "We are waiting for confirmation from the payment provider. This page updates automatically."
      }
      extra={slow ? orderLink : undefined}
      data-testid="payment-pending"
    />
  );
}
