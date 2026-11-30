import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { dismissSuggestion } from "@/server/services/loose-contents";

/** DELETE /api/v1/locations/{idOrCode}/loose-contents/suggestion: dismiss the waiting suggestion. */
export const DELETE = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    dismissSuggestion(db, (await locationFor(db, params.idOrCode)).id),
});
