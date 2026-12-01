import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { undoAddBags } from "@/server/services/bags";

/**
 * POST /api/v1/locations/{idOrCode}/bags/undo: removes bags that
 * `.../bags` made, all or none. Ids that no longer exist are skipped. Once
 * any of them has moved, been archived, holds an item, has a photo, a list or
 * a label that was not cancelled, the whole undo is a 409 whose
 * `details.reason` says why. The answer is `{ removed }`.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    bagIds: z
      .array(z.uuid())
      .min(1, "Undo 1 to 30 bags at a time.")
      .max(30, "Undo at most 30 bags at a time."),
  }),
  handler: async ({ db, params, body }) =>
    undoAddBags(db, (await locationFor(db, params.idOrCode)).id, body.bagIds),
});
