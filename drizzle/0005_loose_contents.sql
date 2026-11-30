CREATE TABLE "loose_contents" (
	"location_id" uuid PRIMARY KEY NOT NULL,
	"lines" text[] DEFAULT '{}'::text[] NOT NULL,
	"rev" integer DEFAULT 0 NOT NULL,
	"lines_updated_at" timestamp with time zone,
	"suggested" text[],
	"suggested_note" text,
	"suggested_photo_id" uuid,
	"suggested_at" timestamp with time zone,
	"reading_started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loose_contents_lines_count" CHECK (cardinality("loose_contents"."lines") <= 50),
	CONSTRAINT "loose_contents_suggested_count" CHECK ("loose_contents"."suggested" is null or cardinality("loose_contents"."suggested") <= 25),
	CONSTRAINT "loose_contents_suggested_note_check" CHECK ("loose_contents"."suggested_note" is null or "loose_contents"."suggested_note" in ('too_dark', 'blurred', 'nothing_seen')),
	CONSTRAINT "loose_contents_rev_non_negative" CHECK ("loose_contents"."rev" >= 0)
);
--> statement-breakpoint
ALTER TABLE "loose_contents" ADD CONSTRAINT "loose_contents_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loose_contents" ADD CONSTRAINT "loose_contents_suggested_photo_id_photos_id_fk" FOREIGN KEY ("suggested_photo_id") REFERENCES "public"."photos"("id") ON DELETE set null ON UPDATE no action;