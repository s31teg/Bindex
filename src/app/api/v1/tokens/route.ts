import { z } from "zod";
import { API_SCOPES } from "@/lib/domain";
import { createApiToken, listApiTokens } from "@/server/auth/api-tokens";
import { isoDate, list, route } from "@/server/http";

/**
 * GET /api/v1/tokens: your API tokens (never their secrets). POST: create
 * one. The full token is in the answer once and cannot be shown again.
 * Signed-in browser session only: a token cannot mint or list tokens.
 */

export const GET = route({
  scope: "session",
  handler: async ({ db, actor }) => list(await listApiTokens(db, actor.userId)),
});

export const POST = route({
  scope: "session",
  body: z.object({
    name: z.string(),
    scopes: z.array(z.enum(API_SCOPES)),
    expiresAt: isoDate.nullable().optional(),
  }),
  status: 201,
  handler: ({ db, body, actor }) => createApiToken(db, actor.userId, body),
});
