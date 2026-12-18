"use client";

import { useState } from "react";
import Link from "next/link";
import { LockOutlined, MailOutlined } from "@ant-design/icons";
import { Alert, Button, ConfigProvider, Form, Input } from "antd";
import { ArrowRightIcon, LeafIcon } from "@/components/ui/icons";
import { loginAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import { TwoFactorForm } from "./TwoFactorForm";
import styles from "./auth-form.module.css";

interface Values {
  email: string;
  password: string;
}

export function LoginForm() {
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<{ challengeId: string; email: string } | null>(null);

  async function onFinish(values: Values) {
    setLoading(true);
    setError(null);
    const result = await loginAction(values);
    setLoading(false);
    if (result.ok) {
      setStep(result.data);
      return;
    }
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
  }

  if (step) {
    return <TwoFactorForm {...step} onBack={() => setStep(null)} />;
  }

  return (
    <>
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
                prefix={<MailOutlined aria-hidden />}
                placeholder="you@example.com"
              />
            </Form.Item>
            <Form.Item
              name="password"
              label="Password"
              rules={[{ required: true, message: "Password is required" }]}
            >
              <Input.Password
                autoComplete="current-password"
                prefix={<LockOutlined aria-hidden />}
              />
            </Form.Item>
            <p className={styles.forgot}>
              <Link href="/forgot-password">Forgot password?</Link>
            </p>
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
            <b>Secure sign-in</b> with an emailed code
          </span>
        </p>
        <p className={styles.hint}>
          By signing in you agree to our <Link href="/terms">Terms</Link> and{" "}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </div>
    </>
  );
}
