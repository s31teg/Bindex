import { z } from "zod";

export const scanText = z.string().trim().min(1).max(500);

export const lookupSchema = z.object({
  text: scanText,
  mode: z.enum(["look", "take", "count", "put"]).default("look"),
});

/** The Take out sheet for an item at a place. */
export const takeViewSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid(),
});

/** One press of Take out: one `consume` of `amount` at one place. The real limit is what the place holds. */
export const takeStockSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid(),
  amount: z
    .number({ error: "Enter an amount of 1 or more." })
    .int("Enter a whole number.")
    .min(1, "Enter an amount of 1 or more.")
    .max(1_000_000_000, "Enter an amount of 1 or more."),
  /** Makes a retried request count once. */
  key: z.string().regex(/^[A-Za-z0-9._~-]{8,100}$/),
});

/** The codes of one photo, named for the list that asks which one to take. */
export const namesSchema = z.object({
  texts: z.array(scanText).min(1).max(12),
});

export const adjustSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid().nullable(),
  delta: z
    .number()
    .int()
    .refine((value) => value !== 0, "Choose an amount"),
  key: z.string().regex(/^[A-Za-z0-9._~-]{8,100}$/),
});

export const undoSchema = z.object({
  movementId: z.number().int().positive(),
  itemId: z.uuid(),
});

// --- Put away (design-spec amendment 45) ---------------------------------------------------

/** How the screen found the item, echoed into the view so the sheet keeps its caption. */
const foundBySchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("label"), text: scanText }),
  z.object({ by: z.literal("barcode"), text: scanText }),
  z.object({ by: z.literal("store-code"), text: scanText }),
  z.object({ by: z.literal("name") }),
]);

/** The sheet for an item, at a place when one is asked for. Every view call passes the sheet's own `foundBy`. */
export const putViewSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid().optional(),
  foundBy: foundBySchema.optional(),
});

/** One press of Add: one `receive` at one place. */
export const putStockSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid(),
  amount: z
    .number({ error: "Enter an amount from 1 to 100,000." })
    .int("Enter a whole number.")
    .min(1, "Enter an amount from 1 to 100,000.")
    .max(100_000, "Enter an amount from 1 to 100,000."),
  /** Makes a retried request count once. */
  key: z.string().regex(/^[A-Za-z0-9._~-]{8,100}$/),
});

/** The owner chose an item for a barcode. */
export const pairSchema = z.object({ itemId: z.uuid(), text: scanText });

/** `text` is the barcode; `label` is what was scanned: an item's Bindex label, or a place's. */
export const pairByLabelSchema = z.object({ text: scanText, label: scanText });

export const forgetPairingSchema = z.object({
  itemId: z.uuid(),
  barcodeId: z.uuid(),
});

export const findToPairSchema = z.object({ query: z.string().trim().max(200) });

export const putPlacesSchema = z.object({});
