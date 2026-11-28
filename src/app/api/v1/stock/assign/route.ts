import { z } from "zod";
import { itemIdFor, locationFor, reply, route } from "@/server/http";
import { assignLocation } from "@/server/services/stock";

/** POST /api/v1/stock/assign: say that an item lives at a place (quantity 0 if new). */
export const POST = route({
  scope: "write",
  body: z.object({
    itemId: z.string().min(1).max(100),
    locationId: z.string().min(1).max(100),
  }),
  handler: async ({ db, body }) => {
    const placement = await assignLocation(
      db,
      await itemIdFor(db, body.itemId),
      (await locationFor(db, body.locationId)).id,
    );
    return reply(placement, { status: placement.created ? 201 : 200 });
  },
});
