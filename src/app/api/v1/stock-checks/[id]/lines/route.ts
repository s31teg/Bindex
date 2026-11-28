import { z } from "zod";
import { itemIdFor, locationFor, route, uuidParam } from "@/server/http";
import {
  addFoundItem,
  clearCount,
  countLine,
  markMatches,
} from "@/server/services/stock-checks";

/**
 * PUT /api/v1/stock-checks/{id}/lines: record counts on an open check. Each
 * line names an item and a place (ids or short codes) and says one of:
 *
 * - `countedQty: 12`: the number counted;
 * - `countedQty: null`: forget the count;
 * - `matches: true`: the place holds what the system says it holds now (the
 *   count is the stock at this moment, 0 when there is none);
 * - `found: true, countedQty: 3`: something turned up where it was not
 *   expected (it is added to the check as expected 0).
 *
 * Lines are applied in order, each on its own. If one is refused the earlier
 * lines stay recorded.
 */

const MAX_LINES = 500;

const where = {
  itemId: z.string().min(1).max(100),
  locationId: z.string().min(1).max(100),
};

const line = z.union([
  z.strictObject({ ...where, countedQty: z.number().nullable() }),
  z.strictObject({ ...where, matches: z.literal(true) }),
  z.strictObject({ ...where, found: z.literal(true), countedQty: z.number() }),
]);

export const PUT = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  body: z.object({ lines: z.array(line).min(1).max(MAX_LINES) }),
  handler: async ({ db, params, body }) => {
    const results = [];
    for (const entry of body.lines) {
      const ref = {
        itemId: await itemIdFor(db, entry.itemId),
        locationId: (await locationFor(db, entry.locationId)).id,
      };
      if ("found" in entry) {
        results.push(
          await addFoundItem(db, params.id, {
            ...ref,
            countedQty: entry.countedQty,
          }),
        );
      } else if ("matches" in entry) {
        results.push(await markMatches(db, params.id, ref));
      } else if (entry.countedQty === null) {
        results.push(await clearCount(db, params.id, ref));
      } else {
        results.push(
          await countLine(db, params.id, {
            ...ref,
            countedQty: entry.countedQty,
          }),
        );
      }
    }
    return { lines: results };
  },
});
