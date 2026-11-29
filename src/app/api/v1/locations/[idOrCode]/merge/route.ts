import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { mergeCompartments } from "@/server/services/locations";

/**
 * POST /api/v1/locations/{box}/merge: merge a rectangle of cells into one
 * compartment. The other cells are hidden, not deleted (their codes, names and
 * history stay). The answer is the merged compartment with `hidden` (the cells
 * it hid) and `undo`, a split that puts every part back where it came from
 * while nothing in the compartment has changed.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    rowIdx: z.number(),
    colIdx: z.number(),
    rowSpan: z.number(),
    colSpan: z.number(),
  }),
  handler: async ({ db, params, body, actor }) => {
    const { compartment, hidden, undo } = await mergeCompartments(
      db,
      (await locationFor(db, params.idOrCode)).id,
      body,
      actor.label,
    );
    return { ...compartment, hidden, undo };
  },
});
