CREATE TABLE "item_barcodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"key" text NOT NULL,
	"text" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_barcodes_source_check" CHECK ("item_barcodes"."source" in ('scan', 'photo', 'typed', 'api')),
	CONSTRAINT "item_barcodes_key_length" CHECK (char_length("item_barcodes"."key") between 4 and 64),
	CONSTRAINT "item_barcodes_text_length" CHECK (char_length("item_barcodes"."text") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "item_barcodes" ADD CONSTRAINT "item_barcodes_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_barcodes_item_key_uq" ON "item_barcodes" USING btree ("item_id","key");--> statement-breakpoint
CREATE INDEX "item_barcodes_key_idx" ON "item_barcodes" USING btree ("key");