import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
import { getPricingSettings, type PricingSettings } from "./settings";
import { addMonths, membershipState, type MembershipState } from "@/lib/domain/pricing";
import type { UserRole } from "@/lib/constants/enums";
import type { Tx } from "./inventory";

type Db = NodePgDatabase<Record<string, unknown>>;
type Ex = Db | Tx;
export type MembershipRow = typeof s.memberships.$inferSelect;

/** Only buyers and transportation companies have a plan; farmers and listings are always free. */
export const MEMBER_ROLES: readonly UserRole[] = ["BUYER", "TRANSPORT"];

export interface Membership extends MembershipState {
  foundingUntil: Date | null;
  subscribedUntil: Date | null;
  /** Founding period or paid subscription currently running. */
  active: boolean;
}

export function toMembership(row: MembershipRow | null | undefined, now = new Date()): Membership {
  const state = membershipState(row, now);
  return {
    ...state,
    foundingUntil: row?.foundingUntil ?? null,
    subscribedUntil: row?.subscribedUntil ?? null,
    active: state.founding || state.subscribed,
  };
}

export async function getMembership(ex: Ex, userId: string, now = new Date()): Promise<Membership> {
  const [row] = await ex.select().from(s.memberships).where(eq(s.memberships.userId, userId));
  return toMembership(row, now);
}

/** The buyer's plan, looked up from their buyer profile (used when an order is created). */
export async function getBuyerMembership(
  ex: Ex,
  buyerProfileId: string,
  now = new Date(),
): Promise<Membership> {
  const [row] = await ex
    .select({ m: s.memberships })
    .from(s.buyerProfiles)
    .leftJoin(s.memberships, eq(s.memberships.userId, s.buyerProfiles.userId))
    .where(eq(s.buyerProfiles.id, buyerProfileId));
  return toMembership(row?.m, now);
}

/**
 * Founding member program, automatic part: while the program is open, a new buyer or
 * transportation company gets the subscription free for the founding period from sign-up.
 * Runs inside the registration transaction.
 */
export async function enrollFoundingMemberOnSignup(
  tx: Tx,
  user: { id: string; role: UserRole },
  pricing: Pick<PricingSettings, "foundingProgramOpen" | "foundingMonths">,
  now = new Date(),
): Promise<void> {
  if (!pricing.foundingProgramOpen || !MEMBER_ROLES.includes(user.role)) return;
  await tx
    .insert(s.memberships)
    .values({ userId: user.id, foundingUntil: addMonths(now, pricing.foundingMonths) })
    .onConflictDoNothing();
}

/**
 * Admin: sets an account's founding period and/or paid-through date. `null` clears the date;
 * `undefined` leaves it unchanged. Billing itself happens outside GrainHubb for launch.
 */
export async function updateMembership(
  db: Db,
  admin: { id: string },
  userId: string,
  change: { foundingUntil?: Date | null; subscribedUntil?: Date | null },
): Promise<Membership> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ role: s.users.role })
      .from(s.users)
      .where(eq(s.users.id, userId));
    if (!user) throw new DomainError("NOT_FOUND", "User not found");
    if (!MEMBER_ROLES.includes(user.role)) {
      throw new DomainError(
        "NO_PLAN",
        "Only buyers and transportation companies have a subscription",
      );
    }
    const [before] = await tx
      .select()
      .from(s.memberships)
      .where(eq(s.memberships.userId, userId))
      .for("update");
    const next = {
      foundingUntil:
        change.foundingUntil === undefined ? (before?.foundingUntil ?? null) : change.foundingUntil,
      subscribedUntil:
        change.subscribedUntil === undefined
          ? (before?.subscribedUntil ?? null)
          : change.subscribedUntil,
    };
    const [row] = await tx
      .insert(s.memberships)
      .values({ userId, ...next, updatedByUserId: admin.id })
      .onConflictDoUpdate({
        target: s.memberships.userId,
        set: { ...next, updatedAt: new Date(), updatedByUserId: admin.id },
      })
      .returning();
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: "admin.membership_changed",
      entityType: "user",
      entityId: userId,
      metadata: {
        foundingUntil: {
          from: before?.foundingUntil?.toISOString() ?? null,
          to: next.foundingUntil?.toISOString() ?? null,
        },
        subscribedUntil: {
          from: before?.subscribedUntil?.toISOString() ?? null,
          to: next.subscribedUntil?.toISOString() ?? null,
        },
      },
    });
    return toMembership(row);
  });
}

/** Whether a carrier may place a new bid: always, unless an admin requires a subscription. */
export async function assertCarrierMayBid(ex: Ex, companyProfileId: string): Promise<void> {
  const pricing = await getPricingSettings(ex as Db);
  if (!pricing.transportSubscriptionRequired) return;
  const [row] = await ex
    .select({ m: s.memberships })
    .from(s.transportCompanyProfiles)
    .leftJoin(s.memberships, eq(s.memberships.userId, s.transportCompanyProfiles.userId))
    .where(eq(s.transportCompanyProfiles.id, companyProfileId));
  if (!toMembership(row?.m).active) {
    throw new DomainError(
      "SUBSCRIPTION_REQUIRED",
      "An active GrainHubb subscription is required to bid on loads. Contact GrainHubb to subscribe.",
    );
  }
}
