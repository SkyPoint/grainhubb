"use client";

import { useState } from "react";
import { App, Button, Input, Modal } from "antd";
import { FlagOutlined } from "@ant-design/icons";
import type { ReportTargetType } from "@/lib/constants/enums";
import { reportContentAction } from "../actions";

/** "Report" link on posts, comments, messages and (for the reviewed party) reviews. */
export function ReportButton({
  targetType,
  targetId,
  label = "Report",
}: {
  targetType: ReportTargetType;
  targetId: string;
  label?: string;
}) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    const r = await reportContentAction({ targetType, targetId, reason });
    setLoading(false);
    if (r.ok) {
      message.success("Thanks, the GrainHubb team will review this");
      setOpen(false);
      setReason("");
      setError(null);
    } else {
      setError(r.fieldErrors?.reason ?? r.error);
    }
  }

  return (
    <>
      <Button
        size="small"
        type="text"
        icon={<FlagOutlined aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Modal
        open={open}
        title="Report to the GrainHubb team"
        okText="Send report"
        okButtonProps={{ loading }}
        onOk={submit}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <p style={{ color: "var(--gh-text-2)" }}>
          Tell us what is wrong (spam, misleading, abusive, not a real transaction...). Reports are
          private; the person is not told who reported.
        </p>
        <Input.TextArea
          rows={3}
          maxLength={500}
          showCount
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-label="Reason"
        />
        {error && <div style={{ color: "var(--gh-danger)", marginTop: 8 }}>{error}</div>}
      </Modal>
    </>
  );
}
