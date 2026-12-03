"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Pagination,
  Row,
  Select,
  Tag,
} from "antd";
import { EnvironmentOutlined, SearchOutlined } from "@ant-design/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import { SpecStatusTag } from "@/components/ui/SpecStatusTag";
import { formatPricePerUnit, formatQty } from "@/lib/format";
import { sellerRoleLabel } from "./ListingSummary";
import { Avatar } from "@/components/ui/Avatar";
import { imageUrl } from "@/lib/media";
import type { MarketplaceListing } from "@/server/services/listings";
import type { MarketplaceQuery } from "../schemas";

interface Props {
  title: string;
  subtitle: string;
  /** e.g. /buyer/marketplace - used for filter navigation. */
  basePath: string;
  /** e.g. /buyer/listings - detail page prefix. */
  detailBase: string;
  rows: MarketplaceListing[];
  total: number;
  query: MarketplaceQuery;
  commodities: string[];
}

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "quantity_desc", label: "Most available" },
];

type FilterValues = Partial<
  Pick<
    MarketplaceQuery,
    "q" | "commodity" | "grade" | "location" | "minPrice" | "maxPrice" | "minQuantity" | "sort"
  >
>;

export function MarketplaceView({
  title,
  subtitle,
  basePath,
  detailBase,
  rows,
  total,
  query,
  commodities,
}: Props) {
  const router = useRouter();
  const [form] = Form.useForm<FilterValues>();

  function navigate(values: FilterValues, page = 1) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(values)) {
      if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
    }
    if (page > 1) params.set("page", String(page));
    if (query.pageSize !== 12) params.set("pageSize", String(query.pageSize));
    const qs = params.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath);
  }

  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Card style={{ marginBottom: 16 }}>
        <Form
          form={form}
          layout="vertical"
          initialValues={{ ...query, sort: query.sort }}
          onFinish={(v) => navigate(v)}
        >
          <Row gutter={12}>
            <Col xs={24} md={8}>
              <Form.Item name="q" label="Search">
                <Input
                  allowClear
                  prefix={<SearchOutlined aria-hidden />}
                  placeholder="Commodity, grade, location..."
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="commodity" label="Commodity">
                <Select
                  allowClear
                  placeholder="Any"
                  options={commodities.map((c) => ({ value: c, label: c }))}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="grade" label="Grade">
                <Input allowClear placeholder="Any" />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item name="location" label="Location">
                <Input
                  allowClear
                  prefix={<EnvironmentOutlined aria-hidden />}
                  placeholder="City or state"
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="minPrice" label="Min price ($/bu)">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="maxPrice" label="Max price ($/bu)">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="minQuantity" label="Min available (bu)">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item name="sort" label="Sort by">
                <Select options={SORTS} />
              </Form.Item>
            </Col>
            <Col xs={24} md={8} style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
              <Form.Item style={{ marginBottom: 24 }}>
                <Button type="primary" htmlType="submit">
                  Search
                </Button>
              </Form.Item>
              <Form.Item style={{ marginBottom: 24 }}>
                <Button
                  onClick={() => {
                    form.resetFields();
                    router.push(basePath);
                  }}
                >
                  Reset
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Card>

      <p style={{ margin: "0 0 12px", color: "var(--gh-text-2)" }} aria-live="polite">
        {total} {total === 1 ? "listing" : "listings"} found
      </p>

      {rows.length === 0 ? (
        <Card>
          <Empty description="No listings match your filters" />
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {rows.map((l) => (
            <Col key={l.id} xs={24} md={12} xl={8}>
              <Link href={`${detailBase}/${l.id}`} style={{ display: "block", height: "100%" }}>
                <Card
                  hoverable
                  style={{ height: "100%" }}
                  data-testid="listing-card"
                  cover={
                    l.coverPhotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl(l.coverPhotoUrl, "card")}
                        alt={`${l.commodityType} - ${l.gradeQuality}`}
                        loading="lazy"
                        data-testid="listing-card-photo"
                        style={{
                          aspectRatio: "16 / 10",
                          objectFit: "cover",
                          background: "var(--gh-tint)",
                        }}
                        // A photo missing from storage shows as a plain tinted panel, not a
                        // broken-image icon (the space is already reserved, so nothing moves).
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (img.dataset.broken) return;
                          img.dataset.broken = "1";
                          img.alt = "";
                          img.src =
                            "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
                        }}
                      />
                    ) : undefined
                  }
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    {/* min-width 0 lets a long commodity name wrap instead of pushing the tag out */}
                    <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                      <strong style={{ fontSize: 18 }}>{l.commodityType}</strong>
                      <div style={{ color: "var(--gh-text-2)" }}>{l.gradeQuality}</div>
                    </div>
                    {l.status === "PARTIALLY_SOLD" && (
                      <Tag
                        color="blue"
                        style={{ flex: "none", marginInlineEnd: 0, alignSelf: "flex-start" }}
                      >
                        Partially sold
                      </Tag>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 600,
                      color: "var(--gh-accent)",
                      margin: "12px 0 4px",
                    }}
                  >
                    {formatPricePerUnit(l.askingPricePerBushel, l.quantityUnit)}
                  </div>
                  <div>{formatQty(l.availableQuantity, l.quantityUnit)} available</div>
                  <div style={{ marginTop: 6 }}>
                    <SpecStatusTag status={l.specStatus} />
                  </div>
                  <div style={{ color: "var(--gh-text-2)", marginTop: 8 }}>
                    <EnvironmentOutlined /> {l.location}
                  </div>
                  <div
                    style={{
                      color: "var(--gh-text-2)",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      marginTop: 4,
                    }}
                  >
                    <Avatar src={l.seller.avatarUrl} name={l.seller.name} size={22} decorative />
                    <span>
                      {sellerRoleLabel(l.seller)}: {l.seller.name}
                      {l.seller.state ? `, ${l.seller.state}` : ""}
                    </span>
                  </div>
                </Card>
              </Link>
            </Col>
          ))}
        </Row>
      )}

      {total > query.pageSize && (
        <div style={{ textAlign: "center", marginTop: 24 }}>
          <Pagination
            current={query.page}
            pageSize={query.pageSize}
            total={total}
            showSizeChanger={false}
            onChange={(p) => navigate(query, p)}
          />
        </div>
      )}
    </>
  );
}
