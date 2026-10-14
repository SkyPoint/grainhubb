"use client";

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

/**
 * The browser coming back from the provider proves NOTHING. This page only reports what our own
 * database says, and keeps polling until the (signed) webhook has been processed.
 */
export function ReturnView({ orderId, outcome }: { orderId: string; outcome: string | null }) {
  const { data, isError } = useQuery({
    queryKey: ["order-payment", orderId],
    queryFn: () => fetchState(orderId),
    refetchInterval: (q) => (isFinal(q.state.data) ? false : 1500),
    refetchIntervalInBackground: false,
  });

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
        title="Payment confirmed"
        subTitle="Your order is paid and delivery has been scheduled."
        extra={orderLink}
        data-testid="payment-result"
      />
    );
  }
  if (data?.orderStatus === "CANCELLED") {
    return (
      <Result
        status="warning"
        title="This order was cancelled"
        subTitle="The reservation expired or the order was cancelled, so the bushels were released."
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
        subTitle="You have not been charged for this attempt. Your bushels stay reserved until the timer runs out."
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
        subTitle="No charge was made. You can return to checkout while your bushels are reserved."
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
      subTitle="We are waiting for confirmation from the payment provider. This page updates automatically."
      data-testid="payment-pending"
    />
  );
}
