import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import {
  gridAnswer,
  gridCells,
  gridSideSchema,
  gridSizeSchema,
  gridUndoToUnits,
} from "@/server/http/bin-units";
import { resizeGrid } from "@/server/services/bins";

/**
 * POST /api/v1/locations/{place}/grid/resize: change a Gridfinity grid's size.
 * The body is `{ across, deep, at }` in units, whole or half; `at` is
 * `{ cols: "right" | "left", rows: "front" | "back" }` (default right and
 * front). A change of half a unit is made only at the right or the front;
 * whole units may be added or removed at any side (bins shift, keeping their
 * names and codes). Shrinking is refused while a bin sits in a line that would
 * go. An organiser box is refused (400).
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: gridSizeSchema.extend({ at: gridSideSchema }),
  handler: async ({ db, params, body }) => {
    const { at, ...size } = body;
    const { place, undo } = await resizeGrid(
      db,
      (await locationFor(db, params.idOrCode)).id,
      gridCells(size),
      at ?? {},
    );
    return { ...gridAnswer(place), undo: gridUndoToUnits(undo) };
  },
});
