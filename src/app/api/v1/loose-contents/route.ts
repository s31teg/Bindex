import { z } from "zod";
import { idString, limitQuery, list, locationFor, route } from "@/server/http";
import { searchLooseContents } from "@/server/services/loose-contents";

/**
 * GET /api/v1/loose-contents?q=: the places whose list has a line that matches
 * (`locationId`, an id or a short code, limits it to that place and what is
 * beneath it). Loose contents are not stock: a hit has no quantity.
 */
export const GET = route({
  scope: "read",
  query: z.object({
    q: z.string().min(1).max(200),
    locationId: idString.optional(),
    limit: limitQuery.optional(),
  }),
  handler: async ({ db, query }) => {
    const place = query.locationId
      ? await locationFor(db, query.locationId)
      : null;
    const hits = await searchLooseContents(db, {
      query: query.q,
      locationId: place?.id,
      limit: query.limit,
    });
    return list(hits);
  },
});
