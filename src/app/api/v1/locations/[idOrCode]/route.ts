import { z } from "zod";
import { boolQuery, idOrCodeParam, locationFor, route } from "@/server/http";
import {
  deleteLocation,
  getBoxGrid,
  listChildren,
  updateLocation,
} from "@/server/services/locations";

/**
 * A place by id or short code. GET answers with the place, its path, its
 * children and, for a box with a grid, the grid with each compartment's items.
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
  }),
  handler: async ({ db, params, body }) =>
    updateLocation(db, (await locationFor(db, params.idOrCode)).id, body),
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
