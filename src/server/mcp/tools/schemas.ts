import "server-only";
import { z } from "zod";
import { ITEM_KINDS, LOCATION_KINDS } from "@/lib/domain";
import { STOCK_STATES } from "@/lib/stock-state";
import { REASON_KINDS } from "@/server/services/availability";

/** Output pieces shared by several tools. */

export const itemKindSchema = z.enum(ITEM_KINDS);
export const stockStateSchema = z.enum(STOCK_STATES);
export const locationKindSchema = z.enum(LOCATION_KINDS);

export const stockRowSchema = z.object({
  locationId: z.string().describe("Place id."),
  path: z
    .string()
    .describe("Where it is, e.g. Garage / Cabinet / Box 01 / B2."),
  code: z.string().nullable().describe("The place's short code."),
  quantity: z.number().int().describe("How many are there."),
});

export const supplierSchema = z.object({
  supplier: z.string(),
  productName: z.string().nullable(),
  productCode: z.string().nullable(),
  url: z.string(),
  packQty: z.number().int().nullable().describe("Pieces per pack."),
  priceMinor: z
    .number()
    .int()
    .nullable()
    .describe("Price per pack in minor units (pence, cents)."),
  currency: z.string().nullable(),
});

/** An item as search results and lists show it. */
/** An item's own minimum, as every output schema that carries it describes it. */
export const minQtyField = z
  .number()
  .int()
  .nullable()
  .describe("The item's own minimum, if set (0: never low).");

/** The minimum an item's state is judged on, described the same wherever it is carried. */
export const minQtyInForceField = z
  .number()
  .int()
  .nullable()
  .describe(
    "The minimum its state is judged on: minQty, or for a part with none the default minimum when one is set in Settings. Null: never low.",
  );

/** Whether a part shows a picture, and whose; described the same wherever it is carried. */
export const pictureField = z
  .enum(["bindex", "chosen", "none-chosen", "none"])
  .nullable()
  .describe(
    "The part's picture: bindex = Bindex draws one from the name, spec, material and kind; chosen = the owner chose one; none-chosen = the owner chose to show none; none = no picture, because Bindex cannot tell what the part is from its words and none was chosen. Null for a tool, which never has one.",
  );

export const itemSummarySchema = z.object({
  id: z.string(),
  code: z.string().nullable().describe("Short code printed on the label."),
  kind: itemKindSchema,
  name: z.string(),
  spec: z.string().nullable().describe("Size or specification, e.g. M3 x 8."),
  material: z.string().nullable(),
  category: z.string().nullable(),
  brand: z.string().nullable(),
  unit: z.string(),
  quantity: z.number().int().describe("Total on hand in every place."),
  minQty: minQtyField,
  minQtyInForce: minQtyInForceField,
  state: stockStateSchema.describe(
    "out = none left, low = above 0 and at or below minQtyInForce.",
  ),
  location: z
    .string()
    .nullable()
    .describe("The place holding the most of it (or its only home)."),
  locationId: z.string().nullable(),
  productCode: z
    .string()
    .nullable()
    .describe("Primary supplier's product code."),
  picture: pictureField,
});

export const placeRefSchema = z.object({
  id: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  kind: locationKindSchema,
  path: z.string(),
});

/** Why a check_availability line is ambiguous or missing. */
export const availabilityReasonSchema = z
  .object({
    kind: z
      .enum(REASON_KINDS)
      .describe(
        "ambiguous: several_matches (more than one item fits), different_description (an item has the size or spec but a word of the line is not a word of it), other_dimension (the line names a size the item has only as a later dimension of its spec, such as 3 mm of '6×3 mm'; `size` says which), size_not_carried (the item lacks the size in `size`). missing: size_not_found (no item has the size in `size`), nothing_matches (no item fits the words), unknown_item_id, unknown_product_code.",
      ),
    size: z
      .string()
      .nullable()
      .describe(
        "The size the reason is about, as the line wrote it; for size_not_found the normalised form ('M3x8' gives 'M3×8'). Only for other_dimension, size_not_carried and size_not_found.",
      ),
  })
  .nullable()
  .describe(
    "Why the line is 'ambiguous' or 'missing'; null on an 'ok' or 'short' line.",
  );
