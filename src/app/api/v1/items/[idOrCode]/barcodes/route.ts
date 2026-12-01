import { z } from "zod";
import { idOrCodeParam, itemIdFor, reply, route } from "@/server/http";
import {
  apiBarcode,
  listBarcodes,
  rememberBarcode,
} from "@/server/services/barcodes";

/**
 * GET /api/v1/items/{idOrCode}/barcodes: the barcodes remembered for an item,
 * oldest first. POST: remember one (source `api`): 201 when it is new, 200
 * when the item already carries that barcode. Bindex never looks a barcode up
 * anywhere; it only remembers which item a barcode belongs to.
 */

const params = z.object({ idOrCode: idOrCodeParam });

export const GET = route({
  scope: "read",
  params,
  handler: async ({ db, params }) => ({
    barcodes: (
      await listBarcodes(db, await itemIdFor(db, params.idOrCode))
    ).map(apiBarcode),
  }),
});

export const POST = route({
  scope: "write",
  params,
  body: z.object({ text: z.string() }),
  handler: async ({ db, params, body }) => {
    const { barcode, added } = await rememberBarcode(db, {
      itemId: await itemIdFor(db, params.idOrCode),
      text: body.text,
      source: "api",
    });
    return reply(
      { barcode: apiBarcode(barcode), added },
      { status: added ? 201 : 200 },
    );
  },
});
