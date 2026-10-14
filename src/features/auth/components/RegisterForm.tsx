"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Col, Form, Input, Radio, Row, Typography } from "antd";
import { registerAction } from "../actions";
import { applyFieldErrors } from "./form-utils";

type Role = "FARMER" | "BUYER" | "TRANSPORT";

const ROLE_OPTIONS: { value: Role; title: string; hint: string }[] = [
  { value: "FARMER", title: "Farmer / Seller", hint: "List grain for sale" },
  { value: "BUYER", title: "Buyer", hint: "Purchase grain" },
  { value: "TRANSPORT", title: "Transportation", hint: "Bid on loads" },
];

const required = (label: string) => [{ required: true, message: `${label} is required` }];

export function RegisterForm({ initialRole = "BUYER" }: { initialRole?: Role }) {
  const router = useRouter();
  const [form] = Form.useForm();
  const role: Role = Form.useWatch("role", form) ?? initialRole;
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

  return (
    <>
      <Typography.Title level={3} style={{ marginTop: 0 }}>
        Create your account
      </Typography.Title>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ role: initialRole }}
        onFinish={onFinish}
        autoComplete="on"
      >
        <Form.Item name="role" label="I am a">
          <Radio.Group style={{ width: "100%" }}>
            <Row gutter={[8, 8]}>
              {ROLE_OPTIONS.map((o) => (
                <Col xs={24} sm={8} key={o.value}>
                  <Radio.Button
                    value={o.value}
                    style={{
                      width: "100%",
                      height: "auto",
                      padding: "8px 10px",
                      textAlign: "center",
                      lineHeight: 1.3,
                    }}
                  >
                    <strong>{o.title}</strong>
                    <br />
                    <small style={{ color: "#4a5a52" }}>{o.hint}</small>
                  </Radio.Button>
                </Col>
              ))}
            </Row>
          </Radio.Group>
        </Form.Item>

        {role === "TRANSPORT" ? (
          <>
            <Form.Item name="companyName" label="Company name" rules={required("Company name")}>
              <Input autoComplete="organization" />
            </Form.Item>
            <Form.Item name="contactName" label="Contact name" rules={required("Contact name")}>
              <Input autoComplete="name" />
            </Form.Item>
          </>
        ) : (
          <>
            <Form.Item name="fullName" label="Full name" rules={required("Full name")}>
              <Input autoComplete="name" />
            </Form.Item>
            <Form.Item
              name={role === "FARMER" ? "farmName" : "companyName"}
              label={role === "FARMER" ? "Farm name (optional)" : "Company (optional)"}
            >
              <Input autoComplete="organization" />
            </Form.Item>
          </>
        )}

        <Row gutter={12}>
          <Col xs={24} sm={12}>
            <Form.Item name="phone" label="Phone" rules={required("Phone")}>
              <Input type="tel" autoComplete="tel" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="email" label="Email" rules={required("Email")}>
              <Input type="email" autoComplete="email" />
            </Form.Item>
          </Col>
        </Row>

        {role === "TRANSPORT" && (
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="dotNumber" label="USDOT number (optional)">
                <Input />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="mcNumber" label="MC number (optional)">
                <Input />
              </Form.Item>
            </Col>
          </Row>
        )}

        <Row gutter={12}>
          <Col xs={24} sm={14}>
            <Form.Item name="city" label="City (optional)">
              <Input autoComplete="address-level2" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={10}>
            <Form.Item name="state" label="State (optional)">
              <Input autoComplete="address-level1" />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          name="password"
          label="Password"
          extra="At least 10 characters, with a letter and a number."
          rules={required("Password")}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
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

        <Button type="primary" htmlType="submit" size="large" block loading={loading}>
          Create account
        </Button>
      </Form>
      <Typography.Paragraph style={{ marginTop: 16, marginBottom: 0, textAlign: "center" }}>
        Already registered?{" "}
        <Link href="/login" style={{ textDecoration: "underline" }}>
          Sign in
        </Link>
      </Typography.Paragraph>
    </>
  );
}
