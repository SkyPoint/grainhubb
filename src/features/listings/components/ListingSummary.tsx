"use client";

import { Descriptions, Tag } from "antd";
import { SpecStatusTag } from "@/components/ui/SpecStatusTag";
import type { QuantityUnit, SellerType, SpecStatus } from "@/lib/constants/enums";
import { SELLER_TYPE_LABEL } from "@/lib/constants/labels";
import { StatusTag } from "@/components/ui/StatusTag";
import { RatingStars } from "@/components/ui/RatingStars";
import { Avatar } from "@/components/ui/Avatar";
import type { ListingStatus } from "@/lib/constants/enums";
import { formatDate, formatPricePerUnit, formatQty } from "@/lib/format";

export interface PublicSeller {
  name: string;
  fullName: string;
  farmName: string | null;
  city: string | null;
  state: string | null;
  sellerType?: SellerType;
  listedAsSellerOnly?: boolean;
  isOrganic?: boolean;
  avatarUrl?: string | null;
}

/** What the seller is publicly called: a plain "Seller" when they are not (or do not want to be) a farmer. */
export function sellerRoleLabel(s: Pick<PublicSeller, "sellerType" | "listedAsSellerOnly">) {
  if (s.listedAsSellerOnly) return "Seller";
  return SELLER_TYPE_LABEL[s.sellerType ?? "FARMER"];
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
  quantityUnit?: QuantityUnit;
  testWeight?: string | null;
  moisturePct?: string | null;
  proteinPct?: string | null;
  dockagePct?: string | null;
  specStatus?: SpecStatus;
  specVerifiedAt?: Date | null;
  specVerificationNote?: string | null;
  hayType?: string | null;
  baleType?: string | null;
  baleCount?: number | null;
  /** The farmer's profile as they entered it: publicly visible to signed-in users (client decision). */
  seller?: PublicSeller;
  sellerRating?: { average: string | null; count: number };
}

/** Facts shown on every listing detail page, whichever role is looking. */
export function ListingSummary(p: Props) {
  const unit = p.quantityUnit ?? "BUSHEL";
  const pct = (v: string | null | undefined) => (v ? `${Number(v)}%` : "-");
  const hasHay = p.hayType || p.baleType || p.baleCount;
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
          children: formatPricePerUnit(p.askingPricePerBushel, unit),
        },
        ...(p.availableQuantity !== undefined
          ? [{ key: "qty", label: "Available", children: formatQty(p.availableQuantity, unit) }]
          : []),
        ...(p.minPurchaseQuantity
          ? [
              {
                key: "min",
                label: "Minimum purchase",
                children: `${formatQty(p.minPurchaseQuantity, unit)} per order`,
              },
            ]
          : []),
        ...(hasHay
          ? [
              ...(p.hayType ? [{ key: "hay", label: "Hay type", children: p.hayType }] : []),
              ...(p.baleType ? [{ key: "bale", label: "Bale type", children: p.baleType }] : []),
              ...(p.baleCount
                ? [{ key: "bales", label: "Bales", children: p.baleCount.toLocaleString("en-US") }]
                : []),
            ]
          : []),
        ...(p.specStatus
          ? [
              {
                key: "specs",
                label: "Specifications",
                span: "filled" as const,
                children: (
                  <div data-testid="specs">
                    <SpecStatusTag status={p.specStatus} />
                    <div style={{ marginTop: 6 }}>
                      {unit === "BUSHEL" && (
                        <>Test weight: {p.testWeight ? `${Number(p.testWeight)} lb/bu` : "-"} · </>
                      )}
                      Moisture: {pct(p.moisturePct)} · Protein: {pct(p.proteinPct)}
                      {unit === "BUSHEL" && <> · Dockage: {pct(p.dockagePct)}</>}
                    </div>
                    {p.specVerifiedAt && (
                      <div style={{ color: "var(--gh-text-2)" }}>
                        Confirmed {formatDate(p.specVerifiedAt)}
                        {p.specVerificationNote ? ` - ${p.specVerificationNote}` : ""}
                      </div>
                    )}
                  </div>
                ),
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
                  <div data-testid="seller-info" style={{ display: "flex", gap: 12 }}>
                    <Avatar src={p.seller.avatarUrl} name={p.seller.name} size={44} />
                    <div>
                      <strong>{p.seller.name}</strong>{" "}
                      <Tag style={{ marginInlineEnd: 0 }}>{sellerRoleLabel(p.seller)}</Tag>
                      {p.seller.isOrganic && <Tag color="green">Organic</Tag>}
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
