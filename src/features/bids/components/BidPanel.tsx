"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Space,
} from "antd";
import { StatusTag } from "@/components/ui/StatusTag";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { formatDate } from "@/lib/format";
import { placeBidAction, updateBidAction, withdrawBidAction } from "../actions";

export interface BidView {
  id: string;
  quotedAmount: string;
  notes: string | null;
  status: "ACTIVE" | "SELECTED" | "WITHDRAWN";
  updatedAt: Date;
}

interface Props {
  listingId: string;
  /** Listing is Active/Partially Sold with stock: required to place or edit a bid. */
  listingOpen: boolean;
  bid: BidView | null;
  otherBidCount: number;
}

interface FormValues {
  quotedAmount: number;
  notes?: string;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

export function BidPanel({ listingId, listingOpen, bid, otherBidCount }: Props) {
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const live = bid && bid.status !== "WITHDRAWN" ? bid : null;
  const showForm = listingOpen && (!live || editing);

  async function onFinish(v: FormValues) {
    setSaving(true);
    setError(null);
    const values = { quotedAmount: v.quotedAmount, notes: v.notes ?? "" };
    const result = live
      ? await updateBidAction({ bidId: live.id, values })
      : await placeBidAction({ listingId, values });
    setSaving(false);
    if (result.ok) {
      message.success(live ? "Bid updated" : "Bid submitted");
      setEditing(false);
      router.refresh();
      return;
    }
    const fieldErrors = Object.fromEntries(
      Object.entries(result.fieldErrors ?? {}).map(([k, e]) => [k.replace(/^values\./, ""), e]),
    );
    applyFieldErrors(form, fieldErrors);
    if (!Object.keys(fieldErrors).length) setError(result.error);
  }

  async function withdraw() {
    if (!live) return;
    const result = await withdrawBidAction({ bidId: live.id });
    if (result.ok) {
      message.success("Bid withdrawn");
      setEditing(false);
      router.refresh();
    } else {
      message.error(result.error);
    }
  }

  const initial: Partial<FormValues> = live
    ? { quotedAmount: Number(live.quotedAmount), notes: live.notes ?? undefined }
    : {};

  return (
    <Card
      title="Your transportation bid"
      extra={live && <StatusTag status={live.status} />}
      data-testid="bid-panel"
    >
      <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>
        Set your own price for the whole load. Transportation is billed directly to the buyer after
        delivery and is never part of the GrainHubb checkout. If a buyer takes only part of the
        load, you agree the adjusted cost with them directly.{" "}
        {otherBidCount > 0 &&
          `${otherBidCount} ${otherBidCount === 1 ? "company has" : "companies have"} bid on this load.`}
      </p>

      {!listingOpen && !live && (
        <Alert
          type="warning"
          showIcon
          title="Bidding is closed: this listing is no longer open for sale."
        />
      )}
      {!listingOpen && live && live.status === "ACTIVE" && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="This listing is no longer open for sale, so the bid can no longer be edited."
        />
      )}

      {live && !editing && (
        <Descriptions
          size="small"
          column={1}
          items={[
            {
              key: "amt",
              label: "Quoted amount",
              children: <strong>{usd(live.quotedAmount)}</strong>,
            },
            { key: "notes", label: "Notes", children: live.notes || "-" },
            { key: "upd", label: "Last updated", children: formatDate(live.updatedAt) },
          ]}
        />
      )}

      {live?.status === "SELECTED" && (
        <Alert
          type="success"
          showIcon
          style={{ marginTop: 12 }}
          title="A buyer selected this bid. It is locked and cannot be edited, withdrawn or declined."
        />
      )}

      {live?.status === "ACTIVE" && !editing && (
        <Space style={{ marginTop: 12 }}>
          {listingOpen && <Button onClick={() => setEditing(true)}>Edit bid</Button>}
          <Popconfirm
            title="Withdraw this bid?"
            okText="Withdraw"
            okButtonProps={{ danger: true }}
            onConfirm={withdraw}
          >
            <Button danger>Withdraw bid</Button>
          </Popconfirm>
        </Space>
      )}

      {showForm && (
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={initial}
          onFinish={onFinish}
          style={{ maxWidth: 480 }}
        >
          {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
          <Form.Item
            name="quotedAmount"
            label="Quoted transportation amount (whole load)"
            rules={[{ required: true, message: "Enter your quoted amount" }]}
          >
            <InputNumber
              min={0}
              precision={2}
              prefix="$"
              style={{ width: "100%" }}
              inputMode="decimal"
            />
          </Form.Item>
          <Form.Item name="notes" label="Notes (optional)" style={{ marginBottom: 32 }}>
            <Input.TextArea
              rows={3}
              maxLength={500}
              showCount
              placeholder="Truck type, availability, terms..."
            />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit" loading={saving}>
              {live ? "Save changes" : "Submit bid"}
            </Button>
            {editing && <Button onClick={() => setEditing(false)}>Cancel</Button>}
          </Space>
        </Form>
      )}
    </Card>
  );
}
