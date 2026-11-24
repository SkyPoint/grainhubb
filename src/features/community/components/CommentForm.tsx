"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input } from "antd";
import { createCommentAction } from "../actions";

export function CommentForm({ postId }: { postId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    const r = await createCommentAction({ postId, body });
    setSaving(false);
    if (r.ok) {
      setBody("");
      router.refresh();
    } else {
      setError(r.fieldErrors?.body ?? r.error);
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {error && <Alert type="error" showIcon title={error} />}
      <Input.TextArea
        rows={3}
        maxLength={2000}
        showCount
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Add a reply..."
        aria-label="Reply"
      />
      <div>
        <Button type="primary" onClick={submit} loading={saving} disabled={!body.trim()}>
          Reply
        </Button>
      </div>
    </div>
  );
}
