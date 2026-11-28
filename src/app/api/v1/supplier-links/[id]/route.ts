import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import {
  removeSupplierLink,
  supplierLinkPatchSchema,
  updateSupplierLink,
} from "@/server/services/suppliers";

/** PATCH or DELETE /api/v1/supplier-links/{id}. */

const params = z.object({ id: uuidParam });

export const PATCH = route({
  scope: "write",
  params,
  body: supplierLinkPatchSchema,
  handler: ({ db, params, body }) => updateSupplierLink(db, params.id, body),
});

export const DELETE = route({
  scope: "write",
  params,
  handler: async ({ db, params }) => {
    await removeSupplierLink(db, params.id);
    return { deleted: true };
  },
});
