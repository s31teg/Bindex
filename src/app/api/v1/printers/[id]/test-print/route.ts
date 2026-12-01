import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { MAX_JOB_COPIES } from "@/server/printing/jobs";
import { printTestLabel } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/test-print: print the calibration label for the roll this printer holds (the 35 × 15 mm one, or the 50 × 40 mm one while that roll is in), with the real QR code. Answers with the ZPL sent and the size it was made for. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  body: z.object({ copies: z.number().min(1).max(MAX_JOB_COPIES).optional() }),
  handler: async ({ db, params, body }) => {
    const { zpl, size } = await printTestLabel(db, params.id, body);
    return { zpl, size };
  },
});
