import { z } from "zod";
import { intParam, route } from "@/server/http";
import { printResultView } from "@/server/http/views";
import { retryJob } from "@/server/printing/jobs";

/** POST /api/v1/print-jobs/{id}/retry: send a failed or waiting label again. */
export const POST = route({
  scope: "print",
  params: z.object({ id: intParam }),
  body: z.object({ printerId: z.string().min(1).max(64).optional() }),
  handler: async ({ db, params, body }) => {
    const result = await retryJob(db, params.id, body);
    return printResultView(result);
  },
});
