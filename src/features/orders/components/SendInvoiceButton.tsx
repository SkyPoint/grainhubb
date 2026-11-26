"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, DatePicker, Descriptions, Form, Input, Modal } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { sendInvoiceAction } from "../actions";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

/**
 * The seller invoices the buyer for the grain from here. GrainHubb emails the invoice to the buyer
 * (replies go to the seller); the buyer pays the seller directly, outside GrainHubb. The amount is
 * fixed to the order's grain total and cannot be edited.
 */
export function SendInvoiceButton({
  orderId,
  orderNumber,
  buyerName,
  commodityTotal,
  existing,
  disabled,
}: {
  orderId: string;
  orderNumber: number | null;
  buyerName: string;
  commodityTotal: string;
  existing: { paymentInstructions: string | null; dueDate: string | null } | null;
  disabled?: boolean;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form] = Form.useForm<{ paymentInstructions: string; dueDate: Dayjs | null }>();
  const resend = existing !== null;

  async function send(v: { paymentInstructions: string; dueDate: Dayjs | null }) {
    setBusy(true);
    setError(null);
    const r = await sendInvoiceAction({
      orderId,
      paymentInstructions: v.paymentInstructions,
      dueDate: v.dueDate ? v.dueDate.format("YYYY-MM-DD") : null,
    });
    setBusy(false);
    if (r.ok) {
      message.success(resend ? "Invoice updated and sent again" : "Invoice sent to the buyer");
      setOpen(false);
      router.refresh();
    } else {
      setError(r.fieldErrors?.paymentInstructions ?? r.error);
    }
  }

  return (
    <>
      <Button
        type={resend ? "default" : "primary"}
        onClick={() => setOpen(true)}
        disabled={disabled}
        data-testid="send-invoice"
      >
        {resend ? "Update and resend invoice" : "Send invoice to buyer"}
      </Button>
      <Modal
        open={open}
        title={`Invoice for order GH-${orderNumber}`}
        okText={resend ? "Send again" : "Send invoice"}
        confirmLoading={busy}
        onOk={() => form.submit()}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Descriptions
          size="small"
          column={1}
          bordered
          style={{ marginBottom: 16 }}
          items={[
            { key: "to", label: "To", children: buyerName },
            { key: "amt", label: "Amount due", children: <strong>{usd(commodityTotal)}</strong> },
          ]}
        />
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={send}
          initialValues={{
            paymentInstructions: existing?.paymentInstructions ?? "",
            dueDate: existing?.dueDate ? dayjs(existing.dueDate) : null,
          }}
        >
          <Form.Item
            name="paymentInstructions"
            label="How should the buyer pay you?"
            extra="For example bank name, account and routing number, or who to make a cheque out to and where to send it."
            rules={[{ required: true, message: "Tell the buyer how to pay you" }]}
          >
            <Input.TextArea
              rows={4}
              maxLength={1000}
              showCount
              data-testid="invoice-instructions"
            />
          </Form.Item>
          <Form.Item name="dueDate" label="Due date (optional)">
            <DatePicker
              style={{ width: "100%" }}
              disabledDate={(d) => d.isBefore(dayjs().startOf("day"))}
            />
          </Form.Item>
        </Form>
        <p style={{ color: "var(--gh-text-2)", marginBottom: 0 }}>
          GrainHubb emails this to the buyer. They pay you directly, outside GrainHubb, and replies
          come to your email.
        </p>
      </Modal>
    </>
  );
}
