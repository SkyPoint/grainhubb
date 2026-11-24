"use client";

import { Alert, App, Button, Col, Form, Input, Row, Select, Switch } from "antd";
import { SELLER_TYPES } from "@/lib/constants/enums";
import { SELLER_TYPE_LABEL } from "@/lib/constants/labels";
import { formatDate } from "@/lib/format";
import { updateProfileAction } from "../actions";
import { applyFieldErrors } from "@/features/auth/components/form-utils";

type Fields = Record<string, string | boolean | Date | null>;
type Profile =
  | { role: "FARMER"; data: Fields }
  | { role: "BUYER"; data: Fields }
  | { role: "TRANSPORT"; data: Fields };

const required = (label: string) => [{ required: true, message: `${label} is required` }];

export function ProfileForm({ profile }: { profile: Profile }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const role = profile.role;
  const sellerType = Form.useWatch("sellerType", form);

  async function onFinish(values: Record<string, unknown>) {
    const result = await updateProfileAction({ ...values, role });
    if (result.ok) {
      message.success("Profile updated");
    } else {
      applyFieldErrors(form, result.fieldErrors);
      if (!result.fieldErrors) message.error(result.error);
    }
  }

  const initial = Object.fromEntries(
    Object.entries(profile.data).map(([k, v]) => [k, v instanceof Date ? v : (v ?? "")]),
  );
  const verifiedAt = profile.data.verifiedAt;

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
          <>
            <Col xs={24} md={12}>
              <Form.Item
                name="sellerType"
                label="I sell as a"
                tooltip="Brokers, grain companies and other non-farm businesses can sell here too."
              >
                <Select
                  options={SELLER_TYPES.map((v) => ({ value: v, label: SELLER_TYPE_LABEL[v] }))}
                />
              </Form.Item>
            </Col>
            {sellerType && sellerType !== "FARMER" && (
              <Col xs={24} md={12}>
                <Form.Item
                  name="listedAsSellerOnly"
                  label="List me publicly as a seller only"
                  valuePropName="checked"
                  tooltip={'Buyers see "Seller" instead of your business type.'}
                >
                  <Switch />
                </Form.Item>
              </Col>
            )}
          </>
        )}
        {role !== "TRANSPORT" && (
          <Col xs={24} md={12}>
            <Form.Item
              name="isOrganic"
              label={role === "BUYER" ? "Organic company / operation" : "Organic operation"}
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Col>
        )}
        {role === "BUYER" && (
          <>
            <Col xs={24} md={12}>
              <Form.Item name="websiteUrl" label="Company website">
                <Input placeholder="https://example.com" inputMode="url" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="showOnMap"
                label="Show my town on the map"
                valuePropName="checked"
                tooltip="Only your city is shown, never a street address."
              >
                <Switch />
              </Form.Item>
            </Col>
            <Col xs={24}>
              {verifiedAt ? (
                <Alert
                  type="success"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title={`Verified buyer since ${formatDate(verifiedAt as Date)}`}
                  description={
                    (profile.data.verificationScope as string | null) ||
                    "Business registration and licences checked by GrainHubb."
                  }
                />
              ) : (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title="Not yet a verified buyer"
                  description="Contact GrainHubb with your business registration and applicable licences to be verified."
                />
              )}
            </Col>
          </>
        )}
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
