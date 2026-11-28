import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { removeFormats } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/remove-formats: delete Bindex's stored formats from the printer. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => removeFormats(db, params.id),
});
