import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { MAX_JOB_COPIES } from "@/server/printing/jobs";
import { printTestLabel } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/test-print: print the calibration label for the printer's offsets, with the real QR code. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  body: z.object({ copies: z.number().min(1).max(MAX_JOB_COPIES).optional() }),
  handler: ({ db, params, body }) => printTestLabel(db, params.id, body),
});
