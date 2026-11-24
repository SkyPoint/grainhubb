import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { distanceMiles, type Point } from "../integrations/geocode";
import type { SpecStatus } from "@/lib/constants/enums";

type Db = NodePgDatabase<Record<string, unknown>>;

export interface MapPoint {
  id: string;
  kind: "LISTING" | "BUYER";
  lat: number;
  lng: number;
  title: string;
  subtitle: string;
  href: string | null;
  isOrganic: boolean;
  verified: boolean;
  specStatus: SpecStatus | null;
  miles: number | null;
}

/**
 * Approximate (town-level) points for open listings and for buyers who opted in. Never street
 * addresses; only what the listing / profile already shows publicly to signed-in members.
 */
export async function getMapPoints(
  db: Db,
  q: { kind: "ALL" | "LISTING" | "BUYER"; commodity?: string; near?: Point; radiusMiles?: number },
): Promise<MapPoint[]> {
  const out: MapPoint[] = [];

  if (q.kind !== "BUYER") {
    const rows = await db
      .select({
        id: s.listings.id,
        lat: s.listings.lat,
        lng: s.listings.lng,
        commodity: s.listings.commodityType,
        grade: s.listings.gradeQuality,
        location: s.listings.location,
        spec: s.listings.specStatus,
        organic: s.farmerProfiles.isOrganic,
      })
      .from(s.listings)
      .innerJoin(s.farmerProfiles, eq(s.farmerProfiles.id, s.listings.farmerProfileId))
      .where(
        and(
          inArray(s.listings.status, ["ACTIVE", "PARTIALLY_SOLD"]),
          gt(s.listings.availableQuantity, "0"),
          isNotNull(s.listings.lat),
          isNotNull(s.listings.lng),
        ),
      )
      .limit(2000);
    for (const r of rows) {
      if (q.commodity && !r.commodity.toLowerCase().includes(q.commodity.toLowerCase())) continue;
      out.push({
        id: r.id,
        kind: "LISTING",
        lat: Number(r.lat),
        lng: Number(r.lng),
        title: `${r.commodity} - ${r.grade}`,
        subtitle: r.location,
        href: r.id,
        isOrganic: r.organic,
        verified: false,
        specStatus: r.spec,
        miles: null,
      });
    }
  }

  if (q.kind !== "LISTING" && !q.commodity) {
    const rows = await db
      .select({
        id: s.buyerProfiles.id,
        lat: s.buyerProfiles.lat,
        lng: s.buyerProfiles.lng,
        company: s.buyerProfiles.companyName,
        name: s.buyerProfiles.fullName,
        city: s.buyerProfiles.city,
        state: s.buyerProfiles.state,
        organic: s.buyerProfiles.isOrganic,
        verifiedAt: s.buyerProfiles.verifiedAt,
        website: s.buyerProfiles.websiteUrl,
        status: s.users.status,
      })
      .from(s.buyerProfiles)
      .innerJoin(s.users, eq(s.users.id, s.buyerProfiles.userId))
      .where(
        and(
          eq(s.buyerProfiles.showOnMap, true),
          eq(s.users.status, "ACTIVE"),
          isNotNull(s.buyerProfiles.lat),
          isNotNull(s.buyerProfiles.lng),
        ),
      )
      .limit(2000);
    for (const r of rows) {
      out.push({
        id: r.id,
        kind: "BUYER",
        lat: Number(r.lat),
        lng: Number(r.lng),
        title: r.company || r.name,
        subtitle: [r.city, r.state].filter(Boolean).join(", "),
        href: r.website,
        isOrganic: r.organic,
        verified: r.verifiedAt !== null,
        specStatus: null,
        miles: null,
      });
    }
  }

  if (!q.near) return out;
  const radius = q.radiusMiles ?? 100;
  return out
    .map((p) => ({ ...p, miles: Math.round(distanceMiles(q.near!, p)) }))
    .filter((p) => (p.miles ?? 0) <= radius)
    .sort((a, b) => (a.miles ?? 0) - (b.miles ?? 0));
}
