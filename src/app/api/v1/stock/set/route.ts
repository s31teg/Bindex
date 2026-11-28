import { z } from "zod";
import { itemIdFor, locationFor, route, written } from "@/server/http";
import { setCount } from "@/server/services/stock";

/**
 * POST /api/v1/stock/set: set the quantity at one place to what was counted.
 * `movement` is null when the count already matched.
 */
export const POST = route({
  scope: "write",
  body: z.object({
    itemId: z.string().min(1).max(100),
    locationId: z.string().min(1).max(100),
    quantity: z.number(),
    reason: z.enum(["adjust", "count"]).optional(),
    note: z.string().max(500).optional(),
  }),
  handler: async ({ db, body, actor, idempotencyKey }) => {
    const result = await setCount(
      db,
      {
        itemId: await itemIdFor(db, body.itemId),
        locationId: (await locationFor(db, body.locationId)).id,
        quantity: body.quantity,
        reason: body.reason,
        note: body.note,
        idempotencyKey,
      },
      actor.label,
    );
    return written(result, result.replayed || result.movement === null);
  },
});
