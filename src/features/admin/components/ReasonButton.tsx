"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, Modal } from "antd";
import type { ActionResult } from "@/server/actions/safe-action";

/** A button that asks for a short written reason before running a moderation action. */
export function ReasonButton({
  label,
  title,
  okText,
  danger,
  positive,
  icon,
  required = true,
  successMessage,
  run,
  children,
}: {
  label: string;
  title: string;
  okText: string;
  danger?: boolean;
  /** Green filled button for constructive actions (restore, reactivate, mark handled). */
  positive?: boolean;
  icon?: ReactNode;
  required?: boolean;
  successMessage: string;
  run: (reason: string) => Promise<ActionResult<unknown>>;
  children?: ReactNode;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (required && reason.trim().length < 3) {
      setError("Please give a short reason");
      return;
    }
    setLoading(true);
    const r = await run(reason.trim());
    setLoading(false);
    if (r.ok) {
      message.success(successMessage);
      setOpen(false);
      setReason("");
      setError(null);
      router.refresh();
    } else {
      setError(r.fieldErrors?.reason ?? r.fieldErrors?.note ?? r.error);
    }
  }

  return (
    <>
      <Button
        size="small"
        icon={icon}
        danger={danger}
        type={positive ? "primary" : "default"}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Modal
        open={open}
        title={title}
        okText={okText}
        okButtonProps={{ danger, loading, icon }}
        onOk={submit}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        {children}
        <Input.TextArea
          rows={3}
          maxLength={500}
          showCount
          placeholder={required ? "Reason (required)" : "Reason (optional)"}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          style={{ marginTop: 8, marginBottom: 24 }}
        />
        {error && <div style={{ color: "var(--gh-danger)" }}>{error}</div>}
      </Modal>
    </>
  );
}
