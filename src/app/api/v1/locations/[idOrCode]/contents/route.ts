import { z } from "zod";
import {
  boolQuery,
  idOrCodeParam,
  list,
  locationFor,
  route,
} from "@/server/http";
import { getContents } from "@/server/services/locations";

/** GET /api/v1/locations/{idOrCode}/contents?recursive=: what is stored here. */
export const GET = route({
  scope: "read",
  params: z.object({ idOrCode: idOrCodeParam }),
  query: z.object({
    recursive: boolQuery.optional(),
    includeArchived: boolQuery.optional(),
  }),
  handler: async ({ db, params, query }) =>
    list(
      await getContents(db, (await locationFor(db, params.idOrCode)).id, query),
    ),
});
