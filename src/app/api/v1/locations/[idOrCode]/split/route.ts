import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { splitCompartment } from "@/server/services/locations";

/** POST /api/v1/locations/{compartment}/split: split a merged compartment into single cells. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) => ({
    compartments: await splitCompartment(
      db,
      (await locationFor(db, params.idOrCode)).id,
    ),
  }),
});
