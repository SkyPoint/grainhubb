"use client";

import { Card, Empty, Space, Tag } from "antd";
import { EyeInvisibleOutlined, CheckOutlined } from "@ant-design/icons";
import { ReasonButton } from "@/features/admin/components/ReasonButton";
import { formatDate } from "@/lib/format";
import type { AdminReportRow } from "@/server/services/community";
import { resolveReportAction } from "../actions";

const LABEL = { REVIEW: "Review", POST: "Post", COMMENT: "Comment", MESSAGE: "Message" } as const;

export function AdminReports({ rows }: { rows: AdminReportRow[] }) {
  if (rows.length === 0) {
    return (
      <Card>
        <Empty description="No open reports" />
      </Card>
    );
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {rows.map((r) => (
        <Card key={r.id} size="small" data-testid="report">
          <Space style={{ marginBottom: 8 }}>
            <Tag color="red">{LABEL[r.targetType]}</Tag>
            <span style={{ color: "var(--gh-text-2)" }}>
              reported by {r.reporter} · {formatDate(r.createdAt)}
            </span>
          </Space>
          <blockquote
            style={{
              margin: "0 0 8px",
              paddingLeft: 12,
              borderLeft: "3px solid var(--gh-border, #ddd)",
              whiteSpace: "pre-wrap",
            }}
          >
            {r.excerpt}
          </blockquote>
          <div style={{ marginBottom: 12 }}>
            <strong>Reason:</strong> {r.reason}
          </div>
          <Space>
            <ReasonButton
              label={r.targetType === "MESSAGE" ? "Mark actioned" : "Hide content"}
              icon={<EyeInvisibleOutlined aria-hidden />}
              title="Take action on this content?"
              okText="Confirm"
              danger
              required={false}
              successMessage="Report actioned"
              run={(note) =>
                resolveReportAction({ reportId: r.id, decision: "ACTION", note: note || undefined })
              }
            >
              {r.targetType === "MESSAGE"
                ? "Private messages are not hidden automatically. Follow up with the member if needed."
                : "The content is hidden from members. You can restore it later."}
            </ReasonButton>
            <ReasonButton
              label="Dismiss"
              icon={<CheckOutlined aria-hidden />}
              title="Dismiss this report?"
              okText="Dismiss"
              required={false}
              successMessage="Report dismissed"
              run={(note) =>
                resolveReportAction({
                  reportId: r.id,
                  decision: "DISMISS",
                  note: note || undefined,
                })
              }
            />
          </Space>
        </Card>
      ))}
    </div>
  );
}
