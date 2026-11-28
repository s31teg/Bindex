import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { calibrate } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/calibrate: make the printer measure its labels and recalibrate its sensors. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  handler: async ({ db, params }) => {
    await calibrate(db, params.id);
    return { sent: true };
  },
});
