import { z } from "zod";
import { idOrCodeParam, itemIdFor, route } from "@/server/http";
import { archiveItem } from "@/server/services/items";

/** POST /api/v1/items/{idOrCode}/archive: hide an item from searches. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    archiveItem(db, await itemIdFor(db, params.idOrCode)),
});
