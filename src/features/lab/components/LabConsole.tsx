"use client";

import { useState, useTransition } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  InputNumber,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import { StatusTag } from "@/components/ui/StatusTag";
import { InventoryBreakdown } from "@/features/listings/components/InventoryBreakdown";
import { formatDate } from "@/lib/format";
import type { RaceResult } from "@/server/lab/lab";
import type { TraceStep } from "@/server/services/trace";
import {
  labCleanupAction,
  labCreateListingAction,
  labExpireAction,
  labExplainAction,
  labLoadAction,
  labPayAction,
  labRaceAction,
  type LabState,
} from "../actions";
import { TraceView } from "./TraceView";

const time = (d: Date | string) => new Date(d).toLocaleTimeString("en-US", { hour12: false });

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <Tag color={ok ? "green" : "red"}>
      {ok ? "OK" : "BROKEN"}: {label}
    </Tag>
  );
}

export function LabConsole({ initial }: { initial: LabState }) {
  const { message } = App.useApp();
  const [state, setState] = useState<LabState>(initial);
  const [pending, start] = useTransition();
  const [trace, setTrace] = useState<{ title: string; steps: TraceStep[] }>({
    title: "",
    steps: [],
  });
  const [race, setRace] = useState<RaceResult | null>(null);

  // form state
  const [bushels, setBushels] = useState(1000);
  const [buyers, setBuyers] = useState(20);
  const [qtyEach, setQtyEach] = useState(100);
  const [mode, setMode] = useState<"SAFE" | "UNSAFE">("SAFE");
  const [delayMs, setDelayMs] = useState(60);
  const [explainQty, setExplainQty] = useState(100);

  const snap = state.snapshot;
  const listingId = snap?.listing.id;

  function run<T>(
    fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>,
    then: (d: T) => void,
  ) {
    start(async () => {
      const r = await fn();
      if (r.ok) then(r.data);
      else message.error(r.error);
    });
  }

  const select = (id: string) =>
    run(
      () => labLoadAction({ listingId: id }),
      (s) => {
        setState(s);
        setRace(null);
        setTrace({ title: "", steps: [] });
      },
    );

  const orderColumns = [
    { title: "#", dataIndex: "orderNumber", width: 70 },
    { title: "Buyer", dataIndex: "buyer" },
    { title: "Bushels", dataIndex: "purchasedQuantity" },
    {
      title: "Status",
      render: (_: unknown, o: NonNullable<typeof snap>["orders"][number]) => (
        <StatusTag status={o.orderStatus} />
      ),
    },
    {
      title: "",
      render: (_: unknown, o: NonNullable<typeof snap>["orders"][number]) =>
        o.orderStatus === "PENDING_PAYMENT" ? (
          <Button
            size="small"
            loading={pending}
            onClick={() =>
              run(
                () => labPayAction({ listingId, orderId: o.id }),
                (d) => {
                  setState(d.state);
                  setTrace({
                    title: `Payment webhook delivered twice for order #${o.orderNumber}`,
                    steps: d.trace,
                  });
                },
              )
            }
          >
            Simulate payment x2
          </Button>
        ) : null,
    },
  ];

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <Alert
        type="info"
        showIcon
        title="Backend teaching lab (admin only, sandbox data only)"
        description="Everything here runs the REAL purchase, expiry and payment code against a sandbox listing so you can watch what the backend does. Nothing touches real listings."
      />

      {/* 1. sandbox */}
      <Card title="1. Sandbox listing">
        <Space wrap>
          <Select
            style={{ minWidth: 280 }}
            placeholder="No sandbox listing yet"
            value={listingId}
            onChange={select}
            options={state.listings.map((l) => ({
              value: l.id,
              label: `${l.commodityType} (${l.totalQuantity} bu, ${l.status})`,
            }))}
          />
          <InputNumber
            value={bushels}
            min={10}
            max={1_000_000}
            onChange={(v) => setBushels(v ?? 1000)}
            suffix="bu"
          />
          <Button
            type="primary"
            loading={pending}
            onClick={() =>
              run(
                () => labCreateListingAction({ bushels, price: 5 }),
                (s) => {
                  setState(s);
                  setRace(null);
                },
              )
            }
          >
            New sandbox listing
          </Button>
          <Button
            danger
            loading={pending}
            onClick={() =>
              run(
                () => labCleanupAction(),
                (d) => {
                  setState({ listings: d.listings, snapshot: d.snapshot });
                  setRace(null);
                  message.success(`Removed ${d.removed} sandbox listing(s)`);
                },
              )
            }
          >
            Clean up lab data
          </Button>
        </Space>
      </Card>

      {!snap ? (
        <Card>
          <Empty description="Create a sandbox listing to begin" />
        </Card>
      ) : (
        <>
          {/* 2. live state */}
          <Card title="2. Live inventory and ledger" data-testid="lab-state">
            <InventoryBreakdown
              total={snap.listing.totalQuantity}
              available={snap.listing.availableQuantity}
              reserved={snap.listing.reservedQuantity}
              sold={snap.listing.soldQuantity}
            />
            <div style={{ margin: "16px 0" }} data-testid="reconciliation">
              <Space wrap>
                <Check
                  ok={snap.reconciliation.balanced}
                  label="total = available + reserved + sold"
                />
                <Check
                  ok={snap.reconciliation.reservedMatchesLedger}
                  label={`listing.reserved (${snap.reconciliation.reserved}) = sum of ACTIVE reservations (${snap.reconciliation.ledgerReserved})`}
                />
                <Check
                  ok={snap.reconciliation.soldMatchesLedger}
                  label={`listing.sold (${snap.reconciliation.sold}) = sum of COMMITTED reservations (${snap.reconciliation.ledgerSold})`}
                />
              </Space>
              <Typography.Paragraph type="secondary" style={{ margin: "8px 0 0" }}>
                The listing counters are a cached summary; the reservations table is the ledger. If
                they ever disagree, grain was oversold or leaked.
              </Typography.Paragraph>
            </div>
            <Tabs
              items={[
                {
                  key: "orders",
                  label: `Orders (${snap.orders.length})`,
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={snap.orders}
                      columns={orderColumns}
                      pagination={{ pageSize: 8, hideOnSinglePage: true }}
                      scroll={{ x: "max-content" }}
                    />
                  ),
                },
                {
                  key: "res",
                  label: `Reservations (${snap.reservations.length})`,
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={snap.reservations}
                      pagination={{ pageSize: 8, hideOnSinglePage: true }}
                      scroll={{ x: "max-content" }}
                      columns={[
                        { title: "Buyer", dataIndex: "buyer" },
                        { title: "Bushels", dataIndex: "quantity" },
                        {
                          title: "Status",
                          render: (_: unknown, r) => <StatusTag status={r.status} />,
                        },
                        {
                          title: "Expires",
                          render: (_: unknown, r) =>
                            `${formatDate(r.expiresAt)} ${time(r.expiresAt)}`,
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: "events",
                  label: "Order history (append-only)",
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={snap.events}
                      pagination={{ pageSize: 8, hideOnSinglePage: true }}
                      scroll={{ x: "max-content" }}
                      columns={[
                        { title: "Time", render: (_: unknown, e) => time(e.createdAt) },
                        { title: "Order", dataIndex: "orderNumber" },
                        { title: "Event", dataIndex: "type" },
                        {
                          title: "Details",
                          render: (_: unknown, e) => <code>{JSON.stringify(e.metadata)}</code>,
                        },
                      ]}
                    />
                  ),
                },
              ]}
            />
          </Card>

          {/* 3. race simulator */}
          <Card title="3. Race simulator: many buyers, same instant" data-testid="lab-race">
            <Typography.Paragraph type="secondary">
              Fires all purchases at the same moment. <b>SAFE</b> uses the real code (row lock).{" "}
              <b>UNSAFE</b> is the classic read-check-write bug without a lock, to show what the
              lock prevents. Try UNSAFE, then check the ledger above.
            </Typography.Paragraph>
            <Space wrap align="end">
              <label>
                Buyers
                <br />
                <InputNumber min={2} max={40} value={buyers} onChange={(v) => setBuyers(v ?? 20)} />
              </label>
              <label>
                Bushels each
                <br />
                <InputNumber min={1} value={qtyEach} onChange={(v) => setQtyEach(v ?? 100)} />
              </label>
              <label>
                Mode
                <br />
                <Segmented
                  value={mode}
                  onChange={(v) => setMode(v as "SAFE" | "UNSAFE")}
                  options={["SAFE", "UNSAFE"]}
                />
              </label>
              {mode === "UNSAFE" && (
                <label>
                  Race window (ms)
                  <br />
                  <InputNumber
                    min={0}
                    max={500}
                    value={delayMs}
                    onChange={(v) => setDelayMs(v ?? 60)}
                  />
                </label>
              )}
              <Button
                type="primary"
                danger={mode === "UNSAFE"}
                loading={pending}
                onClick={() =>
                  run(
                    () =>
                      labRaceAction({ listingId, buyers, quantityEach: qtyEach, mode, delayMs }),
                    (d) => {
                      setRace(d.race);
                      setState(d.state);
                    },
                  )
                }
              >
                Fire {buyers} buyers
              </Button>
            </Space>

            {race && (
              <div style={{ marginTop: 16 }} data-testid="race-result">
                <Alert
                  type={snap.reconciliation.ok ? "success" : "error"}
                  showIcon
                  title={`${race.mode}: ${race.wins} succeeded, ${race.losses} rejected in ${race.totalMs} ms - ledger ${snap.reconciliation.ok ? "RECONCILES" : "MISMATCH (grain was oversold)"}`}
                  description={
                    race.mode === "SAFE"
                      ? "Rejected buyers waited for the row lock, then saw the real remaining stock and got a clean 'not enough stock' result."
                      : "Every buyer read the same stale quantity, all passed the check, and each overwrote the others' write. Orders exist for bushels that were never reserved."
                  }
                />
                <Row gutter={16} style={{ marginTop: 12 }}>
                  <Col xs={24} lg={10}>
                    <Table
                      size="small"
                      rowKey="buyer"
                      dataSource={race.attempts}
                      pagination={{ pageSize: 10, hideOnSinglePage: true, size: "small" }}
                      columns={[
                        { title: "Buyer", dataIndex: "buyer" },
                        {
                          title: "Result",
                          render: (_: unknown, a) =>
                            a.ok ? (
                              <Tag color="green">got stock</Tag>
                            ) : (
                              <Tag color="red">{a.code}</Tag>
                            ),
                        },
                        { title: "ms", dataIndex: "ms" },
                      ]}
                    />
                  </Col>
                  <Col xs={24} lg={14}>
                    <Tabs
                      items={[
                        {
                          key: "w",
                          label: "A winning transaction",
                          children: <TraceView steps={race.winTrace} empty="Nobody won." />,
                        },
                        {
                          key: "l",
                          label: "A rejected transaction",
                          children: (
                            <TraceView steps={race.lossTrace} empty="Nobody was rejected." />
                          ),
                        },
                      ]}
                    />
                  </Col>
                </Row>
              </div>
            )}
          </Card>

          {/* 4. step through */}
          <Card title="4. Step through one operation">
            <Space wrap>
              <InputNumber
                min={1}
                value={explainQty}
                onChange={(v) => setExplainQty(v ?? 100)}
                suffix="bu"
              />
              <Button
                loading={pending}
                onClick={() =>
                  run(
                    () => labExplainAction({ listingId, quantity: explainQty }),
                    (d) => {
                      setState(d.state);
                      setTrace({
                        title: `One purchase of ${explainQty} bu, step by step`,
                        steps: d.trace,
                      });
                    },
                  )
                }
              >
                Explain one purchase
              </Button>
              <Button
                loading={pending}
                onClick={() =>
                  run(
                    () => labExpireAction({ listingId }),
                    (d) => {
                      setState(d.state);
                      setTrace({ title: "Reservation expiry job (time travel)", steps: d.trace });
                    },
                  )
                }
              >
                Expire reservations now
              </Button>
            </Space>
            <div style={{ marginTop: 12 }}>
              {trace.title && <Typography.Text strong>{trace.title}</Typography.Text>}
              <div style={{ marginTop: 8 }}>
                <TraceView
                  steps={trace.steps}
                  empty="Run an operation to see its transaction trace here."
                />
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
