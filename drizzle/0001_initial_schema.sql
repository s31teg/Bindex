CREATE TABLE "api_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tokens_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "api_tokens_prefix_length" CHECK (char_length("api_tokens"."prefix") = 8),
	CONSTRAINT "api_tokens_scopes_valid" CHECK ("api_tokens"."scopes" <@ ARRAY['read', 'write', 'print', 'admin']::text[] and cardinality("api_tokens"."scopes") > 0)
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"source_url" text,
	"prefill" jsonb,
	"extracted" jsonb,
	"extraction_status" text DEFAULT 'idle' NOT NULL,
	"extraction_error" text,
	"extraction_started_at" timestamp with time zone,
	"created_item_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intakes_status_check" CHECK ("intakes"."status" in ('draft', 'done', 'discarded')),
	CONSTRAINT "intakes_extraction_status_check" CHECK ("intakes"."extraction_status" in ('idle', 'running', 'done', 'error'))
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"spec" text,
	"spec_norm" text GENERATED ALWAYS AS (bindex_spec_norm(spec)) STORED,
	"material" text,
	"category" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"min_qty" integer,
	"brand" text,
	"serial_no" text,
	"notes" text,
	"primary_photo_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(name, '') || ' ' || coalesce(spec, '') || ' ' || coalesce(bindex_spec_norm(spec), '') || ' ' || coalesce(material, '') || ' ' || coalesce(category, '') || ' ' || coalesce(brand, '') || ' ' || coalesce(bindex_array_text(tags), ''))) STORED,
	CONSTRAINT "items_kind_check" CHECK ("items"."kind" in ('part', 'tool')),
	CONSTRAINT "items_min_qty_check" CHECK ("items"."min_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "label_print_jobs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "label_print_jobs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"printer_id" uuid,
	"template" text NOT NULL,
	"item_id" uuid,
	"location_id" uuid,
	"copies" integer DEFAULT 1 NOT NULL,
	"zpl" text,
	"status" text NOT NULL,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"requested_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "label_print_jobs_copies_check" CHECK ("label_print_jobs"."copies" between 1 and 100),
	CONSTRAINT "label_print_jobs_status_check" CHECK ("label_print_jobs"."status" in ('pending', 'sent', 'failed', 'browser', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"grid_rows" smallint,
	"grid_cols" smallint,
	"row_idx" smallint,
	"col_idx" smallint,
	"row_span" smallint DEFAULT 1 NOT NULL,
	"col_span" smallint DEFAULT 1 NOT NULL,
	"photo_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_kind_check" CHECK ("locations"."kind" in ('room', 'cabinet', 'drawer', 'shelf', 'box', 'compartment', 'other')),
	CONSTRAINT "locations_grid_pair" CHECK (("locations"."grid_rows" is null) = ("locations"."grid_cols" is null)),
	CONSTRAINT "locations_grid_positive" CHECK (("locations"."grid_rows" is null or "locations"."grid_rows" >= 1) and ("locations"."grid_cols" is null or "locations"."grid_cols" >= 1)),
	CONSTRAINT "locations_compartment_cell" CHECK ("locations"."kind" <> 'compartment' or ("locations"."row_idx" is not null and "locations"."col_idx" is not null)),
	CONSTRAINT "locations_compartment_parent" CHECK ("locations"."kind" <> 'compartment' or "locations"."parent_id" is not null),
	CONSTRAINT "locations_row_idx_non_negative" CHECK ("locations"."row_idx" is null or "locations"."row_idx" >= 0),
	CONSTRAINT "locations_col_idx_non_negative" CHECK ("locations"."col_idx" is null or "locations"."col_idx" >= 0),
	CONSTRAINT "locations_span_positive" CHECK ("locations"."row_span" >= 1 and "locations"."col_span" >= 1)
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"thumb_key" text NOT NULL,
	"mime" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"item_id" uuid,
	"location_id" uuid,
	"intake_id" uuid,
	"decoded" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photos_sha256_key" UNIQUE("sha256"),
	CONSTRAINT "photos_kind_check" CHECK ("photos"."kind" in ('packaging', 'item', 'location', 'other'))
);
--> statement-breakpoint
CREATE TABLE "printer_formats" (
	"printer_id" uuid NOT NULL,
	"format_name" text NOT NULL,
	"layout_hash" text NOT NULL,
	"installed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	CONSTRAINT "printer_formats_pkey" PRIMARY KEY("printer_id","format_name")
);
--> statement-breakpoint
CREATE TABLE "printers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"port" integer DEFAULT 9100 NOT NULL,
	"dpmm" smallint DEFAULT 8 NOT NULL,
	"label_width_mm" numeric DEFAULT '35' NOT NULL,
	"label_height_mm" numeric DEFAULT '15' NOT NULL,
	"media_tracking" text DEFAULT 'gap' NOT NULL,
	"darkness" smallint,
	"speed" smallint,
	"offset_x" smallint DEFAULT 0 NOT NULL,
	"offset_y" smallint DEFAULT 0 NOT NULL,
	"qr_y_nudge" smallint DEFAULT 0 NOT NULL,
	"qr_magnification" smallint DEFAULT 3 NOT NULL,
	"glyph_width_ratio" numeric(4, 3) DEFAULT '0.560' NOT NULL,
	"ascii_fold" boolean DEFAULT true NOT NULL,
	"use_stored_formats" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"last_info" jsonb,
	"last_status" jsonb,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "printers_media_tracking_check" CHECK ("printers"."media_tracking" in ('gap', 'mark', 'continuous')),
	CONSTRAINT "printers_darkness_check" CHECK ("printers"."darkness" is null or "printers"."darkness" between 0 and 30)
);
--> statement-breakpoint
CREATE TABLE "public_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"item_id" uuid,
	"location_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_codes_item_id_key" UNIQUE("item_id"),
	CONSTRAINT "public_codes_location_id_key" UNIQUE("location_id"),
	CONSTRAINT "public_codes_format" CHECK ("public_codes"."code" ~ '^[0-9A-HJKMNP-TV-Z]{6}$'),
	CONSTRAINT "public_codes_one_target" CHECK (num_nonnulls("public_codes"."item_id", "public_codes"."location_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"user_agent" text,
	CONSTRAINT "sessions_token_hash_key" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "stock" (
	"item_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"qty" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_pkey" PRIMARY KEY("item_id","location_id"),
	CONSTRAINT "stock_qty_non_negative" CHECK ("stock"."qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_check_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"expected_qty" integer NOT NULL,
	"counted_qty" integer,
	"counted_at" timestamp with time zone,
	CONSTRAINT "stock_check_lines_counted_check" CHECK ("stock_check_lines"."counted_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_location_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"note" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_at" timestamp with time zone,
	CONSTRAINT "stock_checks_status_check" CHECK ("stock_checks"."status" in ('open', 'committed', 'abandoned'))
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_movements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"item_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"delta" integer NOT NULL,
	"reason" text NOT NULL,
	"transfer_id" uuid,
	"stock_check_id" uuid,
	"note" text,
	"actor" text NOT NULL,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_idempotency_key_key" UNIQUE("idempotency_key"),
	CONSTRAINT "stock_movements_delta_nonzero" CHECK ("stock_movements"."delta" <> 0),
	CONSTRAINT "stock_movements_reason_check" CHECK ("stock_movements"."reason" in ('initial', 'receive', 'consume', 'adjust', 'count', 'move'))
);
--> statement-breakpoint
CREATE TABLE "store_products" (
	"handle" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"host" text NOT NULL,
	"title" text,
	"product_code" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"supplier" text DEFAULT 'Bambu Lab' NOT NULL,
	"product_name" text,
	"product_code" text,
	"variant_id" text,
	"url" text NOT NULL,
	"pack_qty" integer,
	"price_minor" integer,
	"currency" char(3),
	"image_url" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_links_pack_qty_check" CHECK ("supplier_links"."pack_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_key" UNIQUE("username"),
	CONSTRAINT "users_username_lower" CHECK ("users"."username" = lower("users"."username"))
);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intakes" ADD CONSTRAINT "intakes_created_item_id_items_id_fk" FOREIGN KEY ("created_item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_primary_photo_id_photos_id_fk" FOREIGN KEY ("primary_photo_id") REFERENCES "public"."photos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_print_jobs" ADD CONSTRAINT "label_print_jobs_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_print_jobs" ADD CONSTRAINT "label_print_jobs_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_print_jobs" ADD CONSTRAINT "label_print_jobs_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_parent_id_locations_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_intake_id_intakes_id_fk" FOREIGN KEY ("intake_id") REFERENCES "public"."intakes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_formats" ADD CONSTRAINT "printer_formats_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_codes" ADD CONSTRAINT "public_codes_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_codes" ADD CONSTRAINT "public_codes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_check_lines" ADD CONSTRAINT "stock_check_lines_check_id_stock_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."stock_checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_check_lines" ADD CONSTRAINT "stock_check_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_check_lines" ADD CONSTRAINT "stock_check_lines_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_checks" ADD CONSTRAINT "stock_checks_scope_location_id_locations_id_fk" FOREIGN KEY ("scope_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stock_check_id_stock_checks_id_fk" FOREIGN KEY ("stock_check_id") REFERENCES "public"."stock_checks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_links" ADD CONSTRAINT "supplier_links_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_tokens_user_id_idx" ON "api_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "items_search_idx" ON "items" USING gin ("search");--> statement-breakpoint
CREATE INDEX "items_name_trgm_idx" ON "items" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "items_spec_norm_idx" ON "items" USING btree ("spec_norm");--> statement-breakpoint
CREATE INDEX "items_tags_idx" ON "items" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "items_kind_idx" ON "items" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "label_print_jobs_status_created_idx" ON "label_print_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "locations_parent_id_idx" ON "locations" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_sibling_name_uq" ON "locations" USING btree ("parent_id",lower("name")) WHERE "locations"."parent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "locations_root_name_uq" ON "locations" USING btree (lower("name")) WHERE "locations"."parent_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "locations_compartment_cell_uq" ON "locations" USING btree ("parent_id","row_idx","col_idx") WHERE "locations"."row_idx" is not null;--> statement-breakpoint
CREATE INDEX "photos_item_id_idx" ON "photos" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "photos_location_id_idx" ON "photos" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "photos_intake_id_idx" ON "photos" USING btree ("intake_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printers_one_default_uq" ON "printers" USING btree ("is_default") WHERE "printers"."is_default";--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stock_location_id_idx" ON "stock" USING btree ("location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_check_lines_cell_uq" ON "stock_check_lines" USING btree ("check_id","item_id","location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_checks_one_open_per_scope_uq" ON "stock_checks" USING btree ("scope_location_id") WHERE "stock_checks"."status" = 'open';--> statement-breakpoint
CREATE INDEX "stock_movements_item_idx" ON "stock_movements" USING btree ("item_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "stock_movements_location_idx" ON "stock_movements" USING btree ("location_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "stock_movements_transfer_idx" ON "stock_movements" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "store_products_handle_trgm_idx" ON "store_products" USING gin ("handle" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "supplier_links_item_id_idx" ON "supplier_links" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "supplier_links_product_code_idx" ON "supplier_links" USING btree ("product_code");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_links_one_primary_uq" ON "supplier_links" USING btree ("item_id") WHERE "supplier_links"."is_primary";