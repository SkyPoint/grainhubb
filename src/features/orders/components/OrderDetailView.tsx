"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Col, Descriptions, Popconfirm, Row, Tag, Timeline } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag } from "@/components/ui/StatusTag";
import { formatQtyFor, formatPriceFor } from "@/lib/format";
import { cancelOrderAction, confirmOffPlatformPaymentAction } from "../actions";
import { FreightPanel, type FreightPanelData } from "./FreightPanel";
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
    checkoutTotal: string;
    orderStatus: string;
    paymentStatus: string;
    offerId: string | null;
    createdAt: Date;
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
  BUYER_CONFIRMED_PAID: "Buyer confirmed they paid the seller",
  SELLER_CONFIRMED_PAID: "Seller confirmed they received payment",
};

function Countdown({ to }: { to: Date }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, new Date(to).getTime() - now);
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
                  children: <strong>{usd(order.platformFeeAmount)}</strong>,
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
        </Col>
        <Col xs={24} lg={10}>
          {role === "buyer" && data.freight && (
            <FreightPanel orderId={order.id} data={data.freight} />
          )}
          {role === "buyer" && data.reviews && (
            <ReviewPanel orderId={order.id} state={data.reviews} />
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
                title={`Send ${data.buyerContact.name} an invoice for ${usd(order.commodityTotal)}.`}
              />
              <p style={{ marginTop: 0 }}>
                The buyer has paid the GrainHubb platform fee. The payment for the grain happens
                directly between you and the buyer, outside GrainHubb. Send the invoice yourself
                using the contact details below, and include order GH-{order.orderNumber}.
              </p>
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
                title={`Expect an invoice from the seller for ${usd(order.commodityTotal)}.`}
              />
              <p style={{ marginTop: 0 }}>
                You have paid the GrainHubb platform fee. Pay the seller directly for the grain,
                outside GrainHubb. If you have not received an invoice yet, contact the seller and
                mention order GH-{order.orderNumber}.
              </p>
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
          {role === "buyer" && (data.carrier || (!pending && !data.freight)) && (
            <Card title="Transportation" style={{ marginBottom: 16 }} data-testid="order-carrier">
              {data.carrier ? (
                <div>
                  <strong>{data.carrier.companyName}</strong>
                  <div>
                    Contact: {data.carrier.contactName}, {data.carrier.phone}
                  </div>
                  <div>
                    Quote: $
                    {Number(data.carrier.quotedAmount).toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                    })}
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
          <Card title="History" data-testid="order-history">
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
      </Row>
    </>
  );
}
