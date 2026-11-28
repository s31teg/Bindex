import { z } from "zod";
import { idOrCodeParam, itemIdFor, route } from "@/server/http";
import {
  deleteItem,
  getItem,
  updateItem,
  updateItemInputSchema,
} from "@/server/services/items";

/** An item by id or short code: read, edit, delete. */

const params = z.object({ idOrCode: idOrCodeParam });

export const GET = route({
  scope: "read",
  params,
  handler: ({ db, params }) => getItem(db, params.idOrCode),
});

export const PATCH = route({
  scope: "write",
  params,
  body: updateItemInputSchema,
  handler: async ({ db, params, body }) =>
    updateItem(db, await itemIdFor(db, params.idOrCode), body),
});

export const DELETE = route({
  scope: "write",
  params,
  handler: async ({ db, params }) => {
    await deleteItem(db, await itemIdFor(db, params.idOrCode));
    return { deleted: true };
  },
});
