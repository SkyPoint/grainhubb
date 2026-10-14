"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Col, ConfigProvider, Form, Input, Row } from "antd";
import type { ReactNode } from "react";
import { LeafIcon, TagIcon, TruckIcon } from "@/components/ui/icons";
import { registerAction } from "../actions";
import { applyFieldErrors } from "./form-utils";
import styles from "./auth-form.module.css";

type Role = "FARMER" | "BUYER" | "TRANSPORT";

const ROLE_OPTIONS: { value: Role; title: string; hint: string; icon: ReactNode }[] = [
  { value: "FARMER", title: "Farmer", hint: "List grain for sale", icon: <LeafIcon /> },
  { value: "BUYER", title: "Buyer", hint: "Purchase grain", icon: <TagIcon /> },
  { value: "TRANSPORT", title: "Trucking", hint: "Bid on loads", icon: <TruckIcon /> },
];

/** Native radio inputs styled as cards; Form.Item supplies value and onChange. */
function RolePicker({ value, onChange }: { value?: Role; onChange?: (v: Role) => void }) {
  return (
    <div role="radiogroup" aria-label="I am a" className={styles.roleGroup}>
      {ROLE_OPTIONS.map((o) => (
        <label key={o.value} className={styles.roleCard}>
          <input
            type="radio"
            name="role"
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange?.(o.value)}
            className={styles.roleInput}
          />
          <span className={styles.roleOption}>
            <span className={styles.roleIcon}>{o.icon}</span>
            <span className={styles.roleText}>
              <b>{o.title}</b>
              <span>{o.hint}</span>
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

const required = (label: string) => [{ required: true, message: `${label} is required` }];

export function RegisterForm({ initialRole = "BUYER" }: { initialRole?: Role }) {
  const router = useRouter();
  const [form] = Form.useForm();
  const role: Role = Form.useWatch("role", form) ?? initialRole;

  // The role can change from the list beside the form (it updates ?role=); keep other fields as typed.
  useEffect(() => {
    form.setFieldValue("role", initialRole);
  }, [form, initialRole]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onFinish(values: Record<string, unknown>) {
    setLoading(true);
    setError(null);
    const result = await registerAction(values);
    if (result.ok) {
      router.replace(result.data.redirectTo);
      router.refresh();
      return;
    }
    setLoading(false);
    applyFieldErrors(form, result.fieldErrors);
    if (!result.fieldErrors || result.code !== "VALIDATION") setError(result.error);
  }

  const pairCol = { xs: 24, sm: 12 } as const;

  return (
    <>
      <h1 className={styles.title}>Create your account</h1>
      <p className={styles.lead}>Tell us a bit about you to get started.</p>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <ConfigProvider
        theme={{
          token: { controlHeight: 40 },
          components: { Form: { itemMarginBottom: 14, labelHeight: 22 } },
        }}
      >
        <Form
          form={form}
          layout="vertical"
          className={styles.compactForm}
          requiredMark={false}
          initialValues={{ role: initialRole }}
          onFinish={onFinish}
          autoComplete="on"
        >
          {/* On large screens the role is chosen from the list beside the form; this is the small-screen picker. */}
          <Form.Item name="role" label="I am a" className={styles.rolePickerMobile}>
            <RolePicker />
          </Form.Item>
          <p className={styles.roleNow}>
            Signing up as <b>{ROLE_OPTIONS.find((o) => o.value === role)?.title}</b>
          </p>

          <Row gutter={12}>
            {role === "TRANSPORT" ? (
              <>
                <Col {...pairCol}>
                  <Form.Item
                    name="companyName"
                    label="Company name"
                    rules={required("Company name")}
                  >
                    <Input autoComplete="organization" />
                  </Form.Item>
                </Col>
                <Col {...pairCol}>
                  <Form.Item
                    name="contactName"
                    label="Contact name"
                    rules={required("Contact name")}
                  >
                    <Input autoComplete="name" />
                  </Form.Item>
                </Col>
              </>
            ) : (
              <>
                <Col {...pairCol}>
                  <Form.Item name="fullName" label="Full name" rules={required("Full name")}>
                    <Input autoComplete="name" />
                  </Form.Item>
                </Col>
                <Col {...pairCol}>
                  <Form.Item
                    name={role === "FARMER" ? "farmName" : "companyName"}
                    label={role === "FARMER" ? "Farm name (optional)" : "Company (optional)"}
                  >
                    <Input autoComplete="organization" />
                  </Form.Item>
                </Col>
              </>
            )}
            <Col {...pairCol}>
              <Form.Item name="phone" label="Phone" rules={required("Phone")}>
                <Input type="tel" autoComplete="tel" />
              </Form.Item>
            </Col>
            <Col {...pairCol}>
              <Form.Item name="email" label="Email" rules={required("Email")}>
                <Input type="email" autoComplete="email" />
              </Form.Item>
            </Col>
            {role === "TRANSPORT" && (
              <>
                <Col {...pairCol}>
                  <Form.Item name="dotNumber" label="USDOT number (optional)">
                    <Input />
                  </Form.Item>
                </Col>
                <Col {...pairCol}>
                  <Form.Item name="mcNumber" label="MC number (optional)">
                    <Input />
                  </Form.Item>
                </Col>
              </>
            )}
            <Col xs={14} sm={12}>
              <Form.Item name="city" label="City (optional)">
                <Input autoComplete="address-level2" />
              </Form.Item>
            </Col>
            <Col xs={10} sm={12}>
              <Form.Item name="state" label="State (optional)">
                <Input autoComplete="address-level1" />
              </Form.Item>
            </Col>
            <Col {...pairCol}>
              <Form.Item name="password" label="Password" rules={required("Password")}>
                <Input.Password autoComplete="new-password" />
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
                <Input.Password autoComplete="new-password" />
              </Form.Item>
            </Col>
          </Row>
          <p className={styles.hint}>
            Password: at least 10 characters, with a letter and a number.
          </p>

          <Button type="primary" htmlType="submit" size="large" block loading={loading}>
            Create account
          </Button>
        </Form>
      </ConfigProvider>
      <p className={styles.switch}>
        Already registered? <Link href="/login">Sign in</Link>
      </p>
    </>
  );
}
