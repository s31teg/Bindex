import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { MAX_JOB_COPIES } from "@/server/printing/jobs";
import { printGlyphTest } from "@/server/printing/printers";

/** POST /api/v1/printers/{id}/glyph-test: print the glyph test label, for the roll this printer holds, to see which characters the font has. Answers with the ZPL sent and the size it was made for. Admin only. */
export const POST = route({
  scope: "admin",
  params: z.object({ id: uuidParam }),
  body: z.object({ copies: z.number().min(1).max(MAX_JOB_COPIES).optional() }),
  handler: async ({ db, params, body }) => {
    const { zpl, size } = await printGlyphTest(db, params.id, body);
    return { zpl, size };
  },
});
