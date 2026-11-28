import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { installFormats } from "@/server/printing/printers";

/**
 * POST /api/v1/printers/{id}/install-formats: store the label formats in the
 * printer's flash and read the directory back. `only` limits it to some
 * format names. Admin only.
 */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  body: z.object({
    only: z.array(z.string().min(1).max(40)).max(100).optional(),
  }),
  handler: ({ db, params, body }) => installFormats(db, params.id, body),
});
