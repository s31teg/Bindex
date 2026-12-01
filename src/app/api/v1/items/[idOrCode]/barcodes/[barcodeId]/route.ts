import { z } from "zod";
import { idOrCodeParam, itemIdFor, route, uuidParam } from "@/server/http";
import { apiBarcode, forgetBarcode } from "@/server/services/barcodes";

/**
 * DELETE /api/v1/items/{idOrCode}/barcodes/{barcodeId}: forget one barcode of
 * an item (also of an archived item). Answers with the barcode removed, so a
 * client can put it back. 404 when the item does not carry it.
 */
export const DELETE = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam, barcodeId: uuidParam }),
  handler: async ({ db, params }) => ({
    barcode: apiBarcode(
      await forgetBarcode(db, {
        itemId: await itemIdFor(db, params.idOrCode),
        barcodeId: params.barcodeId,
      }),
    ),
  }),
});
