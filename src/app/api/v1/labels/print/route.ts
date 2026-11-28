import { z } from "zod";
import { itemIdFor, locationFor, route } from "@/server/http";
import { printResultView } from "@/server/http/views";
import {
  MAX_JOB_COPIES,
  MAX_TARGETS,
  printLabels,
} from "@/server/printing/jobs";

/**
 * POST /api/v1/labels/print: print labels. `targets` are items or places (ids
 * or short codes) with optional `copies`. A job the printer did not take is
 * recorded as "failed" in the print-job list (answered with 200 and
 * `ok: false`); nothing is retried by itself.
 */

const copies = z.number().min(1).max(MAX_JOB_COPIES).optional();

const target = z.union([
  z.strictObject({ itemId: z.string().min(1).max(100), copies }),
  z.strictObject({ locationId: z.string().min(1).max(100), copies }),
]);

export const POST = route({
  scope: "print",
  body: z.object({
    targets: z.array(target).min(1).max(MAX_TARGETS),
    printerId: z.string().min(1).max(64).optional(),
  }),
  handler: async ({ db, body, actor }) => {
    const targets = [];
    for (const entry of body.targets) {
      targets.push(
        "itemId" in entry
          ? { itemId: await itemIdFor(db, entry.itemId), copies: entry.copies }
          : {
              locationId: (await locationFor(db, entry.locationId)).id,
              copies: entry.copies,
            },
      );
    }
    const result = await printLabels(db, {
      targets,
      printerId: body.printerId,
      actor: actor.label,
    });
    return printResultView(result);
  },
});
