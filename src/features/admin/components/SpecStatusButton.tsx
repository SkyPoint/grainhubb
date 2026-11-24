"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, Modal, Select } from "antd";
import { SPEC_STATUSES, type SpecStatus } from "@/lib/constants/enums";
import { SPEC_STATUS_HELP, SPEC_STATUS_LABEL } from "@/lib/constants/labels";
import { setSpecStatusAction } from "../actions";

/** Lets an administrator label how a listing's specs are backed (tested, inspected, not verified). */
export function SpecStatusButton({
  listingId,
  current,
  title,
}: {
  listingId: string;
  current: SpecStatus;
  title: string;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SpecStatus>(current);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    const r = await setSpecStatusAction({ listingId, status, note: note.trim() || undefined });
    setLoading(false);
    if (r.ok) {
      message.success("Specification status updated");
      setOpen(false);
      setError(null);
      router.refresh();
    } else {
      setError(r.error);
    }
  }

  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        Specs
      </Button>
      <Modal
        open={open}
        title={`Specification status: ${title}`}
        okText="Save"
        okButtonProps={{ loading }}
        onOk={submit}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Select
          value={status}
          onChange={setStatus}
          style={{ width: "100%" }}
          options={SPEC_STATUSES.map((v) => ({ value: v, label: SPEC_STATUS_LABEL[v] }))}
          aria-label="Specification status"
        />
        <p style={{ color: "var(--gh-text-2)", margin: "8px 0" }}>{SPEC_STATUS_HELP[status]}</p>
        <Input.TextArea
          rows={2}
          maxLength={300}
          showCount
          placeholder="Lab / inspector / document reference (shown to buyers)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error && <div style={{ color: "var(--gh-danger)", marginTop: 8 }}>{error}</div>}
      </Modal>
    </>
  );
}
