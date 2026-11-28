import { z } from "zod";
import { NotFoundError } from "@/server/errors";
import { idOrCodeParam, route } from "@/server/http";
import { resolveCode } from "@/server/services/codes";
import { getItem } from "@/server/services/items";
import { getLocation } from "@/server/services/locations";

/**
 * GET /api/v1/codes/{code}: what a label's short code points at. The code may
 * be typed loosely (any case, look-alike letters, a dash in the middle).
 */
export const GET = route({
  scope: "read",
  params: z.object({ code: idOrCodeParam }),
  handler: async ({ db, params }) => {
    const resolved = await resolveCode(db, params.code);
    if (resolved?.type === "item") {
      return {
        code: resolved.code,
        type: "item" as const,
        item: await getItem(db, resolved.itemId),
      };
    }
    if (resolved?.type === "location") {
      return {
        code: resolved.code,
        type: "location" as const,
        location: await getLocation(db, resolved.locationId),
      };
    }
    throw new NotFoundError("No item or place has that code", {
      details: { code: params.code },
    });
  },
});
