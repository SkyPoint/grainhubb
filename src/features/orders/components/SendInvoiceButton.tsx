"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Col,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Modal,
  Row,
  Segmented,
  Select,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { sendInvoiceAction } from "../actions";
import { isValidRoutingNumber, type PaymentDetails } from "../payment-details";

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

type Method = PaymentDetails["method"];

interface FormValues {
  method: Method;
  accountName?: string;
  bankName?: string;
  accountType?: "CHECKING" | "SAVINGS";
  accountNumber?: string;
  routingNumber?: string;
  payableTo?: string;
  mailingAddress?: string;
  details?: string;
  note?: string;
  dueDate: Dayjs | null;
}

/** Builds exactly the fields of the chosen method, so nothing stale is sent. */
function toPayment(v: FormValues): PaymentDetails {
  const note = v.note?.trim() || undefined;
  if (v.method === "BANK_TRANSFER") {
    return {
      method: "BANK_TRANSFER",
      accountName: v.accountName ?? "",
      bankName: v.bankName ?? "",
      accountType: v.accountType ?? "CHECKING",
      accountNumber: v.accountNumber ?? "",
      routingNumber: v.routingNumber ?? "",
      note,
    };
  }
  if (v.method === "CHEQUE") {
    return {
      method: "CHEQUE",
      payableTo: v.payableTo ?? "",
      mailingAddress: v.mailingAddress ?? "",
      note,
    };
  }
  return { method: "OTHER", details: v.details ?? "", note };
}

const digitsOnly = (e: React.ChangeEvent<HTMLInputElement>) => {
  e.target.value = e.target.value.replace(/[^0-9]/g, "");
};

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
  const [form] = Form.useForm<FormValues>();
  const method = Form.useWatch("method", form) ?? "BANK_TRANSFER";
  const resend = existing !== null;

  async function send(v: FormValues) {
    setBusy(true);
    setError(null);
    const r = await sendInvoiceAction({
      orderId,
      payment: toPayment(v),
      dueDate: v.dueDate ? v.dueDate.format("YYYY-MM-DD") : null,
    });
    setBusy(false);
    if (r.ok) {
      message.success(resend ? "Invoice updated and sent again" : "Invoice sent to the buyer");
      setOpen(false);
      router.refresh();
    } else {
      setError(r.error);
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
        width={560}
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
        {resend && existing?.paymentInstructions && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Last invoice sent"
            description={
              <span style={{ whiteSpace: "pre-wrap" }}>{existing.paymentInstructions}</span>
            }
          />
        )}
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={send}
          initialValues={{
            method: "BANK_TRANSFER",
            accountType: "CHECKING",
            dueDate: existing?.dueDate ? dayjs(existing.dueDate) : null,
          }}
        >
          <Form.Item name="method" label="How should the buyer pay you?">
            <Segmented
              block
              options={[
                { value: "BANK_TRANSFER", label: "Bank transfer" },
                { value: "CHEQUE", label: "Cheque" },
                { value: "OTHER", label: "Other" },
              ]}
            />
          </Form.Item>

          {method === "BANK_TRANSFER" && (
            <>
              <Form.Item
                name="accountName"
                label="Account holder name"
                rules={[
                  { required: true, whitespace: true, message: "Enter the account holder name" },
                  { min: 2, message: "Enter the account holder name" },
                ]}
              >
                <Input maxLength={100} autoComplete="off" placeholder="Name on the account" />
              </Form.Item>
              <Row gutter={12}>
                <Col xs={24} sm={14}>
                  <Form.Item
                    name="bankName"
                    label="Bank name"
                    rules={[{ required: true, whitespace: true, message: "Enter the bank name" }]}
                  >
                    <Input
                      maxLength={100}
                      autoComplete="off"
                      placeholder="e.g. First National Bank"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={10}>
                  <Form.Item name="accountType" label="Account type">
                    <Select
                      options={[
                        { value: "CHECKING", label: "Checking" },
                        { value: "SAVINGS", label: "Savings" },
                      ]}
                    />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="accountNumber"
                    label="Account number"
                    rules={[
                      { required: true, message: "Enter the account number" },
                      { pattern: /^[0-9]{4,17}$/, message: "4 to 17 digits, numbers only" },
                    ]}
                  >
                    <Input
                      inputMode="numeric"
                      maxLength={17}
                      autoComplete="off"
                      onChange={digitsOnly}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="routingNumber"
                    label="Routing number"
                    extra="9 digits"
                    rules={[
                      { required: true, message: "Enter the routing number" },
                      {
                        validator: (_, v: string | undefined) =>
                          !v || isValidRoutingNumber(v)
                            ? Promise.resolve()
                            : Promise.reject(new Error("Enter a valid 9-digit routing number")),
                      },
                    ]}
                  >
                    <Input
                      inputMode="numeric"
                      maxLength={9}
                      autoComplete="off"
                      onChange={digitsOnly}
                    />
                  </Form.Item>
                </Col>
              </Row>
            </>
          )}

          {method === "CHEQUE" && (
            <>
              <Form.Item
                name="payableTo"
                label="Make the cheque payable to"
                rules={[
                  { required: true, whitespace: true, message: "Enter who the cheque is for" },
                ]}
              >
                <Input maxLength={100} autoComplete="off" placeholder="Name or business name" />
              </Form.Item>
              <Form.Item
                name="mailingAddress"
                label="Mail it to"
                rules={[
                  { required: true, whitespace: true, message: "Enter the mailing address" },
                  { min: 8, message: "Enter the full mailing address" },
                ]}
              >
                <Input maxLength={200} autoComplete="off" placeholder="Street, city, state, ZIP" />
              </Form.Item>
            </>
          )}

          {method === "OTHER" && (
            <Form.Item
              name="details"
              label="Payment details"
              extra="For example Zelle or PayPal address, or cash on pickup."
              rules={[
                { required: true, whitespace: true, message: "Describe how to pay you" },
                { min: 10, message: "Add a little more detail (at least 10 characters)" },
              ]}
            >
              <Input.TextArea rows={3} maxLength={500} />
            </Form.Item>
          )}

          <Row gutter={12}>
            <Col xs={24} sm={10}>
              <Form.Item name="dueDate" label="Due date (optional)">
                <DatePicker
                  style={{ width: "100%" }}
                  disabledDate={(d) => d.isBefore(dayjs().startOf("day"))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={14}>
              <Form.Item name="note" label="Note to the buyer (optional)">
                <Input maxLength={200} autoComplete="off" placeholder="e.g. pay before pickup" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <p style={{ color: "var(--gh-text-2)", marginBottom: 0 }}>
          GrainHubb emails this to the buyer. They pay you directly, outside GrainHubb, and replies
          come to your email.
        </p>
      </Modal>
    </>
  );
}
