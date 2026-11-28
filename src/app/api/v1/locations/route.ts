import { z } from "zod";
import { LOCATION_KINDS } from "@/lib/domain";
import { boolQuery, list, locationFor, route } from "@/server/http";
import { createLocation, getTree } from "@/server/services/locations";

/** GET /api/v1/locations: the whole place tree. POST: create a place. */

export const GET = route({
  scope: "read",
  query: z.object({ includeArchived: boolQuery.optional() }),
  handler: async ({ db, query }) => list(await getTree(db, query)),
});

export const POST = route({
  scope: "write",
  body: z.object({
    parentId: z.string().min(1).max(100).nullable().optional(),
    kind: z.enum(LOCATION_KINDS),
    name: z.string(),
    notes: z.string().nullable().optional(),
    sort: z.number().optional(),
  }),
  status: 201,
  handler: async ({ db, body }) => {
    const parentId = body.parentId
      ? (await locationFor(db, body.parentId)).id
      : null;
    return createLocation(db, { ...body, parentId });
  },
});
