"use client";

import { App, Button, Col, Form, Input, Row } from "antd";
import { changePasswordAction } from "../actions";
import { applyFieldErrors } from "@/features/auth/components/form-utils";

/** `wide` lays the three fields out in one row, for when the card spans the whole page. */
export function PasswordForm({ wide = false }: { wide?: boolean }) {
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

  const hint = "At least 10 characters, with a letter and a number.";
  const col = wide ? { xs: 24, md: 8 } : { xs: 24 };

  return (
    <Form form={form} layout="vertical" requiredMark={false} onFinish={onFinish}>
      <Row gutter={16}>
        <Col {...col}>
          <Form.Item name="currentPassword" label="Current password" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
        </Col>
        <Col {...col}>
          <Form.Item
            name="newPassword"
            label="New password"
            extra={wide ? undefined : hint}
            rules={[{ required: true }]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Col>
        <Col {...col}>
          <Form.Item
            name="confirmPassword"
            label="Confirm new password"
            rules={[{ required: true }]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Col>
      </Row>
      {wide && (
        <p style={{ margin: "-8px 0 16px", fontSize: 13, color: "var(--gh-text-2)" }}>{hint}</p>
      )}
      <Button type="primary" htmlType="submit">
        Update password
      </Button>
    </Form>
  );
}
