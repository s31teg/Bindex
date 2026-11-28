import { z } from "zod";
import { baseUrlSchema } from "@/lib/base-url";
import type { Database } from "@/server/db/types";
import { route } from "@/server/http";
import {
  clearSetting,
  getPublicBaseUrl,
  getSetting,
  setSetting,
} from "@/server/services/settings";
import { getStoreHost } from "@/server/services/store";
import { isVisionEnabled } from "@/server/services/vision";

/**
 * GET /api/v1/settings: the non-secret settings. PUT: change some of them.
 * Admin only.
 *
 * - `publicBaseUrl`: the address encoded into label QR codes. The stored
 *   setting wins over the PUBLIC_BASE_URL environment variable; `source`
 *   says which one is in force.
 * - `storeHost`: the supplier store Bindex may fetch product pages from.
 *
 * A PUT field set to `null` removes the stored value, so the default (or the
 * environment) applies again. Fields left out are unchanged.
 */

async function currentSettings(db: Database) {
  const stored = await getSetting(db, "publicBaseUrl");
  const effective = await getPublicBaseUrl(db);
  return {
    publicBaseUrl: effective,
    publicBaseUrlSource: stored
      ? ("setting" as const)
      : effective
        ? ("environment" as const)
        : null,
    storeHost: await getStoreHost(db),
    visionEnabled: isVisionEnabled(),
  };
}

export const GET = route({
  scope: "admin",
  handler: ({ db }) => currentSettings(db),
});

export const PUT = route({
  scope: "admin",
  body: z.object({
    publicBaseUrl: z.string().nullable().optional(),
    storeHost: z.string().nullable().optional(),
  }),
  handler: async ({ db, body }) => {
    // Validate everything before writing anything.
    const base =
      typeof body.publicBaseUrl === "string"
        ? baseUrlSchema.parse(body.publicBaseUrl)
        : undefined;
    await db.transaction(async (tx) => {
      if (body.publicBaseUrl === null) await clearSetting(tx, "publicBaseUrl");
      else if (base !== undefined) await setSetting(tx, "publicBaseUrl", base);
      if (body.storeHost === null) await clearSetting(tx, "storeHost");
      else if (body.storeHost !== undefined) {
        await setSetting(tx, "storeHost", body.storeHost);
      }
    });
    return currentSettings(db);
  },
});
