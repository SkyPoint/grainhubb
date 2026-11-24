CREATE TYPE "public"."report_status" AS ENUM('OPEN', 'ACTIONED', 'DISMISSED');--> statement-breakpoint
CREATE TYPE "public"."report_target_type" AS ENUM('REVIEW', 'POST', 'COMMENT', 'MESSAGE');--> statement-breakpoint
CREATE TYPE "public"."sample_status" AS ENUM('REQUESTED', 'SHIPPED', 'RECEIVED', 'TESTED', 'PUBLISHED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "content_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_type" "report_target_type" NOT NULL,
	"target_id" uuid NOT NULL,
	"review_id" uuid,
	"reporter_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"status" "report_status" DEFAULT 'OPEN' NOT NULL,
	"resolution_note" text,
	"resolved_by_user_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "direct_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"sender_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discussion_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"status" "moderation_status" DEFAULT 'VISIBLE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discussion_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_user_id" uuid NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "moderation_status" DEFAULT 'VISIBLE' NOT NULL,
	"comment_count" integer DEFAULT 0 NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_low_id" uuid NOT NULL,
	"user_high_id" uuid NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"organization" text,
	"segment" text NOT NULL,
	"phone" text,
	"email" text,
	"interest" text DEFAULT 'UNKNOWN' NOT NULL,
	"last_contacted_at" timestamp with time zone,
	"follow_up_at" timestamp with time zone,
	"next_step" text,
	"notes" text,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sample_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sample_code" text NOT NULL,
	"farmer_profile_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"commodity_type" text NOT NULL,
	"status" "sample_status" DEFAULT 'REQUESTED' NOT NULL,
	"tracking_number" text,
	"laboratory" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"shipped_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"tested_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"result_kind" text,
	"test_weight" numeric(6, 2),
	"moisture_pct" numeric(5, 2),
	"protein_pct" numeric(5, 2),
	"dockage_pct" numeric(5, 2),
	"result_note" text,
	"handled_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sample_submissions_sample_code_unique" UNIQUE("sample_code")
);
--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "show_on_map" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "lat" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "buyer_profiles" ADD COLUMN "lng" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "lat" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "lng" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_thread_id_message_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."message_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_sender_user_id_users_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_comments" ADD CONSTRAINT "discussion_comments_post_id_discussion_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."discussion_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_comments" ADD CONSTRAINT "discussion_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_posts" ADD CONSTRAINT "discussion_posts_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_user_low_id_users_id_fk" FOREIGN KEY ("user_low_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_user_high_id_users_id_fk" FOREIGN KEY ("user_high_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sample_submissions" ADD CONSTRAINT "sample_submissions_farmer_profile_id_farmer_profiles_id_fk" FOREIGN KEY ("farmer_profile_id") REFERENCES "public"."farmer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sample_submissions" ADD CONSTRAINT "sample_submissions_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sample_submissions" ADD CONSTRAINT "sample_submissions_handled_by_user_id_users_id_fk" FOREIGN KEY ("handled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_reports_status_idx" ON "content_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "content_reports_one_open_uq" ON "content_reports" USING btree ("target_type","target_id","reporter_user_id") WHERE "content_reports"."status" = 'OPEN';--> statement-breakpoint
CREATE INDEX "direct_messages_thread_idx" ON "direct_messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "discussion_comments_post_idx" ON "discussion_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "discussion_posts_feed_idx" ON "discussion_posts" USING btree ("status","last_activity_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_threads_pair_uq" ON "message_threads" USING btree ("user_low_id","user_high_id");--> statement-breakpoint
CREATE INDEX "prospects_followup_idx" ON "prospects" USING btree ("done","follow_up_at");--> statement-breakpoint
CREATE INDEX "sample_submissions_farmer_idx" ON "sample_submissions" USING btree ("farmer_profile_id","created_at");--> statement-breakpoint
CREATE INDEX "sample_submissions_status_idx" ON "sample_submissions" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "sample_submissions_listing_idx" ON "sample_submissions" USING btree ("listing_id");