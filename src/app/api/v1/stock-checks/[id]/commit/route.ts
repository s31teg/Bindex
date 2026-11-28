import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { commitCheck } from "@/server/services/stock-checks";

/**
 * POST /api/v1/stock-checks/{id}/commit: write the counts to the ledger, all
 * or nothing. `treatUncountedAsZero` counts every line you did not count as 0.
 */
export const POST = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  body: z.object({ treatUncountedAsZero: z.boolean().optional() }),
  handler: ({ db, params, body, actor }) =>
    commitCheck(db, params.id, body, actor.label),
});
