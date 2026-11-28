import { z } from "zod";
import { itemIdFor, locationFor, route, written } from "@/server/http";
import { moveStock } from "@/server/services/stock";

/** POST /api/v1/stock/move: move some of an item from one place to another. */
export const POST = route({
  scope: "write",
  body: z.object({
    itemId: z.string().min(1).max(100),
    fromLocationId: z.string().min(1).max(100),
    toLocationId: z.string().min(1).max(100),
    quantity: z.number(),
    removeEmptySource: z.boolean().optional(),
    note: z.string().max(500).optional(),
  }),
  handler: async ({ db, body, actor, idempotencyKey }) => {
    const result = await moveStock(
      db,
      {
        itemId: await itemIdFor(db, body.itemId),
        fromLocationId: (await locationFor(db, body.fromLocationId)).id,
        toLocationId: (await locationFor(db, body.toLocationId)).id,
        quantity: body.quantity,
        removeEmptySource: body.removeEmptySource,
        note: body.note,
        idempotencyKey,
      },
      actor.label,
    );
    return written(result, result.replayed);
  },
});
