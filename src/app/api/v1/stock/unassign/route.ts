import { z } from "zod";
import { itemIdFor, locationFor, route } from "@/server/http";
import { unassignLocation } from "@/server/services/stock";

/** POST /api/v1/stock/unassign: remove an empty "lives here" row. */
export const POST = route({
  scope: "write",
  body: z.object({
    itemId: z.string().min(1).max(100),
    locationId: z.string().min(1).max(100),
  }),
  handler: async ({ db, body }) => {
    const itemId = await itemIdFor(db, body.itemId);
    const locationId = (await locationFor(db, body.locationId)).id;
    await unassignLocation(db, itemId, locationId);
    return { unassigned: true, itemId, locationId };
  },
});
