import { z } from "zod";
import { LABEL_SIZES } from "@/lib/labels/sizes";
import { ValidationError } from "@/server/errors";
import { idString, itemIdFor, locationFor, route } from "@/server/http";
import { previewFor } from "@/server/printing/jobs";

/**
 * GET /api/v1/labels/preview?itemId= or ?locationId=: the label as an SVG,
 * the fitted text lines and warnings. Ids or short codes. `printerId` picks
 * the printer whose resolution is used (the default printer otherwise). `size`
 * ("35x15", the default, or "50x40") picks the label.
 */
export const GET = route({
  scope: "read",
  query: z.object({
    itemId: z.string().min(1).max(100).optional(),
    locationId: z.string().min(1).max(100).optional(),
    printerId: idString.optional(),
    size: z.enum(LABEL_SIZES).optional(),
  }),
  handler: async ({ db, query }) => {
    if ((query.itemId === undefined) === (query.locationId === undefined)) {
      throw new ValidationError("Give either itemId or locationId.");
    }
    const target = query.itemId
      ? { itemId: await itemIdFor(db, query.itemId) }
      : { locationId: (await locationFor(db, query.locationId as string)).id };
    return previewFor(db, target, {
      printerId: query.printerId,
      size: query.size,
    });
  },
});
