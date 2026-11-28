import { z } from "zod";
import { boolQuery, list, route } from "@/server/http";
import { reorderList } from "@/server/services/stock";

/**
 * GET /api/v1/stock/reorder: what to buy, with the primary supplier link and
 * packs to order. `onlyLow=false` lists every active item.
 */
export const GET = route({
  scope: "read",
  query: z.object({ onlyLow: boolQuery.optional() }),
  handler: async ({ db, query }) => list(await reorderList(db, query)),
});
