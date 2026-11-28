import { z } from "zod";
import { ITEM_KINDS } from "@/lib/domain";
import {
  boolQuery,
  idString,
  list,
  locationFor,
  pageQuery,
  route,
  textQuery,
} from "@/server/http";
import {
  createItem,
  createItemInputSchema,
  searchItems,
} from "@/server/services/items";

/**
 * GET /api/v1/items: search and list items (`locationId` is an id or a short code). POST /api/v1/items: create one,
 * optionally placed (`placement.locationId` is an id or a short code).
 */

export const GET = route({
  scope: "read",
  query: z.object({
    q: textQuery.optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    locationId: idString.optional(),
    state: z.enum(["low", "out", "ok"]).optional(),
    includeArchived: boolQuery.optional(),
    ...pageQuery,
  }),
  handler: async ({ db, query }) => {
    const { q, locationId, ...rest } = query;
    // A place is an id or a short code everywhere in the API.
    const place = locationId ? await locationFor(db, locationId) : null;
    const result = await searchItems(db, {
      ...rest,
      query: q,
      locationId: place?.id,
    });
    return list(result.items, result.nextCursor);
  },
});

export const POST = route({
  scope: "write",
  body: createItemInputSchema.extend({
    // A short code is accepted as well as the id; the service takes the id.
    placement: z
      .object({ locationId: idString, quantity: z.number() })
      .optional(),
  }),
  status: 201,
  handler: async ({ db, body, actor }) =>
    createItem(
      db,
      {
        ...body,
        placement: body.placement && {
          quantity: body.placement.quantity,
          locationId: (await locationFor(db, body.placement.locationId)).id,
        },
      },
      actor.label,
    ),
});
