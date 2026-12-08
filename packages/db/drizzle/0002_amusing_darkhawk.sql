CREATE TABLE "checklist_template" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"items" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "combo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "combo_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"combo_id" uuid NOT NULL,
	"item_kind" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"qty" numeric(12, 3) DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "combo_price" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"combo_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"vehicle_type" text NOT NULL,
	"price_cents" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "combo_price_uq" UNIQUE("combo_id","branch_id","vehicle_type")
);
--> statement-breakpoint
CREATE TABLE "customer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"doc_type" text DEFAULT 'NONE' NOT NULL,
	"doc_number" text,
	"name" text NOT NULL,
	"phone" text,
	"email" text,
	"address" text,
	"whatsapp_consent" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entity_alias" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"alias_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_alias_uq" UNIQUE("entity","alias_id")
);
--> statement-breakpoint
CREATE TABLE "item_consumption" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty_base" numeric(12, 3) NOT NULL,
	"recorded_by" uuid NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"client_ts" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"collaborator_id" uuid NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"assigned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "order_assignment_uq" UNIQUE("order_id","collaborator_id")
);
--> statement-breakpoint
CREATE TABLE "order_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"object_key" text NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_status_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"reason" text,
	"sync_active" boolean DEFAULT true NOT NULL,
	"client_ts" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sku" text,
	"name" text NOT NULL,
	"brand" text,
	"category" text DEFAULT 'oil' NOT NULL,
	"base_unit" text DEFAULT 'und' NOT NULL,
	"fractionable" boolean DEFAULT false NOT NULL,
	"viscosity" text,
	"spec" text,
	"sellable" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_price" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"price_cents" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_price_uq" UNIQUE("product_id","branch_id")
);
--> statement-breakpoint
CREATE TABLE "service" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"line" text DEFAULT 'lube' NOT NULL,
	"standard_minutes" integer DEFAULT 30 NOT NULL,
	"interval_km" integer,
	"interval_days" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"code" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"customer_id" uuid,
	"bay_id" uuid,
	"status" text NOT NULL,
	"status_since" timestamp with time zone NOT NULL,
	"km" integer,
	"fuel_level" text,
	"checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"damages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"valuables" text,
	"notes" text,
	"signature_key" text,
	"standard_minutes" integer DEFAULT 0 NOT NULL,
	"tracking_token_hash" text,
	"qc_by" uuid,
	"cancel_reason" text,
	"created_by" uuid NOT NULL,
	"created_client_ts" timestamp with time zone NOT NULL,
	"ready_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"sync_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_order_token_uq" UNIQUE("tracking_token_hash")
);
--> statement-breakpoint
CREATE TABLE "service_order_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"item_kind" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"description" text NOT NULL,
	"qty" numeric(12, 3) NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"standard_minutes" integer DEFAULT 0 NOT NULL,
	"is_extra" boolean DEFAULT false NOT NULL,
	"approval" text DEFAULT 'approved' NOT NULL,
	"approval_channel" text,
	"approval_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"sync_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_price" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"vehicle_type" text NOT NULL,
	"price_cents" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_price_uq" UNIQUE("service_id","branch_id","vehicle_type")
);
--> statement-breakpoint
CREATE TABLE "service_recipe" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty_base" numeric(12, 3) NOT NULL,
	CONSTRAINT "service_recipe_uq" UNIQUE("service_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "vehicle" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plate" text NOT NULL,
	"vehicle_type" text NOT NULL,
	"make" text,
	"model" text,
	"year" integer,
	"engine" text,
	"vin" text,
	"color" text,
	"last_km" integer,
	"next_service_km" integer,
	"next_service_date" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_plate_uq" UNIQUE("tenant_id","plate")
);
--> statement-breakpoint
CREATE TABLE "vehicle_driver" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"is_owner" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_driver_uq" UNIQUE("vehicle_id","customer_id")
);
--> statement-breakpoint
CREATE INDEX "customer_doc_idx" ON "customer" USING btree ("tenant_id","doc_number");--> statement-breakpoint
CREATE INDEX "order_status_event_order_idx" ON "order_status_event" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "service_order_branch_idx" ON "service_order" USING btree ("branch_id","status");--> statement-breakpoint
CREATE INDEX "service_order_vehicle_idx" ON "service_order" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "service_order_item_order_idx" ON "service_order_item" USING btree ("order_id");