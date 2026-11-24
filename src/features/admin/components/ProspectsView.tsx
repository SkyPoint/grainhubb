"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  App,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from "antd";
import { PROSPECT_INTEREST, PROSPECT_SEGMENTS } from "@/lib/constants/prospects";
import { formatDate } from "@/lib/format";
import { deleteProspectAction, saveProspectAction } from "../prospect-actions";

export interface ProspectItem {
  id: string;
  name: string;
  organization: string | null;
  segment: string;
  phone: string | null;
  email: string | null;
  interest: string;
  lastContactedAt: string | null;
  followUpAt: string | null;
  nextStep: string | null;
  notes: string | null;
  done: boolean;
}

const COLOR: Record<string, string> = {
  HOT: "red",
  WARM: "orange",
  COLD: "blue",
  SIGNED_UP: "green",
  UNKNOWN: "default",
};
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : undefined);

export function ProspectsView({ rows }: { rows: ProspectItem[] }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<ProspectItem | "new" | null>(null);

  function open(p: ProspectItem | "new") {
    setEditing(p);
  }

  const initial =
    editing === null
      ? undefined
      : editing === "new"
        ? { segment: PROSPECT_SEGMENTS[0], interest: "UNKNOWN" }
        : {
            ...editing,
            lastContactedAt: day(editing.lastContactedAt),
            followUpAt: day(editing.followUpAt),
          };

  async function save(values: Record<string, unknown>) {
    const id = editing && editing !== "new" ? editing.id : undefined;
    const r = await saveProspectAction({
      ...values,
      id,
      done: id ? editing && editing !== "new" && editing.done : undefined,
    });
    if (r.ok) {
      message.success("Saved");
      setEditing(null);
      router.refresh();
    } else message.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
  }

  async function toggleDone(p: ProspectItem) {
    const r = await saveProspectAction({
      ...p,
      organization: p.organization ?? "",
      phone: p.phone ?? "",
      email: p.email ?? "",
      nextStep: p.nextStep ?? "",
      notes: p.notes ?? "",
      lastContactedAt: day(p.lastContactedAt),
      followUpAt: day(p.followUpAt),
      done: !p.done,
    });
    if (r.ok) router.refresh();
    else message.error(r.error);
  }

  const today = new Date().toISOString().slice(0, 10);
  return (
    <Card
      extra={
        <Button type="primary" onClick={() => open("new")}>
          Add contact
        </Button>
      }
    >
      <Table
        rowKey="id"
        pagination={false}
        scroll={{ x: true }}
        dataSource={rows}
        columns={[
          {
            title: "Contact",
            render: (_: unknown, r: ProspectItem) => (
              <div style={{ opacity: r.done ? 0.5 : 1 }}>
                <strong>{r.name}</strong>
                <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
                  {[r.organization, r.segment].filter(Boolean).join(" · ")}
                </div>
                <div style={{ fontSize: 12 }}>{[r.phone, r.email].filter(Boolean).join(" · ")}</div>
              </div>
            ),
          },
          {
            title: "Interest",
            render: (_: unknown, r: ProspectItem) => (
              <Tag color={COLOR[r.interest]}>{r.interest.replace("_", " ")}</Tag>
            ),
          },
          {
            title: "Last contact",
            render: (_: unknown, r: ProspectItem) =>
              r.lastContactedAt ? formatDate(r.lastContactedAt) : "-",
          },
          {
            title: "Follow up",
            render: (_: unknown, r: ProspectItem) =>
              r.followUpAt ? (
                <span
                  style={{
                    color: !r.done && day(r.followUpAt)! <= today ? "var(--gh-danger)" : undefined,
                  }}
                >
                  {formatDate(r.followUpAt)}
                </span>
              ) : (
                "-"
              ),
          },
          { title: "Next step", dataIndex: "nextStep", render: (v: string | null) => v ?? "-" },
          {
            title: "",
            align: "right" as const,
            render: (_: unknown, r: ProspectItem) => (
              <Space>
                <Checkbox
                  checked={r.done}
                  onChange={() => toggleDone(r)}
                  aria-label={`Done: ${r.name}`}
                >
                  Done
                </Checkbox>
                <Button size="small" onClick={() => open(r)}>
                  Edit
                </Button>
                <Popconfirm
                  title="Delete this contact?"
                  okText="Delete"
                  okButtonProps={{ danger: true }}
                  onConfirm={async () => {
                    const d = await deleteProspectAction({ id: r.id });
                    if (d.ok) router.refresh();
                  }}
                >
                  <Button size="small" danger>
                    Delete
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={editing !== null}
        title={editing === "new" ? "Add contact" : "Edit contact"}
        okText="Save"
        onOk={() => form.submit()}
        onCancel={() => setEditing(null)}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={save}
          initialValues={initial}
        >
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, message: "Name is required" }]}
          >
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="organization" label="Organization">
            <Input maxLength={120} />
          </Form.Item>
          <Space wrap>
            <Form.Item name="segment" label="Segment">
              <Select
                style={{ width: 190 }}
                options={PROSPECT_SEGMENTS.map((v) => ({ value: v, label: v }))}
              />
            </Form.Item>
            <Form.Item name="interest" label="Interest">
              <Select
                style={{ width: 150 }}
                options={PROSPECT_INTEREST.map((v) => ({ value: v, label: v.replace("_", " ") }))}
              />
            </Form.Item>
          </Space>
          <Space wrap>
            <Form.Item name="phone" label="Phone">
              <Input maxLength={40} />
            </Form.Item>
            <Form.Item name="email" label="Email">
              <Input maxLength={160} />
            </Form.Item>
          </Space>
          <Space wrap>
            <Form.Item name="lastContactedAt" label="Last contacted">
              <Input type="date" />
            </Form.Item>
            <Form.Item name="followUpAt" label="Follow up on">
              <Input type="date" />
            </Form.Item>
          </Space>
          <Form.Item name="nextStep" label="Next step">
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={3} maxLength={1000} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
