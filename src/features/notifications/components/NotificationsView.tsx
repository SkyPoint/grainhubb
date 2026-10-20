"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { App, Button, Empty, Popconfirm, Tooltip } from "antd";
import { CheckOutlined, DeleteOutlined } from "@ant-design/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import {
  deleteNotificationsAction,
  deleteReadNotificationsAction,
  markAllReadAction,
  markReadAction,
} from "../actions";
import styles from "./notifications.module.css";

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  read: boolean;
  createdAt: string;
  href: string;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(iso: string): string {
  const secs = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(secs);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(secs / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(secs / 3600), "hour");
  if (abs < 7 * 86_400) return rtf.format(Math.round(secs / 86_400), "day");
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function NotificationsView({
  items,
  unread,
}: {
  items: NotificationItem[];
  unread: number;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [pending, startTransition] = useTransition();
  /** Rows being changed, so they dim and their buttons wait. */
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const readCount = items.filter((n) => n.read).length;

  function run(
    id: string | null,
    action: () => Promise<{ ok: boolean; error?: string }>,
    done?: string,
  ) {
    if (id) setBusy((b) => new Set(b).add(id));
    startTransition(async () => {
      const r = await action();
      if (!r.ok) message.error(r.error ?? "Something went wrong");
      else if (done) message.success(done);
      // refresh the list and the bell count in the header
      router.refresh();
      if (id)
        setBusy((b) => {
          const next = new Set(b);
          next.delete(id);
          return next;
        });
    });
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread > 0 ? `${unread} unread` : "You are all caught up"}
        extra={
          <div className={styles.headerActions}>
            {unread > 0 && (
              <Button
                icon={<CheckOutlined aria-hidden />}
                onClick={() => run(null, () => markAllReadAction({}))}
                loading={pending && busy.size === 0}
              >
                Mark all as read
              </Button>
            )}
            {readCount > 0 && (
              <Popconfirm
                title={`Delete ${readCount} read notification${readCount === 1 ? "" : "s"}?`}
                okText="Delete"
                okButtonProps={{ danger: true }}
                onConfirm={() =>
                  run(null, () => deleteReadNotificationsAction({}), "Read notifications deleted")
                }
              >
                <Button icon={<DeleteOutlined aria-hidden />}>Delete read</Button>
              </Popconfirm>
            )}
          </div>
        }
      />

      <div className={styles.card} data-testid="notification-list">
        {items.length === 0 ? (
          <Empty className={styles.empty} description="No notifications yet" />
        ) : (
          <ul className={styles.list}>
            {items.map((n) => (
              <li
                key={n.id}
                className={styles.item}
                data-unread={!n.read || undefined}
                data-busy={busy.has(n.id) || undefined}
              >
                {/* The whole row opens the related order, offer or listing and marks it read. */}
                <a className={styles.open} href={`/account/notifications/${n.id}/open`}>
                  <span className={styles.dot} aria-hidden />
                  <span className={styles.text}>
                    <b>{n.title}</b>
                    {n.body && <span>{n.body}</span>}
                  </span>
                  <time
                    dateTime={n.createdAt}
                    title={new Date(n.createdAt).toLocaleString("en-US")}
                    suppressHydrationWarning
                  >
                    {ago(n.createdAt)}
                  </time>
                  <span className={styles.srOnly}>{n.read ? "" : "(unread)"}</span>
                </a>
                <div className={styles.rowActions}>
                  {!n.read && (
                    <Tooltip title="Mark as read">
                      <Button
                        type="text"
                        shape="circle"
                        icon={<CheckOutlined aria-hidden />}
                        aria-label={`Mark "${n.title}" as read`}
                        disabled={busy.has(n.id)}
                        onClick={() => run(n.id, () => markReadAction({ ids: [n.id] }))}
                      />
                    </Tooltip>
                  )}
                  <Tooltip title="Delete">
                    <Button
                      type="text"
                      shape="circle"
                      danger
                      icon={<DeleteOutlined aria-hidden />}
                      aria-label={`Delete "${n.title}"`}
                      disabled={busy.has(n.id)}
                      onClick={() =>
                        run(
                          n.id,
                          () => deleteNotificationsAction({ ids: [n.id] }),
                          "Notification deleted",
                        )
                      }
                    />
                  </Tooltip>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
