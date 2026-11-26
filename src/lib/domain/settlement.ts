/**
 * Where an order stands between buyer and seller. GrainHubb only collects the platform fee: the
 * grain is invoiced and paid directly between the two parties, so these stages come from the
 * seller's invoice and the two "I paid" / "I received it" confirmations. They are acknowledgements,
 * not verified payments.
 */
export type SettlementStage =
  | "CANCELLED"
  | "FEE_UNPAID"
  | "AWAITING_INVOICE"
  | "INVOICE_SENT"
  | "BUYER_PAID"
  | "SELLER_RECEIVED"
  | "SETTLED";

export interface SettlementInput {
  orderStatus: string;
  paymentStatus: string;
  invoiceSentAt: Date | null;
  buyerConfirmedPaidAt: Date | null;
  sellerConfirmedPaidAt: Date | null;
}

export function settlementStage(o: SettlementInput): SettlementStage {
  if (o.orderStatus === "CANCELLED") return "CANCELLED";
  if (o.paymentStatus !== "SUCCEEDED") return "FEE_UNPAID";
  if (o.buyerConfirmedPaidAt && o.sellerConfirmedPaidAt) return "SETTLED";
  if (o.sellerConfirmedPaidAt) return "SELLER_RECEIVED";
  if (o.buyerConfirmedPaidAt) return "BUYER_PAID";
  if (o.invoiceSentAt) return "INVOICE_SENT";
  return "AWAITING_INVOICE";
}

export const SETTLEMENT_LABEL: Record<SettlementStage, string> = {
  CANCELLED: "Cancelled",
  FEE_UNPAID: "Platform fee unpaid",
  AWAITING_INVOICE: "Awaiting seller's invoice",
  INVOICE_SENT: "Invoice sent, buyer to pay",
  BUYER_PAID: "Buyer says paid, seller to confirm",
  SELLER_RECEIVED: "Seller received payment",
  SETTLED: "Settled (both confirmed)",
};

/** Antd tag colours: gold = waiting on someone, green = done. */
export const SETTLEMENT_COLOR: Record<SettlementStage, string> = {
  CANCELLED: "default",
  FEE_UNPAID: "default",
  AWAITING_INVOICE: "gold",
  INVOICE_SENT: "blue",
  BUYER_PAID: "cyan",
  SELLER_RECEIVED: "cyan",
  SETTLED: "green",
};
