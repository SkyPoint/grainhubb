"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, DatePicker, Form, Modal, Space, Typography } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import type { AdminUserRow } from "@/server/services/admin";
import { updateMembershipAction } from "../actions";

const toDay = (d: Date | null) => (d ? dayjs(d) : null);
const iso = (d: Dayjs | null | undefined) => (d ? d.format("YYYY-MM-DD") : null);

/** Starts from the later of today and the current end date, so extending never loses paid time. */
const extend = (current: Dayjs | null | undefined, months: number) => {
  const today = dayjs();
  return (current && current.isAfter(today) ? current : today).add(months, "month");
};

/**
 * Admin: set a buyer's or transportation company's founding period and paid-through date. Billing
 * happens outside GrainHubb for launch, so an admin records here how far a subscription is paid.
 */
export function MembershipButton({
  row,
  foundingMonths,
}: {
  row: AdminUserRow;
  foundingMonths: number;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form] = Form.useForm<{ foundingUntil: Dayjs | null; subscribedUntil: Dayjs | null }>();

  async function save() {
    const v = form.getFieldsValue();
    setBusy(true);
    setError(null);
    const r = await updateMembershipAction({
      userId: row.id,
      foundingUntil: iso(v.foundingUntil),
      subscribedUntil: iso(v.subscribedUntil),
    });
    setBusy(false);
    if (r.ok) {
      message.success("Plan updated");
      setOpen(false);
      router.refresh();
    } else {
      setError(r.error);
    }
  }

  return (
    <>
      <Button
        onClick={() => {
          form.setFieldsValue({
            foundingUntil: toDay(row.foundingUntil),
            subscribedUntil: toDay(row.subscribedUntil),
          });
          setError(null);
          setOpen(true);
        }}
      >
        Plan
      </Button>
      <Modal
        open={open}
        title={`Subscription: ${row.email}`}
        okText="Save"
        confirmLoading={busy}
        onOk={save}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">
          Subscriptions are billed outside GrainHubb for now. Record here how long this account is
          covered. Clear a date to end it.
        </Typography.Paragraph>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item
            label="Founding member: subscription free until"
            extra="Founding members get the subscription free for their first months."
          >
            <Space wrap>
              <Form.Item name="foundingUntil" noStyle>
                <DatePicker allowClear aria-label="Founding member until" />
              </Form.Item>
              <Button
                onClick={() =>
                  form.setFieldValue("foundingUntil", dayjs().add(foundingMonths, "month"))
                }
              >
                {foundingMonths} months from today
              </Button>
            </Space>
          </Form.Item>
          <Form.Item
            label="Paid subscription: active until"
            extra="Extend this each time the subscriber pays."
          >
            <Space wrap>
              <Form.Item name="subscribedUntil" noStyle>
                <DatePicker allowClear aria-label="Subscription active until" />
              </Form.Item>
              <Button
                onClick={() =>
                  form.setFieldValue(
                    "subscribedUntil",
                    extend(form.getFieldValue("subscribedUntil"), 1),
                  )
                }
              >
                + 1 month
              </Button>
              <Button
                onClick={() =>
                  form.setFieldValue(
                    "subscribedUntil",
                    extend(form.getFieldValue("subscribedUntil"), 12),
                  )
                }
              >
                + 1 year
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
