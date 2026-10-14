"use client";

import { Descriptions } from "antd";
import { StatusTag } from "@/components/ui/StatusTag";
import { RatingStars } from "@/components/ui/RatingStars";
import type { ListingStatus } from "@/lib/constants/enums";
import { formatBushels, formatDate, formatPricePerBushel } from "@/lib/format";

export interface PublicSeller {
  name: string;
  fullName: string;
  farmName: string | null;
  city: string | null;
  state: string | null;
}

interface Props {
  commodityType: string;
  gradeQuality: string;
  askingPricePerBushel: string;
  availableQuantity?: string;
  minPurchaseQuantity?: string | null;
  location: string;
  pickupAvailability: string;
  notes: string | null;
  status?: ListingStatus;
  createdAt: Date;
  /** The farmer's profile as they entered it: publicly visible to signed-in users (client decision). */
  seller?: PublicSeller;
  sellerRating?: { average: string | null; count: number };
}

/** Facts shown on every listing detail page, whichever role is looking. */
export function ListingSummary(p: Props) {
  const sellerPlace = [p.seller?.city, p.seller?.state].filter(Boolean).join(", ");
  return (
    <Descriptions
      bordered
      size="small"
      column={{ xs: 1, md: 2 }}
      items={[
        { key: "commodity", label: "Commodity", children: p.commodityType },
        { key: "grade", label: "Grade / quality", children: p.gradeQuality },
        {
          key: "price",
          label: "Asking price",
          children: formatPricePerBushel(p.askingPricePerBushel),
        },
        ...(p.availableQuantity !== undefined
          ? [{ key: "qty", label: "Available", children: formatBushels(p.availableQuantity) }]
          : []),
        ...(p.minPurchaseQuantity
          ? [
              {
                key: "min",
                label: "Minimum purchase",
                children: `${formatBushels(p.minPurchaseQuantity)} per order`,
              },
            ]
          : []),
        { key: "location", label: "Pickup location", children: p.location },
        { key: "pickup", label: "Pickup availability", children: p.pickupAvailability },
        ...(p.seller
          ? [
              {
                key: "seller",
                label: "Seller",
                span: "filled" as const,
                children: (
                  <div data-testid="seller-info">
                    <strong>{p.seller.name}</strong>
                    {p.seller.farmName && p.seller.fullName !== p.seller.name && (
                      <span> ({p.seller.fullName})</span>
                    )}
                    {p.sellerRating && (
                      <div>
                        <RatingStars
                          average={p.sellerRating.average}
                          count={p.sellerRating.count}
                        />
                      </div>
                    )}
                    {sellerPlace && <div>{sellerPlace}</div>}
                  </div>
                ),
              },
            ]
          : []),
        ...(p.status
          ? [{ key: "status", label: "Status", children: <StatusTag status={p.status} /> }]
          : []),
        { key: "listed", label: "Listed", children: formatDate(p.createdAt) },
        { key: "notes", label: "Notes", span: "filled" as const, children: p.notes || "-" },
      ]}
    />
  );
}
