"use client";

import { App, Button, Form, Input } from "antd";
import { changePasswordAction } from "../actions";
import { applyFieldErrors } from "@/features/auth/components/form-utils";

export function PasswordForm() {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  async function onFinish(values: Record<string, unknown>) {
    const result = await changePasswordAction(values);
    if (result.ok) {
      message.success("Password changed. Other devices have been signed out.");
      form.resetFields();
    } else {
      applyFieldErrors(form, result.fieldErrors);
      if (!result.fieldErrors) message.error(result.error);
    }
  }

  return (
    <Form
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={onFinish}
      style={{ maxWidth: 420 }}
    >
      <Form.Item name="currentPassword" label="Current password" rules={[{ required: true }]}>
        <Input.Password autoComplete="current-password" />
      </Form.Item>
      <Form.Item
        name="newPassword"
        label="New password"
        extra="At least 10 characters, with a letter and a number."
        rules={[{ required: true }]}
      >
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Form.Item name="confirmPassword" label="Confirm new password" rules={[{ required: true }]}>
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit">
        Update password
      </Button>
    </Form>
  );
}
