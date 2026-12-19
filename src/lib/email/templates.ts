/**
 * Pure email rendering (no I/O) so it can be unit-tested. Each template has a typed payload that is
 * stored as JSON in email_outbox, then rendered at send time.
 *
 * Privacy: payloads carry only what that recipient is allowed to see. Buyer contact details appear
 * ONLY in TRANSPORT_SELECTED (sent to the chosen carrier after payment + selection).
 */

import { isHay, unitPlural as plural, unitShort } from "@/lib/domain/units";

/** "bushel" for grain, "ton" for hay. */
const per = (commodity: string) => (isHay(commodity) ? "ton" : "bushel");

export interface EmailTemplates {
  OFFER_RECEIVED: { commodity: string; quantity: string; price: string; link: string };
  OFFER_ACCEPTED: {
    commodity: string;
    quantity: string;
    price: string;
    orderNumber: number;
    link: string;
  };
  OFFER_DECLINED: { commodity: string; price: string; link: string };
  OFFER_CLOSED: { commodity: string; link: string };
  RESERVATION_EXPIRED: { commodity: string; orderNumber: number; link: string };
  PAYMENT_CONFIRMED_BUYER: {
    commodity: string;
    orderNumber: number;
    fee: string;
    grainTotal: string;
    link: string;
  };
  PAYMENT_CONFIRMED_FARMER: {
    commodity: string;
    orderNumber: number;
    quantity: string;
    grainTotal: string;
    link: string;
  };
  INVOICE_FROM_SELLER: {
    orderNumber: number;
    commodity: string;
    quantity: string;
    price: string;
    amount: string;
    sellerName: string;
    sellerPhone: string;
    sellerEmail: string;
    paymentInstructions: string;
    dueDate: string | null;
    link: string;
  };
  NEW_BID: { orderNumber: number; commodity: string; amount: string; link: string };
  FREIGHT_LOAD_POSTED: {
    commodity: string;
    quantity: string;
    pickup: string;
    destination: string;
    link: string;
  };
  TRANSPORT_SELECTED: {
    orderNumber: number;
    commodity: string;
    quantity: string;
    quotedAmount: string;
    pickup: string;
    destination: string;
    buyerName: string;
    buyerPhone: string;
    link: string;
  };
  NEW_REVIEW: { rating: number; link: string };
  LISTING_CANCELLED: { commodity: string; link: string };
  LISTING_REMOVED: { commodity: string; reason: string; link: string };
  REFUND_NEEDED: { orderNumber: number; commodity: string; amount: string; link: string };
  PASSWORD_RESET: { link: string; minutes: number };
  PASSWORD_CHANGED: { link: string };
  LOGIN_CODE: { code: string; minutes: number };
  /** Testing period: "who did what" for the client's tester and the developer. */
  ACTIVITY: { summary: string; details: string[]; link: string };
}

export type TemplateName = keyof EmailTemplates;

export interface RenderedEmail {
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

interface Content {
  /** Replies go here (e.g. the seller, for an invoice) instead of the no-reply sender. */
  replyTo?: string;
  subject: string;
  heading: string;
  lines: string[];
  cta?: { label: string; href: string };
}

export function escapeHtml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const stars = (n: number) => `${"★".repeat(n)}${"☆".repeat(5 - n)}`;

const CONTENT: { [K in TemplateName]: (p: EmailTemplates[K]) => Content } = {
  OFFER_RECEIVED: (p) => ({
    subject: `New offer on your ${p.commodity}`,
    heading: "You received an offer",
    lines: [
      `A buyer offered ${p.price} per ${per(p.commodity)} for ${p.quantity} ${plural(p.commodity)} of ${p.commodity}.`,
      "Accepting reserves that quantity for the buyer.",
    ],
    cta: { label: "Review offer", href: p.link },
  }),
  OFFER_ACCEPTED: (p) => ({
    subject: `Your offer was accepted - order GH-${p.orderNumber}`,
    heading: "Offer accepted",
    lines: [
      `The seller accepted ${p.quantity} ${plural(p.commodity)} of ${p.commodity} at ${p.price} per ${per(p.commodity)}.`,
      "The quantity is reserved for you. Complete payment before the reservation expires.",
    ],
    cta: { label: "Pay now", href: p.link },
  }),
  OFFER_DECLINED: (p) => ({
    subject: `Your offer on ${p.commodity} was declined`,
    heading: "Offer declined",
    lines: [
      `The seller declined your offer of ${p.price} per ${per(p.commodity)}. You can make a new offer or buy at the asking price.`,
    ],
    cta: { label: "View listing", href: p.link },
  }),
  OFFER_CLOSED: (p) => ({
    subject: `Your offer on ${p.commodity} is closed`,
    heading: "Offer closed",
    lines: [`The remaining ${p.commodity} is no longer for sale, so your open offer was closed.`],
    cta: { label: "Browse marketplace", href: p.link },
  }),
  RESERVATION_EXPIRED: (p) => ({
    subject: `Reservation expired - order GH-${p.orderNumber}`,
    heading: "Your reservation expired",
    lines: [
      `Payment for ${p.commodity} (order GH-${p.orderNumber}) was not completed in time, so the quantity was released.`,
    ],
    cta: { label: "View order", href: p.link },
  }),
  PAYMENT_CONFIRMED_BUYER: (p) => ({
    subject: `Platform fee paid - order GH-${p.orderNumber}`,
    heading: "Platform fee paid",
    lines: [
      `We received your ${p.fee} platform fee for ${p.commodity}.`,
      `The seller will now send you an invoice for the grain (${p.grainTotal}). Pay the seller directly; their contact details are on your order.`,
      "You can also tell carriers where the grain is going to get freight quotes (or arrange your own), and review the seller.",
    ],
    cta: { label: "View order", href: p.link },
  }),
  PAYMENT_CONFIRMED_FARMER: (p) => ({
    subject: `Order GH-${p.orderNumber}: offer accepted, platform fee paid`,
    heading: "You made a sale",
    lines: [
      `A buyer has committed to ${p.quantity} ${plural(p.commodity)} of ${p.commodity}.`,
      `Next step: send the buyer an invoice for ${p.grainTotal}. The buyer pays you directly, outside GrainHubb. Their contact details are on the order.`,
    ],
    cta: { label: "View order", href: p.link },
  }),
  INVOICE_FROM_SELLER: (p) => ({
    replyTo: p.sellerEmail,
    subject: `Invoice from ${p.sellerName} - order GH-${p.orderNumber} (${p.amount})`,
    heading: `Invoice for order GH-${p.orderNumber}`,
    lines: [
      `${p.sellerName} sent you an invoice for ${p.quantity} ${plural(p.commodity)} of ${p.commodity} at ${p.price} per ${per(p.commodity)}.`,
      `Amount due: ${p.amount}${p.dueDate ? `, due ${p.dueDate}` : ""}.`,
      "Pay the seller directly, outside GrainHubb, using these instructions:",
      ...p.paymentInstructions.split(/\r?\n/).filter((l) => l.trim() !== ""),
      `Questions? Reply to this email or call ${p.sellerName} on ${p.sellerPhone}. The GrainHubb platform fee has been paid; this invoice is only for the grain.`,
      'After you have paid, tap "I have paid the seller" on your order so the seller can see it.',
    ],
    cta: { label: "View order", href: p.link },
  }),
  NEW_BID: (p) => ({
    subject: `New freight quote - order GH-${p.orderNumber}`,
    heading: "New freight quote",
    lines: [
      `A transportation company quoted ${p.amount} to haul your ${p.commodity} (order GH-${p.orderNumber}).`,
      "Compare the quotes on your order and choose one when you are ready. The choice is final.",
    ],
    cta: { label: "View quotes", href: p.link },
  }),
  FREIGHT_LOAD_POSTED: (p) => ({
    subject: `New load to quote: ${p.quantity} ${unitShort(p.commodity)} of ${p.commodity}`,
    heading: "A paid load needs hauling",
    lines: [
      `${p.quantity} ${plural(p.commodity)} of ${p.commodity}.`,
      `Pickup: ${p.pickup}`,
      `Delivery: ${p.destination}`,
      "Send your quote. The buyer chooses one carrier; transportation is billed directly to the buyer.",
    ],
    cta: { label: "Quote this load", href: p.link },
  }),
  TRANSPORT_SELECTED: (p) => ({
    subject: `You were selected - load GH-${p.orderNumber}`,
    heading: "Your bid was selected",
    lines: [
      `Load: ${p.quantity} ${plural(p.commodity)} of ${p.commodity}. Your quote: ${p.quotedAmount}.`,
      `Pickup: ${p.pickup}`,
      `Delivery: ${p.destination}`,
      `Buyer: ${p.buyerName}, ${p.buyerPhone}`,
      "Transportation is billed directly to the buyer, outside GrainHubb.",
    ],
    cta: { label: "Open load", href: p.link },
  }),
  NEW_REVIEW: (p) => ({
    subject: `You received a ${p.rating}-star review`,
    heading: "New review",
    lines: [`A verified buyer rated you ${stars(p.rating)} (${p.rating}/5).`],
    cta: { label: "View profile", href: p.link },
  }),
  LISTING_CANCELLED: (p) => ({
    subject: `Listing cancelled: ${p.commodity}`,
    heading: "Listing cancelled",
    lines: [
      `The seller cancelled the unsold part of ${p.commodity}. Your open offers on it were closed; any paid or reserved orders are unaffected.`,
    ],
    cta: { label: "Browse marketplace", href: p.link },
  }),
  REFUND_NEEDED: (p) => ({
    subject: `Refund needed - order GH-${p.orderNumber}`,
    heading: "A buyer paid for grain that is no longer available",
    lines: [
      `A buyer paid ${p.amount} for ${p.commodity} (order GH-${p.orderNumber}) after the reservation had already expired, so the grain could not be allocated.`,
      "Please refund the buyer. Only the seller can offer this refund.",
    ],
    cta: { label: "View order", href: p.link },
  }),
  LISTING_REMOVED: (p) => ({
    subject: `Your listing was removed: ${p.commodity}`,
    heading: "Listing removed by GrainHubb",
    lines: [
      `We removed the unsold part of your ${p.commodity} listing.`,
      `Reason: ${p.reason}`,
      "Orders that were already paid or reserved are not affected.",
    ],
    cta: { label: "View listing", href: p.link },
  }),
  PASSWORD_RESET: (p) => ({
    subject: "Reset your GrainHubb password",
    heading: "Reset your password",
    lines: [
      "We received a request to reset the password for your GrainHubb account.",
      `This link works once and expires in ${p.minutes} minutes.`,
      "If you did not ask for this, you can ignore this email. Your password will not change.",
    ],
    cta: { label: "Choose a new password", href: p.link },
  }),
  PASSWORD_CHANGED: (p) => ({
    subject: "Your GrainHubb password was changed",
    heading: "Password changed",
    lines: [
      "The password for your GrainHubb account was just changed, and you were signed out everywhere.",
      "If this was not you, reset your password again right away.",
    ],
    cta: { label: "Sign in", href: p.link },
  }),
  LOGIN_CODE: (p) => ({
    subject: `${p.code} is your GrainHubb sign-in code`,
    heading: "Your sign-in code",
    lines: [
      `Enter this code to finish signing in: ${p.code}`,
      `It works once and expires in ${p.minutes} minutes.`,
      "If you did not try to sign in, someone may know your password. Please reset it.",
    ],
  }),
  ACTIVITY: (p) => ({
    subject: `[Activity] ${p.summary}`,
    heading: "Platform activity",
    lines: [p.summary, ...p.details],
    cta: { label: "Open in admin", href: p.link },
  }),
};

const BRAND = { forest: "#0F2E23", green: "#2E7D32", grain: "#F2B222" };

export function renderEmail<K extends TemplateName>(
  template: K,
  payload: EmailTemplates[K],
): RenderedEmail {
  const c = (CONTENT[template] as (p: EmailTemplates[K]) => Content)(payload);
  const text = [
    c.heading,
    "",
    ...c.lines,
    ...(c.cta ? ["", `${c.cta.label}: ${c.cta.href}`] : []),
    "",
    "GrainHubb - Buy. Sell. Ship.",
  ].join("\n");
  const body = c.lines
    .map(
      (l) =>
        `<p style="margin:0 0 12px;color:#233;font-size:15px;line-height:1.5">${escapeHtml(l)}</p>`,
    )
    .join("");
  const button = c.cta
    ? `<p style="margin:20px 0 4px"><a href="${escapeHtml(c.cta.href)}" style="background:${BRAND.green};color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(c.cta.label)}</a></p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f3;font-family:Poppins,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" style="max-width:560px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:${BRAND.forest};padding:18px 24px;color:#fff;font-size:20px;font-weight:700">Grain<span style="color:${BRAND.grain}">Hubb</span></td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 14px;font-size:20px;color:${BRAND.forest}">${escapeHtml(c.heading)}</h1>${body}${button}</td></tr>
<tr><td style="padding:14px 24px;background:#f0f3ee;color:#667;font-size:12px">GrainHubb - Buy. Sell. Ship.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: c.subject, text, html, ...(c.replyTo ? { replyTo: c.replyTo } : {}) };
}
