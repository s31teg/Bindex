import { z } from "zod";
import { route } from "@/server/http";
import { printResultView } from "@/server/http/views";
import { retryPending } from "@/server/printing/jobs";

/**
 * POST /api/v1/print-jobs/retry-pending: resend every failed or waiting label
 * of a printer that fits the roll it holds. `left` counts the waiting labels
 * that were not taken because of their size (they stay waiting).
 */
export const POST = route({
  scope: "print",
  body: z.object({ printerId: z.string().min(1).max(64).optional() }),
  handler: async ({ db, body }) => {
    const result = await retryPending(db, body);
    return { ...printResultView(result), left: result.left };
  },
});
