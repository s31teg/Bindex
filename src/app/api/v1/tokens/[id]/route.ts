import { z } from "zod";
import { revokeApiToken } from "@/server/auth/api-tokens";
import { route, uuidParam } from "@/server/http";

/** DELETE /api/v1/tokens/{id}: revoke a token. Signed-in browser session only. */
export const DELETE = route({
  scope: "session",
  params: z.object({ id: uuidParam }),
  handler: async ({ db, params, actor }) => {
    await revokeApiToken(db, actor.userId, params.id);
    return { revoked: true };
  },
});
