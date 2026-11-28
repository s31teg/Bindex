import { z } from "zod";
import { intParam, route } from "@/server/http";
import { jobView } from "@/server/http/views";
import { cancelJob } from "@/server/printing/jobs";

/** POST /api/v1/print-jobs/{id}/cancel: drop a failed or waiting label from the tray. */
export const POST = route({
  scope: "print",
  params: z.object({ id: intParam }),
  handler: async ({ db, params }) => jobView(await cancelJob(db, params.id)),
});
