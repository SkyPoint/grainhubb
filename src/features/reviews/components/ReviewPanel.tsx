"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Input, Rate, Typography } from "antd";
import type { OrderReviewState } from "@/server/services/reviews";
import { submitReviewAction } from "../actions";

type Target = "FARMER" | "TRANSPORT_COMPANY";

function ReviewForm({
  orderId,
  targetType,
  label,
  existing,
}: {
  orderId: string;
  targetType: Target;
  label: string;
  existing: { rating: number; comment: string | null } | null;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (existing) {
    return (
      <div data-testid={`review-${targetType}`}>
        <strong>{label}</strong>
        <div>
          <Rate disabled value={existing.rating} />
        </div>
        {existing.comment && (
          <Typography.Paragraph style={{ marginBottom: 0 }}>
            {existing.comment}
          </Typography.Paragraph>
        )}
        <Typography.Text type="secondary">Thank you, your review is published.</Typography.Text>
      </div>
    );
  }

  async function submit() {
    setSaving(true);
    setError(null);
    const r = await submitReviewAction({
      orderId,
      targetType,
      rating: rating || undefined,
      comment,
    });
    setSaving(false);
    if (r.ok) {
      message.success("Review submitted");
      router.refresh();
    } else {
      setError(r.fieldErrors?.rating ?? r.error);
    }
  }

  return (
    <div data-testid={`review-form-${targetType}`}>
      <strong>{label}</strong>
      {error && <Alert type="error" showIcon title={error} style={{ margin: "8px 0" }} />}
      <div style={{ margin: "6px 0" }}>
        <Rate value={rating} onChange={setRating} aria-label={`${label} rating`} />
      </div>
      <Input.TextArea
        rows={2}
        maxLength={1000}
        placeholder="Optional comment"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        style={{ marginBottom: 8 }}
      />
      <Button type="primary" onClick={submit} loading={saving}>
        Submit review
      </Button>
    </div>
  );
}

/** Verified reviews: available once the purchase is paid. One per reviewed party per order. */
export function ReviewPanel({ orderId, state }: { orderId: string; state: OrderReviewState }) {
  if (!state.open) return null;
  return (
    <Card title="Review this purchase" data-testid="review-panel" style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gap: 20 }}>
        <ReviewForm
          orderId={orderId}
          targetType="FARMER"
          label="The seller"
          existing={state.farmer}
        />
        {state.carrier && (
          <ReviewForm
            orderId={orderId}
            targetType="TRANSPORT_COMPANY"
            label="The transportation company"
            existing={state.carrier.review}
          />
        )}
      </div>
    </Card>
  );
}
