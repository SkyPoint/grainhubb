"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Popconfirm } from "antd";
import { cancelListingAction } from "../actions";

/**
 * FULL: nothing has been purchased, so the whole listing is cancelled.
 * REMAINDER: bushels were purchased or reserved; only the unpurchased portion can be cancelled
 * (purchased quantities stay with their buyers).
 */
export function CancelListingButton({
  listingId,
  mode = "FULL",
}: {
  listingId: string;
  mode?: "FULL" | "REMAINDER";
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  async function confirm() {
    setLoading(true);
    const result = await cancelListingAction({ listingId });
    setLoading(false);
    if (result.ok) {
      message.success(
        result.data.kind === "FULL" ? "Listing cancelled" : "Unpurchased portion cancelled",
      );
      router.refresh();
    } else {
      message.error(result.error);
    }
  }

  const remainder = mode === "REMAINDER";
  return (
    <Popconfirm
      title={remainder ? "Cancel the unpurchased portion?" : "Cancel this listing?"}
      description={
        remainder
          ? "Quantity already purchased or reserved are not affected. The rest comes off sale and pending offers are closed."
          : "Buyers will no longer see it, and pending offers and transport bids will be closed."
      }
      okText={remainder ? "Cancel unpurchased portion" : "Cancel listing"}
      okButtonProps={{ danger: true }}
      cancelText="Keep"
      onConfirm={confirm}
    >
      <Button danger loading={loading}>
        {remainder ? "Cancel unpurchased portion" : "Cancel listing"}
      </Button>
    </Popconfirm>
  );
}
