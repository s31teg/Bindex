import { z } from "zod";
import { idOrCodeParam, itemIdFor, route } from "@/server/http";
import { unarchiveItem } from "@/server/services/items";

/** POST /api/v1/items/{idOrCode}/unarchive: bring an archived item back. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    unarchiveItem(db, await itemIdFor(db, params.idOrCode)),
});
