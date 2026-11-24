"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Select } from "antd";
import { DISCUSSION_CATEGORIES } from "@/lib/constants/enums";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { createPostAction } from "../actions";

export function NewPostForm() {
  const router = useRouter();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFinish(values: unknown) {
    setSaving(true);
    setError(null);
    const r = await createPostAction(values);
    setSaving(false);
    if (r.ok) {
      form.resetFields();
      router.push(`/community/${r.data.id}`);
      return;
    }
    applyFieldErrors(form, r.fieldErrors);
    if (!r.fieldErrors) setError(r.error);
  }

  return (
    <Form
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={onFinish}
      initialValues={{ category: DISCUSSION_CATEGORIES[0] }}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Form.Item name="category" label="Topic">
        <Select options={DISCUSSION_CATEGORIES.map((c) => ({ value: c, label: c }))} />
      </Form.Item>
      <Form.Item
        name="title"
        label="Title"
        rules={[{ required: true, message: "Title is required" }]}
      >
        <Input maxLength={120} />
      </Form.Item>
      <Form.Item name="body" label="Post" rules={[{ required: true, message: "Write something" }]}>
        <Input.TextArea rows={5} maxLength={4000} showCount />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={saving}>
        Post
      </Button>
    </Form>
  );
}
