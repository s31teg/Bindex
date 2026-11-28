import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { verifyFormats } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/verify-formats: compare the formats on the printer with the ones Bindex would install now. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => verifyFormats(db, params.id),
});
