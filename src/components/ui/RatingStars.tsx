"use client";

import { Rate } from "antd";

/** Average rating with review count, e.g. stars + "4.5 (12)". Shows "No reviews yet" when empty. */
export function RatingStars({ average, count }: { average: string | null; count: number }) {
  if (count === 0 || average === null) {
    return <span style={{ color: "var(--gh-text-2)", fontSize: 13 }}>No reviews yet</span>;
  }
  return (
    <span data-testid="rating" style={{ fontSize: 13 }}>
      <Rate disabled allowHalf value={Number(average)} style={{ fontSize: 12 }} /> {average} (
      {count})
    </span>
  );
}
