import { z } from "zod";
import {
  idOrCodeParam,
  itemIdFor,
  list,
  pageQuery,
  route,
} from "@/server/http";
import { listMovements } from "@/server/services/stock";

/** GET /api/v1/items/{idOrCode}/movements: the item's ledger, newest first. */
export const GET = route({
  scope: "read",
  params: z.object({ idOrCode: idOrCodeParam }),
  query: z.object(pageQuery),
  handler: async ({ db, params, query }) => {
    const itemId = await itemIdFor(db, params.idOrCode);
    const { movements, nextCursor } = await listMovements(db, {
      itemId,
      ...query,
    });
    return list(movements, nextCursor);
  },
});
