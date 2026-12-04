"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { getEnv } from "@/env";
import { db } from "@/server/db";
import { orders } from "@/server/db/schema";
import { DomainError } from "@/server/errors";
import { getPaymentProvider } from "@/server/integrations/payment";
import { buildMockWebhook } from "@/server/integrations/payment/mock";
import {
  confirmNoFeeOrder,
  getAttemptByReference,
  processPaymentEvent,
  startCheckout,
} from "@/server/services/payments";
import { requestFreightQuotes, selectTransport } from "@/server/services/transport-selection";
import { getBuyerProfileId } from "@/server/services/profiles";
import { recordAudit } from "@/server/services/audit";
import { uuidSchema } from "@/features/listings/schemas";
import { requestFreightSchema } from "@/features/orders/schemas";

const needUser = <T>(u: T | null): T => {
  if (!u) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return u;
};

export async function selectTransportAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ orderId: uuidSchema, bidId: uuidSchema }),
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getBuyerProfileId(db, u.id);
        await selectTransport(db, { profileId, userId: u.id }, input.orderId, input.bidId);
        await recordAudit(db, {
          actorUserId: u.id,
          action: "order.transport_selected",
          entityType: "order",
          entityId: input.orderId,
          metadata: { bidId: input.bidId },
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        revalidatePath("/buyer/freight");
        revalidatePath("/transport/loads");
        revalidatePath("/transport/freight");
        revalidatePath("/transport/bids");
        return undefined;
      },
    },
    raw,
  );
}

/** Opens a paid order to carriers for bids (or corrects the destination before any bid). */
export async function requestFreightAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: requestFreightSchema,
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getBuyerProfileId(db, u.id);
        const { firstRequest } = await requestFreightQuotes(
          db,
          { profileId, userId: u.id },
          input.orderId,
          input.destination,
        );
        await recordAudit(db, {
          actorUserId: u.id,
          action: firstRequest ? "order.freight_requested" : "order.destination_updated",
          entityType: "order",
          entityId: input.orderId,
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        revalidatePath("/buyer/freight");
        revalidatePath("/transport/freight");
        return undefined;
      },
    },
    raw,
  );
}

export async function startCheckoutAction(
  raw: unknown,
): Promise<ActionResult<{ redirectUrl: string }>> {
  return runAction(
    {
      schema: z.object({ orderId: uuidSchema }),
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const env = getEnv();
        const profileId = await getBuyerProfileId(db, u.id);
        const base = `${env.APP_URL}/buyer/checkout/${input.orderId}/return`;
        if (await confirmNoFeeOrder(db, { profileId, userId: u.id }, input.orderId)) {
          await recordAudit(db, {
            actorUserId: u.id,
            action: "order.confirmed_no_fee",
            entityType: "order",
            entityId: input.orderId,
          });
          revalidatePath("/buyer/orders");
          revalidatePath("/farmer/orders");
          return { redirectUrl: `${base}?outcome=success` };
        }
        const { redirectUrl } = await startCheckout(
          db,
          { profileId, userId: u.id },
          input.orderId,
          getPaymentProvider(),
          {
            currency: env.PAYMENT_CURRENCY,
            successUrl: `${base}?outcome=success`,
            cancelUrl: `${base}?outcome=cancelled`,
          },
        );
        await recordAudit(db, {
          actorUserId: u.id,
          action: "payment.checkout_started",
          entityType: "order",
          entityId: input.orderId,
        });
        return { redirectUrl };
      },
    },
    raw,
  );
}

/**
 * Simulates the hosted provider page's buttons (mock provider only). Like a real provider, the
 * outcome is delivered as a SIGNED webhook and verified; the page itself marks nothing as paid.
 */
export async function mockPayAction(raw: unknown): Promise<ActionResult<{ returnUrl: string }>> {
  return runAction(
    {
      schema: z.object({
        reference: z.string().regex(/^mock_[0-9a-f]{36}$/),
        outcome: z.enum(["succeed", "fail", "cancel"]),
      }),
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const env = getEnv();
        const provider = getPaymentProvider();
        if (provider.name !== "mock" || !env.PAYMENT_PROVIDER_WEBHOOK_SECRET) {
          throw new DomainError("NOT_AVAILABLE", "Not available");
        }
        const found = await getAttemptByReference(db, "mock", input.reference);
        if (!found) throw new DomainError("NOT_FOUND", "Unknown payment");
        const { attempt } = found;
        // Only the buyer who owns the order may drive its (mock) hosted payment page.
        const buyerProfileId = await getBuyerProfileId(db, user.id);
        const [owned] = await db
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.id, attempt.orderId), eq(orders.buyerProfileId, buyerProfileId)));
        if (!owned) throw new DomainError("NOT_FOUND", "Unknown payment");

        const type =
          input.outcome === "succeed"
            ? "payment.succeeded"
            : input.outcome === "fail"
              ? "payment.failed"
              : "payment.cancelled";
        const { body, headers } = buildMockWebhook(env.PAYMENT_PROVIDER_WEBHOOK_SECRET, {
          type,
          reference: input.reference,
          amount: attempt.amount,
          currency: attempt.currency,
        });
        // Verified exactly as the real webhook route does it.
        const event = await provider.parseWebhook(body, new Headers(headers));
        await processPaymentEvent(db, provider.name, event);
        revalidatePath(`/buyer/orders/${attempt.orderId}`);
        revalidatePath("/buyer/orders");
        revalidatePath("/farmer/orders");
        return {
          returnUrl: `/buyer/checkout/${attempt.orderId}/return?outcome=${input.outcome === "succeed" ? "success" : input.outcome === "fail" ? "failed" : "cancelled"}`,
        };
      },
    },
    raw,
  );
}
