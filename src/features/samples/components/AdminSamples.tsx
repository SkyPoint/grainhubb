"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
} from "antd";
import { formatDate } from "@/lib/format";
import { SAMPLE_RESULT_KINDS, type SampleStatus } from "@/lib/constants/enums";
import { SPEC_STATUS_LABEL } from "@/lib/constants/labels";
import { advanceSampleAction } from "../actions";
import { SampleStatusTag } from "./SampleStatusTag";

export interface AdminSampleItem {
  id: string;
  code: string;
  farmer: string;
  commodity: string;
  location: string;
  status: SampleStatus;
  requestedAt: string;
  trackingNumber: string | null;
  results: string | null;
}

interface ResultValues {
  kind: (typeof SAMPLE_RESULT_KINDS)[number];
  laboratory?: string;
  testWeight?: number | null;
  moisturePct?: number | null;
  proteinPct?: number | null;
  dockagePct?: number | null;
  note?: string;
}

export function AdminSamples({ rows, highlight }: { rows: AdminSampleItem[]; highlight?: string }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [target, setTarget] = useState<AdminSampleItem | null>(null);
  const [form] = Form.useForm<ResultValues>();

  async function move(row: AdminSampleItem, to: SampleStatus, result?: ResultValues) {
    const r = await advanceSampleAction({ sampleId: row.id, to, result });
    if (r.ok) {
      message.success("Sample updated");
      setTarget(null);
      router.refresh();
    } else message.error(r.fieldErrors ? Object.values(r.fieldErrors)[0] : r.error);
  }

  return (
    <Card>
      <Table
        rowKey="id"
        pagination={false}
        scroll={{ x: true }}
        dataSource={rows}
        rowClassName={(r) => (r.code === highlight ? "ant-table-row-selected" : "")}
        columns={[
          {
            title: "Sample",
            render: (_: unknown, r: AdminSampleItem) => <strong>{r.code}</strong>,
          },
          { title: "Farmer", dataIndex: "farmer" },
          {
            title: "Commodity",
            render: (_: unknown, r: AdminSampleItem) => `${r.commodity} (${r.location})`,
          },
          {
            title: "Status",
            render: (_: unknown, r: AdminSampleItem) => <SampleStatusTag status={r.status} />,
          },
          {
            title: "Requested",
            render: (_: unknown, r: AdminSampleItem) => formatDate(r.requestedAt),
          },
          { title: "Results", dataIndex: "results", render: (v: string | null) => v ?? "-" },
          {
            title: "Actions",
            align: "right" as const,
            render: (_: unknown, r: AdminSampleItem) => (
              <Space wrap>
                {(r.status === "REQUESTED" || r.status === "SHIPPED") && (
                  <Button size="small" type="primary" onClick={() => move(r, "RECEIVED")}>
                    Mark received
                  </Button>
                )}
                {(r.status === "RECEIVED" || r.status === "TESTED") && (
                  <Button
                    size="small"
                    onClick={() => {
                      form.resetFields();
                      setTarget(r);
                    }}
                  >
                    Enter results
                  </Button>
                )}
                {r.status === "TESTED" && (
                  <Popconfirm
                    title="Publish these results to the listing?"
                    description="Buyers will see them with the confirmed status."
                    okText="Publish"
                    onConfirm={() => move(r, "PUBLISHED")}
                  >
                    <Button size="small" type="primary">
                      Publish
                    </Button>
                  </Popconfirm>
                )}
                {r.status !== "PUBLISHED" && r.status !== "REJECTED" && (
                  <Popconfirm
                    title="Reject this sample?"
                    okText="Reject"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => move(r, "REJECTED")}
                  >
                    <Button size="small" danger>
                      Reject
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={!!target}
        title={`Results for ${target?.code}`}
        okText="Save results"
        onOk={() => form.submit()}
        onCancel={() => setTarget(null)}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ kind: "SAMPLE_TESTED" }}
          onFinish={(v) => target && move(target, "TESTED", v)}
        >
          <Form.Item name="kind" label="Result type">
            <Select
              options={SAMPLE_RESULT_KINDS.map((k) => ({ value: k, label: SPEC_STATUS_LABEL[k] }))}
            />
          </Form.Item>
          <Form.Item name="laboratory" label="Lab / inspector">
            <Input maxLength={120} />
          </Form.Item>
          <Space wrap>
            <Form.Item name="testWeight" label="Test weight (lb/bu)">
              <InputNumber min={0} max={100} precision={2} />
            </Form.Item>
            <Form.Item name="moisturePct" label="Moisture %">
              <InputNumber min={0} max={100} precision={2} />
            </Form.Item>
            <Form.Item name="proteinPct" label="Protein %">
              <InputNumber min={0} max={100} precision={2} />
            </Form.Item>
            <Form.Item name="dockagePct" label="Dockage %">
              <InputNumber min={0} max={100} precision={2} />
            </Form.Item>
          </Space>
          <Form.Item name="note" label="Note / report reference (shown to buyers)">
            <Input maxLength={300} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
