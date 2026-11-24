CREATE TYPE "public"."pricing_method" AS ENUM('FLAT', 'PER_BUSHEL', 'PER_TON', 'PER_CWT');--> statement-breakpoint
CREATE TYPE "public"."quantity_unit" AS ENUM('BUSHEL', 'TON');--> statement-breakpoint
CREATE TYPE "public"."seller_type" AS ENUM('FARMER', 'BROKER', 'BUYER_SELLER', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."spec_status" AS ENUM('NOT_VERIFIED', 'SELF_REPORTED', 'SAMPLE_TESTED', 'OFFICIALLY_INSPECTED');--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "website_url" text;--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "is_organic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "verification_scope" text;--> statement-breakpoint
ALTER TABLE "farmer_profiles" ADD COLUMN "seller_type" "seller_type" DEFAULT 'FARMER' NOT NULL;--> statement-breakpoint
ALTER TABLE "farmer_profiles" ADD COLUMN "listed_as_seller_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "farmer_profiles" ADD COLUMN "is_organic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "quantity_unit" "quantity_unit" DEFAULT 'BUSHEL' NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "test_weight" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "moisture_pct" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "protein_pct" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "dockage_pct" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "spec_status" "spec_status" DEFAULT 'NOT_VERIFIED' NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "spec_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "spec_verification_note" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "hay_type" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "bale_type" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "bale_count" integer;--> statement-breakpoint
ALTER TABLE "transportation_bids" ADD COLUMN "pricing_method" "pricing_method" DEFAULT 'FLAT' NOT NULL;--> statement-breakpoint
ALTER TABLE "transportation_bids" ADD COLUMN "rate" numeric(12, 4);