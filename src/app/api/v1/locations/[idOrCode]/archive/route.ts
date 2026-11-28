import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { archiveLocation } from "@/server/services/locations";

/** POST /api/v1/locations/{idOrCode}/archive: hide a place and everything under it (refused while it holds stock). */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    archiveLocation(db, (await locationFor(db, params.idOrCode)).id),
});
