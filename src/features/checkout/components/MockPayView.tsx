"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Space, Typography } from "antd";
import { mockPayAction } from "../actions";

/** Stand-in for a provider-hosted payment page (development / demo provider only). */
export function MockPayView({
  reference,
  amount,
  currency,
  orderNumber,
}: {
  reference: string;
  amount: string;
  currency: string;
  orderNumber: number | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(outcome: "succeed" | "fail" | "cancel") {
    setBusy(outcome);
    setError(null);
    const r = await mockPayAction({ reference, outcome });
    if (r.ok) {
      router.push(r.data.returnUrl);
      return;
    }
    setBusy(null);
    setError(r.error);
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <Card style={{ width: "100%", maxWidth: 440 }} data-testid="mock-pay">
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="Demo payment provider"
          description="Not a real charge. Choose an outcome to simulate what a real provider would report."
        />
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Pay for GrainHubb order GH-{orderNumber}
        </Typography.Title>
        <Typography.Title level={2} style={{ margin: "0 0 16px" }}>
          ${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2 })} {currency}
        </Typography.Title>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Space direction="vertical" style={{ width: "100%" }}>
          <Button
            type="primary"
            size="large"
            block
            loading={busy === "succeed"}
            disabled={!!busy}
            onClick={() => act("succeed")}
          >
            Pay now (succeed)
          </Button>
          <Button
            danger
            block
            loading={busy === "fail"}
            disabled={!!busy}
            onClick={() => act("fail")}
          >
            Simulate failed payment
          </Button>
          <Button block loading={busy === "cancel"} disabled={!!busy} onClick={() => act("cancel")}>
            Cancel and go back
          </Button>
        </Space>
      </Card>
    </div>
  );
}
