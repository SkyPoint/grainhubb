"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  AutoComplete,
  Button,
  Col,
  Divider,
  Form,
  Input,
  InputNumber,
  Row,
  Space,
} from "antd";
import { createListingAction, updateListingAction } from "../actions";
import { applyFieldErrors } from "@/features/auth/components/form-utils";
import { COMMODITY_SUGGESTIONS, GRADE_SUGGESTIONS } from "@/lib/constants/commodities";
import { isHay } from "@/lib/domain/units";
import { BALE_TYPES, HAY_TYPES } from "@/lib/constants/labels";
import { ListingPhotosField, type FormPhoto } from "@/features/media/components/ListingPhotosField";

export interface ListingFormValues {
  commodityType: string;
  gradeQuality: string;
  totalQuantity: number;
  askingPricePerBushel: number;
  minPurchaseQuantity?: number | null;
  testWeight?: number | null;
  moisturePct?: number | null;
  proteinPct?: number | null;
  dockagePct?: number | null;
  hayType?: string | null;
  baleType?: string | null;
  baleCount?: number | null;
  location: string;
  pickupAvailability: string;
  notes?: string;
  photos?: FormPhoto[];
}

interface Props {
  mode: "create" | "edit";
  listingId?: string;
  initial?: ListingFormValues;
  /** Commodity, grade and quantity cannot change once bushels are reserved or sold. */
  locked?: boolean;
  /** Where "Cancel" returns to. */
  backHref: string;
  /** Cloudinary configured: show the photo picker. */
  mediaEnabled?: boolean;
}

const required = (label: string) => [{ required: true, message: `${label} is required` }];
const suggest = (list: readonly string[]) => list.map((v) => ({ value: v }));
const matches = (input: string, option?: { value?: string | number | null }) =>
  String(option?.value ?? "")
    .toLowerCase()
    .includes(input.toLowerCase());

export function ListingForm({ mode, listingId, initial, locked, backHref, mediaEnabled }: Props) {
  const router = useRouter();
  const [form] = Form.useForm<ListingFormValues>();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const hay = isHay(Form.useWatch("commodityType", form));
  const unit = hay ? "ton" : "bushel";
  const unitShort = hay ? "tons" : "bu";

  async function onFinish(values: ListingFormValues) {
    setSaving(true);
    setError(null);
    const result =
      mode === "create"
        ? await createListingAction(values)
        : await updateListingAction({ listingId, values });
    if (result.ok) {
      router.push(`/farmer/listings/${result.data.listingId}`);
      router.refresh();
      return;
    }
    setSaving(false);
    // Edit errors are keyed "values.field"; strip the prefix so they land on the right input.
    const fieldErrors = Object.fromEntries(
      Object.entries(result.fieldErrors ?? {}).map(([k, v]) => [k.replace(/^values\./, ""), v]),
    );
    applyFieldErrors(form, fieldErrors);
    if (!Object.keys(fieldErrors).length) setError(result.error);
  }

  return (
    <Form
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={initial}
      onFinish={onFinish}
      style={{ maxWidth: 760 }}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      {locked && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Commodity, grade and quantity are locked because quantity is already reserved or sold."
        />
      )}
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item name="commodityType" label="Commodity" rules={required("Commodity")}>
            <AutoComplete
              disabled={locked}
              options={suggest(COMMODITY_SUGGESTIONS)}
              placeholder="e.g. Corn"
              filterOption={matches}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="gradeQuality" label="Grade / quality" rules={required("Grade")}>
            <AutoComplete
              disabled={locked}
              options={suggest(GRADE_SUGGESTIONS)}
              placeholder="e.g. No. 2 Yellow"
              filterOption={matches}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="totalQuantity"
            label={`Quantity (${hay ? "tons" : "bushels"})`}
            rules={required("Quantity")}
          >
            <InputNumber
              min={0}
              precision={3}
              style={{ width: "100%" }}
              disabled={locked}
              suffix={unitShort}
              inputMode="decimal"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="askingPricePerBushel"
            label={`Asking price per ${unit}`}
            rules={required("Price")}
          >
            <InputNumber
              min={0}
              precision={4}
              step={0.05}
              style={{ width: "100%" }}
              prefix="$"
              inputMode="decimal"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="minPurchaseQuantity"
            label="Minimum purchase per order (optional)"
            tooltip="Buyers must buy at least this quantity, unless they take everything that is left."
          >
            <InputNumber
              min={0}
              precision={3}
              style={{ width: "100%" }}
              suffix={unitShort}
              inputMode="decimal"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="location" label="Location" rules={required("Location")}>
            <Input placeholder="City, State" autoComplete="off" />
          </Form.Item>
        </Col>
        <Col xs={24}>
          <Form.Item
            name="pickupAvailability"
            label="Pickup availability"
            rules={required("Pickup availability")}
          >
            <Input placeholder="e.g. Weekdays 7am-5pm" autoComplete="off" />
          </Form.Item>
        </Col>
        {hay && (
          <>
            <Col xs={24}>
              <Divider titlePlacement="start" style={{ marginTop: 0 }}>
                Hay details
              </Divider>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item name="hayType" label="Hay type (optional)">
                <AutoComplete
                  options={suggest(HAY_TYPES)}
                  placeholder="e.g. Alfalfa"
                  filterOption={matches}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item name="baleType" label="Bale type / size (optional)">
                <AutoComplete
                  options={suggest(BALE_TYPES)}
                  placeholder="e.g. Round (5x6)"
                  filterOption={matches}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item
                name="baleCount"
                label="Number of bales (optional)"
                tooltip="Quantity above is in tons; add the bale count if buyers ask for it."
              >
                <InputNumber min={0} precision={0} style={{ width: "100%" }} inputMode="numeric" />
              </Form.Item>
            </Col>
          </>
        )}
        <Col xs={24}>
          <Divider titlePlacement="start" style={{ marginTop: 0 }}>
            Specifications (optional)
          </Divider>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Specs you enter are shown to buyers as Self-reported. Listings with no specs show as Not verified. Sample-tested or officially-inspected labels are applied by GrainHubb after testing or documentation."
          />
        </Col>
        {!hay && (
          <Col xs={12} md={6}>
            <Form.Item name="testWeight" label="Test weight (lb/bu)">
              <InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        )}
        <Col xs={12} md={6}>
          <Form.Item name="moisturePct" label="Moisture (%)">
            <InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} />
          </Form.Item>
        </Col>
        <Col xs={12} md={6}>
          <Form.Item name="proteinPct" label="Protein (%)">
            <InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} />
          </Form.Item>
        </Col>
        {!hay && (
          <Col xs={12} md={6}>
            <Form.Item name="dockagePct" label="Dockage (%)">
              <InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        )}
        {mediaEnabled && (
          <Col xs={24}>
            <Form.Item name="photos" label="Photos (optional)">
              <ListingPhotosField onBusyChange={setUploading} />
            </Form.Item>
          </Col>
        )}
        <Col xs={24}>
          <Form.Item name="notes" label="Notes (optional)" style={{ marginBottom: 32 }}>
            <Input.TextArea rows={4} maxLength={1000} showCount />
          </Form.Item>
        </Col>
      </Row>
      <Space>
        <Button type="primary" htmlType="submit" loading={saving} disabled={uploading}>
          {mode === "create" ? "Publish listing" : "Save changes"}
        </Button>
        <Button onClick={() => router.push(backHref)} disabled={saving}>
          Cancel
        </Button>
      </Space>
    </Form>
  );
}
