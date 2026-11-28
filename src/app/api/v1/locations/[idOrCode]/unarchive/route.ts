import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { unarchiveLocation } from "@/server/services/locations";

/** POST /api/v1/locations/{idOrCode}/unarchive: bring an archived place back. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    unarchiveLocation(db, (await locationFor(db, params.idOrCode)).id),
});
