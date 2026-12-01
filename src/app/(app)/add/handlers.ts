import "server-only";
import { z } from "zod";
import {
  type IntakeSnapshot,
  toSnapshot,
  type VariantOption,
  variantOptions,
} from "@/components/intake/snapshot";
import { barcodeKey } from "@/lib/barcode";
import { tryCleanStoreUrl } from "@/lib/url-clean";
import type { ActionContext } from "@/server/actions";
import { ValidationError } from "@/server/errors";
import { printLabels } from "@/server/printing/jobs";
import { getDefaultPrinter } from "@/server/printing/printers";
import {
  applyStoreMatch,
  commitIntake,
  createIntake,
  discardIntake,
  getIntake,
  type IntakeDraftPatch,
  intakeDraftPatchSchema,
  startExtraction,
  updateIntakeDraft,
} from "@/server/services/intake";
import { findPlaceForNewItem } from "@/server/services/locations";
import { detachPhoto } from "@/server/services/media";
import {
  findStoreProduct,
  getStoreAdapter,
  getStoreHost,
  hostAllowed,
  type ProductMatch,
  type StoreDeps,
} from "@/server/services/store";

/**
 * What each add-part action does, apart from the "use server" file that
 * exposes it: a schema for the input and a handler `(data, context) => result`
 * that tests call with a test database. Every result is plain data.
 */

const id = z.uuid();

export const draftIdSchema = z.object({ id });
export const updateDraftSchema = z.object({
  id,
  patch: intakeDraftPatchSchema,
});
export const removePhotoSchema = z.object({ id, photoId: z.uuid() });
/**
 * What the owner typed to find a store product. `url` is the field the screen
 * has always sent (a pasted address); it now also takes a code, a printed
 * product line or a name. `query` is the same text under a truer name. Send
 * one of them; `query` wins when both are present.
 */
export const lookUpProductSchema = z
  .object({
    id,
    url: z.string().trim().min(1, "Paste a product link").max(2000).optional(),
    query: z
      .string()
      .trim()
      .min(1, "Type a product code, name or link")
      .max(2000)
      .optional(),
  })
  .refine((data) => data.query !== undefined || data.url !== undefined, {
    message: "Paste a product link, or type a product code or name",
    path: ["url"],
  });

const optionalText = (max: number) => z.string().trim().max(max).nullable();
export const chooseVariantSchema = z.object({
  id,
  variant: z.object({
    url: z.string().trim().min(1).max(2000),
    productName: optionalText(500),
    name: z.string().trim().max(500),
    variantId: optionalText(500),
    productCode: optionalText(500),
    packQty: z.number().int().min(1).max(1_000_000).nullable(),
    imageUrl: optionalText(2000),
  }),
});
export const saveSchema = z.object({
  id,
  print: z.boolean(),
  /** The form as it stands, so the save never depends on the last autosave having landed. */
  fields: intakeDraftPatchSchema.optional(),
});

export type Dependencies = { store?: StoreDeps };

// --- Draft ---------------------------------------------------------------------------

/**
 * Starting a draft. `locationId` is the place the new item will live (the add
 * screens were opened from a place); a place that does not exist or is
 * archived is left out, and the draft starts without a place, because the
 * owner who tapped Take photo a moment before it was archived is better served
 * by a draft with an empty place field than by a refusal.
 */
export const createDraftSchema = z.object({
  locationId: z.uuid().nullish(),
  /**
   * The barcode of a packet Put away did not know ("Add it to Bindex"): the
   * draft carries it, and saving remembers it for the new item. Any text; one
   * that `barcodeKey` refuses is left out, as an unknown place is.
   */
  barcode: z.string().trim().max(200).nullish(),
});

export async function createDraftHandler(
  data: z.output<typeof createDraftSchema>,
  { db }: ActionContext,
): Promise<{ id: string }> {
  const place = await findPlaceForNewItem(db, data.locationId);
  const barcode = data.barcode ? barcodeKey(data.barcode) : null;
  const intake = await createIntake(db, {
    ...(place ? { locationId: place.id } : {}),
    ...(barcode?.ok ? { barcodes: [barcode.text] } : {}),
  });
  return { id: intake.id };
}

export async function updateDraftHandler(
  data: z.output<typeof updateDraftSchema>,
  { db }: ActionContext,
): Promise<null> {
  await updateIntakeDraft(db, data.id, data.patch);
  return null;
}

export async function removePhotoHandler(
  data: z.output<typeof removePhotoSchema>,
  { db }: ActionContext,
): Promise<IntakeSnapshot> {
  await detachPhoto(db, data.photoId, { intakeId: data.id });
  return toSnapshot(await getIntake(db, data.id));
}

export async function startReadingHandler(
  data: z.output<typeof draftIdSchema>,
  { db }: ActionContext,
): Promise<IntakeSnapshot> {
  return toSnapshot(await startExtraction(db, data.id));
}

export async function discardDraftHandler(
  data: z.output<typeof draftIdSchema>,
  { db }: ActionContext,
): Promise<null> {
  await discardIntake(db, data.id);
  return null;
}

// --- Supplier link -----------------------------------------------------------------------

type SupplierFields = NonNullable<IntakeDraftPatch["supplier"]>;

/**
 * Applies a chosen product to the draft: the supplier card, an empty name and
 * size from the product's wording (never what the owner typed), and the
 * quantity when nothing has been counted yet (it starts at the pack size).
 * One locked step (`applyStoreMatch`): the draft is read under the lock.
 */
async function applySupplier(
  { db }: ActionContext,
  id: string,
  supplier: SupplierFields,
): Promise<IntakeSnapshot> {
  return toSnapshot(
    await applyStoreMatch(db, id, supplier, { startQuantity: true }),
  );
}

export type LookUpOutcome =
  | { status: "applied"; snapshot: IntakeSnapshot }
  /**
   * The address is kept as a plain link: the page names no product, or it is
   * not on the store at all (another shop's reorder link).
   */
  | {
      status: "link-only";
      snapshot: IntakeSnapshot;
      reason: "no-data" | "other-site";
    }
  | { status: "choose"; options: VariantOption[]; pages: number }
  /**
   * Typed text that found nothing to apply or choose from. Nothing is changed:
   * `snapshot` is the draft as it was. `reason` is a `none` reason of the store lookup: "name_needed" (a code with
   * no name to search by), "no_candidates", "index_empty", "store_unreachable".
   */
  | { status: "none"; reason: NoneReason; snapshot: IntakeSnapshot };

export type NoneReason = Extract<ProductMatch, { status: "none" }>["reason"];

/** The text to look up: `query` when sent, else `url`. */
function typedText(data: z.output<typeof lookUpProductSchema>): string {
  return (data.query ?? data.url ?? "").trim();
}

/**
 * An ordinary https reorder link to another shop: nothing to look up, so the
 * cleaned address is kept as it is and the supplier is its host. Returns null
 * for an address on the store (looked up) and for one that is not an address
 * (the lookup says so).
 */
async function keepOtherSiteLink(
  context: ActionContext,
  data: z.output<typeof lookUpProductSchema>,
): Promise<LookUpOutcome | null> {
  const url = tryCleanStoreUrl(typedText(data));
  if (!url) return null;
  const adapter = getStoreAdapter();
  const allowed = adapter.allowHosts(await getStoreHost(context.db));
  const host = new URL(url).hostname;
  if (hostAllowed(host, allowed)) return null;
  return {
    status: "link-only",
    reason: "other-site",
    snapshot: await applySupplier(context, data.id, {
      supplier: host,
      productName: null,
      productCode: null,
      variantId: null,
      url,
      packQty: null,
      priceMinor: null,
      currency: null,
      imageUrl: null,
    }),
  };
}

/**
 * Looks up what the owner pasted or typed. An address on another site is kept
 * as a plain link. An address on the store: a page with one product (or the
 * variant named in the address, or the one the draft's size picks) is applied
 * at once; a page with several variants is handed back to choose from; network
 * trouble comes back as the action's error, with nothing changed.
 *
 * Anything that is not an address is a code ("AB012", "b-ab012"), a printed
 * product line or a plain name, found through the store's index with the
 * draft's name, spec and pack size as hints (`findStoreProduct`). It is applied
 * when one variant fits, offered when several do, and otherwise answered with
 * `{status: "none", reason}`, the store being unreachable included.
 */
export async function lookUpProductHandler(
  data: z.output<typeof lookUpProductSchema>,
  context: ActionContext,
  dependencies: Dependencies = {},
): Promise<LookUpOutcome> {
  const other = await keepOtherSiteLink(context, data);
  if (other) return other;
  const text = typedText(data);
  const draft = (await getIntake(context.db, data.id)).draft;
  const match = await findStoreProduct(
    context.db,
    text,
    {
      name: draft.name,
      spec: draft.spec,
      packQty: draft.supplier?.packQty ?? null,
    },
    dependencies.store,
  );
  switch (match.status) {
    case "matched": {
      const p = match.proposal;
      return {
        status: "applied",
        snapshot: await applySupplier(context, data.id, {
          supplier: p.supplier,
          productName: p.productName,
          productCode: p.productCode,
          variantId: p.variantId,
          url: p.url,
          packQty: p.packQty,
          priceMinor: p.priceMinor,
          currency: p.currency,
          imageUrl: p.imageUrl,
        }),
      };
    }
    case "choose":
      return {
        status: "choose",
        options: variantOptions(match.choices),
        pages: match.choices.length,
      };
    case "none": {
      const url = match.url ?? tryCleanStoreUrl(text);
      // Typed text that found nothing: say why. (A page with no product data
      // always carries its address, and is kept as a plain link below.)
      if (!url) {
        return {
          status: "none",
          reason: match.reason,
          snapshot: toSnapshot(await getIntake(context.db, data.id)),
        };
      }
      return {
        status: "link-only",
        reason: "no-data",
        snapshot: await applySupplier(context, data.id, {
          supplier: getStoreAdapter().supplierName,
          productName: null,
          productCode: null,
          variantId: null,
          url,
          packQty: null,
          priceMinor: null,
          currency: null,
          imageUrl: null,
        }),
      };
    }
  }
}

export async function chooseVariantHandler(
  data: z.output<typeof chooseVariantSchema>,
  context: ActionContext,
): Promise<IntakeSnapshot> {
  const { variant } = data;
  const url = tryCleanStoreUrl(variant.url);
  if (!url) throw new ValidationError("That product address is not valid.");
  return applySupplier(context, data.id, {
    supplier: getStoreAdapter().supplierName,
    productName: variant.name || variant.productName,
    productCode: variant.productCode,
    variantId: variant.variantId,
    url,
    packQty: variant.packQty,
    imageUrl: variant.imageUrl,
  });
}

// --- Save ------------------------------------------------------------------------------------

export type SaveResult = {
  itemId: string;
  /** The item's short code: its page is `/i/<code>`. Null only for an item that has none. */
  code: string | null;
  name: string;
  /** What happened to the label: printed, waiting for the printer, or not asked for. */
  label: "printed" | "waiting" | "unavailable" | "skipped";
  /** One sentence for the toast. */
  message: string;
};

/**
 * Commits the draft, then prints its label. Printing happens after the item
 * exists and never undoes it: a printer that is off leaves the label waiting
 * (the print job is recorded as failed and can be retried from Labels).
 */
export async function saveHandler(
  data: z.output<typeof saveSchema>,
  { db, actor }: ActionContext,
): Promise<SaveResult> {
  if (data.fields) {
    const fields = { ...data.fields };
    if (fields.kind === "tool") fields.labelQty = null;
    await updateIntakeDraft(db, data.id, fields);
  }
  // A barcode carried from Put away is remembered as "scan"; the photos' own are "photo".
  const item = await commitIntake(db, data.id, actor, {
    carriedSource: "scan",
  });
  const base = { itemId: item.id, code: item.code, name: item.name };
  if (!data.print) {
    return { ...base, label: "skipped", message: "Saved." };
  }
  try {
    const result = await printLabels(db, {
      targets: [{ itemId: item.id }],
      actor,
    });
    if (result.jobs.every((job) => job.status === "sent")) {
      const printer = await getDefaultPrinter(db);
      return {
        ...base,
        label: "printed",
        message: printer
          ? `Saved. Label sent to ${printer.name}.`
          : "Saved. Label sent.",
      };
    }
    return {
      ...base,
      label: "waiting",
      message:
        "Saved. The printer did not take the label. It is waiting in Labels.",
    };
  } catch (error) {
    const reason =
      error instanceof Error && error.message
        ? error.message.replace(/\.$/, "")
        : "The label could not be printed";
    return {
      ...base,
      label: "unavailable",
      message: `Saved. The label was not printed: ${reason}. Print it from the item.`,
    };
  }
}
