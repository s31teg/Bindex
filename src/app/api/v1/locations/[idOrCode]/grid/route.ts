import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import {
  gridAnswer,
  gridCells,
  gridSizeSchema,
  gridUndoToUnits,
} from "@/server/http/bin-units";
import { addGrid, removeGrid } from "@/server/services/bins";

const params = z.object({ idOrCode: idOrCodeParam });

/**
 * POST /api/v1/locations/{place}/grid: give a drawer, shelf or other place a
 * Gridfinity grid. The body is `{ across, deep }` in units of 42 mm, whole or
 * half (9.5), 1 to 24 across and 1 to 12 front to back. Every box already in
 * the place takes one unit and is off the grid. An organiser box is refused
 * (400): its cells are compartments. The answer carries `undo`.
 */
export const POST = route({
  scope: "write",
  params,
  body: gridSizeSchema,
  status: 201,
  handler: async ({ db, params, body }) => {
    const { rows, cols } = gridCells(body);
    const { place, arrived, undo } = await addGrid(
      db,
      (await locationFor(db, params.idOrCode)).id,
      rows,
      cols,
    );
    return { ...gridAnswer(place), arrived, undo: gridUndoToUnits(undo) };
  },
});

/**
 * DELETE /api/v1/locations/{place}/grid: take the grid off while no bin has a
 * position on it. An organiser box is refused (400).
 */
export const DELETE = route({
  scope: "write",
  params,
  handler: async ({ db, params }) => {
    const { place, undo } = await removeGrid(
      db,
      (await locationFor(db, params.idOrCode)).id,
    );
    return { ...gridAnswer(place), undo: gridUndoToUnits(undo) };
  },
});
