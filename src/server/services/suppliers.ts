import "server-only";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { parseProductName } from "@/lib/product-code";
import {
  cleanStoreUrl,
  InvalidUrlError,
  tryCleanStoreUrl,
  variantIdFromUrl,
} from "@/lib/url-clean";
import { items, supplierLinks } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  NotFoundError,
  translateDbError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { isUuid } from "./stock";
import { getStoreAdapter } from "./store/adapter";
import { getStoreHost } from "./store/host";
import { hostAllowed } from "./store/safe-fetch";

/**
 * Where to reorder an item. An item's first link becomes primary; setting
 * another as primary demotes the old one in the same transaction. URLs are
 * cleaned with `cleanStoreUrl`; the product code and pack size are read from
 * the product name when not given.
 */

export type SupplierLink = typeof supplierLinks.$inferSelect;

const optionalText = z
  .string()
  .trim()
  .max(500)
  .transform((value) => (value === "" ? null : value))
  .nullable();

/** An image address: an http(s) URL, cleaned like the link's own URL, or null. */
const imageUrlField = z
  .string()
  .trim()
  .max(2000)
  .transform((value, ctx) => {
    if (value === "") return null;
    const cleaned = tryCleanStoreUrl(value);
    if (cleaned === null) {
      ctx.addIssue({
        code: "custom",
        message: "imageUrl must be an http or https URL",
      });
      return z.NEVER;
    }
    return cleaned;
  })
  .nullable();

const linkFields = {
  supplier: z.string().trim().min(1).max(200),
  productName: optionalText,
  productCode: optionalText,
  variantId: optionalText,
  url: z.string().trim().min(1).max(2000),
  packQty: z.number().int().min(1).max(1_000_000).nullable(),
  priceMinor: z.number().int().min(0).max(2_000_000_000).nullable(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "currency must be a 3-letter code")
    .transform((value) => value.toUpperCase())
    .nullable(),
  imageUrl: imageUrlField,
};

export const supplierLinkInputSchema = z.object({
  supplier: linkFields.supplier.optional(),
  productName: linkFields.productName.optional(),
  productCode: linkFields.productCode.optional(),
  variantId: linkFields.variantId.optional(),
  url: linkFields.url,
  packQty: linkFields.packQty.optional(),
  priceMinor: linkFields.priceMinor.optional(),
  currency: linkFields.currency.optional(),
  imageUrl: linkFields.imageUrl.optional(),
  /** Make this the primary link. The item's first link always is. */
  isPrimary: z.boolean().optional(),
});
export type SupplierLinkInput = z.input<typeof supplierLinkInputSchema>;

export const supplierLinkPatchSchema = z.object({
  supplier: linkFields.supplier.optional(),
  productName: linkFields.productName.optional(),
  productCode: linkFields.productCode.optional(),
  variantId: linkFields.variantId.optional(),
  url: linkFields.url.optional(),
  packQty: linkFields.packQty.optional(),
  priceMinor: linkFields.priceMinor.optional(),
  currency: linkFields.currency.optional(),
  imageUrl: linkFields.imageUrl.optional(),
  isPrimary: z.boolean().optional(),
});
export type SupplierLinkPatch = z.input<typeof supplierLinkPatchSchema>;

function parseWith<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw validationFromZod(parsed.error, "Invalid supplier link");
  }
  return parsed.data;
}

function clean(url: string): string {
  try {
    return cleanStoreUrl(url);
  } catch (error) {
    if (error instanceof InvalidUrlError) {
      throw new ValidationError(`Invalid supplier URL: ${error.message}`, {
        details: { field: "url" },
      });
    }
    throw error;
  }
}

/** Links for an item, primary first, then oldest first. */
export async function listSupplierLinks(
  db: Database,
  itemId: string,
): Promise<SupplierLink[]> {
  if (!isUuid(itemId)) {
    throw new NotFoundError("Item not found", { details: { itemId } });
  }
  return db
    .select()
    .from(supplierLinks)
    .where(eq(supplierLinks.itemId, itemId))
    .orderBy(
      desc(supplierLinks.isPrimary),
      asc(supplierLinks.createdAt),
      asc(supplierLinks.id),
    );
}

/** Locks the item row so concurrent link changes for one item are serialised. */
async function lockItem(db: Database, itemId: string): Promise<void> {
  if (!isUuid(itemId)) {
    throw new NotFoundError("Item not found", { details: { itemId } });
  }
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.id, itemId))
    .for("update");
  if (rows.length === 0) {
    throw new NotFoundError("Item not found", { details: { itemId } });
  }
}

/**
 * The shop a link belongs to when none was given: the store adapter's name for
 * an address on the configured store (or one of its sibling hosts), otherwise
 * the address's own host name ("shop.example.net").
 */
export async function defaultSupplierFor(
  db: Database,
  url: string,
): Promise<string> {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const adapter = getStoreAdapter();
  const allowed = adapter.allowHosts(await getStoreHost(db));
  return hostAllowed(host, allowed) ? adapter.supplierName : host;
}

export async function addSupplierLink(
  db: Database,
  itemId: string,
  input: SupplierLinkInput,
): Promise<SupplierLink> {
  const data = parseWith(supplierLinkInputSchema, input);
  const url = clean(data.url);
  const parsedName = data.productName
    ? parseProductName(data.productName)
    : { productCode: null, packQty: null };

  return db
    .transaction(async (tx) => {
      await lockItem(tx, itemId);
      const existing = await tx
        .select({ id: supplierLinks.id })
        .from(supplierLinks)
        .where(eq(supplierLinks.itemId, itemId));
      const primary = existing.length === 0 || data.isPrimary === true;
      if (primary && existing.length > 0) {
        await tx
          .update(supplierLinks)
          .set({ isPrimary: false })
          .where(
            and(
              eq(supplierLinks.itemId, itemId),
              eq(supplierLinks.isPrimary, true),
            ),
          );
      }
      const [row] = await tx
        .insert(supplierLinks)
        .values({
          itemId,
          supplier: data.supplier ?? (await defaultSupplierFor(tx, url)),
          productName: data.productName ?? null,
          productCode: data.productCode ?? parsedName.productCode,
          variantId: data.variantId ?? variantIdFromUrl(url),
          url,
          packQty: data.packQty ?? parsedName.packQty,
          priceMinor: data.priceMinor ?? null,
          currency: data.currency ?? null,
          imageUrl: data.imageUrl ?? null,
          isPrimary: primary,
          // Not the column default now(), which is the transaction start: links
          // added in one transaction would tie and "oldest" would be decided by
          // a random id. Strictly later than this item's newest link (the item
          // row is locked, so nobody else is adding one), and never earlier
          // than the clock, whose resolution can be as coarse as a millisecond.
          createdAt: sql`greatest(clock_timestamp(), (select max(${supplierLinks.createdAt}) + interval '1 microsecond' from ${supplierLinks} where ${supplierLinks.itemId} = ${itemId}))`,
        })
        .returning();
      if (!row) throw new Error("insert returned no row");
      return row;
    })
    .catch((error) => {
      throw translateDbError(error);
    });
}

async function requireLink(
  db: Database,
  linkId: string,
): Promise<SupplierLink> {
  if (!isUuid(linkId)) {
    throw new NotFoundError("Supplier link not found", { details: { linkId } });
  }
  const [row] = await db
    .select()
    .from(supplierLinks)
    .where(eq(supplierLinks.id, linkId));
  if (!row) {
    throw new NotFoundError("Supplier link not found", { details: { linkId } });
  }
  return row;
}

/**
 * Changes a link. A field left out is untouched; null clears an optional one.
 * `isPrimary: true` demotes the item's current primary; `false` is refused on
 * the primary link (make another one primary instead).
 */
export async function updateSupplierLink(
  db: Database,
  linkId: string,
  patch: SupplierLinkPatch,
): Promise<SupplierLink> {
  const data = parseWith(supplierLinkPatchSchema, patch);
  return db
    .transaction(async (tx) => {
      const current = await requireLink(tx, linkId);
      await lockItem(tx, current.itemId);
      const link = await requireLink(tx, linkId);

      const values: Partial<typeof supplierLinks.$inferInsert> = {};
      if (data.supplier !== undefined) values.supplier = data.supplier;
      if (data.productName !== undefined) values.productName = data.productName;
      if (data.productCode !== undefined) values.productCode = data.productCode;
      if (data.variantId !== undefined) values.variantId = data.variantId;
      if (data.packQty !== undefined) values.packQty = data.packQty;
      if (data.priceMinor !== undefined) values.priceMinor = data.priceMinor;
      if (data.currency !== undefined) values.currency = data.currency;
      if (data.imageUrl !== undefined) values.imageUrl = data.imageUrl;
      if (data.url !== undefined) {
        values.url = clean(data.url);
        if (data.variantId === undefined && link.variantId === null) {
          values.variantId = variantIdFromUrl(values.url);
        }
      }
      // A new product name fills in a code or pack size that is still empty.
      if (data.productName) {
        const parsed = parseProductName(data.productName);
        if (data.productCode === undefined && link.productCode === null) {
          values.productCode = parsed.productCode;
        }
        if (data.packQty === undefined && link.packQty === null) {
          values.packQty = parsed.packQty;
        }
      }

      if (data.isPrimary === true && !link.isPrimary) {
        await tx
          .update(supplierLinks)
          .set({ isPrimary: false })
          .where(
            and(
              eq(supplierLinks.itemId, link.itemId),
              eq(supplierLinks.isPrimary, true),
            ),
          );
        values.isPrimary = true;
      } else if (data.isPrimary === false && link.isPrimary) {
        throw new ValidationError(
          "An item needs a primary link; make another link primary instead",
        );
      }

      if (Object.keys(values).length === 0) return link;
      const [row] = await tx
        .update(supplierLinks)
        .set(values)
        .where(eq(supplierLinks.id, linkId))
        .returning();
      if (!row) throw new Error("update returned no row");
      return row;
    })
    .catch((error) => {
      throw translateDbError(error);
    });
}

/** Makes a link the item's primary one and demotes the previous primary. */
export async function setPrimarySupplierLink(
  db: Database,
  linkId: string,
): Promise<SupplierLink> {
  return updateSupplierLink(db, linkId, { isPrimary: true });
}

/** Deletes a link. If it was the primary, the oldest remaining link takes over. */
export async function removeSupplierLink(
  db: Database,
  linkId: string,
): Promise<void> {
  return db.transaction(async (tx) => {
    const current = await requireLink(tx, linkId);
    await lockItem(tx, current.itemId);
    const link = await requireLink(tx, linkId);
    await tx.delete(supplierLinks).where(eq(supplierLinks.id, linkId));
    if (link.isPrimary) {
      const [next] = await tx
        .select({ id: supplierLinks.id })
        .from(supplierLinks)
        .where(
          and(
            eq(supplierLinks.itemId, link.itemId),
            ne(supplierLinks.id, linkId),
          ),
        )
        .orderBy(asc(supplierLinks.createdAt), asc(supplierLinks.id))
        .limit(1);
      if (next) {
        await tx
          .update(supplierLinks)
          .set({ isPrimary: true })
          .where(eq(supplierLinks.id, next.id));
      }
    }
  });
}
