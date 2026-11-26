"use server";

import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { labEnabled, purchaseOptions } from "@/server/config/purchase";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import {
  cleanupLab,
  createSandboxListing,
  expireNow,
  explainPurchase,
  getLabSnapshot,
  listSandboxListings,
  runRace,
  simulatePaymentTwice,
  type LabSnapshot,
  type RaceResult,
} from "@/server/lab/lab";
import type { TraceStep } from "@/server/services/trace";
import { uuidSchema } from "@/features/listings/schemas";

/** Every lab action requires an ADMIN session AND the lab to be enabled for this environment. */
function gate() {
  if (!labEnabled())
    throw new DomainError("LAB_DISABLED", "The Inventory Lab is disabled in this environment");
}

export interface LabState {
  listings: { id: string; commodityType: string; totalQuantity: string; status: string }[];
  snapshot: LabSnapshot | null;
}

async function state(listingId?: string | null): Promise<LabState> {
  const listings = await listSandboxListings(db);
  const id = listingId ?? listings[0]?.id ?? null;
  return { listings, snapshot: id ? await getLabSnapshot(db, id) : null };
}

const base = { roles: ["ADMIN"] as const, rateLimit: "mutation" as const };

export async function labLoadAction(raw: unknown): Promise<ActionResult<LabState>> {
  return runAction(
    {
      schema: z.object({ listingId: uuidSchema.nullish() }),
      ...base,
      handler: async ({ input }) => {
        gate();
        return state(input.listingId);
      },
    },
    raw,
  );
}

export async function labCreateListingAction(raw: unknown): Promise<ActionResult<LabState>> {
  return runAction(
    {
      schema: z.object({
        bushels: z.number().int().min(10).max(1_000_000),
        price: z.number().positive().max(1000),
      }),
      ...base,
      handler: async ({ input }) => {
        gate();
        const l = await createSandboxListing(db, input.bushels, input.price);
        return state(l.id);
      },
    },
    raw,
  );
}

export async function labRaceAction(
  raw: unknown,
): Promise<ActionResult<{ race: RaceResult; state: LabState }>> {
  return runAction(
    {
      schema: z.object({
        listingId: uuidSchema,
        buyers: z.number().int().min(2).max(40),
        quantityEach: z.number().positive().max(100_000),
        mode: z.enum(["SAFE", "UNSAFE"]),
        delayMs: z.number().int().min(0).max(500),
      }),
      ...base,
      handler: async ({ input }) => {
        gate();
        const race = await runRace(db, input, await purchaseOptions());
        return { race, state: await state(input.listingId) };
      },
    },
    raw,
  );
}

type TraceResult = { trace: TraceStep[]; state: LabState };

function traceAction(
  schema: z.ZodType<{ listingId: string }>,
  run: (input: never) => Promise<TraceStep[]>,
) {
  return (raw: unknown): Promise<ActionResult<TraceResult>> =>
    runAction(
      {
        schema,
        ...base,
        handler: async ({ input }) => {
          gate();
          const trace = await run(input as never);
          return { trace, state: await state(input.listingId) };
        },
      },
      raw,
    );
}

export async function labExplainAction(raw: unknown): Promise<ActionResult<TraceResult>> {
  return traceAction(
    z.object({ listingId: uuidSchema, quantity: z.number().positive().max(100_000) }),
    async (i: { listingId: string; quantity: number }) =>
      explainPurchase(db, i.listingId, i.quantity, await purchaseOptions()),
  )(raw);
}

export async function labExpireAction(raw: unknown): Promise<ActionResult<TraceResult>> {
  return traceAction(z.object({ listingId: uuidSchema }), (i: { listingId: string }) =>
    expireNow(db, i.listingId),
  )(raw);
}

export async function labPayAction(raw: unknown): Promise<ActionResult<TraceResult>> {
  return runAction(
    {
      schema: z.object({ listingId: uuidSchema, orderId: uuidSchema }),
      ...base,
      handler: async ({ input }) => {
        gate();
        const trace = await simulatePaymentTwice(db, input.orderId);
        return { trace, state: await state(input.listingId) };
      },
    },
    raw,
  );
}

export async function labCleanupAction(): Promise<ActionResult<LabState & { removed: number }>> {
  return runAction(
    {
      schema: z.object({}),
      ...base,
      handler: async () => {
        gate();
        const r = await cleanupLab(db);
        return { ...(await state()), removed: r.listings };
      },
    },
    {},
  );
}
