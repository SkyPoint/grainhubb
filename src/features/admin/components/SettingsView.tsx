"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Form, InputNumber, Typography } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { setPlatformFeeAction } from "../actions";

export function SettingsView({
  fee,
}: {
  fee: { percent: number; isSet: boolean; updatedAt: Date | null };
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(v: { percent: number }) {
    setBusy(true);
    setError(null);
    const r = await setPlatformFeeAction({ percent: v.percent });
    setBusy(false);
    if (r.ok) {
      message.success("Platform fee updated");
      router.refresh();
    } else {
      setError(r.error);
    }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Platform fee charged at checkout" />
      {!(fee.percent > 0) && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          data-testid="fee-not-set"
          title="No platform fee is set, so buyers cannot buy yet. Set one below."
        />
      )}
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Card title="Platform fee" style={{ maxWidth: 560 }}>
        <Typography.Paragraph type="secondary">
          Buyers pay GrainHubb only this fee, as a percentage of the grain total, when they check
          out. The grain itself is paid for directly between buyer and seller. A change applies to
          new orders only: orders already created keep the fee they were created with.
        </Typography.Paragraph>
        <Form
          name="fee"
          layout="vertical"
          requiredMark={false}
          initialValues={{ percent: fee.percent > 0 ? fee.percent : undefined }}
          onFinish={save}
        >
          <Form.Item
            name="percent"
            label="Fee (% of the grain total)"
            rules={[{ required: true, message: "Enter a percentage" }]}
          >
            <InputNumber
              min={0.01}
              max={100}
              precision={2}
              step={0.5}
              suffix="%"
              style={{ width: 180 }}
              inputMode="decimal"
              data-testid="fee-input"
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>
            Save fee
          </Button>
        </Form>
        {fee.updatedAt && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
            Last changed {new Date(fee.updatedAt).toLocaleString("en-US")}.
          </Typography.Paragraph>
        )}
      </Card>
    </>
  );
}
