import { z } from "zod";
import { locationFor, route } from "@/server/http";
import { createBox } from "@/server/services/locations";

/** POST /api/v1/locations/boxes: an organiser box with one compartment per cell. */
export const POST = route({
  scope: "write",
  body: z.object({
    parentId: z.string().min(1).max(100).nullable().optional(),
    name: z.string(),
    rows: z.number(),
    cols: z.number(),
    notes: z.string().nullable().optional(),
    sort: z.number().optional(),
  }),
  status: 201,
  handler: async ({ db, body }) => {
    const parentId = body.parentId
      ? (await locationFor(db, body.parentId)).id
      : null;
    return createBox(db, { ...body, parentId });
  },
});
