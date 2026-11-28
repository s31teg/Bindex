import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { MAX_RAW_LENGTH, sendRaw } from "@/server/printing/printers";

/**
 * POST /api/v1/printers/{id}/raw: send ZPL text to the printer as written and
 * return its reply when the text asks a question. The most dangerous endpoint
 * the API has (it writes arbitrary bytes to the printer's address), so it
 * answers only to a signed-in browser session, never to an API token.
 */
export const POST = route({
  scope: "session",
  params: z.object({ id: uuidParam }),
  body: z.object({
    text: z.string().max(MAX_RAW_LENGTH * 2),
    expectReply: z.boolean().optional(),
  }),
  handler: ({ db, params, body }) =>
    sendRaw(db, params.id, body.text, { expectReply: body.expectReply }),
});
