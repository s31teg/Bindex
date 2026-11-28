import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { testConnection } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/test-connection: ask the printer who it is and store what it says (an unreachable printer is reported in the result, not as an error). Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => testConnection(db, params.id),
});
