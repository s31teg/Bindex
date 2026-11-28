import { list, route } from "@/server/http";
import { printerView } from "@/server/http/views";
import {
  createPrinter,
  createPrinterInputSchema,
  listPrinters,
} from "@/server/printing/printers";

/**
 * GET /api/v1/printers: the printers, the default first. POST: add one.
 * Admin only: a printer's host and port decide where this server connects.
 */

export const GET = route({
  scope: "admin",
  handler: async ({ db }) => list((await listPrinters(db)).map(printerView)),
});

export const POST = route({
  scope: "admin",
  body: createPrinterInputSchema,
  status: 201,
  handler: async ({ db, body }) => printerView(await createPrinter(db, body)),
});
