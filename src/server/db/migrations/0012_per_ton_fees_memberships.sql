CREATE TABLE "memberships" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"founding_until" timestamp with time zone,
	"subscribed_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_user_id" uuid
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fee_tons" numeric(14, 3);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fee_rate_per_ton" numeric(12, 4);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fee_tier" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Founding member program: buyers and transportation companies already on GrainHubb before launch
-- are its first members, so they get the first 3 months of the subscription free from today.
INSERT INTO "memberships" ("user_id", "founding_until")
SELECT "id", now() + interval '3 months' FROM "users"
WHERE "role" IN ('BUYER', 'TRANSPORT') AND "status" <> 'SUSPENDED'
ON CONFLICT ("user_id") DO NOTHING;
