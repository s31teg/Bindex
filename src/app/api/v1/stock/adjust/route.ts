import { z } from "zod";
import { itemIdFor, locationFor, route, written } from "@/server/http";
import { adjustStock } from "@/server/services/stock";

/**
 * POST /api/v1/stock/adjust: receive, consume or correct by a signed amount.
 * `itemId` and `locationId` accept a row id or a short code. Idempotent with
 * the Idempotency-Key header.
 */
export const POST = route({
  scope: "write",
  body: z.object({
    itemId: z.string().min(1).max(100),
    locationId: z.string().min(1).max(100).optional(),
    delta: z.number(),
    reason: z.enum(["receive", "consume", "adjust"]),
    note: z.string().max(500).optional(),
  }),
  handler: async ({ db, body, actor, idempotencyKey }) => {
    const result = await adjustStock(
      db,
      {
        itemId: await itemIdFor(db, body.itemId),
        locationId: body.locationId
          ? (await locationFor(db, body.locationId)).id
          : undefined,
        delta: body.delta,
        reason: body.reason,
        note: body.note,
        idempotencyKey,
      },
      actor.label,
    );
    return written(result, result.replayed);
  },
});
