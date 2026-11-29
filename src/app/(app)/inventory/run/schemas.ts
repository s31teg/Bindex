import { z } from "zod";
import { RUN_KIND_IDS } from "@/lib/item-run";
import { runInputSchema } from "@/server/services/item-runs";

/**
 * What the run's actions accept. `runActionSchema` is the service's own
 * schema, so the action and `createRun` refuse the same requests.
 */

export const runActionSchema = runInputSchema;

export const runGridSchema = z
  .object({
    kind: z.enum(RUN_KIND_IDS),
    split: z
      .object({
        thread: z.string().max(8).optional(),
        finish: z.string().max(40).optional(),
        type: z.enum(["ring", "fork", "butt", "female", "male"]).optional(),
        form: z.enum(["insulated", "bare"]).optional(),
      })
      .strict()
      .optional(),
    placeId: z.uuid().nullable().optional(),
  })
  .strict();
