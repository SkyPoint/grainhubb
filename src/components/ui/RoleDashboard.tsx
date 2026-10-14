import Link from "next/link";
import { Card, Col, Empty, Row, Statistic } from "antd";
import { PageHeader } from "./PageHeader";
import { StatusTag } from "./StatusTag";

interface RoleDashboardProps {
  title: string;
  subtitle: string;
  accountStatus: string;
  stats: { label: string; value?: number }[];
  emptyTitle: string;
  /** Latest notifications, newest first. */
  activity?: { id: string; title: string; body: string | null; createdAt: Date; href?: string }[];
}

/** Shared dashboard frame. Each role passes its own stat labels; live data arrives with later phases. */
export function RoleDashboard({
  title,
  subtitle,
  accountStatus,
  stats,
  emptyTitle,
  activity = [],
}: RoleDashboardProps) {
  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        extra={
          <span>
            Account status: <StatusTag status={accountStatus} />
          </span>
        }
      />
      <Row gutter={[16, 16]}>
        {stats.map((s) => (
          <Col key={s.label} xs={12} md={8} lg={6}>
            <Card>
              <Statistic title={s.label} value={s.value ?? 0} />
            </Card>
          </Col>
        ))}
      </Row>
      <Card style={{ marginTop: 16 }} title="Recent activity">
        {activity.length === 0 ? (
          <Empty description={emptyTitle} />
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {activity.map((a) => (
              <li key={a.id} style={{ padding: "10px 0", borderBottom: "1px solid #e6efe7" }}>
                <strong>{a.href ? <Link href={a.href}>{a.title}</Link> : a.title}</strong>
                {a.body && <div>{a.body}</div>}
                <span style={{ fontSize: 12, color: "#4a5a52" }}>
                  {new Date(a.createdAt).toLocaleString("en-US")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
