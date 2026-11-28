import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { getCheck } from "@/server/services/stock-checks";

/** GET /api/v1/stock-checks/{id}: progress and every line, grouped by place. */
export const GET = route({
  scope: "read",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => getCheck(db, params.id),
});
