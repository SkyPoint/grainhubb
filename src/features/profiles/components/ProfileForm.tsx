"use client";

import { App, Button, Col, Form, Input, Row } from "antd";
import { updateProfileAction } from "../actions";
import { applyFieldErrors } from "@/features/auth/components/form-utils";

type Profile =
  | { role: "FARMER"; data: Record<string, string | null> }
  | { role: "BUYER"; data: Record<string, string | null> }
  | { role: "TRANSPORT"; data: Record<string, string | null> };

const required = (label: string) => [{ required: true, message: `${label} is required` }];

export function ProfileForm({ profile }: { profile: Profile }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const role = profile.role;

  async function onFinish(values: Record<string, unknown>) {
    const result = await updateProfileAction({ ...values, role });
    if (result.ok) {
      message.success("Profile updated");
    } else {
      applyFieldErrors(form, result.fieldErrors);
      if (!result.fieldErrors) message.error(result.error);
    }
  }

  const initial = Object.fromEntries(Object.entries(profile.data).map(([k, v]) => [k, v ?? ""]));

  return (
    <Form
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={initial}
      onFinish={onFinish}
    >
      <Row gutter={16}>
        {role === "TRANSPORT" ? (
          <>
            <Col xs={24} md={12}>
              <Form.Item name="companyName" label="Company name" rules={required("Company name")}>
                <Input />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="contactName" label="Contact name" rules={required("Contact name")}>
                <Input />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="dotNumber" label="USDOT number">
                <Input />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="mcNumber" label="MC number">
                <Input />
              </Form.Item>
            </Col>
          </>
        ) : (
          <>
            <Col xs={24} md={12}>
              <Form.Item name="fullName" label="Full name" rules={required("Full name")}>
                <Input />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name={role === "FARMER" ? "farmName" : "companyName"}
                label={role === "FARMER" ? "Farm name" : "Company"}
              >
                <Input />
              </Form.Item>
            </Col>
          </>
        )}
        <Col xs={24} md={12}>
          <Form.Item name="phone" label="Phone" rules={required("Phone")}>
            <Input type="tel" />
          </Form.Item>
        </Col>
        {role === "FARMER" && (
          <Col xs={24} md={12}>
            <Form.Item name="addressLine" label="Address">
              <Input />
            </Form.Item>
          </Col>
        )}
        <Col xs={24} md={role === "FARMER" ? 12 : 8}>
          <Form.Item name="city" label="City">
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={role === "FARMER" ? 12 : 4}>
          <Form.Item name="state" label="State">
            <Input />
          </Form.Item>
        </Col>
      </Row>
      <Button type="primary" htmlType="submit">
        Save changes
      </Button>
    </Form>
  );
}
