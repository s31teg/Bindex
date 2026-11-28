import { z } from "zod";
import { reply, route, uuidParam } from "@/server/http";
import { commitIntake } from "@/server/services/intake";

/**
 * POST /api/v1/intakes/{id}/commit: turn the finished draft into an item, with
 * its photos, stock and supplier link, all or nothing. 400 lists what is
 * missing in `error.details.issues`.
 */
export const POST = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  handler: async ({ db, params, actor }) =>
    reply(await commitIntake(db, params.id, actor.label), { status: 201 }),
});
