import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { printerView } from "@/server/http/views";
import {
  deletePrinter,
  getPrinter,
  updatePrinter,
  updatePrinterInputSchema,
} from "@/server/printing/printers";

/** One printer: read, change or remove it. Admin only. */

const params = z.object({ id: uuidParam });

export const GET = route({
  scope: "admin",
  params,
  handler: async ({ db, params }) =>
    printerView(await getPrinter(db, params.id)),
});

export const PATCH = route({
  scope: "admin",
  params,
  body: updatePrinterInputSchema,
  handler: async ({ db, params, body }) =>
    printerView(await updatePrinter(db, params.id, body)),
});

export const DELETE = route({
  scope: "admin",
  params,
  handler: async ({ db, params }) => {
    await deletePrinter(db, params.id);
    return { deleted: true };
  },
});
