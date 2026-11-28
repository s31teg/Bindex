import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { mergeCompartments } from "@/server/services/locations";

/** POST /api/v1/locations/{box}/merge: merge a rectangle of cells into one compartment. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    rowIdx: z.number(),
    colIdx: z.number(),
    rowSpan: z.number(),
    colSpan: z.number(),
  }),
  handler: async ({ db, params, body }) =>
    mergeCompartments(db, (await locationFor(db, params.idOrCode)).id, body),
});
