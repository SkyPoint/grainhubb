"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Form, Input, Typography } from "antd";
import { loginAction } from "../actions";
import { applyFieldErrors } from "./form-utils";

interface Values {
  email: string;
  password: string;
}

function safeCallback(url: string | null): string {
  // Only same-site relative paths (prevents open redirects).
  return url && url.startsWith("/") && !url.startsWith("//") ? url : "/";
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onFinish(values: Values) {
    setLoading(true);
    setError(null);
    const result = await loginAction(values);
    if (result.ok) {
      router.replace(safeCallback(params.get("callbackUrl")));
      router.refresh();
      return;
    }
    setLoading(false);
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
  }

  return (
    <>
      <Typography.Title level={3} style={{ marginTop: 0 }}>
        Sign in
      </Typography.Title>
      <Typography.Paragraph type="secondary">Welcome back to GrainHubb.</Typography.Paragraph>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        requiredMark={false}
        autoComplete="on"
      >
        <Form.Item
          name="email"
          label="Email"
          rules={[{ required: true, message: "Email is required" }]}
        >
          <Input type="email" autoComplete="email" size="large" />
        </Form.Item>
        <Form.Item
          name="password"
          label="Password"
          rules={[{ required: true, message: "Password is required" }]}
        >
          <Input.Password autoComplete="current-password" size="large" />
        </Form.Item>
        <Button type="primary" htmlType="submit" size="large" block loading={loading}>
          Sign in
        </Button>
      </Form>
      <Typography.Paragraph style={{ marginTop: 16, marginBottom: 0, textAlign: "center" }}>
        New to GrainHubb? <Link href="/register">Create an account</Link>
      </Typography.Paragraph>
    </>
  );
}
