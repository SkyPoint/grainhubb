"use client";

import { useState } from "react";
import Link from "next/link";
import { LockOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input } from "antd";
import { ArrowRightIcon } from "@/components/ui/icons";
import { resetPasswordAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import styles from "./auth-form.module.css";

interface Values {
  password: string;
  confirmPassword: string;
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function onFinish(values: Values) {
    setLoading(true);
    setError(null);
    const result = await resetPasswordAction({ token, ...values });
    setLoading(false);
    if (result.ok) {
      setDone(true);
      return;
    }
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors) setError(result.error);
  }

  if (done) {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Password updated</h1>
        <p className={styles.lead}>You can now sign in with your new password.</p>
        <Link href="/login">
          <Button type="primary" size="large" block>
            <span className={styles.cta}>
              Go to sign in
              <ArrowRightIcon />
            </span>
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>Choose a new password</h1>
      <p className={styles.lead}>Use at least 10 characters, with a letter and a number.</p>
      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={<Link href="/forgot-password">Request a new link</Link>}
          style={{ marginBottom: 16 }}
        />
      )}
      <Form
        form={form}
        layout="vertical"
        className={styles.form}
        onFinish={onFinish}
        requiredMark={false}
      >
        <Form.Item
          name="password"
          label="New password"
          rules={[{ required: true, message: "Password is required" }]}
        >
          <Input.Password autoComplete="new-password" prefix={<LockOutlined aria-hidden />} />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label="Confirm new password"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Confirm your password" },
            ({ getFieldValue }) => ({
              validator: (_, v) =>
                !v || getFieldValue("password") === v
                  ? Promise.resolve()
                  : Promise.reject(new Error("Passwords do not match")),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" prefix={<LockOutlined aria-hidden />} />
        </Form.Item>
        <Button type="primary" htmlType="submit" size="large" block loading={loading}>
          <span className={styles.cta}>
            Update password
            <ArrowRightIcon />
          </span>
        </Button>
      </Form>
    </div>
  );
}
