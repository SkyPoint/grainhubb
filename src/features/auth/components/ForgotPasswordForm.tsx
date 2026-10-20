"use client";

import { useState } from "react";
import { MailOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input } from "antd";
import { ArrowRightIcon } from "@/components/ui/icons";
import { forgotPasswordAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import styles from "./auth-form.module.css";

export function ForgotPasswordForm() {
  const [form] = Form.useForm<{ email: string }>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onFinish(values: { email: string }) {
    setLoading(true);
    setError(null);
    const result = await forgotPasswordAction(values);
    setLoading(false);
    if (result.ok) {
      setSentTo(values.email);
      return;
    }
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
  }

  return (
    <>
      <div className={styles.wrap}>
        <h1 className={styles.title}>Forgot your password?</h1>
        {sentTo ? (
          <>
            <p className={styles.lead}>Check your email</p>
            <Alert
              type="success"
              showIcon
              title={`If ${sentTo} is registered with GrainHubb, a reset link is on its way. It works once and expires in 60 minutes. Addresses that are not registered do not get an email.`}
              style={{ marginBottom: 16 }}
            />
            <p className={styles.hint}>
              Nothing arrived? Check your spam folder, or{" "}
              <button type="button" className={styles.linkBtn} onClick={() => setSentTo(null)}>
                try again
              </button>
              .
            </p>
          </>
        ) : (
          <>
            <p className={styles.lead}>
              Enter your email and we will send you a link to choose a new one.
            </p>
            {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
            <Form
              form={form}
              layout="vertical"
              className={styles.form}
              onFinish={onFinish}
              requiredMark={false}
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
              <Button type="primary" htmlType="submit" size="large" block loading={loading}>
                <span className={styles.cta}>
                  Send reset link
                  <ArrowRightIcon />
                </span>
              </Button>
            </Form>
          </>
        )}
      </div>
    </>
  );
}
