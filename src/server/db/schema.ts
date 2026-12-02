import "server-only";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative (not "@/") on purpose: drizzle-kit loads this file without the
// Next.js path aliases.
import {
  API_SCOPES,
  BARCODE_SOURCES,
  EXTRACTION_STATUSES,
  INTAKE_STATUSES,
  ITEM_KINDS,
  LOCATION_KINDS,
  MEDIA_TRACKING_MODES,
  MOVEMENT_REASONS,
  PHOTO_KINDS,
  PRINT_JOB_STATUSES,
  STOCK_CHECK_STATUSES,
} from "../../lib/domain";
import {
  LOOSE_LINES_MAX,
  LOOSE_NOTES,
  LOOSE_SUGGESTIONS_MAX,
} from "../../lib/loose";

/**
 * Database schema. Plain tables, indexes and constraints live here;
 * `drizzle-kit generate` turns them into SQL. Behaviour Drizzle cannot express
 * (extensions, the ledger trigger, append-only guards, the stock_drift view)
 * lives in hand-written migrations in ./drizzle, and is documented in
 * docs/architecture.md.
 *
 * Constraint and index names are explicit so errors can be mapped to domain
 * errors by name (see src/server/errors.ts).
 */

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => tstz("created_at").notNull().defaultNow();
const updatedAt = () =>
  tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** `col in ('a', 'b')` for a closed vocabulary from src/lib/domain.ts. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

// --- Accounts ---------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Always stored lower-case. */
    username: text("username").notNull().unique("users_username_key"),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("users_username_lower", sql`${t.username} = lower(${t.username})`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Hex SHA-256 of the cookie token. The token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique("sessions_token_hash_key"),
    createdAt: createdAt(),
    lastSeenAt: tstz("last_seen_at").notNull().defaultNow(),
    expiresAt: tstz("expires_at").notNull(),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("sessions_expires_at_idx").on(t.expiresAt),
    index("sessions_user_id_idx").on(t.userId),
  ],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** First 8 characters of the token body, shown in the UI to tell tokens apart. */
    prefix: text("prefix").notNull(),
    /** Hex SHA-256 of the whole token. */
    tokenHash: text("token_hash").notNull().unique("api_tokens_token_hash_key"),
    scopes: text("scopes").array().notNull(),
    lastUsedAt: tstz("last_used_at"),
    expiresAt: tstz("expires_at"),
    revokedAt: tstz("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    check("api_tokens_prefix_length", sql`char_length(${t.prefix}) = 8`),
    check(
      "api_tokens_scopes_valid",
      sql`${t.scopes} <@ ARRAY[${sql.raw(API_SCOPES.map((s) => `'${s}'`).join(", "))}]::text[] and cardinality(${t.scopes}) > 0`,
    ),
    index("api_tokens_user_id_idx").on(t.userId),
  ],
);

// --- Photos, intakes ----------------------------------------------------------
// photos, locations and items reference each other, so the cross references use
// the lazy `(): AnyPgColumn =>` form.

export const locations = pgTable(
  "locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    parentId: uuid("parent_id").references((): AnyPgColumn => locations.id, {
      onDelete: "restrict",
    }),
    kind: text("kind", { enum: LOCATION_KINDS }).notNull(),
    name: text("name").notNull(),
    sort: integer("sort").notNull().default(0),
    notes: text("notes"),
    /**
     * Grid of an organiser box (counted in compartments) or of a bin grid on a
     * drawer, shelf or other place (counted in cells of 21 mm, half a
     * Gridfinity unit): both set or both null.
     */
    gridRows: smallint("grid_rows"),
    gridCols: smallint("grid_cols"),
    /**
     * Position of a compartment in its box, or of a bin on its bin grid in
     * cells (0-based).
     */
    rowIdx: smallint("row_idx"),
    colIdx: smallint("col_idx"),
    rowSpan: smallint("row_span").notNull().default(1),
    colSpan: smallint("col_span").notNull().default(1),
    /**
     * A bin's height in Gridfinity units of 7 mm (6 is 42 mm, without the
     * stacking lip). Only a box has one; null when it is not recorded.
     */
    heightUnits: smallint("height_units"),
    photoId: uuid("photo_id").references((): AnyPgColumn => photos.id, {
      onDelete: "set null",
    }),
    archivedAt: tstz("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("locations_kind_check", oneOf(t.kind, LOCATION_KINDS)),
    check(
      "locations_grid_pair",
      sql`(${t.gridRows} is null) = (${t.gridCols} is null)`,
    ),
    check(
      "locations_grid_positive",
      sql`(${t.gridRows} is null or ${t.gridRows} >= 1) and (${t.gridCols} is null or ${t.gridCols} >= 1)`,
    ),
    check(
      "locations_compartment_cell",
      sql`${t.kind} <> 'compartment' or (${t.rowIdx} is not null and ${t.colIdx} is not null)`,
    ),
    check(
      "locations_compartment_parent",
      sql`${t.kind} <> 'compartment' or ${t.parentId} is not null`,
    ),
    check(
      "locations_row_idx_non_negative",
      sql`${t.rowIdx} is null or ${t.rowIdx} >= 0`,
    ),
    check(
      "locations_col_idx_non_negative",
      sql`${t.colIdx} is null or ${t.colIdx} >= 0`,
    ),
    check(
      "locations_span_positive",
      sql`${t.rowSpan} >= 1 and ${t.colSpan} >= 1`,
    ),
    check(
      "locations_height_units_check",
      sql`${t.heightUnits} is null or (${t.kind} = 'box' and ${t.heightUnits} between 1 and 30)`,
    ),
    index("locations_parent_id_idx").on(t.parentId),
    // Sibling names are unique case-insensitively. Two partial indexes because
    // a plain unique index treats NULL parents as all distinct.
    uniqueIndex("locations_sibling_name_uq")
      .on(t.parentId, sql`lower(${t.name})`)
      .where(sql`${t.parentId} is not null`),
    uniqueIndex("locations_root_name_uq")
      .on(sql`lower(${t.name})`)
      .where(sql`${t.parentId} is null`),
    uniqueIndex("locations_compartment_cell_uq")
      .on(t.parentId, t.rowIdx, t.colIdx)
      .where(sql`${t.rowIdx} is not null`),
  ],
);

/**
 * Loose contents (design-spec amendment 42): the short list of names a place
 * keeps without counting them, plus the reading's waiting suggestion. One row
 * per place, made by the first save or the first reading; never stock. The
 * place's photo is `locations.photo_id`. The rules the database does not hold
 * (cleaned lines, no repeats, no compartment) are in
 * src/server/services/loose-contents.ts; see docs/migrations.md.
 */
export const looseContents = pgTable(
  "loose_contents",
  {
    locationId: uuid("location_id")
      .primaryKey()
      .references(() => locations.id, { onDelete: "cascade" }),
    /** The list in the owner's order. Empty means "emptied"; the row stays so `rev` never goes back. */
    lines: text("lines").array().notNull().default(sql`'{}'::text[]`),
    /** Bumped by every change of `lines`; a save names the `rev` it started from. */
    rev: integer("rev").notNull().default(0),
    linesUpdatedAt: tstz("lines_updated_at"),
    /** The waiting suggestion of the last reading, already cleaned. Never the list, never searched. */
    suggested: text("suggested").array(),
    suggestedNote: text("suggested_note", { enum: LOOSE_NOTES }),
    /** The photo the suggestion was read from. */
    suggestedPhotoId: uuid("suggested_photo_id").references(
      (): AnyPgColumn => photos.id,
      { onDelete: "set null" },
    ),
    suggestedAt: tstz("suggested_at"),
    /** The claim of a running reading; a claim older than 3 minutes counts as gone. */
    readingStartedAt: tstz("reading_started_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "loose_contents_lines_count",
      sql`cardinality(${t.lines}) <= ${sql.raw(String(LOOSE_LINES_MAX))}`,
    ),
    check(
      "loose_contents_suggested_count",
      sql`${t.suggested} is null or cardinality(${t.suggested}) <= ${sql.raw(String(LOOSE_SUGGESTIONS_MAX))}`,
    ),
    check(
      "loose_contents_suggested_note_check",
      sql`${t.suggestedNote} is null or ${oneOf(t.suggestedNote, LOOSE_NOTES)}`,
    ),
    check("loose_contents_rev_non_negative", sql`${t.rev} >= 0`),
  ],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ITEM_KINDS }).notNull(),
    name: text("name").notNull(),
    /**
     * Size specification in its display form, e.g. "M3×5×4": the items service
     * formats it on every write (formatSpec in src/lib/spec.ts).
     */
    spec: text("spec"),
    /**
     * Lower-case, whitespace-free spec with ×, X and * mapped to x. Generated
     * by bindex_spec_norm(); src/lib/spec.ts normaliseSpec() must agree.
     */
    specNorm: text("spec_norm").generatedAlwaysAs(sql`bindex_spec_norm(spec)`),
    material: text("material"),
    category: text("category"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    unit: text("unit").notNull().default("pcs"),
    minQty: integer("min_qty"),
    /**
     * Pieces in the bag, printed on the label ("BRASS  20 PCS"). Null for parts
     * kept loose in a compartment or bin, whose labels carry no quantity.
     */
    labelQty: integer("label_qty"),
    /**
     * The owner's chosen picture (design-spec amendment 48): null lets Bindex
     * decide from the name, spec, material and kind; {"source":"none"} shows
     * none; {"source":"drawing","drawing":{…}} shows that drawing. Written and
     * read only through checkPictureChoice / readPictureChoice in
     * src/lib/picture-choice/choice.ts; a value this version cannot read is
     * read as null.
     */
    pictureChoice: jsonb("picture_choice"),
    brand: text("brand"),
    serialNo: text("serial_no"),
    notes: text("notes"),
    primaryPhotoId: uuid("primary_photo_id").references(
      (): AnyPgColumn => photos.id,
      { onDelete: "set null" },
    ),
    archivedAt: tstz("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Full-text document, 'simple' configuration (no stemming, no stop words). */
    search: tsvector("search").generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, coalesce(name, '') || ' ' || coalesce(spec, '') || ' ' || coalesce(bindex_spec_norm(spec), '') || ' ' || coalesce(material, '') || ' ' || coalesce(category, '') || ' ' || coalesce(brand, '') || ' ' || coalesce(bindex_array_text(tags), ''))`,
    ),
  },
  (t) => [
    check("items_kind_check", oneOf(t.kind, ITEM_KINDS)),
    check("items_min_qty_check", sql`${t.minQty} >= 0`),
    check("items_label_qty_check", sql`${t.labelQty} > 0`),
    index("items_search_idx").using("gin", t.search),
    index("items_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    index("items_spec_norm_idx").on(t.specNorm),
    index("items_tags_idx").using("gin", t.tags),
    index("items_kind_idx").on(t.kind),
  ],
);

/** Barcodes from an item's packets that the owner paired with it (design-spec amendment 45). */
export const itemBarcodes = pgTable(
  "item_barcodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    /** barcodeKey(text) from src/lib/barcode.ts, computed in TypeScript only. The only thing a lookup compares. */
    key: text("key").notNull(),
    /** As it was read or typed, cleaned by barcodeKey. Shown to the owner; a later change of the rule recomputes `key` from it. */
    text: text("text").notNull(),
    source: text("source", { enum: BARCODE_SOURCES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("item_barcodes_source_check", oneOf(t.source, BARCODE_SOURCES)),
    check(
      "item_barcodes_key_length",
      sql`char_length(${t.key}) between 4 and 64`,
    ),
    check(
      "item_barcodes_text_length",
      sql`char_length(${t.text}) between 1 and 200`,
    ),
    uniqueIndex("item_barcodes_item_key_uq").on(t.itemId, t.key),
    index("item_barcodes_key_idx").on(t.key),
  ],
);

export const intakes = pgTable(
  "intakes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status", { enum: INTAKE_STATUSES })
      .notNull()
      .default("draft"),
    sourceUrl: text("source_url"),
    prefill: jsonb("prefill"),
    extracted: jsonb("extracted"),
    extractionStatus: text("extraction_status", { enum: EXTRACTION_STATUSES })
      .notNull()
      .default("idle"),
    extractionError: text("extraction_error"),
    extractionStartedAt: tstz("extraction_started_at"),
    createdItemId: uuid("created_item_id").references(() => items.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("intakes_status_check", oneOf(t.status, INTAKE_STATUSES)),
    check(
      "intakes_extraction_status_check",
      oneOf(t.extractionStatus, EXTRACTION_STATUSES),
    ),
  ],
);

export const photos = pgTable(
  "photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sha256: text("sha256").notNull().unique("photos_sha256_key"),
    storageKey: text("storage_key").notNull(),
    thumbKey: text("thumb_key").notNull(),
    mime: text("mime").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull(),
    kind: text("kind", { enum: PHOTO_KINDS }).notNull().default("other"),
    itemId: uuid("item_id").references(() => items.id, {
      onDelete: "set null",
    }),
    locationId: uuid("location_id").references(() => locations.id, {
      onDelete: "set null",
    }),
    intakeId: uuid("intake_id").references(() => intakes.id, {
      onDelete: "set null",
    }),
    /** Barcodes and QR codes found in the image. */
    decoded: jsonb("decoded").notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
  },
  (t) => [
    check("photos_kind_check", oneOf(t.kind, PHOTO_KINDS)),
    index("photos_item_id_idx").on(t.itemId),
    index("photos_location_id_idx").on(t.locationId),
    index("photos_intake_id_idx").on(t.intakeId),
  ],
);

// --- Suppliers ------------------------------------------------------------------

export const supplierLinks = pgTable(
  "supplier_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    supplier: text("supplier").notNull().default("Bambu Lab"),
    productName: text("product_name"),
    productCode: text("product_code"),
    variantId: text("variant_id"),
    url: text("url").notNull(),
    packQty: integer("pack_qty"),
    /** Price in minor units (pence, cents) of `currency`. */
    priceMinor: integer("price_minor"),
    currency: char("currency", { length: 3 }),
    imageUrl: text("image_url"),
    /**
     * At most one link per item is primary (supplier_links_one_primary_uq).
     * Defaults to false so adding a further link never collides; the suppliers
     * service makes an item's first link primary.
     */
    isPrimary: boolean("is_primary").notNull().default(false),
    lastCheckedAt: tstz("last_checked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    check("supplier_links_pack_qty_check", sql`${t.packQty} > 0`),
    index("supplier_links_item_id_idx").on(t.itemId),
    index("supplier_links_product_code_idx").on(t.productCode),
    uniqueIndex("supplier_links_one_primary_uq")
      .on(t.itemId)
      .where(sql`${t.isPrimary}`),
  ],
);

export const storeProducts = pgTable(
  "store_products",
  {
    handle: text("handle").primaryKey(),
    url: text("url").notNull(),
    host: text("host").notNull(),
    title: text("title"),
    productCode: text("product_code"),
    fetchedAt: tstz("fetched_at").notNull().defaultNow(),
  },
  (t) => [
    index("store_products_handle_trgm_idx").using(
      "gin",
      t.handle.op("gin_trgm_ops"),
    ),
  ],
);

// --- Stock ----------------------------------------------------------------------

/**
 * Quantity on hand. Never written directly: insert into `stockMovements` and
 * the ledger trigger maintains this table. A row with qty 0 means "the item
 * lives here and is empty".
 */
export const stock = pgTable(
  "stock",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    qty: integer("qty").notNull().default(0),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "stock_pkey", columns: [t.itemId, t.locationId] }),
    check("stock_qty_non_negative", sql`${t.qty} >= 0`),
    index("stock_location_id_idx").on(t.locationId),
  ],
);

export const stockChecks = pgTable(
  "stock_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scopeLocationId: uuid("scope_location_id")
      .notNull()
      .references(() => locations.id),
    status: text("status", { enum: STOCK_CHECK_STATUSES })
      .notNull()
      .default("open"),
    note: text("note"),
    startedAt: tstz("started_at").notNull().defaultNow(),
    committedAt: tstz("committed_at"),
  },
  (t) => [
    check("stock_checks_status_check", oneOf(t.status, STOCK_CHECK_STATUSES)),
    uniqueIndex("stock_checks_one_open_per_scope_uq")
      .on(t.scopeLocationId)
      .where(sql`${t.status} = 'open'`),
  ],
);

export const stockCheckLines = pgTable(
  "stock_check_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkId: uuid("check_id")
      .notNull()
      .references(() => stockChecks.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    expectedQty: integer("expected_qty").notNull(),
    countedQty: integer("counted_qty"),
    countedAt: tstz("counted_at"),
  },
  (t) => [
    check("stock_check_lines_counted_check", sql`${t.countedQty} >= 0`),
    uniqueIndex("stock_check_lines_cell_uq").on(
      t.checkId,
      t.itemId,
      t.locationId,
    ),
  ],
);

/** Append-only ledger. Corrections are new rows; UPDATE and DELETE raise. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    delta: integer("delta").notNull(),
    reason: text("reason", { enum: MOVEMENT_REASONS }).notNull(),
    /** Shared by the two legs of a move between locations. */
    transferId: uuid("transfer_id"),
    stockCheckId: uuid("stock_check_id").references(() => stockChecks.id),
    note: text("note"),
    /** Who did it: "user:<id>" or "token:<id>". */
    actor: text("actor").notNull(),
    idempotencyKey: text("idempotency_key").unique(
      "stock_movements_idempotency_key_key",
    ),
    createdAt: createdAt(),
  },
  (t) => [
    check("stock_movements_delta_nonzero", sql`${t.delta} <> 0`),
    check("stock_movements_reason_check", oneOf(t.reason, MOVEMENT_REASONS)),
    index("stock_movements_item_idx").on(
      t.itemId,
      t.createdAt.desc().nullsFirst(),
    ),
    index("stock_movements_location_idx").on(
      t.locationId,
      t.createdAt.desc().nullsFirst(),
    ),
    index("stock_movements_transfer_idx").on(t.transferId),
  ],
);

/**
 * Rows where stock.qty differs from the sum of their movements. Created in a
 * hand-written migration; must always be empty.
 */
export const stockDrift = pgView("stock_drift", {
  itemId: uuid("item_id").notNull(),
  locationId: uuid("location_id").notNull(),
  stockQty: bigint("stock_qty", { mode: "number" }).notNull(),
  ledgerQty: bigint("ledger_qty", { mode: "number" }).notNull(),
}).existing();

// --- Short codes ------------------------------------------------------------------

export const publicCodes = pgTable(
  "public_codes",
  {
    code: text("code").primaryKey(),
    itemId: uuid("item_id")
      .unique("public_codes_item_id_key")
      .references(() => items.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .unique("public_codes_location_id_key")
      .references(() => locations.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("public_codes_format", sql`${t.code} ~ '^[0-9A-HJKMNP-TV-Z]{6}$'`),
    check(
      "public_codes_one_target",
      sql`num_nonnulls(${t.itemId}, ${t.locationId}) = 1`,
    ),
  ],
);

// --- Printing ---------------------------------------------------------------------

export const printers = pgTable(
  "printers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    host: text("host").notNull(),
    port: integer("port").notNull().default(9100),
    dpmm: smallint("dpmm").notNull().default(8),
    labelWidthMm: numeric("label_width_mm").notNull().default("35"),
    labelHeightMm: numeric("label_height_mm").notNull().default("15"),
    mediaTracking: text("media_tracking", { enum: MEDIA_TRACKING_MODES })
      .notNull()
      .default("gap"),
    darkness: smallint("darkness"),
    speed: smallint("speed"),
    offsetX: smallint("offset_x").notNull().default(0),
    offsetY: smallint("offset_y").notNull().default(0),
    qrYNudge: smallint("qr_y_nudge").notNull().default(0),
    qrMagnification: smallint("qr_magnification").notNull().default(3),
    glyphWidthRatio: numeric("glyph_width_ratio", { precision: 4, scale: 3 })
      .notNull()
      .default("0.560"),
    asciiFold: boolean("ascii_fold").notNull().default(true),
    useStoredFormats: boolean("use_stored_formats").notNull().default(true),
    isDefault: boolean("is_default").notNull().default(false),
    lastInfo: jsonb("last_info"),
    lastStatus: jsonb("last_status"),
    lastSeenAt: tstz("last_seen_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "printers_media_tracking_check",
      oneOf(t.mediaTracking, MEDIA_TRACKING_MODES),
    ),
    check(
      "printers_darkness_check",
      sql`${t.darkness} is null or ${t.darkness} between 0 and 30`,
    ),
    uniqueIndex("printers_one_default_uq")
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
  ],
);

export const printerFormats = pgTable(
  "printer_formats",
  {
    printerId: uuid("printer_id")
      .notNull()
      .references(() => printers.id, { onDelete: "cascade" }),
    formatName: text("format_name").notNull(),
    layoutHash: text("layout_hash").notNull(),
    installedAt: tstz("installed_at").notNull().defaultNow(),
    verifiedAt: tstz("verified_at"),
  },
  (t) => [
    primaryKey({
      name: "printer_formats_pkey",
      columns: [t.printerId, t.formatName],
    }),
  ],
);

export const labelPrintJobs = pgTable(
  "label_print_jobs",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    /** Null means the label was printed from the browser. */
    printerId: uuid("printer_id").references(() => printers.id, {
      onDelete: "set null",
    }),
    template: text("template").notNull(),
    itemId: uuid("item_id").references(() => items.id, {
      onDelete: "set null",
    }),
    locationId: uuid("location_id").references(() => locations.id, {
      onDelete: "set null",
    }),
    copies: integer("copies").notNull().default(1),
    zpl: text("zpl"),
    status: text("status", { enum: PRINT_JOB_STATUSES }).notNull(),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    requestedBy: text("requested_by"),
    createdAt: createdAt(),
    sentAt: tstz("sent_at"),
  },
  (t) => [
    check("label_print_jobs_copies_check", sql`${t.copies} between 1 and 100`),
    check("label_print_jobs_status_check", oneOf(t.status, PRINT_JOB_STATUSES)),
    index("label_print_jobs_status_created_idx").on(t.status, t.createdAt),
  ],
);

// --- Settings ---------------------------------------------------------------------

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});
