import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { addBags } from "@/server/services/bags";

const COUNT = "Add 1 to 30 bags at a time.";

/**
 * POST /api/v1/locations/{idOrCode}/bags: adds 1 to 30 bags to a storage box
 * in one transaction, each with its short code. A bag with no `name` is
 * "Bag <n>", numbered on from the highest "Bag n" among the box's places
 * (archived ones included) and the names of the entries before it in the same
 * request. `description` (one line, at most 60 characters) becomes the first
 * line of its notes. The answer is `{ box, bags, undo: { bagIds } }`: send
 * `undo` to `.../bags/undo` to remove them again. A place that is not a
 * storage box is refused (400); an archived box or a taken name is a 409.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    bags: z
      .array(
        z.object({
          description: z.string().nullable().optional(),
          name: z.string().optional(),
        }),
      )
      .min(1, COUNT)
      .max(30, COUNT),
  }),
  status: 201,
  handler: async ({ db, params, body }) =>
    addBags(db, (await locationFor(db, params.idOrCode)).id, body.bags),
});
