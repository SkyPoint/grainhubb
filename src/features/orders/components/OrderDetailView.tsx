"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Popconfirm,
  Row,
  Steps,
  Tag,
  Timeline,
  Typography,
} from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatQtyFor, formatPriceFor } from "@/lib/format";
import { cancelOrderAction, confirmOffPlatformPaymentAction } from "../actions";
import { FreightPanel, type FreightPanelData } from "./FreightPanel";
import { QuoteAmount } from "./QuoteAmount";
import type { PricingMethod } from "@/lib/constants/enums";
import { SendInvoiceButton } from "./SendInvoiceButton";
import { ReviewPanel } from "@/features/reviews/components/ReviewPanel";
import type { OrderReviewState } from "@/server/services/reviews";

export interface OrderDetailData {
  order: {
    id: string;
    orderNumber: number | null;
    purchasedQuantity: string;
    agreedPricePerBushel: string;
    commodityTotal: string;
    platformFeeAmount: string;
    /** Per-ton breakdown (null on orders from before per-ton pricing). */
    feeTons?: string | null;
    feeRatePerTon?: string | null;
    checkoutTotal: string;
    orderStatus: string;
    paymentStatus: string;
    offerId: string | null;
    createdAt: Date;
    invoiceSentAt: Date | null;
    invoicePaymentInstructions: string | null;
    invoiceDueDate: string | null;
    buyerConfirmedPaidAt: Date | null;
    sellerConfirmedPaidAt: Date | null;
  };
  listing: { id: string; commodityType: string; gradeQuality: string; location: string };
  reservation: { status: string; expiresAt: Date } | null;
  events: { id: string; type: string; createdAt: Date; metadata: Record<string, unknown> | null }[];
  counterparty: string;
  /** Buyer view only, after payment: where and who to contact for pickup. */
  sellerContact?: {
    name: string;
    phone: string;
    email: string;
    addressLine: string | null;
    city: string | null;
    state: string | null;
  } | null;
  /** Seller view only, after the platform fee is paid: who to invoice. */
  buyerContact?: { name: string; company: string | null; phone: string; email: string } | null;
  /** Buyer view only: freight quotes (paid orders without a carrier yet). */
  freight?: FreightPanelData | null;
  /** Buyer view only: review state once paid. */
  reviews?: OrderReviewState | null;
  /** Buyer view only: the carrier the buyer selected (business contact + quote). */
  carrier?: {
    companyName: string;
    contactName: string;
    phone: string;
    quotedAmount: string;
    pricingMethod: PricingMethod;
    rate: string | null;
  } | null;
}

const usd = (v: string) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const EVENT_LABEL: Record<string, string> = {
  ORDER_CREATED: "Order created",
  INVENTORY_RESERVED: "Quantity reserved",
  RESERVATION_EXPIRED: "Reservation expired: quantity released",
  ORDER_CANCELLED: "Order cancelled: quantity released",
  PAYMENT_CONFIRMED: "Payment confirmed",
  CHECKOUT_STARTED: "Checkout started",
  PAYMENT_FAILED: "Payment failed",
  PAYMENT_CANCELLED: "Payment cancelled",
  TRANSPORT_SELECTED: "Carrier selected",
  FREIGHT_REQUESTED: "Freight quotes requested",
  DESTINATION_UPDATED: "Delivery destination changed",
  INVOICE_SENT: "Seller sent the buyer an invoice",
  INVOICE_RESENT: "Seller updated and re-sent the invoice",
  BUYER_CONFIRMED_PAID: "Buyer confirmed they paid the seller",
  SELLER_CONFIRMED_PAID: "Seller confirmed they received payment",
};

function Countdown({ to }: { to: Date }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const router = useRouter();
  const left = Math.max(0, new Date(to).getTime() - now);
  // When time runs out, reload once so the server releases the reservation and the order shows as
  // cancelled, instead of sitting on "expired" until the person refreshes.
  useEffect(() => {
    if (left > 0) return;
    // Keeps trying until the order turns cancelled (this component then disappears): the server
    // throttles the release to once per 10s, so the first reload can land inside that window.
    const first = setTimeout(() => router.refresh(), 1500);
    const again = setInterval(() => router.refresh(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [left, router]);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return (
    <strong data-testid="countdown">
      {left === 0 ? "expired" : `${m}:${String(s).padStart(2, "0")}`}
    </strong>
  );
}

export function OrderDetailView({
  role,
  data,
}: {
  role: "buyer" | "farmer";
  data: OrderDetailData;
}) {
  const router = useRouter();
  const { message } = App.useApp();
  const { order, listing, reservation } = data;
  const pending = order.orderStatus === "PENDING_PAYMENT";
  const reserved = pending && reservation?.status === "ACTIVE";

  const feePaid = order.paymentStatus === "SUCCEEDED";
  const myConfirmedAt = role === "buyer" ? order.buyerConfirmedPaidAt : order.sellerConfirmedPaidAt;
  const theirConfirmedAt =
    role === "buyer" ? order.sellerConfirmedPaidAt : order.buyerConfirmedPaidAt;
  const [confirming, setConfirming] = useState(false);

  async function confirmPayment() {
    setConfirming(true);
    const r = await confirmOffPlatformPaymentAction({ orderId: order.id });
    setConfirming(false);
    if (r.ok) {
      message.success("Thanks, your confirmation was recorded");
      router.refresh();
    } else {
      message.error(r.error);
    }
  }

  async function cancel() {
    const r = await cancelOrderAction({ orderId: order.id });
    if (r.ok) {
      message.success("Order cancelled and quantity released");
      router.refresh();
    } else {
      message.error(r.error);
    }
  }

  return (
    <>
      <PageHeader
        title={`Order GH-${order.orderNumber}`}
        subtitle={`${listing.commodityType} - ${listing.gradeQuality}`}
        extra={
          <Link href={`/${role}/orders`}>
            <Button>All orders</Button>
          </Link>
        }
      />

      {reserved && reservation && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={
            <span>
              {role === "buyer"
                ? "This quantity is reserved for you for "
                : "The quantity is reserved for the buyer for "}
              <Countdown to={reservation.expiresAt} />. If payment is not completed in time, they
              are released automatically.
            </span>
          }
        />
      )}
      {order.orderStatus === "CANCELLED" && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title="This order was cancelled. Its quantity is available again."
        />
      )}

      {role === "buyer" && feePaid && (
        <Card style={{ marginBottom: 16 }} data-testid="buyer-next-steps">
          <Alert
            type={order.buyerConfirmedPaidAt ? "success" : "warning"}
            showIcon
            style={{ marginBottom: 16 }}
            title={
              order.buyerConfirmedPaidAt
                ? "You have confirmed that you paid the seller."
                : `Next: pay ${data.counterparty} ${usd(order.commodityTotal)} directly, outside GrainHubb.`
            }
            description={
              order.buyerConfirmedPaidAt
                ? undefined
                : order.invoiceSentAt
                  ? "The seller's invoice and payment instructions are in the card below. GrainHubb does not handle this payment."
                  : "The seller will send you an invoice through GrainHubb. Their contact details are in the card below. GrainHubb does not handle this payment."
            }
          />
          <Steps
            size="small"
            current={order.buyerConfirmedPaidAt ? 3 : order.invoiceSentAt ? 2 : 1}
            items={[
              { title: "Platform fee paid", content: usd(order.platformFeeAmount) },
              {
                title: "Receive the seller's invoice",
                content: order.invoiceSentAt
                  ? `Received ${new Date(order.invoiceSentAt).toLocaleDateString("en-US")}`
                  : "Contact them if it is late",
              },
              {
                title: "Pay the seller directly",
                content: `${usd(order.commodityTotal)}, off platform`,
              },
              { title: "Confirm here", content: 'Tap "I have paid the seller"' },
            ]}
          />
        </Card>
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card title="Order details">
            <Descriptions
              size="small"
              bordered
              column={1}
              items={[
                {
                  key: "who",
                  label: role === "buyer" ? "Seller" : "Buyer",
                  children: data.counterparty,
                },
                { key: "loc", label: "Pickup location", children: listing.location },
                {
                  key: "qty",
                  label: "Quantity",
                  children: formatQtyFor(listing.commodityType, order.purchasedQuantity),
                },
                {
                  key: "price",
                  label: order.offerId ? "Agreed price (accepted offer)" : "Price",
                  children: formatPriceFor(listing.commodityType, order.agreedPricePerBushel),
                },
                {
                  key: "sub",
                  label: "Grain total (settled directly)",
                  children: usd(order.commodityTotal),
                },
                {
                  key: "tot",
                  label: "Platform fee (paid to GrainHubb)",
                  children: (
                    <>
                      <strong>{usd(order.platformFeeAmount)}</strong>
                      {order.feeTons && order.feeRatePerTon && (
                        <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                          {Number(order.feeTons).toLocaleString("en-US", {
                            maximumFractionDigits: 3,
                          })}{" "}
                          short tons x {usd(order.feeRatePerTon)}/ton
                        </Typography.Text>
                      )}
                    </>
                  ),
                },
                {
                  key: "os",
                  label: "Order status",
                  children: <StatusTag status={order.orderStatus} />,
                },
                {
                  key: "ps",
                  label: "Payment",
                  children: <StatusTag status={order.paymentStatus} />,
                },
              ]}
            />
            <p style={{ color: "var(--gh-text-2)", marginBottom: 0, marginTop: 12 }}>
              The grain itself is paid for directly between buyer and seller, not through GrainHubb.
              Transportation is optional, quoted by carriers once the platform fee is paid, and paid
              directly to the carrier.
            </p>
            {role === "buyer" && reserved && (
              <div style={{ marginTop: 16 }}>
                <Link href={`/buyer/checkout/${order.id}`}>
                  <Button type="primary" size="large" data-testid="continue-checkout">
                    Continue to checkout
                  </Button>
                </Link>
              </div>
            )}
            {role === "buyer" && pending && (
              <div style={{ marginTop: 16 }}>
                <Popconfirm
                  title="Cancel this order?"
                  description="The reserved quantity goes back on sale."
                  okText="Cancel order"
                  okButtonProps={{ danger: true }}
                  cancelText="Keep"
                  onConfirm={cancel}
                >
                  <Button danger>Cancel order</Button>
                </Popconfirm>
              </div>
            )}
          </Card>
          <Card title="History" style={{ marginTop: 16 }} data-testid="order-history">
            <Timeline
              items={data.events.map((e) => ({
                children: (
                  <div>
                    <strong>{EVENT_LABEL[e.type] ?? e.type}</strong>
                    <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
                      {new Date(e.createdAt).toLocaleString("en-US")}
                    </div>
                  </div>
                ),
              }))}
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          {role === "farmer" && data.buyerContact && (
            <Card
              title="Next step: invoice the buyer"
              style={{ marginBottom: 16 }}
              data-testid="invoice-seller"
            >
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                title={
                  order.invoiceSentAt
                    ? `Invoice for ${usd(order.commodityTotal)} sent to ${data.buyerContact.name} on ${new Date(order.invoiceSentAt).toLocaleDateString("en-US")}.`
                    : `Send ${data.buyerContact.name} an invoice for ${usd(order.commodityTotal)}.`
                }
              />
              <p style={{ marginTop: 0 }}>
                The buyer has paid the GrainHubb platform fee. The payment for the grain happens
                directly between you and the buyer, outside GrainHubb. Use the button below and
                GrainHubb will email the invoice to the buyer with your payment instructions. Their
                replies come to your email.
              </p>
              <div style={{ marginBottom: 16 }}>
                <SendInvoiceButton
                  orderId={order.id}
                  orderNumber={order.orderNumber}
                  buyerName={data.buyerContact.company || data.buyerContact.name}
                  commodityTotal={order.commodityTotal}
                  disabled={!!order.sellerConfirmedPaidAt}
                  existing={
                    order.invoiceSentAt
                      ? {
                          paymentInstructions: order.invoicePaymentInstructions,
                          dueDate: order.invoiceDueDate,
                        }
                      : null
                  }
                />
              </div>
              {order.invoiceSentAt && (
                <div style={{ marginBottom: 12 }} data-testid="invoice-summary">
                  <strong>Your payment instructions</strong>
                  <div style={{ whiteSpace: "pre-wrap" }}>{order.invoicePaymentInstructions}</div>
                  {order.invoiceDueDate && <div>Due: {order.invoiceDueDate}</div>}
                </div>
              )}
              <strong>{data.buyerContact.company || data.buyerContact.name}</strong>
              {data.buyerContact.company && <div>Contact: {data.buyerContact.name}</div>}
              <div>Phone: {data.buyerContact.phone}</div>
              <div>
                Email: <a href={`mailto:${data.buyerContact.email}`}>{data.buyerContact.email}</a>
              </div>
            </Card>
          )}
          {role === "buyer" && data.sellerContact && (
            <Card
              title="Seller contact (invoice and pickup)"
              style={{ marginBottom: 16 }}
              data-testid="seller-contact"
            >
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                title={
                  order.invoiceSentAt
                    ? `Invoice received from the seller: ${usd(order.commodityTotal)} due.`
                    : `Expect an invoice from the seller for ${usd(order.commodityTotal)}.`
                }
              />
              <p style={{ marginTop: 0 }}>
                You have paid the GrainHubb platform fee. Pay the seller directly for the grain,
                outside GrainHubb.{" "}
                {order.invoiceSentAt
                  ? "Use the payment instructions below."
                  : `The seller will send the invoice through GrainHubb. If it has not arrived, contact them and mention order GH-${order.orderNumber}.`}
              </p>
              {order.invoiceSentAt && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: 12,
                    border: "1px solid var(--gh-border, #d9e0d6)",
                    borderRadius: 8,
                  }}
                  data-testid="invoice-received"
                >
                  <strong>How to pay the seller</strong>
                  <div style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>
                    {order.invoicePaymentInstructions}
                  </div>
                  <div>Amount: {usd(order.commodityTotal)}</div>
                  {order.invoiceDueDate && <div>Due: {order.invoiceDueDate}</div>}
                </div>
              )}
              <strong>{data.sellerContact.name}</strong>
              <div>Phone: {data.sellerContact.phone}</div>
              <div>
                Email: <a href={`mailto:${data.sellerContact.email}`}>{data.sellerContact.email}</a>
              </div>
              {[data.sellerContact.addressLine, data.sellerContact.city, data.sellerContact.state]
                .filter(Boolean)
                .join(", ") && (
                <div>
                  {[
                    data.sellerContact.addressLine,
                    data.sellerContact.city,
                    data.sellerContact.state,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </div>
              )}
            </Card>
          )}
          {feePaid && (
            <Card
              title="Payment for the grain"
              style={{ marginBottom: 16 }}
              data-testid="payment-confirmation"
            >
              <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>
                The grain is paid for directly between buyer and seller, outside GrainHubb. These
                confirmations are just so you both know where things stand.
              </p>
              <div style={{ marginBottom: 8 }}>
                Buyer paid the seller:{" "}
                {order.buyerConfirmedPaidAt ? (
                  <Tag color="green" data-testid="buyer-confirmed">
                    Confirmed {new Date(order.buyerConfirmedPaidAt).toLocaleDateString("en-US")}
                  </Tag>
                ) : (
                  <Tag data-testid="buyer-confirmed">Not confirmed yet</Tag>
                )}
              </div>
              <div style={{ marginBottom: 12 }}>
                Seller received payment:{" "}
                {order.sellerConfirmedPaidAt ? (
                  <Tag color="green" data-testid="seller-confirmed">
                    Confirmed {new Date(order.sellerConfirmedPaidAt).toLocaleDateString("en-US")}
                  </Tag>
                ) : (
                  <Tag data-testid="seller-confirmed">Not confirmed yet</Tag>
                )}
              </div>
              {!myConfirmedAt && (
                <Popconfirm
                  title={
                    role === "buyer"
                      ? "Confirm you have paid the seller?"
                      : "Confirm you have received payment from the buyer?"
                  }
                  okText="Yes, confirm"
                  cancelText="Not yet"
                  onConfirm={confirmPayment}
                >
                  <Button type="primary" loading={confirming} data-testid="confirm-payment">
                    {role === "buyer" ? "I have paid the seller" : "I have received the payment"}
                  </Button>
                </Popconfirm>
              )}
              {myConfirmedAt && !theirConfirmedAt && (
                <span style={{ color: "var(--gh-text-2)" }}>
                  Waiting for the {role === "buyer" ? "seller" : "buyer"} to confirm.
                </span>
              )}
            </Card>
          )}
          {role === "buyer" && data.freight && (
            <FreightPanel orderId={order.id} data={data.freight} />
          )}
          {role === "buyer" && (data.carrier || (!pending && !data.freight)) && (
            <Card title="Transportation" style={{ marginBottom: 16 }} data-testid="order-carrier">
              {data.carrier ? (
                <div>
                  <strong>{data.carrier.companyName}</strong>
                  <div>
                    Contact: {data.carrier.contactName}, {data.carrier.phone}
                  </div>
                  <div>
                    Quote: <QuoteAmount quote={data.carrier} />
                  </div>
                  <p style={{ color: "var(--gh-text-2)", marginBottom: 0, marginTop: 8 }}>
                    Paid directly to the carrier after delivery; not included in the GrainHubb
                    total.
                  </p>
                </div>
              ) : (
                <span>No transportation: this order was cancelled.</span>
              )}
            </Card>
          )}
          {role === "buyer" && data.reviews && (
            <ReviewPanel orderId={order.id} state={data.reviews} />
          )}
        </Col>
      </Row>
    </>
  );
}
