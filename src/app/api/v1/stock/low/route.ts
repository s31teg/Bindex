import { z } from "zod";
import { limitQuery, list, route } from "@/server/http";
import { lowStock } from "@/server/services/stock";

/** GET /api/v1/stock/low: items at or below their minimum in force, worst first. */
export const GET = route({
  scope: "read",
  query: z.object({ limit: limitQuery.optional() }),
  handler: async ({ db, query }) => list(await lowStock(db, query)),
});
