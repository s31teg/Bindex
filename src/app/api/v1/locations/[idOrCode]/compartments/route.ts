import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { createCompartment } from "@/server/services/locations";

/** POST /api/v1/locations/{box}/compartments: add a compartment where a cell has none. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    rowIdx: z.number(),
    colIdx: z.number(),
    rowSpan: z.number().optional(),
    colSpan: z.number().optional(),
    name: z.string().optional(),
    notes: z.string().nullable().optional(),
  }),
  status: 201,
  handler: async ({ db, params, body }) =>
    createCompartment(db, (await locationFor(db, params.idOrCode)).id, body),
});
