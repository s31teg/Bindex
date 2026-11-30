import { z } from "zod";
import { isBinGrid } from "@/lib/grid";
import { boolQuery, idOrCodeParam, locationFor, route } from "@/server/http";
import { heightSchema } from "@/server/http/bin-units";
import { getBinGrid, setHeight } from "@/server/services/bins";
import {
  deleteLocation,
  getBoxGrid,
  listChildren,
  updateLocation,
} from "@/server/services/locations";

/**
 * A place by id or short code. GET answers with the place, its path, its
 * children and its grid: an organiser box's compartments with their items, or a
 * Gridfinity grid's bins (from a drawer, shelf or other place with a grid; its
 * raw rows, columns and positions count cells of 21 mm, and `across`, `deep`,
 * `col`, `row` and `size` are in units of 42 mm). PATCH also takes
 * `heightUnits` for a box.
 */

const params = z.object({ idOrCode: idOrCodeParam });

export const GET = route({
  scope: "read",
  params,
  query: z.object({ includeArchived: boolQuery.optional() }),
  handler: async ({ db, params, query }) => {
    const location = await locationFor(db, params.idOrCode);
    const children = await listChildren(db, location.id, query);
    const grid =
      location.kind === "box" && location.gridRows !== null
        ? await getBoxGrid(db, location.id)
        : isBinGrid(location)
          ? await getBinGrid(db, location.id)
          : null;
    return { ...location, children, grid };
  },
});

export const PATCH = route({
  scope: "write",
  params,
  body: z.object({
    name: z.string().optional(),
    notes: z.string().nullable().optional(),
    sort: z.number().optional(),
    heightUnits: heightSchema.optional(),
  }),
  handler: async ({ db, params, body }) => {
    const id = (await locationFor(db, params.idOrCode)).id;
    const { heightUnits, ...rest } = body;
    if (heightUnits === undefined) return updateLocation(db, id, rest);
    // The height and the other fields are written together or not at all.
    return db.transaction(async (tx) => {
      await setHeight(tx, id, heightUnits);
      return updateLocation(tx, id, rest);
    });
  },
});

export const DELETE = route({
  scope: "write",
  params,
  handler: async ({ db, params }) => {
    const { deleted } = await deleteLocation(
      db,
      (await locationFor(db, params.idOrCode)).id,
    );
    return { deleted: true, locationsRemoved: deleted };
  },
});
