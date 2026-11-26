ALTER TABLE "orders" ADD COLUMN "invoice_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoice_payment_instructions" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoice_due_date" date;