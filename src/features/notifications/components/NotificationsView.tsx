"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Empty, List, Typography } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { markAllReadAction } from "../actions";

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  read: boolean;
  createdAt: string;
  href: string;
}

export function NotificationsView({
  items,
  unread,
}: {
  items: NotificationItem[];
  unread: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function markAll() {
    setBusy(true);
    await markAllReadAction({});
    setBusy(false);
    router.refresh();
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread > 0 ? `${unread} unread` : "You are all caught up"}
        extra={
          unread > 0 ? (
            <Button onClick={markAll} loading={busy}>
              Mark all as read
            </Button>
          ) : undefined
        }
      />
      <Card data-testid="notification-list">
        {items.length === 0 ? (
          <Empty description="No notifications yet" />
        ) : (
          <List
            dataSource={items}
            renderItem={(n) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Link href={n.href}>
                      <Badge dot={!n.read} offset={[6, 0]}>
                        <span style={{ fontWeight: n.read ? 400 : 600 }}>{n.title}</span>
                      </Badge>
                    </Link>
                  }
                  description={
                    <>
                      {n.body && <div>{n.body}</div>}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {new Date(n.createdAt).toLocaleString("en-US")}
                      </Typography.Text>
                    </>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Card>
    </>
  );
}
