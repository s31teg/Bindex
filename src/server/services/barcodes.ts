import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import {
  barcodeKey,
  barcodeRefusalText,
  ITEM_BARCODES_MAX,
  isGtin,
} from "@/lib/barcode";
import type { BarcodeSource } from "@/lib/domain";
import { itemBarcodes, items, photos, publicCodes } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { isUuid, translateServiceError } from "./stock";

/**
 * Remembered barcodes (design-spec amendment 45): the barcodes of an item's
 * packets that the owner paired with it. "The same barcode" is the same `key`
 * from `barcodeKey` (src/lib/barcode.ts), computed in TypeScript here and never
 * in SQL. The rules the database does not hold are in docs/migrations.md.
 *
 * This file does not import items.ts (which imports it); it reads an item's
 * name, spec and `archived_at` itself.
 */

export type ItemBarcode = {
  id: string;
  itemId: string;
  /** As remembered, cleaned by `barcodeKey`: what the owner sees. */
  text: string;
  key: string;
  /** A retail number (GTIN). */
  gtin: boolean;
  source: BarcodeSource;
  createdAt: Date;
  /** The other items, not archived, that carry the same key. */
  alsoOn: {
    id: string;
    code: string | null;
    name: string;
    spec: string | null;
  }[];
};

const nameOf = (item: { name: string; spec: string | null }) =>
  item.spec ? `${item.name} ${item.spec}` : item.name;

type Row = typeof itemBarcodes.$inferSelect;

function toBarcode(row: Row): ItemBarcode {
  return {
    id: row.id,
    itemId: row.itemId,
    text: row.text,
    key: row.key,
    gtin: isGtin(row.key),
    source: row.source,
    createdAt: row.createdAt,
    alsoOn: [],
  };
}

async function inTransaction<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateServiceError(error);
  }
}

const notFoundItem = (itemId: string) =>
  new NotFoundError("Item not found", { details: { item: itemId } });

/** The other live items that carry each of these keys, by key. */
async function carriersByKey(
  db: Database,
  keys: readonly string[],
  exceptItemId: string,
): Promise<Map<string, ItemBarcode["alsoOn"]>> {
  const result = new Map<string, ItemBarcode["alsoOn"]>();
  if (keys.length === 0) return result;
  const rows = await db
    .select({
      key: itemBarcodes.key,
      id: items.id,
      name: items.name,
      spec: items.spec,
      code: publicCodes.code,
    })
    .from(itemBarcodes)
    .innerJoin(items, eq(items.id, itemBarcodes.itemId))
    .leftJoin(publicCodes, eq(publicCodes.itemId, items.id))
    .where(
      and(
        inArray(itemBarcodes.key, [...keys]),
        ne(itemBarcodes.itemId, exceptItemId),
        isNull(items.archivedAt),
      ),
    )
    .orderBy(asc(items.name), asc(items.spec), asc(items.id));
  for (const row of rows) {
    const list = result.get(row.key) ?? [];
    list.push({ id: row.id, code: row.code, name: row.name, spec: row.spec });
    result.set(row.key, list);
  }
  return result;
}

/** An item's barcodes, oldest first, each with the other items that carry the same one. */
export async function listBarcodes(
  db: Database,
  itemId: string,
): Promise<ItemBarcode[]> {
  if (!isUuid(itemId)) throw notFoundItem(itemId);
  const [item] = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.id, itemId));
  if (!item) throw notFoundItem(itemId);
  const rows = await db
    .select()
    .from(itemBarcodes)
    .where(eq(itemBarcodes.itemId, itemId))
    .orderBy(asc(itemBarcodes.createdAt), asc(itemBarcodes.id));
  const also = await carriersByKey(
    db,
    rows.map((r) => r.key),
    itemId,
  );
  return rows.map((row) => ({
    ...toBarcode(row),
    alsoOn: also.get(row.key) ?? [],
  }));
}

/** Barcodes of many items in one query, oldest first, with `alsoOn` left empty; every id has an entry. */
export async function barcodesOf(
  db: Database,
  itemIds: readonly string[],
): Promise<Map<string, ItemBarcode[]>> {
  const ids = [...new Set(itemIds.filter((id) => isUuid(id)))];
  const result = new Map<string, ItemBarcode[]>();
  if (ids.length === 0) return result;
  for (const id of ids) result.set(id, []);
  const rows = await db
    .select()
    .from(itemBarcodes)
    .where(inArray(itemBarcodes.itemId, ids))
    .orderBy(asc(itemBarcodes.createdAt), asc(itemBarcodes.id));
  for (const row of rows) result.get(row.itemId)?.push(toBarcode(row));
  return result;
}

/**
 * Remembers a barcode for an item. `added: false` and the existing row when the
 * item already carries that key (in any written form). It does not look at
 * supplier links: a text that is also another item's store code is accepted.
 */
export async function rememberBarcode(
  db: Database,
  input: { itemId: string; text: string; source: BarcodeSource },
): Promise<{ barcode: ItemBarcode; added: boolean }> {
  const parsed = barcodeKey(input.text);
  if (!parsed.ok) {
    throw new ValidationError(barcodeRefusalText(parsed.reason), {
      details: { field: "text", reason: parsed.reason },
    });
  }
  if (!isUuid(input.itemId)) throw notFoundItem(input.itemId);
  return inTransaction(db, async (tx) => {
    // The item's row lock decides two presses at once and keeps the count honest.
    const [item] = await tx
      .select({
        id: items.id,
        name: items.name,
        spec: items.spec,
        archivedAt: items.archivedAt,
      })
      .from(items)
      .where(eq(items.id, input.itemId))
      .for("update");
    if (!item) throw notFoundItem(input.itemId);
    if (item.archivedAt) {
      throw new ConflictError(
        `${nameOf(item)} is archived. Restore it before adding a barcode.`,
        { details: { item: item.id } },
      );
    }
    const existing = await tx
      .select()
      .from(itemBarcodes)
      .where(
        and(eq(itemBarcodes.itemId, item.id), eq(itemBarcodes.key, parsed.key)),
      );
    let row: Row | undefined = existing[0];
    let added = false;
    if (!row) {
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(itemBarcodes)
        .where(eq(itemBarcodes.itemId, item.id));
      if ((count?.n ?? 0) >= ITEM_BARCODES_MAX) {
        throw new ConflictError(
          `${nameOf(item)} already has ${ITEM_BARCODES_MAX} barcodes. Remove one before adding another.`,
          { details: { item: item.id, limit: ITEM_BARCODES_MAX } },
        );
      }
      [row] = await tx
        .insert(itemBarcodes)
        .values({
          itemId: item.id,
          key: parsed.key,
          text: parsed.text,
          source: input.source,
          // Not the transaction's now(): barcodes added in one transaction
          // keep the order they were added in.
          createdAt: sql`clock_timestamp()`,
        })
        .onConflictDoNothing({
          target: [itemBarcodes.itemId, itemBarcodes.key],
        })
        .returning();
      added = row !== undefined;
      if (!row) {
        [row] = await tx
          .select()
          .from(itemBarcodes)
          .where(
            and(
              eq(itemBarcodes.itemId, item.id),
              eq(itemBarcodes.key, parsed.key),
            ),
          );
      }
    }
    if (!row) throw notFoundItem(input.itemId);
    const also = await carriersByKey(tx, [row.key], item.id);
    return {
      barcode: { ...toBarcode(row), alsoOn: also.get(row.key) ?? [] },
      added,
    };
  });
}

/**
 * Removes a barcode from an item, also from an archived one. Returns what it
 * was, so an Undo can put it back with `rememberBarcode`.
 */
export async function forgetBarcode(
  db: Database,
  input: { itemId: string; barcodeId: string },
): Promise<ItemBarcode> {
  const gone = () =>
    new NotFoundError("That barcode is no longer on this item.", {
      details: { item: input.itemId, barcode: input.barcodeId },
    });
  if (!isUuid(input.itemId) || !isUuid(input.barcodeId)) throw gone();
  const removed = await inTransaction(db, async (tx) => {
    const [row] = await tx
      .delete(itemBarcodes)
      .where(
        and(
          eq(itemBarcodes.id, input.barcodeId),
          eq(itemBarcodes.itemId, input.itemId),
        ),
      )
      .returning();
    return row;
  });
  if (!removed) throw gone();
  return toBarcode(removed);
}

/** The ids of the live (not archived) items that carry this key. */
export async function itemsCarryingKey(
  db: Database,
  key: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: items.id })
    .from(itemBarcodes)
    .innerJoin(items, eq(items.id, itemBarcodes.itemId))
    .where(and(eq(itemBarcodes.key, key), isNull(items.archivedAt)))
    .orderBy(asc(items.name), asc(items.spec), asc(items.id));
  return rows.map((r) => r.id);
}

/**
 * Live items that do not carry the key but have an attached photo that shows
 * it, newest photo first. Photos are read in TypeScript (`barcodeKey` on each
 * decoded text): the key is never computed in SQL, and a workshop has hundreds
 * of photos.
 */
export async function itemsWithBarcodeInPhotos(
  db: Database,
  key: string,
  options: { limit?: number; exceptItemIds?: readonly string[] } = {},
): Promise<string[]> {
  const limit = options.limit ?? 5;
  if (limit <= 0) return [];
  const skip = new Set(options.exceptItemIds ?? []);
  const carriers = await db
    .select({ itemId: itemBarcodes.itemId })
    .from(itemBarcodes)
    .where(eq(itemBarcodes.key, key));
  for (const carrier of carriers) skip.add(carrier.itemId);
  const rows = await db
    .select({ itemId: photos.itemId, decoded: photos.decoded })
    .from(photos)
    .innerJoin(items, eq(items.id, photos.itemId))
    .where(
      and(
        isNotNull(photos.itemId),
        isNull(items.archivedAt),
        sql`jsonb_typeof(${photos.decoded}) = 'array' and jsonb_array_length(${photos.decoded}) > 0`,
      ),
    )
    .orderBy(desc(photos.createdAt), desc(photos.id));
  const found: string[] = [];
  for (const row of rows) {
    if (!row.itemId || skip.has(row.itemId)) continue;
    const codes = Array.isArray(row.decoded) ? row.decoded : [];
    const shows = codes.some((code) => {
      const text = (code as { text?: unknown } | null)?.text;
      if (typeof text !== "string") return false;
      const read = barcodeKey(text);
      return read.ok && read.key === key;
    });
    if (!shows) continue;
    skip.add(row.itemId);
    found.push(row.itemId);
    if (found.length >= limit) break;
  }
  return found;
}

/** A barcode as the REST API writes it: everything but the item's own id. */
export function apiBarcode(barcode: ItemBarcode) {
  return {
    id: barcode.id,
    text: barcode.text,
    key: barcode.key,
    gtin: barcode.gtin,
    source: barcode.source,
    createdAt: barcode.createdAt,
    alsoOn: barcode.alsoOn,
  };
}
