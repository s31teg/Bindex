import { z } from "zod";
import { idOrCodeParam, itemIdFor, route } from "@/server/http";
import {
  addSupplierLink,
  supplierLinkInputSchema,
} from "@/server/services/suppliers";

/** POST /api/v1/items/{idOrCode}/supplier-links: add a place to reorder from. */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  body: supplierLinkInputSchema,
  status: 201,
  handler: async ({ db, params, body }) =>
    addSupplierLink(db, await itemIdFor(db, params.idOrCode), body),
});
