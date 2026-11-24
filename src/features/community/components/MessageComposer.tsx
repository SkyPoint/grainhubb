"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input } from "antd";
import { sendMessageAction } from "../actions";

export function MessageComposer({ threadId }: { threadId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    const r = await sendMessageAction({ threadId, body });
    setSending(false);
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
        onPressEnter={(e) => {
          if (e.ctrlKey || e.metaKey) void send();
        }}
        placeholder="Write a message..."
        aria-label="Message"
      />
      <div>
        <Button type="primary" onClick={send} loading={sending} disabled={!body.trim()}>
          Send
        </Button>
      </div>
    </div>
  );
}
