ALTER TABLE "items" ADD COLUMN "label_qty" integer;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_label_qty_check" CHECK ("items"."label_qty" > 0);