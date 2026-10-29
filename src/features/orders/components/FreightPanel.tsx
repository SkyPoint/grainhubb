"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  Input,
  Popconfirm,
  Rate,
  Row,
  Typography,
} from "antd";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { requestFreightAction, selectTransportAction } from "@/features/checkout/actions";
import type { DeliveryDestinationInput } from "../schemas";

export interface TransportOption {
  bidId: string;
  companyName: string;
  quotedAmount: string;
  notes: string | null;
  rating: { average: string | null; count: number };
}

export interface FreightPanelData {
  options: TransportOption[];
  requested: boolean;
  canEditDestination: boolean;
  canSelect: boolean;
  destination: {
    addressLine: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
  };
  /** Prefill for a first request (the buyer's profile city/state). */
  suggested: { city: string | null; state: string | null };
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const place = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ");

/**
 * Client rule: freight is bid AFTER the purchase, once carriers know where the load is going. The
 * buyer gives a destination, carriers quote, and the buyer may choose one. All optional (a buyer
 * with their own carrier skips it) and the choice is FINAL. The chosen carrier then receives the
 * buyer's name, phone and delivery address.
 */
export function FreightPanel({ orderId, data }: { orderId: string; data: FreightPanelData }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm<DeliveryDestinationInput>();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const showForm = !data.requested || editing;

  async function submit(values: DeliveryDestinationInput) {
    setSaving(true);
    setError(null);
    const r = await requestFreightAction({ orderId, destination: values });
    setSaving(false);
    if (r.ok) {
      message.success(data.requested ? "Destination updated" : "Carriers can now quote your load");
      setEditing(false);
      router.refresh();
      return;
    }
    const fieldErrors = Object.fromEntries(
      Object.entries(r.fieldErrors ?? {}).map(([k, e]) => [k.replace(/^destination\./, ""), e]),
    );
    applyFieldErrors(form, fieldErrors);
    if (!Object.keys(fieldErrors).length) setError(r.error);
  }

  async function choose(bidId: string) {
    setBusy(bidId);
    const r = await selectTransportAction({ orderId, bidId });
    setBusy(null);
    if (r.ok) {
      message.success("Carrier selected");
      router.refresh();
    } else {
      message.error(r.error);
    }
  }

  const d = data.destination;
  const initial: Partial<DeliveryDestinationInput> = data.requested
    ? {
        addressLine: d.addressLine ?? undefined,
        city: d.city ?? undefined,
        state: d.state ?? undefined,
        postalCode: d.postalCode ?? undefined,
      }
    : { city: data.suggested.city ?? undefined, state: data.suggested.state ?? undefined };

  return (
    <Card
      title={data.requested ? "Freight quotes" : "Get freight quotes (optional)"}
      style={{ marginBottom: 16 }}
      data-testid="freight-panel"
    >
      {!data.requested && (
        <Typography.Paragraph type="secondary">
          Tell carriers where the grain is going and they will quote the haul. Transportation is
          paid directly to the carrier after delivery and is not part of your GrainHubb payment.
          Using your own carrier? Just skip this.
        </Typography.Paragraph>
      )}

      {data.requested && !editing && (
        <div style={{ marginBottom: 12 }} data-testid="freight-destination">
          <div style={{ color: "var(--gh-text-2)", fontSize: 13 }}>Delivery to</div>
          <strong>{place(d.addressLine, d.city, d.state, d.postalCode)}</strong>
          <div style={{ color: "var(--gh-text-2)", fontSize: 13 }}>
            Carriers see the city, state and ZIP. Your street address, name and phone go only to the
            carrier you choose.
          </div>
          {data.canEditDestination && (
            <Button size="small" style={{ marginTop: 8 }} onClick={() => setEditing(true)}>
              Change destination
            </Button>
          )}
        </div>
      )}

      {showForm && (
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={initial}
          onFinish={submit}
        >
          {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
          <Form.Item
            name="addressLine"
            label="Delivery address"
            rules={[{ required: true, whitespace: true, message: "Enter the delivery address" }]}
          >
            <Input maxLength={160} autoComplete="street-address" placeholder="Elevator or farm" />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={10}>
              <Form.Item
                name="city"
                label="City"
                rules={[{ required: true, whitespace: true, message: "Enter the city" }]}
              >
                <Input maxLength={80} autoComplete="address-level2" />
              </Form.Item>
            </Col>
            <Col xs={12} sm={7}>
              <Form.Item
                name="state"
                label="State"
                rules={[{ required: true, whitespace: true, message: "Enter the state" }]}
              >
                <Input maxLength={40} autoComplete="address-level1" />
              </Form.Item>
            </Col>
            <Col xs={12} sm={7}>
              <Form.Item
                name="postalCode"
                label="ZIP code"
                rules={[
                  { required: true, message: "Enter the ZIP code" },
                  { pattern: /^\d{5}(-\d{4})?$/, message: "Enter a 5-digit ZIP code" },
                ]}
              >
                <Input maxLength={10} inputMode="numeric" autoComplete="postal-code" />
              </Form.Item>
            </Col>
          </Row>
          <div style={{ display: "flex", gap: 8 }}>
            <Button type="primary" htmlType="submit" loading={saving}>
              {data.requested ? "Save destination" : "Request freight quotes"}
            </Button>
            {editing && <Button onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </Form>
      )}

      {data.requested && !editing && data.options.length === 0 && (
        <Alert
          type="info"
          showIcon
          title="Waiting for quotes"
          description="Carriers have been told about your load. You will get a notification as each quote arrives."
        />
      )}

      {data.requested && !editing && data.options.length > 0 && (
        <>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
            Choose a carrier when you are ready; more quotes may still arrive. The choice is final.
          </Typography.Paragraph>
          <div style={{ display: "grid", gap: 12 }}>
            {data.options.map((o) => (
              <div
                key={o.bidId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  border: "1px solid var(--gh-border)",
                  borderRadius: 10,
                }}
              >
                <div>
                  <strong>{o.companyName}</strong>{" "}
                  {o.rating.count > 0 && (
                    <span style={{ fontSize: 13 }}>
                      <Rate
                        disabled
                        allowHalf
                        value={Number(o.rating.average)}
                        style={{ fontSize: 12 }}
                      />{" "}
                      ({o.rating.count})
                    </span>
                  )}
                  <div>
                    Quote <strong>{usd(o.quotedAmount)}</strong>
                  </div>
                  {o.notes && (
                    <div style={{ color: "var(--gh-text-2)", fontSize: 13 }}>{o.notes}</div>
                  )}
                </div>
                {data.canSelect && (
                  <Popconfirm
                    title={`Choose ${o.companyName}?`}
                    description="This is final: it cannot be changed or cancelled. They will receive your name, phone and delivery address."
                    okText="Choose carrier"
                    onConfirm={() => choose(o.bidId)}
                  >
                    <Button type="primary" loading={busy === o.bidId} disabled={busy !== null}>
                      Choose
                    </Button>
                  </Popconfirm>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
