import "server-only";
import { z } from "zod";
import type { VariantOption } from "@/components/intake/snapshot";
import { variantOptions } from "@/components/intake/snapshot";
import type { NoneReason } from "@/components/intake/store-find";
import { BARCODE_SOURCES } from "@/lib/domain";
import { formatSpec } from "@/lib/spec";
import { tryCleanStoreUrl } from "@/lib/url-clean";
import type { ActionContext } from "@/server/actions";
import { NotFoundError, ValidationError } from "@/server/errors";
import { forgetBarcode, rememberBarcode } from "@/server/services/barcodes";
import {
  archiveItem,
  deleteItem,
  getItem,
  getItemSummaries,
  unarchiveItem,
} from "@/server/services/items";
import {
  adjustStock,
  assignLocation,
  MAX_QUANTITY,
  moveStock,
  setCount,
  unassignLocation,
  undoMovement,
} from "@/server/services/stock";
import {
  findStoreProduct,
  getStoreAdapter,
  getStoreHost,
  hostAllowed,
  type StoreDeps,
} from "@/server/services/store";
import {
  addSupplierLink,
  updateSupplierLink,
} from "@/server/services/suppliers";
import { barcodeRows } from "./item-data";

/**
 * What the item page's server actions do, apart from signing in and
 * refreshing the page: schemas and handlers taking `(data, context)`, so tests
 * can call them with a test database.
 */

const id = z.string().uuid();
const amount = z.number().int().min(0).max(MAX_QUANTITY);
/** Repeating a key repeats nothing: a double tap or a retried request writes one movement. */
const key = z
  .string()
  .regex(/^[A-Za-z0-9._~:-]{1,120}$/)
  .optional();

async function totalFor(
  { db }: Pick<ActionContext, "db">,
  itemId: string,
): Promise<number> {
  const [summary] = await getItemSummaries(db, [itemId]);
  return summary?.quantity ?? 0;
}

// --- Quantity -----------------------------------------------------------------------------

export const adjustSchema = z.object({
  itemId: id,
  locationId: id,
  delta: z
    .number()
    .int()
    .min(-MAX_QUANTITY)
    .max(MAX_QUANTITY)
    .refine((n) => n !== 0, "Enter an amount above 0."),
  key,
});

export async function adjustHandler(
  data: z.output<typeof adjustSchema>,
  context: ActionContext,
) {
  const result = await adjustStock(
    context.db,
    {
      itemId: data.itemId,
      locationId: data.locationId,
      delta: data.delta,
      reason: data.delta > 0 ? "receive" : "consume",
      idempotencyKey: data.key,
    },
    context.actor,
  );
  return {
    movementId: result.movement.id,
    /** At the place the change was made. */
    quantity: result.quantity,
    /** Across every place. */
    total: await totalFor(context, data.itemId),
  };
}

export const setCountSchema = z.object({
  itemId: id,
  locationId: id,
  quantity: amount,
  key,
});

export async function setCountHandler(
  data: z.output<typeof setCountSchema>,
  context: ActionContext,
) {
  const result = await setCount(
    context.db,
    {
      itemId: data.itemId,
      locationId: data.locationId,
      quantity: data.quantity,
      // Typed in as "Set count", so the history reads "Counted", not "Adjusted".
      reason: "count",
      idempotencyKey: data.key,
    },
    context.actor,
  );
  return {
    /** Null when the count already matched, so there is nothing to undo. */
    movementId: result.movement?.id ?? null,
    quantity: result.quantity,
    difference: result.difference,
    total: await totalFor(context, data.itemId),
  };
}

export const undoSchema = z.object({
  movementId: z.number().int().min(1),
});

export async function undoHandler(
  data: z.output<typeof undoSchema>,
  context: ActionContext,
) {
  const result = await undoMovement(context.db, data.movementId, context.actor);
  const first = result.movements[0];
  return {
    itemId: first?.itemId ?? null,
    total: first ? await totalFor(context, first.itemId) : null,
  };
}

// --- Moving -------------------------------------------------------------------------------

export const moveSchema = z.object({
  itemId: id,
  fromLocationId: id,
  toLocationId: id,
  /** Ignored when the source holds none: that only moves the item's home. */
  quantity: amount,
  key,
});

/**
 * Moves stock between two places. Moving all of it leaves no empty row behind,
 * and an empty place has nothing to move, so its home moves instead.
 */
export async function moveHandler(
  data: z.output<typeof moveSchema>,
  context: ActionContext,
) {
  const { db } = context;
  if (data.fromLocationId === data.toLocationId) {
    throw new ValidationError("Choose a different place to move it to.", {
      details: { field: "toLocationId" },
    });
  }
  const item = await getItem(db, data.itemId);
  const source = item.stock.find(
    (row) => row.locationId === data.fromLocationId,
  );
  if (!source) {
    throw new NotFoundError("That item is not in that place any more.");
  }
  if (source.quantity === 0) {
    await assignLocation(db, data.itemId, data.toLocationId);
    await unassignLocation(db, data.itemId, data.fromLocationId);
    return { movementId: null, moved: 0 };
  }
  const result = await moveStock(
    db,
    {
      itemId: data.itemId,
      fromLocationId: data.fromLocationId,
      toLocationId: data.toLocationId,
      quantity: data.quantity,
      removeEmptySource: data.quantity === source.quantity,
      idempotencyKey: data.key,
    },
    context.actor,
  );
  return { movementId: result.movements[0].id, moved: result.quantity };
}

// --- Archive and delete -------------------------------------------------------------------

export const itemIdSchema = z.object({ itemId: id });

export async function archiveHandler(
  data: z.output<typeof itemIdSchema>,
  { db }: ActionContext,
) {
  const item = await archiveItem(db, data.itemId);
  return { name: item.name };
}

export async function unarchiveHandler(
  data: z.output<typeof itemIdSchema>,
  { db }: ActionContext,
) {
  const item = await unarchiveItem(db, data.itemId);
  return { name: item.name, code: item.code };
}

export async function deleteHandler(
  data: z.output<typeof itemIdSchema>,
  { db }: ActionContext,
) {
  await deleteItem(db, data.itemId);
  return {};
}

// --- Store link ---------------------------------------------------------------------------

const optionalText = z
  .string()
  .trim()
  .max(500)
  .transform((value) => (value === "" ? null : value));

export const supplierLinkSchema = z.object({
  itemId: id,
  /** The link being edited; leave out to add one. */
  linkId: id.optional(),
  supplier: optionalText,
  productName: optionalText,
  productCode: optionalText,
  packQty: z.number().int().min(1).max(1_000_000).nullable(),
  url: z.string().trim().min(1, "Enter the store address.").max(2000),
});

export async function supplierLinkHandler(
  data: z.output<typeof supplierLinkSchema>,
  { db }: ActionContext,
) {
  const fields = {
    productName: data.productName,
    productCode: data.productCode,
    packQty: data.packQty,
    url: data.url,
    ...(data.supplier ? { supplier: data.supplier } : {}),
  };
  const link = data.linkId
    ? await updateSupplierLink(db, data.linkId, fields)
    : await addSupplierLink(db, data.itemId, fields);
  return { linkId: link.id };
}

// --- Finding the store product --------------------------------------------------------------

/** A product address, a code ("AB012"), a printed product line or a plain name. */
const storeQuery = z
  .string()
  .trim()
  .min(1, "Type a product code, name or link")
  .max(2000);

export const findStoreLinkSchema = z.object({
  itemId: id,
  query: storeQuery,
});

/**
 * The same question asked from the item form, before the item is saved (or
 * with edits not yet saved): the Name and Spec as they stand in the form are
 * the hints.
 */
export const findStoreTextSchema = z.object({
  query: storeQuery,
  name: z.string().max(1000).optional(),
  spec: z.string().max(1000).optional(),
});

/** What fills the store-link form's fields: nothing is saved until the owner saves. */
export type StoreLinkFields = {
  supplier: string;
  productName: string | null;
  productCode: string | null;
  packQty: number | null;
  url: string;
};

export type FindStoreLinkOutcome =
  /**
   * One product, or an address that names none: `source` says which. An
   * address on another site is kept as it is ("other-site"), and a store page
   * with no product data gives the address alone ("page-only").
   */
  | {
      status: "found";
      fields: StoreLinkFields;
      source: "store" | "other-site" | "page-only";
    }
  /** Several variants fit: the pick fills the fields, under this supplier name. */
  | {
      status: "choose";
      supplier: string;
      options: VariantOption[];
      /** How many store pages the variants come from: the service gives one choice per page. */
      pages: number;
    }
  | { status: "none"; reason: NoneReason };

/**
 * Finds the store product for what the owner typed in the store-link form,
 * reading it against the item's own name and spec. Changes nothing: the
 * answer only fills the form.
 */
export async function findStoreLinkHandler(
  data: z.output<typeof findStoreLinkSchema>,
  { db }: ActionContext,
  dependencies: { store?: StoreDeps } = {},
): Promise<FindStoreLinkOutcome> {
  const item = await getItem(db, data.itemId);
  return findStoreFields(
    db,
    data.query,
    { name: item.name, spec: item.spec },
    dependencies.store,
  );
}

/**
 * Finds the store product for what the owner typed in the store-link card of
 * the item form, against the Name and Spec as they stand in the form. Changes
 * nothing: the answer only fills the card's fields.
 */
export async function findStoreTextHandler(
  data: z.output<typeof findStoreTextSchema>,
  { db }: ActionContext,
  dependencies: { store?: StoreDeps } = {},
): Promise<FindStoreLinkOutcome> {
  const name = (data.name ?? "").trim().slice(0, 200);
  const spec = formatSpec((data.spec ?? "").trim().slice(0, 200));
  return findStoreFields(
    db,
    data.query,
    { name: name === "" ? null : name, spec: spec === "" ? null : spec },
    dependencies.store,
  );
}

async function findStoreFields(
  db: ActionContext["db"],
  query: string,
  hints: { name: string | null; spec: string | null },
  store: StoreDeps | undefined,
): Promise<FindStoreLinkOutcome> {
  const adapter = getStoreAdapter();
  const address = tryCleanStoreUrl(query);
  if (address) {
    const host = new URL(address).hostname;
    if (!hostAllowed(host, adapter.allowHosts(await getStoreHost(db)))) {
      return {
        status: "found",
        source: "other-site",
        fields: {
          supplier: host,
          productName: null,
          productCode: null,
          packQty: null,
          url: address,
        },
      };
    }
  }
  const match = await findStoreProduct(db, query, hints, store);
  switch (match.status) {
    case "matched": {
      const p = match.proposal;
      return {
        status: "found",
        source: "store",
        fields: {
          supplier: p.supplier,
          productName: p.productName,
          productCode: p.productCode,
          packQty: p.packQty,
          url: p.url,
        },
      };
    }
    case "choose":
      return {
        status: "choose",
        supplier: adapter.supplierName,
        options: variantOptions(match.choices),
        pages: match.choices.length,
      };
    case "none": {
      const url = match.url ?? address;
      if (!url) return { status: "none", reason: match.reason };
      return {
        status: "found",
        source: "page-only",
        fields: {
          supplier: adapter.supplierName,
          productName: null,
          productCode: null,
          packQty: null,
          url,
        },
      };
    }
  }
}

// --- Barcodes ---------------------------------------------------------------------------------

export const rememberBarcodeSchema = z.object({
  itemId: id,
  /** Any text: `barcodeKey` refuses what is not a barcode, in words. */
  text: z.string().max(2000),
  /** Typed in on the card unless the caller says how it came (the Undo of a removal keeps the removed row's). */
  source: z.enum(BARCODE_SOURCES).default("typed"),
});

export const forgetBarcodeSchema = z.object({
  itemId: id,
  barcodeId: id,
});

/** The name the sentences use: the item's name and, when it has one, its size. */
async function nameOf({ db }: Pick<ActionContext, "db">, itemId: string) {
  const item = await getItem(db, itemId);
  return item.spec ? `${item.name} ${item.spec}` : item.name;
}

/**
 * Remembers a barcode for the item. The answer carries the card's rows as they
 * are now, so the card is drawn from the answer and not from a refreshed page.
 */
export async function rememberBarcodeHandler(
  data: z.output<typeof rememberBarcodeSchema>,
  context: ActionContext,
) {
  const { barcode, added } = await rememberBarcode(context.db, {
    itemId: data.itemId,
    text: data.text,
    source: data.source,
  });
  return {
    added,
    barcodeId: barcode.id,
    text: barcode.text,
    name: await nameOf(context, data.itemId),
    rows: await barcodeRows(context.db, data.itemId),
  };
}

/** Removes a barcode; the answer carries the removed row, so an Undo can remember it again. */
export async function forgetBarcodeHandler(
  data: z.output<typeof forgetBarcodeSchema>,
  context: ActionContext,
) {
  const removed = await forgetBarcode(context.db, {
    itemId: data.itemId,
    barcodeId: data.barcodeId,
  });
  return {
    removed: { id: removed.id, text: removed.text, source: removed.source },
    name: await nameOf(context, data.itemId),
    rows: await barcodeRows(context.db, data.itemId),
  };
}
