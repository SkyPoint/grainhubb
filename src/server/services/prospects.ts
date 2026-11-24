import { and, asc, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";

type Db = NodePgDatabase<Record<string, unknown>>;
export type ProspectRow = typeof s.prospects.$inferSelect;

export interface ProspectInput {
  name: string;
  organization?: string;
  segment: string;
  phone?: string;
  email?: string;
  interest: string;
  lastContactedAt?: Date;
  followUpAt?: Date;
  nextStep?: string;
  notes?: string;
}

const clean = (i: ProspectInput) => ({
  name: i.name,
  organization: i.organization ?? null,
  segment: i.segment,
  phone: i.phone ?? null,
  email: i.email ?? null,
  interest: i.interest,
  lastContactedAt: i.lastContactedAt ?? null,
  followUpAt: i.followUpAt ?? null,
  nextStep: i.nextStep ?? null,
  notes: i.notes ?? null,
});

/** Open follow-ups first (soonest due on top), then the rest. */
export async function listProspects(db: Db): Promise<ProspectRow[]> {
  return db
    .select()
    .from(s.prospects)
    .orderBy(
      asc(s.prospects.done),
      sql`${s.prospects.followUpAt} asc nulls last`,
      asc(s.prospects.name),
    )
    .limit(500);
}

export async function createProspect(db: Db, input: ProspectInput) {
  await db.insert(s.prospects).values(clean(input));
}

export async function updateProspect(
  db: Db,
  id: string,
  input: ProspectInput & { done?: boolean },
) {
  const updated = await db
    .update(s.prospects)
    .set({ ...clean(input), ...(input.done !== undefined && { done: input.done }) })
    .where(eq(s.prospects.id, id))
    .returning({ id: s.prospects.id });
  if (!updated.length) throw new DomainError("NOT_FOUND", "Prospect not found");
}

export async function deleteProspect(db: Db, id: string) {
  await db.delete(s.prospects).where(and(eq(s.prospects.id, id)));
}
