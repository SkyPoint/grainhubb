"use client";

import { Col, Row, Statistic, Tooltip } from "antd";
import { formatQty } from "@/lib/format";

interface Props {
  total: string;
  available: string;
  reserved: string;
  sold: string;
  unit?: "BUSHEL" | "TON";
}

const SEGMENTS = [
  { key: "available", label: "Available", color: "#6CBF63" },
  { key: "reserved", label: "Reserved", color: "#F2B222" },
  { key: "sold", label: "Sold", color: "var(--gh-text)" },
] as const;

/** Total = Available + Reserved + Sold (SRS 12.3), shown as a proportional bar plus figures. */
export function InventoryBreakdown(props: Props) {
  const total = Number(props.total) || 1;
  return (
    <div>
      <div
        role="img"
        aria-label="Inventory breakdown"
        style={{
          display: "flex",
          height: 14,
          borderRadius: 7,
          overflow: "hidden",
          background: "var(--gh-border)",
          marginBottom: 16,
        }}
      >
        {SEGMENTS.map((seg) => {
          const pct = (Number(props[seg.key]) / total) * 100;
          return pct > 0 ? (
            <Tooltip key={seg.key} title={`${seg.label}: ${formatQty(props[seg.key], props.unit)}`}>
              <div style={{ width: `${pct}%`, background: seg.color }} />
            </Tooltip>
          ) : null;
        })}
      </div>
      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Statistic title="Total" value={formatQty(props.total, props.unit)} />
        </Col>
        {SEGMENTS.map((seg) => (
          <Col xs={12} md={6} key={seg.key}>
            <Statistic
              title={
                <span>
                  <span
                    style={{
                      display: "inline-block",
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      background: seg.color,
                      marginRight: 6,
                    }}
                  />
                  {seg.label}
                </span>
              }
              value={formatQty(props[seg.key], props.unit)}
            />
          </Col>
        ))}
      </Row>
    </div>
  );
}
