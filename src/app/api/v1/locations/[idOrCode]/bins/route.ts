import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import {
  binChangeSchema,
  bodyChangesToCells,
  undoToUnits,
} from "@/server/http/bin-units";
import { arrangeBins } from "@/server/services/bins";

/**
 * POST /api/v1/locations/{place}/bins: change the bins of a Gridfinity grid.
 * The body is `{ changes: [...] }`, applied in one transaction (all or
 * nothing). Each change has an `op` (add, place, moveTo, liftOut, remove,
 * restore, delete or setHeight), and positions are `{ col, row, across, deep }`
 * in units of 42 mm from the back-left corner, 0-based, each a multiple of 0.5.
 * The answer is `{ gridId, bins, notes, undo }`: `undo` is the exact reverse,
 * in the same units, and can be sent back as `changes`. An organiser box is
 * refused (400). Moving a bin moves no stock.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({ changes: z.array(binChangeSchema).max(500) }),
  handler: async ({ db, params, body }) => {
    const answer = await arrangeBins(
      db,
      (await locationFor(db, params.idOrCode)).id,
      bodyChangesToCells(body.changes),
    );
    return { ...answer, undo: undoToUnits(answer.undo) };
  },
});
