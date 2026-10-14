"use client";

import { Tag } from "antd";
import type { TraceStep } from "@/server/services/trace";

const KIND: Record<TraceStep["kind"], { color: string; label: string }> = {
  tx: { color: "purple", label: "TX" },
  lock: { color: "red", label: "LOCK" },
  read: { color: "blue", label: "READ" },
  write: { color: "green", label: "WRITE" },
  rule: { color: "gold", label: "RULE" },
  result: { color: "cyan", label: "RESULT" },
};

/** Renders a transaction trace as a numbered, time-stamped list so each backend step is visible. */
export function TraceView({ steps, empty }: { steps: TraceStep[]; empty?: string }) {
  if (!steps.length) {
    return <p style={{ color: "#4a5a52", margin: 0 }}>{empty ?? "No trace yet."}</p>;
  }
  return (
    <ol
      data-testid="trace"
      style={{
        listStyle: "none",
        margin: 0,
        padding: 12,
        background: "#0F2E23",
        color: "#e8f3ea",
        borderRadius: 8,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        fontSize: 12.5,
        maxHeight: 420,
        overflow: "auto",
      }}
    >
      {steps.map((st, i) => (
        <li key={i} style={{ padding: "4px 0", borderBottom: "1px dashed rgba(255,255,255,.12)" }}>
          <span style={{ color: "#4a5a52", display: "inline-block", width: 28 }}>{i + 1}.</span>
          <span style={{ color: "#4a5a52", display: "inline-block", width: 62 }}>
            {st.at.toFixed(1)}ms
          </span>
          <Tag color={KIND[st.kind].color} style={{ marginRight: 8, fontSize: 11 }}>
            {KIND[st.kind].label}
          </Tag>
          <span>{st.message}</span>
          {st.data && (
            <div style={{ marginLeft: 100, color: "#4a5a52", wordBreak: "break-all" }}>
              {JSON.stringify(st.data)}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
