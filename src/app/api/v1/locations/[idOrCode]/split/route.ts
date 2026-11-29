import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { splitCompartment } from "@/server/services/locations";

/**
 * POST /api/v1/locations/{compartment}/split: split a merged compartment. It
 * brings back the cells the latest merge hid, with their own codes, and makes
 * new compartments only for cells nothing can bring back. What the compartment
 * holds goes where `placements` say (each part's quantities must add up to
 * what it holds), or, without them, whole to the cell each part mostly came
 * from. The answer lists `compartments`, `restored`, `created`, `moved` and
 * `undo` (a merge of the same rectangle).
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    placements: z
      .array(
        z.object({
          itemId: z.string().min(1).max(100),
          cellId: z.string().min(1).max(100),
          qty: z.number(),
        }),
      )
      .max(500)
      .optional(),
  }),
  handler: async ({ db, params, body, actor }) =>
    splitCompartment(db, (await locationFor(db, params.idOrCode)).id, {
      ...(body.placements ? { placements: body.placements } : {}),
      actor: actor.label,
    }),
});
