import { vi } from "vitest";
import { PayPalPaymentProvider } from "@/server/integrations/payment/paypal";

export const WEBHOOK_ID = "WH-TEST-123";

/** Order ids are unique across every fake in a run, like real ones (the DB enforces it). */
let orderSeq = 0;
const runId = Date.now().toString(36).toUpperCase();

type Order = {
  id: string;
  status: string;
  amount: { currency_code: string; value: string };
  captures: { id: string; status: string; amount: { currency_code: string; value: string } }[];
};

/**
 * A stand-in for PayPal's REST API, served through an injected `fetch`. Tests set an order's state
 * directly (as if the buyer acted on PayPal) and inspect the requests the provider made.
 */
export function fakePayPal(
  opts: {
    /** Signature verification answer. */
    verify?: "SUCCESS" | "FAILURE";
    /** What capturing returns for the capture's status. */
    captureStatus?: string;
    /** Error issue to answer a capture with (e.g. INSTRUMENT_DECLINED). */
    captureIssue?: string;
  } = {},
) {
  const orders = new Map<string, Order>();
  const requests: {
    method: string;
    path: string;
    headers: Record<string, string>;
    body: string;
  }[] = [];
  let seq = 0;

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const view = (o: Order) => ({
    id: o.id,
    status: o.status,
    links: [
      { rel: "payer-action", href: `https://www.sandbox.paypal.com/checkoutnow?token=${o.id}` },
    ],
    purchase_units: [
      { amount: o.amount, payments: o.captures.length ? { captures: o.captures } : undefined },
    ],
  });

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = typeof init?.body === "string" ? init.body : "";
    requests.push({ method, path, headers, body });

    if (path === "/v1/oauth2/token") {
      return json(200, { access_token: "A21-test-token", expires_in: 32400 });
    }
    if (path === "/v1/notifications/verify-webhook-signature") {
      return json(200, { verification_status: opts.verify ?? "SUCCESS" });
    }
    if (path === "/v2/checkout/orders" && method === "POST") {
      const req = JSON.parse(body);
      const id = `PAYPAL-ORDER-${runId}-${++orderSeq}`;
      const order: Order = {
        id,
        status: "PAYER_ACTION_REQUIRED",
        amount: req.purchase_units[0].amount,
        captures: [],
      };
      orders.set(id, order);
      return json(200, view(order));
    }
    const capture = path.match(/^\/v2\/checkout\/orders\/([^/]+)\/capture$/);
    if (capture) {
      const order = orders.get(decodeURIComponent(capture[1]));
      if (!order) return json(404, { name: "RESOURCE_NOT_FOUND" });
      if (order.status === "COMPLETED") {
        return json(422, {
          name: "UNPROCESSABLE_ENTITY",
          details: [{ issue: "ORDER_ALREADY_CAPTURED" }],
        });
      }
      if (opts.captureIssue) {
        return json(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: opts.captureIssue }] });
      }
      order.status = "COMPLETED";
      order.captures = [
        {
          id: `CAPTURE-${order.id}`,
          status: opts.captureStatus ?? "COMPLETED",
          amount: order.amount,
        },
      ];
      return json(201, view(order));
    }
    const get = path.match(/^\/v2\/checkout\/orders\/([^/]+)$/);
    if (get) {
      const order = orders.get(decodeURIComponent(get[1]));
      return order ? json(200, view(order)) : json(404, { name: "RESOURCE_NOT_FOUND" });
    }
    const refund = path.match(/^\/v2\/payments\/captures\/([^/]+)\/refund$/);
    if (refund) return json(201, { id: `REFUND-${++seq}`, status: "COMPLETED" });
    return json(404, { name: "NOT_FOUND" });
  });

  const provider = new PayPalPaymentProvider(
    { clientId: "client", clientSecret: "secret", webhookId: WEBHOOK_ID, environment: "sandbox" },
    fetchImpl as unknown as typeof fetch,
  );

  return {
    provider,
    fetchImpl,
    requests,
    orders,
    /** Adds an order as if it had been created earlier (e.g. by a different process). */
    seed(id: string, status: string, value: string, currency = "USD") {
      const order: Order = { id, status, amount: { currency_code: currency, value }, captures: [] };
      orders.set(id, order);
      return order;
    },
    /** The buyer approves the order on PayPal's page. */
    approve(id: string) {
      orders.get(id)!.status = "APPROVED";
    },
  };
}

/** A webhook delivery as PayPal sends it: the event body plus its transmission headers. */
export function paypalWebhook(
  eventType: string,
  resource: Record<string, unknown>,
  id = `WH-EVT-${Date.now()}-${Math.random().toString(36).slice(2)}`,
) {
  const payload = JSON.stringify({ id, event_type: eventType, resource_type: "x", resource });
  return {
    id,
    payload,
    headers: new Headers({
      "paypal-transmission-id": "tx-1",
      "paypal-transmission-time": new Date().toISOString(),
      "paypal-transmission-sig": "sig",
      "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-1",
      "paypal-auth-algo": "SHA256withRSA",
    }),
  };
}

/** The resource of a PAYMENT.CAPTURE.* event. */
export function captureResource(orderId: string, value: string, currency = "USD") {
  return {
    id: `CAPTURE-${orderId}`,
    status: "COMPLETED",
    amount: { currency_code: currency, value },
    supplementary_data: { related_ids: { order_id: orderId } },
  };
}
