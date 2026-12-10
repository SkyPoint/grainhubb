"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Modal, Typography } from "antd";
import { createAdminAction } from "../actions";

/**
 * Admin: add another administrator (team member). The new account gets a one-time temporary
 * password that is shown here once, so it can be passed on without depending on email.
 */
export function AddAdminButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; temporaryPassword: string } | null>(null);
  const [form] = Form.useForm<{ email: string }>();

  function close() {
    setOpen(false);
    setCreated(null);
    setError(null);
    form.resetFields();
  }

  async function save() {
    const { email } = await form.validateFields();
    setBusy(true);
    setError(null);
    const r = await createAdminAction({ email });
    setBusy(false);
    if (r.ok) {
      setCreated(r.data);
      router.refresh();
    } else {
      setError(r.fieldErrors?.email ?? r.error);
    }
  }

  return (
    <>
      <Button type="primary" onClick={() => setOpen(true)} data-testid="add-admin">
        Add team member
      </Button>
      <Modal
        open={open}
        title="Add a team member"
        onCancel={close}
        destroyOnHidden
        footer={
          created ? (
            <Button type="primary" onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button onClick={close}>Cancel</Button>
              <Button type="primary" loading={busy} onClick={save}>
                Create admin
              </Button>
            </>
          )
        }
      >
        {created ? (
          <>
            <Alert
              type="success"
              showIcon
              title={`${created.email} is now an administrator`}
              style={{ marginBottom: 12 }}
            />
            <Typography.Paragraph>
              Temporary password (shown only once). Send it privately; they should change it after
              signing in, or use &ldquo;Forgot password&rdquo;.
            </Typography.Paragraph>
            <Typography.Text code copyable data-testid="temp-password">
              {created.temporaryPassword}
            </Typography.Text>
          </>
        ) : (
          <>
            <Typography.Paragraph type="secondary">
              Administrators can manage users, plans, pricing and everything else in this area. Only
              add people you trust.
            </Typography.Paragraph>
            {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
            <Form form={form} layout="vertical" requiredMark={false} onFinish={save}>
              <Form.Item
                name="email"
                label="Email"
                rules={[
                  { required: true, message: "Enter an email" },
                  { type: "email", message: "Enter a valid email address" },
                ]}
              >
                <Input type="email" autoComplete="off" placeholder="name@company.com" />
              </Form.Item>
            </Form>
          </>
        )}
      </Modal>
    </>
  );
}
