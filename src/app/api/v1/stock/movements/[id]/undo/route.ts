import { z } from "zod";
import { intParam, route, written } from "@/server/http";
import { undoMovement } from "@/server/services/stock";

/**
 * POST /api/v1/stock/movements/{id}/undo: reverse a movement with new ones
 * (a transfer is reversed as a whole). Idempotent with Idempotency-Key.
 */
export const POST = route({
  scope: "write",
  params: z.object({ id: intParam }),
  handler: async ({ db, params, actor, idempotencyKey }) => {
    const result = await undoMovement(db, params.id, actor.label, {
      idempotencyKey,
    });
    return written(result, result.replayed);
  },
});
