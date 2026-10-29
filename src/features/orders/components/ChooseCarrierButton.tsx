"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Popconfirm } from "antd";
import { selectTransportAction } from "@/features/checkout/actions";

/** Chooses a carrier's quote for an order. FINAL: the confirmation says so before anything happens. */
export function ChooseCarrierButton({
  orderId,
  bidId,
  companyName,
}: {
  orderId: string;
  bidId: string;
  companyName: string;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);

  async function choose() {
    setBusy(true);
    const r = await selectTransportAction({ orderId, bidId });
    setBusy(false);
    if (r.ok) {
      message.success(`${companyName} selected`);
      router.refresh();
    } else {
      message.error(r.error);
    }
  }

  return (
    <Popconfirm
      title={`Choose ${companyName}?`}
      description="This is final: it cannot be changed or cancelled. They will receive your name, phone and delivery address."
      okText="Choose carrier"
      onConfirm={choose}
    >
      <Button type="primary" loading={busy}>
        Choose
      </Button>
    </Popconfirm>
  );
}
