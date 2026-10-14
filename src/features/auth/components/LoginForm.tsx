"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LockOutlined, MailOutlined } from "@ant-design/icons";
import { Alert, Button, ConfigProvider, Form, Input } from "antd";
import { ArrowRightIcon, LeafIcon } from "@/components/ui/icons";
import { loginAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import styles from "./auth-form.module.css";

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
      <p className={styles.prompt}>
        New to GrainHubb? <Link href="/register">Create account</Link>
      </p>
      <div className={styles.wrap}>
        <h1 className={styles.title}>Welcome back</h1>
        <p className={styles.lead}>Sign in to your GrainHubb account</p>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
        <ConfigProvider
          theme={{
            token: { controlHeight: 48 },
            components: { Form: { itemMarginBottom: 20 } },
          }}
        >
          <Form
            form={form}
            layout="vertical"
            className={styles.form}
            onFinish={onFinish}
            requiredMark={false}
            autoComplete="on"
          >
            <Form.Item
              name="email"
              label="Email"
              rules={[{ required: true, message: "Email is required" }]}
            >
              <Input
                type="email"
                autoComplete="email"
                prefix={<MailOutlined />}
                placeholder="you@example.com"
              />
            </Form.Item>
            <Form.Item
              name="password"
              label="Password"
              rules={[{ required: true, message: "Password is required" }]}
            >
              <Input.Password autoComplete="current-password" prefix={<LockOutlined />} />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={loading}>
              <span className={styles.cta}>
                Sign in
                <ArrowRightIcon />
              </span>
            </Button>
          </Form>
        </ConfigProvider>
        <p className={styles.secure}>
          <LeafIcon />
          <span>
            <b>Secure sign-in</b>
            Your password is never stored in plain text.
          </span>
        </p>
      </div>
    </>
  );
}
