import type { Metadata } from "next";
import { Alert, Button, Card, Input, Space } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { LeafletMap } from "@/features/map/components/LeafletMap";
import { ROLE_PREFIX } from "@/lib/permissions/roles";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { geocodePlace } from "@/server/integrations/geocode";
import { getMapPoints } from "@/server/services/map";

export const metadata: Metadata = { title: "Map" };
export const dynamic = "force-dynamic";

const KINDS = ["ALL", "LISTING", "BUYER"] as const;

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; commodity?: string; near?: string; radius?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const kind = (KINDS as readonly string[]).includes(sp.kind ?? "")
    ? (sp.kind as (typeof KINDS)[number])
    : "ALL";
  const commodity = sp.commodity?.trim().slice(0, 60) || undefined;
  const nearText = sp.near?.trim().slice(0, 80) || undefined;
  const radius = [25, 50, 100, 250, 500].includes(Number(sp.radius)) ? Number(sp.radius) : 100;
  const near = nearText ? await geocodePlace(nearText) : null;

  const points = await getMapPoints(db, {
    kind,
    commodity,
    near: near ?? undefined,
    radiusMiles: radius,
  });
  const basePath = user.role === "ADMIN" ? "/admin/listings" : `${ROLE_PREFIX[user.role]}/listings`;

  return (
    <>
      <PageHeader
        title="Map"
        subtitle="Where grain is for sale and where buyers are. Locations are approximate (town level), never a street address."
      />
      <div style={{ display: "grid", gap: 16 }}>
        <Card size="small">
          <form method="get">
            <Space wrap align="end">
              <Input
                name="commodity"
                placeholder="Commodity (e.g. Wheat)"
                defaultValue={commodity}
                style={{ width: 200 }}
                aria-label="Commodity"
              />
              <Input
                name="near"
                placeholder="Near (e.g. Havre, MT)"
                defaultValue={nearText}
                style={{ width: 200 }}
                aria-label="Near"
              />
              <select
                name="radius"
                defaultValue={radius}
                aria-label="Distance"
                style={{ height: 32 }}
              >
                {[25, 50, 100, 250, 500].map((r) => (
                  <option key={r} value={r}>
                    within {r} mi
                  </option>
                ))}
              </select>
              <select name="kind" defaultValue={kind} aria-label="Type" style={{ height: 32 }}>
                <option value="ALL">Sellers &amp; buyers</option>
                <option value="LISTING">Grain for sale</option>
                <option value="BUYER">Buyers</option>
              </select>
              <Button htmlType="submit" type="primary">
                Apply
              </Button>
            </Space>
          </form>
        </Card>
        {nearText && !near && (
          <Alert
            type="warning"
            showIcon
            title={`We could not find "${nearText}". Try "City, ST".`}
          />
        )}
        <LeafletMap points={points} basePath={basePath} center={near ?? undefined} />
        <Card size="small" title={`${points.length} on the map`}>
          {points.length === 0 ? (
            "Nothing matches these filters."
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {points.slice(0, 20).map((p) => (
                <li key={`${p.kind}-${p.id}`}>
                  {p.kind === "LISTING" ? "For sale: " : "Buyer: "}
                  <strong>{p.title}</strong> - {p.subtitle}
                  {p.miles !== null && ` (${p.miles} mi)`}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
