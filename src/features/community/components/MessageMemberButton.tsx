"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button } from "antd";
import { MessageOutlined } from "@ant-design/icons";
import { openThreadAction } from "../actions";

/** Starts (or reopens) a direct conversation with another member. */
export function MessageMemberButton({
  userId,
  label = "Message",
}: {
  userId: string;
  label?: string;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  async function go() {
    setLoading(true);
    const r = await openThreadAction({ userId });
    if (r.ok) router.push(`/messages/${r.data.threadId}`);
    else {
      setLoading(false);
      message.error(r.error);
    }
  }
  return (
    <Button icon={<MessageOutlined aria-hidden />} onClick={go} loading={loading}>
      {label}
    </Button>
  );
}
