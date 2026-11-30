import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import {
  getLooseContents,
  saveLooseLines,
} from "@/server/services/loose-contents";

/**
 * GET /api/v1/locations/{idOrCode}/loose-contents: the place's photo, list
 * and waiting suggestion. PUT replaces the list: `rev` is the revision it was
 * read at (a list changed since is a 409 that carries the current one), and
 * `reviewed` the `at` of the suggestion the new list was made from.
 */
export const GET = route({
  scope: "read",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    getLooseContents(db, (await locationFor(db, params.idOrCode)).id),
});

export const PUT = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: z.object({
    lines: z.array(z.string().max(200)).max(50),
    rev: z.number().int().min(0),
    reviewed: z.iso.datetime({ offset: true }).optional(),
  }),
  handler: async ({ db, params, body }) =>
    saveLooseLines(db, (await locationFor(db, params.idOrCode)).id, body),
});
