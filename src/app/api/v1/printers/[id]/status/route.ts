import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { getStatus } from "@/server/printing/printers";

/** GET or POST /api/v1/printers/{id}/status: the printer's state in plain English (an unreachable printer is reported as offline). Admin only. */
const status = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => getStatus(db, params.id),
});

export const GET = status;
export const POST = status;
