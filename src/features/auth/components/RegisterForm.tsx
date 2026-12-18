"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  EnvironmentOutlined,
  FileTextOutlined,
  GlobalOutlined,
  LockOutlined,
  MailOutlined,
  PhoneOutlined,
  ShopOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Alert, Button, Col, ConfigProvider, Form, Input, Row, Select } from "antd";
import { ArrowRightIcon } from "@/components/ui/icons";
import { registerAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import { TwoFactorForm } from "./TwoFactorForm";
import styles from "./auth-form.module.css";

type Role = "FARMER" | "BUYER" | "TRANSPORT";

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "FARMER", label: "Farmer / Seller" },
  { value: "BUYER", label: "Buyer" },
  { value: "TRANSPORT", label: "Transportation company" },
];

const required = (label: string) => [{ required: true, message: `${label} is required` }];

export function RegisterForm({ initialRole = "BUYER" }: { initialRole?: Role }) {
  const router = useRouter();
  const [form] = Form.useForm();
  const role: Role = Form.useWatch("role", form) ?? initialRole;

  // The link that brought you here may preselect a role (?role=); keep other fields as typed.
  useEffect(() => {
    form.setFieldValue("role", initialRole);
  }, [form, initialRole]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<{ challengeId: string; email: string } | null>(null);

  async function onFinish(values: Record<string, unknown>) {
    setLoading(true);
    setError(null);
    const result = await registerAction(values);
    setLoading(false);
    if (result.ok) {
      setStep(result.data);
      return;
    }
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors || result.code !== "VALIDATION") setError(result.error);
  }

  if (step) {
    // The account exists already; "back" returns to sign in, where the same code flow applies.
    return <TwoFactorForm {...step} onBack={() => router.push("/login")} />;
  }

  const pairCol = { xs: 24, sm: 12 } as const;

  return (
    <>
      <div className={styles.wrap}>
        <h1 className={styles.title}>Create your account</h1>
        <p className={styles.lead}>Tell us a bit about you to get started.</p>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <ConfigProvider
          theme={{
            token: { controlHeight: 42 },
            components: { Form: { itemMarginBottom: 14, labelHeight: 22 } },
          }}
        >
          <Form
            form={form}
            layout="vertical"
            className={styles.form}
            requiredMark={false}
            initialValues={{ role: initialRole }}
            onFinish={onFinish}
            autoComplete="on"
          >
            <Form.Item name="role">
              <Select
                className={styles.roleSelect}
                aria-label="Signing up as"
                options={ROLE_OPTIONS}
                prefix={<UserOutlined aria-hidden />}
                labelRender={(o) => (
                  <>
                    Signing up as <b>{o.label}</b>
                  </>
                )}
              />
            </Form.Item>

            <Row gutter={12}>
              {role === "TRANSPORT" ? (
                <>
                  <Col {...pairCol}>
                    <Form.Item
                      name="companyName"
                      label="Company name"
                      rules={required("Company name")}
                    >
                      <Input autoComplete="organization" prefix={<ShopOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                  <Col {...pairCol}>
                    <Form.Item
                      name="contactName"
                      label="Contact name"
                      rules={required("Contact name")}
                    >
                      <Input autoComplete="name" prefix={<UserOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                </>
              ) : (
                <>
                  <Col {...pairCol}>
                    <Form.Item name="fullName" label="Full name" rules={required("Full name")}>
                      <Input autoComplete="name" prefix={<UserOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                  <Col {...pairCol}>
                    <Form.Item
                      name={role === "FARMER" ? "farmName" : "companyName"}
                      label={role === "FARMER" ? "Farm name (optional)" : "Company (optional)"}
                    >
                      <Input autoComplete="organization" prefix={<ShopOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                </>
              )}
              <Col {...pairCol}>
                <Form.Item name="phone" label="Phone" rules={required("Phone")}>
                  <Input type="tel" autoComplete="tel" prefix={<PhoneOutlined aria-hidden />} />
                </Form.Item>
              </Col>
              <Col {...pairCol}>
                <Form.Item name="email" label="Email" rules={required("Email")}>
                  <Input
                    type="email"
                    autoComplete="email"
                    prefix={<MailOutlined aria-hidden />}
                    placeholder="you@example.com"
                  />
                </Form.Item>
              </Col>
              {role === "TRANSPORT" && (
                <>
                  <Col {...pairCol}>
                    <Form.Item name="dotNumber" label="USDOT number (optional)">
                      <Input prefix={<FileTextOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                  <Col {...pairCol}>
                    <Form.Item name="mcNumber" label="MC number (optional)">
                      <Input prefix={<FileTextOutlined aria-hidden />} />
                    </Form.Item>
                  </Col>
                </>
              )}
              <Col {...pairCol}>
                <Form.Item name="city" label="City (optional)">
                  <Input
                    autoComplete="address-level2"
                    prefix={<EnvironmentOutlined aria-hidden />}
                  />
                </Form.Item>
              </Col>
              <Col {...pairCol}>
                <Form.Item name="state" label="State (optional)">
                  <Input autoComplete="address-level1" prefix={<GlobalOutlined aria-hidden />} />
                </Form.Item>
              </Col>
              <Col {...pairCol}>
                <Form.Item name="password" label="Password" rules={required("Password")}>
                  <Input.Password
                    autoComplete="new-password"
                    prefix={<LockOutlined aria-hidden />}
                  />
                </Form.Item>
              </Col>
              <Col {...pairCol}>
                <Form.Item
                  name="confirmPassword"
                  label="Confirm password"
                  dependencies={["password"]}
                  rules={[
                    ...required("Confirmation"),
                    ({ getFieldValue }) => ({
                      validator: (_, value) =>
                        !value || getFieldValue("password") === value
                          ? Promise.resolve()
                          : Promise.reject(new Error("Passwords do not match")),
                    }),
                  ]}
                >
                  <Input.Password
                    autoComplete="new-password"
                    prefix={<LockOutlined aria-hidden />}
                  />
                </Form.Item>
              </Col>
            </Row>
            <p className={styles.hint}>
              Password: at least 10 characters, with a letter and a number.
            </p>

            <p className={styles.hint}>
              By creating an account you agree to our{" "}
              <Link href="/terms">Terms &amp; Conditions</Link> and{" "}
              <Link href="/privacy">Privacy Policy</Link>.
            </p>

            <Button type="primary" htmlType="submit" size="large" block loading={loading}>
              <span className={styles.cta}>
                Create account
                <ArrowRightIcon />
              </span>
            </Button>
          </Form>
        </ConfigProvider>
      </div>
    </>
  );
}
