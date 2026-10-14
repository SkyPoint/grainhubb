ALTER TABLE "delivery_events" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "delivery_events" CASCADE;--> statement-breakpoint
ALTER TABLE "transportation_bids" DROP CONSTRAINT "bids_applicable_qty_positive";--> statement-breakpoint
DROP INDEX "offers_one_pending_per_buyer_listing_uq";--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "min_purchase_quantity" numeric(14, 3);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "sales_closed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transportation_bids" DROP COLUMN "applicable_quantity";--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN "delivery_status";--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_min_purchase_valid" CHECK ("listings"."min_purchase_quantity" is null or ("listings"."min_purchase_quantity" > 0 and "listings"."min_purchase_quantity" <= "listings"."total_quantity"));--> statement-breakpoint
DROP TYPE "public"."delivery_status";