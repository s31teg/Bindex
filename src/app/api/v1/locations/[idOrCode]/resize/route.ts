import { z } from "zod";
import { isBinGrid } from "@/lib/grid";
import { ValidationError } from "@/server/errors";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { resizeBox } from "@/server/services/locations";

/**
 * POST /api/v1/locations/{box}/resize: change an organiser box's grid (refused
 * if it would drop a used cell). A drawer, shelf or other place with a grid is
 * refused (400): it is resized with POST /locations/{place}/grid/resize.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({ rows: z.number(), cols: z.number() }),
  handler: async ({ db, params, body }) => {
    const place = await locationFor(db, params.idOrCode);
    if (isBinGrid(place)) {
      throw new ValidationError(
        `${place.name} is a bin grid; resize it with POST /locations/{place}/grid/resize.`,
        { details: { id: place.id, reason: "bin-grid" } },
      );
    }
    // The answer stays the box, what was added and what was removed: `before` is for the page's Undo.
    const { box, added, removed } = await resizeBox(db, place.id, body);
    return { box, added, removed };
  },
});
