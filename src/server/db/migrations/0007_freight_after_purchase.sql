ALTER TYPE "public"."bid_status" ADD VALUE 'NOT_SELECTED';--> statement-breakpoint
DROP INDEX "bids_one_live_per_company_listing_uq";--> statement-breakpoint
ALTER TABLE "transportation_bids" ADD COLUMN "order_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_address_line" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_city" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_state" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_postal_code" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "freight_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transportation_bids" ADD CONSTRAINT "transportation_bids_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Data: bids move from listings to paid orders (client rule: carriers bid once they know the
-- destination). A bid a buyer already selected is attached to that order. Listing-level quotes
-- nobody selected have no load to belong to any more, so they are withdrawn.
UPDATE "transportation_bids" b SET "order_id" = o."id" FROM "orders" o WHERE o."selected_transportation_bid_id" = b."id" AND b."order_id" IS NULL;--> statement-breakpoint
UPDATE "transportation_bids" SET "status" = 'WITHDRAWN', "withdrawn_at" = now() WHERE "order_id" IS NULL AND "status" = 'ACTIVE';--> statement-breakpoint
CREATE UNIQUE INDEX "bids_one_live_per_company_order_uq" ON "transportation_bids" USING btree ("order_id","transport_company_profile_id") WHERE "transportation_bids"."status" <> 'WITHDRAWN';--> statement-breakpoint
CREATE INDEX "bids_order_status_idx" ON "transportation_bids" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "orders_freight_open_idx" ON "orders" USING btree ("freight_requested_at") WHERE "orders"."freight_requested_at" is not null and "orders"."selected_transportation_bid_id" is null;