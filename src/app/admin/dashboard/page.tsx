import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Card, Col, Row, Statistic } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getAdminStats } from "@/server/services/admin";

export const metadata: Metadata = { title: "Admin dashboard" };
export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  await requireRole("ADMIN");
  const s = await getAdminStats(db);
  const tiles = [
    { label: "Users", value: s.users, href: "/admin/users" },
    { label: "Suspended users", value: s.suspendedUsers, href: "/admin/users?status=SUSPENDED" },
    { label: "Live listings", value: s.activeListings, href: "/admin/listings?status=ACTIVE" },
    { label: "Open offers", value: s.openOffers, href: "/admin/listings" },
    { label: "Orders", value: s.orders, href: "/admin/payments" },
    { label: "Paid orders", value: s.paidOrders, href: "/admin/payments" },
    { label: "Reviews hidden/removed", value: s.hiddenReviews, href: "/admin/reviews" },
  ];
  return (
    <>
      <PageHeader title="Administration" subtitle="Operational overview of the marketplace." />
      {s.refundsNeeded > 0 && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title={`${s.refundsNeeded} payment${s.refundsNeeded === 1 ? "" : "s"} need a refund`}
          description={<Link href="/admin/payments">Review payments needing attention</Link>}
        />
      )}
      {s.failedEmails > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={`${s.failedEmails} email${s.failedEmails === 1 ? "" : "s"} failed to send`}
          description={<Link href="/admin/emails">Review failed emails</Link>}
        />
      )}
      <Row gutter={[16, 16]}>
        {tiles.map((t) => (
          <Col key={t.label} xs={12} md={8} lg={6}>
            <Link href={t.href}>
              <Card hoverable>
                <Statistic title={t.label} value={t.value} />
              </Card>
            </Link>
          </Col>
        ))}
      </Row>
    </>
  );
}
