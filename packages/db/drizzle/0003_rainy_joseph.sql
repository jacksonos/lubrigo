CREATE TABLE "account_receivable" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"balance_cents" integer NOT NULL,
	"due_date" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cash_movement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"category" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"note" text,
	"actor_id" uuid NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"client_ts" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cash_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"terminal_id" uuid NOT NULL,
	"status" text NOT NULL,
	"opening_float_cents" integer NOT NULL,
	"opened_by" uuid NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"expected" jsonb,
	"counted" jsonb,
	"difference_cents" integer,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	"sync_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_credit_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"limit_cents" integer NOT NULL,
	"term_days" integer DEFAULT 30 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_credit_line_uq" UNIQUE("customer_id")
);
--> statement-breakpoint
CREATE TABLE "document_series" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"terminal_id" uuid NOT NULL,
	"doc_type" text NOT NULL,
	"code" text NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_series_code_uq" UNIQUE("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "electronic_document" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"terminal_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"series_id" uuid NOT NULL,
	"doc_type" text NOT NULL,
	"series" text NOT NULL,
	"number" integer NOT NULL,
	"issue_ts" timestamp with time zone NOT NULL,
	"customer_doc_type" text DEFAULT 'NONE' NOT NULL,
	"customer_doc_number" text,
	"customer_name" text NOT NULL,
	"total_cents" integer NOT NULL,
	"base_cents" integer NOT NULL,
	"igv_cents" integer NOT NULL,
	"modifies_id" uuid,
	"reason" text,
	"sunat_status" text DEFAULT 'queued' NOT NULL,
	"cdr" text,
	"provider_message" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"sync_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "electronic_document_number_uq" UNIQUE("series_id","number")
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"method" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"received_cents" integer,
	"change_cents" integer DEFAULT 0 NOT NULL,
	"reference" text,
	"sync_active" boolean DEFAULT true NOT NULL,
	"client_ts" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"terminal_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"order_id" uuid,
	"customer_id" uuid,
	"gross_cents" integer NOT NULL,
	"discount_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"base_cents" integer NOT NULL,
	"igv_cents" integer NOT NULL,
	"on_credit" boolean DEFAULT false NOT NULL,
	"discount_approved_by" uuid,
	"status" text DEFAULT 'completed' NOT NULL,
	"created_by" uuid NOT NULL,
	"client_ts" timestamp with time zone NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"item_kind" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"order_item_id" uuid,
	"description" text NOT NULL,
	"qty" numeric(12, 3) NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX "account_receivable_customer_idx" ON "account_receivable" USING btree ("customer_id","status");--> statement-breakpoint
CREATE INDEX "cash_session_terminal_idx" ON "cash_session" USING btree ("terminal_id","status");--> statement-breakpoint
CREATE INDEX "document_series_terminal_idx" ON "document_series" USING btree ("terminal_id");--> statement-breakpoint
CREATE INDEX "electronic_document_status_idx" ON "electronic_document" USING btree ("sunat_status","issue_ts");--> statement-breakpoint
CREATE INDEX "electronic_document_sale_idx" ON "electronic_document" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "payment_session_idx" ON "payment" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "sale_session_idx" ON "sale" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "sale_order_idx" ON "sale" USING btree ("order_id");