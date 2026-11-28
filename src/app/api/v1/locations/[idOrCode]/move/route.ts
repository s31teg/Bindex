import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { moveLocation } from "@/server/services/locations";

/** POST /api/v1/locations/{idOrCode}/move: put a place under another (null for the top level). */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({ parentId: z.string().min(1).max(100).nullable() }),
  handler: async ({ db, params, body }) => {
    const id = (await locationFor(db, params.idOrCode)).id;
    const parentId = body.parentId
      ? (await locationFor(db, body.parentId)).id
      : null;
    return moveLocation(db, id, parentId);
  },
});
