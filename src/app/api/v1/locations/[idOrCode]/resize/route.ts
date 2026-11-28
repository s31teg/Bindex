import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { resizeBox } from "@/server/services/locations";

/** POST /api/v1/locations/{box}/resize: change a box's grid (refused if it would drop a used cell). */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({ rows: z.number(), cols: z.number() }),
  handler: async ({ db, params, body }) =>
    resizeBox(db, (await locationFor(db, params.idOrCode)).id, body),
});
