import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  barcodeKey,
  barcodeRefusalText,
  ITEM_BARCODES_MAX,
} from "@/lib/barcode";
import type { CategoryFact } from "@/lib/category-chips";
import { parseCode } from "@/lib/codes";
import { type BarcodeSource, ITEM_KINDS, type ItemKind } from "@/lib/domain";
import {
  type PictureChoice,
  readPictureChoice,
} from "@/lib/picture-choice/choice";
import { pictureChoiceSchema } from "@/lib/picture-choice/schema";
import {
  cleanLine,
  formatSpec,
  looseSpecKey as looseSpecKeyOf,
  normaliseSpec,
  parseThreadSize,
  THREAD_SIZE_PATTERN,
} from "@/lib/spec";
import { type StockState, stockState } from "@/lib/stock-state";
import {
  items,
  photos,
  stock,
  stockMovements,
  supplierLinks,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  NotFoundError,
  translateDbError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { barcodesOf, type ItemBarcode, rememberBarcode } from "./barcodes";
import { allocateCode, getCodeFor, resolveCode } from "./codes";
import { isLowSql, minQtyInForceSql } from "./minimum";
import { sizeKey, sizeKeyParam } from "./size-order";
import {
  assertActiveLocation,
  isUuid,
  listMovements,
  locationInfo,
  type MovementView,
  rowsOf,
  translateServiceError,
} from "./stock";
import {
  addSupplierLink,
  type SupplierLink,
  supplierLinkInputSchema,
} from "./suppliers";

// --- Input schemas ---------------------------------------------------------------------

const text = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();

const tagList = z
  .array(z.string().trim().min(1).max(60))
  .max(50)
  .transform((tags) => [...new Set(tags)]);

const itemFields = {
  kind: z.enum(ITEM_KINDS),
  name: z
    .string()
    .transform(cleanLine)
    .pipe(z.string().min(1, "name is required").max(200)),
  /**
   * Stored in its display form whoever writes it (a form, the REST API or an
   * MCP tool): "M3 x 5 x 4" is kept as "M3×5×4".
   */
  spec: z
    .string()
    .nullable()
    .transform((value) => (value === null ? null : cleanLine(value)))
    .pipe(text(200))
    .transform((value) => (value === null ? null : formatSpec(value))),
  material: text(200),
  category: text(200),
  tags: tagList,
  unit: z.string().trim().min(1).max(30),
  minQty: z.number().int().min(0).max(1_000_000_000).nullable(),
  /** Pieces in the bag, printed on the label. Only for bagged parts. */
  labelQty: z.number().int().min(1).max(1_000_000_000).nullable(),
  brand: text(200),
  serialNo: text(200),
  notes: text(5000),
  /** The owner's chosen picture: null lets Bindex decide (design-spec amendment 48). */
  pictureChoice: pictureChoiceSchema,
};

export const createItemInputSchema = z.object({
  kind: itemFields.kind,
  name: itemFields.name,
  spec: itemFields.spec.optional(),
  material: itemFields.material.optional(),
  category: itemFields.category.optional(),
  tags: itemFields.tags.optional(),
  unit: itemFields.unit.optional(),
  minQty: itemFields.minQty.optional(),
  labelQty: itemFields.labelQty.optional(),
  pictureChoice: itemFields.pictureChoice.optional(),
  brand: itemFields.brand.optional(),
  serialNo: itemFields.serialNo.optional(),
  notes: itemFields.notes.optional(),
  /** Where it lives and how many are there now (0 means "lives here, empty"). */
  placement: z
    .object({
      locationId: z.string().uuid(),
      quantity: z.number().int().min(0).max(1_000_000_000),
    })
    .optional(),
  supplier: supplierLinkInputSchema.optional(),
});
export type CreateItemInput = z.input<typeof createItemInputSchema>;

export const updateItemInputSchema = z.object({
  kind: itemFields.kind.optional(),
  name: itemFields.name.optional(),
  spec: itemFields.spec.optional(),
  material: itemFields.material.optional(),
  category: itemFields.category.optional(),
  tags: itemFields.tags.optional(),
  unit: itemFields.unit.optional(),
  minQty: itemFields.minQty.optional(),
  labelQty: itemFields.labelQty.optional(),
  pictureChoice: itemFields.pictureChoice.optional(),
  brand: itemFields.brand.optional(),
  serialNo: itemFields.serialNo.optional(),
  notes: itemFields.notes.optional(),
});
export type UpdateItemInput = z.input<typeof updateItemInputSchema>;

/** What only a part may carry: a label quantity and a chosen picture. */
export function refusePartOnlyOnTool(data: {
  kind: ItemKind;
  labelQty?: number | null;
  pictureChoice?: PictureChoice | null;
}): void {
  if (data.kind !== "tool") return;
  if (data.labelQty != null) {
    throw new ValidationError("Only parts carry a label quantity", {
      details: { field: "labelQty" },
    });
  }
  if (data.pictureChoice != null) {
    throw new ValidationError("Only parts have a chosen picture", {
      details: { field: "pictureChoice" },
    });
  }
}

function parseWith<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationFromZod(parsed.error);
  return parsed.data;
}

// --- Item detail -------------------------------------------------------------------------

export type ItemStockRow = {
  locationId: string;
  /** Formatted path from the root, e.g. "Garage / Cabinet / Box 01 / B2". */
  path: string;
  code: string | null;
  quantity: number;
};

export type ItemDetail = {
  id: string;
  code: string | null;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  tags: string[];
  unit: string;
  minQty: number | null;
  /**
   * The minimum the state is judged on: `minQty`, or for a part with none the
   * default minimum when one is set. Never written.
   */
  minQtyInForce: number | null;
  labelQty: number | null;
  /** The owner's chosen picture; null lets Bindex decide (design-spec amendment 48). Always null for a tool. */
  pictureChoice: PictureChoice | null;
  brand: string | null;
  serialNo: string | null;
  notes: string | null;
  primaryPhotoId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Total across every location. */
  quantity: number;
  state: StockState;
  /** One row per location, most stock first. */
  stock: ItemStockRow[];
  /** Primary first. */
  supplierLinks: SupplierLink[];
  /** Photo ids, the primary photo first. */
  photos: string[];
  /** The 10 most recent movements, newest first. */
  recentMovements: MovementView[];
  /** Barcodes the owner paired with this item (amendment 45), oldest first. */
  barcodes: Omit<ItemBarcode, "alsoOn" | "itemId">[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A row id that is not a UUID can match nothing; fail as "not found" instead of a database error. */
function requireItemId(itemId: string): void {
  if (!isUuid(itemId)) {
    throw new NotFoundError("Item not found", { details: { item: itemId } });
  }
}

/**
 * Every place that holds each of the items (a row at 0 means "lives here,
 * empty"), most stock first, in one pair of queries.
 */
export async function stockPlacesFor(
  db: Database,
  itemIds: readonly string[],
): Promise<Map<string, ItemStockRow[]>> {
  const ids = [...new Set(itemIds.filter((id) => isUuid(id)))];
  const result = new Map<string, ItemStockRow[]>();
  if (ids.length === 0) return result;
  const rows = await db
    .select({
      itemId: stock.itemId,
      locationId: stock.locationId,
      qty: stock.qty,
    })
    .from(stock)
    .where(inArray(stock.itemId, ids))
    .orderBy(desc(stock.qty), asc(stock.locationId));
  const infos = await locationInfo(
    db,
    rows.map((r) => r.locationId),
  );
  for (const r of rows) {
    const list = result.get(r.itemId) ?? [];
    list.push({
      locationId: r.locationId,
      path: infos.get(r.locationId)?.path ?? "?",
      code: infos.get(r.locationId)?.code ?? null,
      quantity: r.qty,
    });
    result.set(r.itemId, list);
  }
  return result;
}

/** Resolves a row id or a short code (as typed on a label) to an item id. */
export async function resolveItemId(
  db: Database,
  idOrCode: string,
): Promise<string | null> {
  const input = idOrCode.trim();
  if (UUID.test(input)) {
    const [row] = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, input.toLowerCase()));
    return row?.id ?? null;
  }
  if (!parseCode(input)) return null;
  const resolved = await resolveCode(db, input);
  return resolved?.type === "item" ? resolved.itemId : null;
}

/** The full item, or null when the id or code matches nothing. */
export async function findItem(
  db: Database,
  idOrCode: string,
): Promise<ItemDetail | null> {
  const id = await resolveItemId(db, idOrCode);
  if (!id) return null;
  const [found] = await db
    .select({
      row: items,
      minQtyInForce: sql<
        number | null
      >`${minQtyInForceSql(items.kind, items.minQty)}`,
      // The column as the driver hands it back: the jsonb column's own mapping
      // would parse a JSON string a second time, and a double-encoded value must
      // read as "Bindex decides", as it does in the searches.
      pictureChoice: sql<unknown>`${items.pictureChoice}`,
    })
    .from(items)
    .where(eq(items.id, id));
  if (!found) return null;
  const { row } = found;
  const minQtyInForce =
    found.minQtyInForce === null ? null : Number(found.minQtyInForce);

  const stockRows = await db
    .select({ locationId: stock.locationId, qty: stock.qty })
    .from(stock)
    .where(eq(stock.itemId, id))
    .orderBy(desc(stock.qty), asc(stock.locationId));
  const infos = await locationInfo(
    db,
    stockRows.map((r) => r.locationId),
  );
  const stockList = stockRows.map((r) => ({
    locationId: r.locationId,
    path: infos.get(r.locationId)?.path ?? "?",
    code: infos.get(r.locationId)?.code ?? null,
    quantity: r.qty,
  }));
  const quantity = stockList.reduce((sum, r) => sum + r.quantity, 0);

  const links = await db
    .select()
    .from(supplierLinks)
    .where(eq(supplierLinks.itemId, id))
    .orderBy(
      desc(supplierLinks.isPrimary),
      asc(supplierLinks.createdAt),
      asc(supplierLinks.id),
    );
  const photoRows = await db
    .select({ id: photos.id })
    .from(photos)
    .where(eq(photos.itemId, id))
    .orderBy(
      desc(sql`coalesce(${photos.id} = ${row.primaryPhotoId}, false)`),
      asc(photos.createdAt),
      asc(photos.id),
    );
  const { movements } = await listMovements(db, { itemId: id, limit: 10 });
  const remembered = (await barcodesOf(db, [id])).get(id) ?? [];

  return {
    id: row.id,
    code: await getCodeFor(db, { itemId: id }),
    kind: row.kind,
    name: row.name,
    spec: row.spec,
    material: row.material,
    category: row.category,
    tags: row.tags,
    unit: row.unit,
    minQty: row.minQty,
    minQtyInForce,
    labelQty: row.labelQty,
    pictureChoice:
      row.kind === "tool" ? null : readPictureChoice(found.pictureChoice),
    brand: row.brand,
    serialNo: row.serialNo,
    notes: row.notes,
    primaryPhotoId: row.primaryPhotoId,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    quantity,
    state: stockState(quantity, minQtyInForce),
    stock: stockList,
    supplierLinks: links,
    photos: photoRows.map((p) => p.id),
    recentMovements: movements,
    barcodes: remembered.map((b) => ({
      id: b.id,
      text: b.text,
      key: b.key,
      gtin: b.gtin,
      source: b.source,
      createdAt: b.createdAt,
    })),
  };
}

/** Like `findItem` but throws NotFoundError. */
export async function getItem(
  db: Database,
  idOrCode: string,
): Promise<ItemDetail> {
  const item = await findItem(db, idOrCode);
  if (!item) {
    throw new NotFoundError("Item not found", { details: { item: idOrCode } });
  }
  return item;
}

// --- Create, update, archive, delete -------------------------------------------------------

/**
 * Creates an item, allocates its short code and, optionally, its first
 * placement (a stock row, plus an "initial" movement when the quantity is
 * above 0) and supplier link, all in one transaction.
 */
export async function createItem(
  db: Database,
  input: CreateItemInput,
  actor: string,
  options: {
    /** Barcodes to remember with the new item (the by-hand form opened from Put away); at most 20. */
    barcodes?: readonly string[];
    barcodeSource?: BarcodeSource;
  } = {},
): Promise<ItemDetail> {
  const data = parseWith(createItemInputSchema, input);
  refusePartOnlyOnTool(data);
  const barcodes = checkedBarcodes(options.barcodes ?? []);
  const source = options.barcodeSource ?? "scan";
  const id = await db
    .transaction(async (tx) => {
      const { id: itemId } = await insertItem(tx, data, actor);
      for (const text of barcodes) {
        await rememberBarcode(tx, { itemId, text, source });
      }
      return itemId;
    })
    .catch((error) => {
      throw translateServiceError(error);
    });
  return getItem(db, id);
}

/**
 * The texts to remember with a new item: each must be a barcode (the first
 * that is not refuses the whole create), and two forms of one barcode are one.
 */
function checkedBarcodes(texts: readonly string[]): string[] {
  if (texts.length > ITEM_BARCODES_MAX) {
    throw new ValidationError(
      `An item keeps at most ${ITEM_BARCODES_MAX} barcodes.`,
      { details: { field: "barcodes", limit: ITEM_BARCODES_MAX } },
    );
  }
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const [index, text] of texts.entries()) {
    const parsed = barcodeKey(text);
    if (!parsed.ok) {
      throw new ValidationError(barcodeRefusalText(parsed.reason), {
        details: { field: "barcodes", index, reason: parsed.reason },
      });
    }
    if (seen.has(parsed.key)) continue;
    seen.add(parsed.key);
    kept.push(text);
  }
  return kept;
}

/**
 * The body of `createItem`'s transaction, for services that make several
 * items in their own transaction: the row, its short code, its first
 * placement and its supplier link. It does not parse (`data` is the output of
 * `createItemInputSchema`) and it does not translate database errors.
 */
export async function insertItem(
  tx: Database,
  data: z.output<typeof createItemInputSchema>,
  actor: string,
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(items)
    .values({
      kind: data.kind,
      name: data.name,
      spec: data.spec ?? null,
      material: data.material ?? null,
      category: data.category ?? null,
      ...(data.tags !== undefined ? { tags: data.tags } : {}),
      ...(data.unit !== undefined ? { unit: data.unit } : {}),
      minQty: data.minQty ?? null,
      labelQty: data.labelQty ?? null,
      pictureChoice: data.pictureChoice ?? null,
      brand: data.brand ?? null,
      serialNo: data.serialNo ?? null,
      notes: data.notes ?? null,
    })
    .returning({ id: items.id });
  if (!row) throw new Error("insert returned no row");
  await allocateCode(tx, { itemId: row.id });

  if (data.placement) {
    const { locationId, quantity } = data.placement;
    // Exists, and neither it nor an ancestor is archived.
    await assertActiveLocation(tx, locationId);
    if (quantity > 0) {
      await tx.insert(stockMovements).values({
        itemId: row.id,
        locationId,
        delta: quantity,
        reason: "initial",
        actor,
      });
    } else {
      await tx.insert(stock).values({ itemId: row.id, locationId, qty: 0 });
    }
  }
  if (data.supplier) {
    await addSupplierLink(tx, row.id, data.supplier);
  }
  return { id: row.id };
}

export async function updateItem(
  db: Database,
  itemId: string,
  patch: UpdateItemInput,
): Promise<ItemDetail> {
  requireItemId(itemId);
  const data = parseWith(updateItemInputSchema, patch);
  const values: Partial<typeof items.$inferInsert> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      (values as Record<string, unknown>)[key] = value;
    }
  }
  const [current] = await db
    .select({ kind: items.kind, labelQty: items.labelQty })
    .from(items)
    .where(eq(items.id, itemId));
  if (!current) {
    throw new NotFoundError("Item not found", { details: { item: itemId } });
  }
  if (Object.keys(values).length > 0) {
    const kind = values.kind ?? current.kind;
    const labelQty =
      values.labelQty !== undefined ? values.labelQty : current.labelQty;
    refusePartOnlyOnTool({
      kind,
      labelQty,
      pictureChoice: values.pictureChoice as PictureChoice | null | undefined,
    });
    // A part made a tool loses its choice, and any update of a tool clears a
    // value an older image left behind. A tool made a part again starts with
    // no choice, so a value an older image left on the tool never comes back.
    if (kind === "tool") values.pictureChoice = null;
    else if (current.kind === "tool" && values.pictureChoice === undefined) {
      values.pictureChoice = null;
    }
    try {
      await db.update(items).set(values).where(eq(items.id, itemId));
    } catch (error) {
      throw translateDbError(error);
    }
  }
  return getItem(db, itemId);
}

/** Hides an item from searches. The ledger and stock are untouched. */
export async function archiveItem(
  db: Database,
  itemId: string,
): Promise<ItemDetail> {
  requireItemId(itemId);
  const found = await db
    .update(items)
    .set({ archivedAt: sql`coalesce(${items.archivedAt}, now())` })
    .where(eq(items.id, itemId))
    .returning({ id: items.id });
  if (found.length === 0) {
    throw new NotFoundError("Item not found", { details: { item: itemId } });
  }
  return getItem(db, itemId);
}

export async function unarchiveItem(
  db: Database,
  itemId: string,
): Promise<ItemDetail> {
  requireItemId(itemId);
  const found = await db
    .update(items)
    .set({ archivedAt: null })
    .where(eq(items.id, itemId))
    .returning({ id: items.id });
  if (found.length === 0) {
    throw new NotFoundError("Item not found", { details: { item: itemId } });
  }
  return getItem(db, itemId);
}

/** Deletes an item that has no ledger history; archive anything else. */
export async function deleteItem(db: Database, itemId: string): Promise<void> {
  requireItemId(itemId);
  await db
    .transaction(async (tx) => {
      const found = await tx
        .select({ id: items.id })
        .from(items)
        .where(eq(items.id, itemId))
        .for("update");
      if (found.length === 0) {
        throw new NotFoundError("Item not found", {
          details: { item: itemId },
        });
      }
      const [history] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(stockMovements)
        .where(eq(stockMovements.itemId, itemId));
      if ((history?.n ?? 0) > 0) {
        throw new ConflictError(
          "This item has stock history and cannot be deleted; archive it instead",
          { details: { item: itemId, movements: history?.n } },
        );
      }
      // Rows meaning "lives here, empty"; the item's code and supplier links
      // go with it (cascade).
      await tx.delete(stock).where(and(eq(stock.itemId, itemId)));
      await tx.delete(items).where(eq(items.id, itemId));
    })
    .catch((error) => {
      throw translateDbError(error);
    });
}

// --- Search -------------------------------------------------------------------------------------

export const MATCH_KINDS = [
  "code",
  "product_code",
  "barcode",
  "spec",
  "text",
  "similar",
] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

const TIER_MATCH: Record<number, MatchKind> = {
  1: "code",
  2: "product_code",
  3: "spec",
  4: "text",
  5: "similar",
};

export type ItemSummary = {
  id: string;
  code: string | null;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  tags: string[];
  unit: string;
  minQty: number | null;
  /** The minimum `state` is judged on (see ItemDetail). */
  minQtyInForce: number | null;
  labelQty: number | null;
  /** The owner's chosen picture; null lets Bindex decide (design-spec amendment 48). Always null for a tool. */
  pictureChoice: PictureChoice | null;
  brand: string | null;
  archived: boolean;
  /** Total across every location. */
  quantity: number;
  state: StockState;
  /** The place holding the most of it (or its only home). */
  locationId: string | null;
  locationPath: string | null;
  /** Product code of the primary supplier link. */
  productCode: string | null;
  primaryPhotoId: string | null;
  /** Which ranking rule matched; null when no query was given. */
  match: MatchKind | null;
};

export type SearchItemsInput = {
  query?: string;
  kind?: ItemKind;
  /** Matches the location and everything beneath it. */
  locationId?: string;
  state?: "low" | "out" | "ok";
  /** A metric thread size as `threadSize` gives it ("M3", "M2.5"): items whose spec starts with it. */
  size?: string;
  includeArchived?: boolean;
  /**
   * Only these items (the ids that are UUIDs; an empty list, or none that
   * are, matches nothing). It narrows the page and the total alike and does
   * not lift the cap of 100 rows a page: follow the cursor.
   */
  within?: readonly string[];
  /** Default 30, at most 100. */
  limit?: number;
  cursor?: string;
};

export type SearchItemsResult = {
  items: ItemSummary[];
  nextCursor: string | null;
  /** Every match, ignoring the cursor and limit. */
  total: number;
};

type SearchRow = {
  id: string;
  code: string | null;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  tags: string[] | string;
  unit: string;
  min_qty: number | null;
  min_in_force: number | null;
  label_qty: number | null;
  picture_choice: unknown;
  brand: string | null;
  archived: boolean;
  qty: number;
  tier: number;
  hit_bc: boolean;
  neg_score: string;
  name_key: string;
  size_key: string;
  total: number;
  location_id: string | null;
  path: string | null;
  product_code: string | null;
  photo_id: string | null;
};

/**
 * Spellings a plain word may take in the other number: "screws" also means
 * "screw", "boxes" "box", "batteries" "battery". Words with digits, short
 * words and words ending in -ss, -us or -is are left alone.
 */
export function singularForms(word: string): string[] {
  if (word.length < 4 || /\d/.test(word) || !/[a-z]s$/u.test(word)) return [];
  if (/(ss|us|is)$/u.test(word)) return [];
  const forms: string[] = [];
  if (word.endsWith("ies") && word.length > 4) {
    forms.push(`${word.slice(0, -3)}y`);
  }
  if (/(ch|sh|x|z|ss)es$/u.test(word)) forms.push(word.slice(0, -2));
  forms.push(word.slice(0, -1));
  return forms;
}

/**
 * Terms for to_tsquery: every word must match, the last one as a prefix. A
 * word that looks plural also matches its singular, so "M3 screws" finds the
 * items that say "screw".
 */
export function toTsQuery(query: string): string | null {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}.]+/u)
    .map((word) => word.replace(/^\.+|\.+$/g, ""))
    .filter((word) => word.length > 0);
  if (words.length === 0) return null;
  return words
    .map((word, index) => {
      const last = index === words.length - 1;
      const forms = singularForms(word);
      if (forms.length === 0) return last ? `'${word}':*` : `'${word}'`;
      if (last) {
        // A form that starts another one is covered by it as a prefix.
        const prefixes = forms.filter(
          (f) => !forms.some((o) => o !== f && f.startsWith(o)),
        );
        const terms = prefixes.map((f) => `'${f}':*`);
        return terms.length === 1 ? (terms[0] ?? "") : `(${terms.join(" | ")})`;
      }
      return `(${[word, ...forms].map((f) => `'${f}'`).join(" | ")})`;
    })
    .join(" & ");
}

/**
 * Thread-size tokens in a query ("m3" in "M3 screws" or "m3x8"). An item whose
 * own spec starts with a different one ("m4×10") is not "similar" to it.
 */
export function queryThreadTokens(query: string): string[] {
  const found = new Set<string>();
  for (const word of query.toLowerCase().split(/[\s,;]+/u)) {
    const match = /^([a-z]{1,2}\d+(?:\.\d+)?)(?=x|×|\*|$)/u.exec(word);
    if (match?.[1]) found.add(match[1]);
  }
  return [...found];
}

function encodeCursor(row: SearchRow): string {
  return Buffer.from(
    JSON.stringify([
      row.tier,
      row.neg_score,
      row.name_key,
      row.size_key,
      row.id,
    ]),
  ).toString("base64url");
}

function decodeCursor(cursor: string) {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (
      Array.isArray(value) &&
      value.length === 5 &&
      Number.isInteger(value[0]) &&
      typeof value[1] === "string" &&
      /^-?\d+(\.\d+)?$/.test(value[1]) &&
      typeof value[2] === "string" &&
      typeof value[3] === "string" &&
      typeof value[4] === "string" &&
      UUID.test(value[4])
    ) {
      return {
        tier: value[0] as number,
        negScore: value[1],
        nameKey: value[2],
        sizeKey: value[3],
        id: value[4],
      };
    }
  } catch {
    // fall through
  }
  throw new ValidationError("Invalid cursor");
}

/** Whole-name trigram similarity needed for a "similar" match. */
const SIMILARITY_MIN = 0.3;
/** Strict word similarity needed for a one-word query to "similar"-match a longer name. */
const WORD_SIMILARITY_MIN = 0.35;
/** The same for a query of several words (pg_trgm's own default). */
const WORDS_SIMILARITY_MIN = 0.6;

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

/**
 * Items, ranked when a query is given: (1) exact short code, (2) exact supplier
 * product code, (3) exact normalised spec, (4) full-text match with prefix
 * matching on the last word, (5) trigram similarity on the name. Within a rule
 * the better text rank or similarity comes first, then name, then, for items
 * that share a name, size (`sizeKey`: 3x6, 3x8, 3x10; M2, M2.5, M3, M10; no
 * size last), then id. Without a query the order is by name and size. One SQL
 * statement per call.
 */
export async function searchItems(
  db: Database,
  input: SearchItemsInput = {},
): Promise<SearchItemsResult> {
  return runSearch(db, input);
}

/**
 * Summaries for specific items (same shape as search results), by name. Not
 * capped at one page: the caller names the ids, so every one that exists comes
 * back. Ids that are not UUIDs match nothing.
 */
export async function getItemSummaries(
  db: Database,
  ids: readonly string[],
): Promise<ItemSummary[]> {
  const unique = [...new Set(ids.filter((id) => isUuid(id)))];
  if (unique.length === 0) return [];
  const { items: found } = await runSearch(db, {
    includeArchived: true,
    limit: unique.length,
    ids: unique,
  });
  return found;
}

/** One row of the facts statement. */
type FactRow = {
  id: string;
  code: string | null;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  qty: string;
  min_qty: number | null;
  min_in_force: number | null;
  size: string | null;
};

/**
 * The `within` filter: the ids that are UUIDs, as one text parameter cast in
 * SQL. None left matches nothing (unlike `ids`, where an empty list is no
 * filter).
 */
function withinFilter(ids: readonly string[]) {
  const valid = ids.filter((id) => isUuid(id));
  if (valid.length === 0) return sql`false`;
  return sql`s.id = any(${`{${valid.join(",")}}`}::uuid[])`;
}

async function runSearch(
  db: Database,
  input: SearchItemsInput & {
    ids?: readonly string[];
    sizes?: boolean;
    facts?: boolean;
  },
): Promise<SearchItemsResult & { sizes?: SizeCount[]; facts?: FactRow[] }> {
  const limit = input.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ValidationError("limit must be a whole number of 1 or more");
  }
  // Looking up named ids is bounded by the caller, not by the page size.
  const size = input.ids ? limit : Math.min(limit, MAX_LIMIT);
  if (input.locationId !== undefined && !isUuid(input.locationId)) {
    throw new ValidationError("locationId must be a valid id", {
      details: { field: "locationId" },
    });
  }
  if (input.kind !== undefined && !ITEM_KINDS.includes(input.kind)) {
    throw new ValidationError("kind must be part or tool");
  }
  if (
    input.state !== undefined &&
    !["low", "out", "ok"].includes(input.state)
  ) {
    throw new ValidationError("state must be low, out or ok");
  }
  const thread = input.size === undefined ? null : parseThreadSize(input.size);
  if (input.size !== undefined && thread === null) {
    throw new ValidationError("size must be a metric thread such as M3");
  }
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;

  const query = input.query?.trim() ?? "";
  const hasQuery = query.length > 0;
  const code = hasQuery ? parseCode(query) : null;
  // The same barcode is the same key (src/lib/barcode.ts), computed here, never in SQL.
  const barcode = hasQuery ? barcodeKey(query) : null;
  const specKey = hasQuery ? normaliseSpec(query) : "";
  const looseSpecKey = hasQuery ? looseSpecKeyOf(query) : "";
  const threads = hasQuery ? queryThreadTokens(query) : [];
  // An item whose spec starts with another thread size ("m4×10" for "M3 ...")
  // is a different part, however alike the names read.
  const contradictsThread =
    threads.length > 0
      ? sql`(substring(i.spec_norm from '^([a-z]{1,2}[0-9]+(?:[.][0-9]+)?)(?:x|$)') is not null
          and substring(i.spec_norm from '^([a-z]{1,2}[0-9]+(?:[.][0-9]+)?)(?:x|$)') not in (${sql.join(
            threads.map((t) => sql`${t}`),
            sql`, `,
          )}))`
      : sql`false`;
  const tsq = hasQuery ? toTsQuery(query) : null;
  const wordMatch = /\s/.test(query)
    ? sql`word_similarity(${query}, i.name) >= ${WORDS_SIMILARITY_MIN}::real`
    : sql`strict_word_similarity(${query}, i.name) >= ${WORD_SIMILARITY_MIN}::real`;

  // Per-rule flags and ranks, computed once per item.
  const flags = hasQuery
    ? [
        code ? sql`(pc.code = ${code})` : sql`false`,
        sql`exists (select 1 from supplier_links sl where sl.item_id = i.id and upper(sl.product_code) = ${query.toUpperCase()})`,
        // "608 2rs" finds "608-2RS": space, hyphen and slash are one separator.
        specKey
          ? sql`(i.spec_norm = ${specKey} or regexp_replace(i.spec_norm, '[-/]', '', 'g') = ${looseSpecKey})`
          : sql`false`,
        tsq ? sql`(i.search @@ to_tsquery('simple', ${tsq}))` : sql`false`,
        // Explicit cut-offs rather than the % and <% operators, whose default
        // thresholds (0.3 and 0.6) miss a typo inside one word of a longer
        // name ("insrt" scores 0.5 against "Heat-set insert"). A one-word query
        // is compared with the best word of the name at a lower bar, using the
        // strict form so that a prefix like "heat" does not match "Hex Nut"
        // on its first two trigrams; several words must agree more closely, or
        // "brass nut" would match every name ending in "nut".
        sql`((similarity(i.name, ${query}) >= ${SIMILARITY_MIN}::real or ${wordMatch}) and not ${contradictsThread})`,
        barcode?.ok
          ? sql`exists (select 1 from item_barcodes bc where bc.item_id = i.id and bc.key = ${barcode.key})`
          : sql`false`,
      ]
    : [sql`false`, sql`false`, sql`false`, sql`false`, sql`false`, sql`false`];
  const rankFts = tsq
    ? sql`ts_rank(i.search, to_tsquery('simple', ${tsq}))::numeric`
    : sql`0::numeric`;
  const rankSim = hasQuery
    ? sql`greatest(similarity(i.name, ${query}), word_similarity(${query}, i.name))::numeric`
    : sql`0::numeric`;

  const filters = [
    hasQuery ? sql`s.tier is not null` : undefined,
    input.includeArchived ? undefined : sql`not s.archived`,
    input.kind ? sql`s.kind = ${input.kind}` : undefined,
    thread ? sql`s.thread = ${thread.slice(1)}::numeric` : undefined,
    input.locationId
      ? sql`exists (select 1 from stock sx where sx.item_id = s.id and sx.location_id in (select id from subtree))`
      : undefined,
    input.state === "out" ? sql`s.qty = 0` : undefined,
    input.state === "low"
      ? isLowSql(sql`s.qty`, sql`s.min_in_force`)
      : undefined,
    input.state === "ok"
      ? sql`(s.qty > 0 and (s.min_in_force is null or s.qty > s.min_in_force))`
      : undefined,
    input.ids && input.ids.length > 0
      ? sql`s.id in (${sql.join(
          input.ids.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : undefined,
    input.within === undefined ? undefined : withinFilter(input.within),
  ].filter((f) => f !== undefined);

  const subtree = input.locationId
    ? sql`subtree as (
        select id from locations where id = ${input.locationId}
        union all
        select l.id from locations l join subtree t on l.parent_id = t.id
      ),`
    : sql``;
  // The order is tier, score, name, size, id. The size key is worked out only
  // for the rows that can be on this page: those whose tier, score and name
  // come no later than the row after the page's last (`bound`), so a list of
  // thousands costs one key per row shown, not one per item.
  const rank = sql`(c.tier, c.neg_score, c.name_key)`;
  const cursorRank = cursor
    ? sql`(${cursor.tier}::int, ${cursor.negScore}::numeric, ${cursor.nameKey}::text)`
    : null;
  const cursorFilter = cursor
    ? sql`where (c.tier, c.neg_score, c.name_key, c.size_key, c.id) > (${cursor.tier}::int, ${cursor.negScore}::numeric, ${cursor.nameKey}::text, ${sizeKeyParam(cursor.sizeKey)}, ${cursor.id}::uuid)`
    : sql``;

  const ctes = sql`
    with recursive
    ${subtree}
    qty as (
      select item_id, sum(qty)::bigint as qty from stock group by item_id
    ),
    base as (
      select i.id, i.kind, i.name, lower(i.name) as name_key, i.spec, i.spec_norm, i.material,
             i.category, i.tags, i.unit, i.min_qty,
             ${minQtyInForceSql(sql`i.kind`, sql`i.min_qty`)} as min_in_force,
             i.label_qty, i.picture_choice, i.brand,
             (i.archived_at is not null) as archived,
             coalesce(q.qty, 0) as qty,
             pc.code as code,
             coalesce(i.primary_photo_id, (
               select ph.id from photos ph where ph.item_id = i.id
               order by ph.created_at, ph.id limit 1
             )) as photo_id,
             ${flags[0]} as hit_code, ${flags[1]} as hit_pc, ${flags[2]} as hit_spec,
             ${flags[3]} as hit_fts, ${flags[4]} as hit_sim, ${flags[5]} as hit_bc,
             ${rankFts} as rank_fts, ${rankSim} as rank_sim,
             nullif(trim_scale(substring(i.spec_norm from ${THREAD_SIZE_PATTERN}::text)::numeric), 0) as thread
      from items i
      left join qty q on q.item_id = i.id
      left join public_codes pc on pc.item_id = i.id
    ),
    scored as (
      select b.*,
             ${
               hasQuery
                 ? sql`case when b.hit_code then 1 when b.hit_pc or b.hit_bc then 2 when b.hit_spec then 3
                        when b.hit_fts then 4 when b.hit_sim then 5 end`
                 : sql`0`
             } as tier
      from base b
    ),
    ranked as (
      select s.*,
             -(case s.tier when 4 then round(s.rank_fts, 4)
                           when 5 then round(s.rank_sim, 4)
                           else 0::numeric end) as neg_score
      from scored s
    ),
    counted as (
      select s.*, count(*) over ()::int as total
      from ranked s
      ${filters.length > 0 ? sql`where ${sql.join(filters, sql` and `)}` : sql``}
    )`;

  if (input.facts) {
    // One light row for every match: what the category view is worked out from.
    const rows = rowsOf<FactRow>(
      await db.execute(sql`${ctes}
        select id, code, kind, name, spec, material, category, qty::text as qty, min_qty, min_in_force,
               case when thread is null then null else 'M' || thread::text end as size
        from counted c
        order by c.tier, c.neg_score, c.name_key, c.id`),
    );
    return { items: [], nextCursor: null, total: rows.length, facts: rows };
  }

  if (input.sizes) {
    // The sizes of every match, with how many items each has.
    const counted = rowsOf<{ size: string; count: number | string }>(
      await db.execute(sql`${ctes}
        select 'M' || thread::text as size, count(*)::int as count
        from counted where thread is not null
        group by thread order by thread`),
    );
    return {
      items: [],
      nextCursor: null,
      total: 0,
      sizes: counted.map((r) => ({ size: r.size, count: Number(r.count) })),
    };
  }

  const statement = sql`${ctes},
    bound as (
      select c.tier, c.neg_score, c.name_key from counted c
      ${cursorRank ? sql`where ${rank} > ${cursorRank}` : sql``}
      order by c.tier, c.neg_score, c.name_key
      limit 1 offset ${size}
    ),
    keyed as (
      select c.*, ${sizeKey(sql`c.spec_norm`)} as size_key
      from counted c
      where ${cursorRank ? sql`${rank} >= ${cursorRank}` : sql`true`}
        and (not exists (select 1 from bound)
             or ${rank} <= (select b.tier, b.neg_score, b.name_key from bound b))
    ),
    page as (
      select * from keyed c
      ${cursorFilter}
      order by c.tier, c.neg_score, c.name_key, c.size_key, c.id
      limit ${size + 1}
    ),
    main_loc as (
      select p.id as item_id, (
        select st.location_id from stock st where st.item_id = p.id
        order by st.qty desc, st.location_id limit 1
      ) as location_id
      from page p
    ),
    chain as (
      select m.item_id as leaf, l.id, l.parent_id, l.name, 0 as depth
      from main_loc m join locations l on l.id = m.location_id
      union all
      select c.leaf, l.id, l.parent_id, l.name, c.depth + 1
      from chain c join locations l on l.id = c.parent_id
    ),
    paths as (
      select leaf, string_agg(name, ' / ' order by depth desc) as path
      from chain group by leaf
    )
    select p.id, p.code, p.kind, p.name, p.spec, p.material, p.category, p.tags,
           p.unit, p.min_qty, p.min_in_force, p.label_qty, p.picture_choice, p.brand, p.archived, p.qty,
           p.tier, p.hit_bc, p.neg_score::text as neg_score, p.name_key, p.size_key, p.total,
           p.photo_id, ml.location_id, paths.path,
           (select sl.product_code from supplier_links sl where sl.item_id = p.id
            order by sl.is_primary desc, sl.created_at, sl.id limit 1) as product_code
    from page p
    left join main_loc ml on ml.item_id = p.id
    left join paths on paths.leaf = p.id
    order by p.tier, p.neg_score, p.name_key, p.size_key, p.id
  `;

  const rows = rowsOf<SearchRow>(await db.execute(statement));
  const hasMore = rows.length > size;
  const pageRows = rows.slice(0, size);
  const last = pageRows.at(-1);

  let total = rows[0] ? Number(rows[0].total) : 0;
  if (rows.length === 0 && cursor) {
    // Past the end: still report how many items match.
    total = (await runSearch(db, { ...input, cursor: undefined, limit: 1 }))
      .total;
  }

  return {
    items: pageRows.map((row) => {
      const quantity = Number(row.qty);
      const minQty = row.min_qty === null ? null : Number(row.min_qty);
      const minQtyInForce =
        row.min_in_force === null ? null : Number(row.min_in_force);
      return {
        id: row.id,
        code: row.code,
        kind: row.kind,
        name: row.name,
        spec: row.spec,
        material: row.material,
        category: row.category,
        tags: Array.isArray(row.tags) ? row.tags : [],
        unit: row.unit,
        minQty,
        minQtyInForce,
        labelQty: row.label_qty === null ? null : Number(row.label_qty),
        pictureChoice:
          row.kind === "tool" ? null : readPictureChoice(row.picture_choice),
        brand: row.brand,
        archived: row.archived,
        quantity,
        state: stockState(quantity, minQtyInForce),
        locationId: row.location_id,
        locationPath: row.path,
        productCode: row.product_code,
        primaryPhotoId: row.photo_id,
        match: hasQuery
          ? Number(row.tier) === 2 && row.hit_bc
            ? "barcode"
            : (TIER_MATCH[Number(row.tier)] ?? null)
          : null,
      };
    }),
    nextCursor: hasMore && last ? encodeCursor(last) : null,
    total,
  };
}

/**
 * The active items that match `query` (every match, no limit), one light row
 * each: the facts a category view is worked out from. One statement.
 */
export async function categoryFacts(
  db: Database,
  input: { query?: string } = {},
): Promise<CategoryFact[]> {
  const result = await runSearch(db, { query: input.query, facts: true });
  return (result.facts ?? []).map((row) => {
    const quantity = Number(row.qty);
    const minQty = row.min_qty === null ? null : Number(row.min_qty);
    const minQtyInForce =
      row.min_in_force === null ? null : Number(row.min_in_force);
    return {
      id: row.id,
      code: row.code,
      kind: row.kind,
      name: row.name,
      spec: row.spec,
      material: row.material,
      category: row.category,
      quantity,
      minQty,
      size: row.size,
      state: stockState(quantity, minQtyInForce),
    };
  });
}

export type SizeCount = { size: string; count: number };

/**
 * The thread sizes among the items a search finds ("M2", "M2.5", "M3" ...,
 * smallest first), each with how many items have it. It takes the search's
 * own filters (query, kind, state, place), not `size`, so the counts say what
 * choosing each size would give.
 */
export async function countsBySize(
  db: Database,
  input: Omit<SearchItemsInput, "size" | "cursor" | "limit"> = {},
): Promise<SizeCount[]> {
  const result = await runSearch(db, { ...input, sizes: true });
  return result.sizes ?? [];
}

// --- Counts for the filter chips -----------------------------------------------------------------

export type StateCounts = {
  all: number;
  parts: number;
  tools: number;
  low: number;
  out: number;
};

/** Active (not archived) items for the filter chips. */
export async function countsByState(db: Database): Promise<StateCounts> {
  const [row] = rowsOf<Record<keyof StateCounts, number | string>>(
    await db.execute(sql`
      select
        count(*)::int as "all",
        (count(*) filter (where kind = 'part'))::int as parts,
        (count(*) filter (where kind = 'tool'))::int as tools,
        (count(*) filter (where ${isLowSql(sql`qty`, sql`min_in_force`)}))::int as low,
        (count(*) filter (where qty = 0))::int as "out"
      from (
        select i.kind, i.min_qty,
               ${minQtyInForceSql(sql`i.kind`, sql`i.min_qty`)} as min_in_force,
               coalesce(q.qty, 0) as qty
        from items i
        left join (select item_id, sum(qty)::bigint as qty from stock group by item_id) q
          on q.item_id = i.id
        where i.archived_at is null
      ) x
    `),
  );
  return {
    all: Number(row?.all ?? 0),
    parts: Number(row?.parts ?? 0),
    tools: Number(row?.tools ?? 0),
    low: Number(row?.low ?? 0),
    out: Number(row?.out ?? 0),
  };
}
