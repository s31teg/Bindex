import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { removePlacePhoto } from "@/server/services/loose-contents";

/**
 * DELETE /api/v1/locations/{idOrCode}/photo: remove the place's photo (its row
 * and files go, unless an item or a draft has the same photo). The list of
 * loose contents stays.
 */
export const DELETE = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    removePlacePhoto(db, (await locationFor(db, params.idOrCode)).id),
});
