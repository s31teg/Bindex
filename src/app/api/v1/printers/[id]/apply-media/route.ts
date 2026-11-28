import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { applyMedia } from "@/server/printing/printers";

/**
 * POST /api/v1/printers/{id}/apply-media: send the label size, tracking mode,
 * speed and darkness. `persist: true` also saves them in the printer. Admin only.
 */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  body: z.object({ persist: z.boolean().optional() }),
  handler: ({ db, params, body }) =>
    applyMedia(db, params.id, { persist: body.persist ?? false }),
});
