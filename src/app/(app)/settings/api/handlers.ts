import "server-only";
import { z } from "zod";
import {
  type CreatedApiToken,
  createApiToken,
  revokeApiToken,
} from "@/server/auth/api-tokens";
import {
  NO_PASSWORD_CONTEXT,
  type PasswordContext,
  requirePasswordWhileOff,
} from "@/server/auth/owner-password";
import { API_SCOPES } from "@/server/auth/tokens";
import type { Database } from "@/server/db/types";

/** How long a new token lasts. "never" leaves the expiry empty. */
export const EXPIRY_CHOICES = ["never", "30", "90", "365"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export const createTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the token a name")
    .max(80, "Use 80 characters or fewer"),
  scopes: z.array(z.enum(API_SCOPES)).min(1, "Choose at least one scope"),
  expires: z.enum(EXPIRY_CHOICES).default("never"),
  /** The owner's password: asked only while sign-in is off. */
  password: z.string().max(1024).optional(),
});

export const revokeTokenSchema = z.object({ tokenId: z.uuid() });

/** What the browser is given once, when a token is created. */
export type NewTokenResult = {
  /** The whole token. Shown once; only its hash is stored. */
  token: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
};

export function expiryDate(
  choice: (typeof EXPIRY_CHOICES)[number],
  now: Date,
): Date | null {
  return choice === "never"
    ? null
    : new Date(now.getTime() + Number(choice) * DAY_MS);
}

export async function createTokenForUser(
  db: Database,
  userId: string,
  data: z.output<typeof createTokenSchema>,
  now: Date = new Date(),
  context: PasswordContext = NO_PASSWORD_CONTEXT,
): Promise<NewTokenResult> {
  // A token outlives sign-in being turned back on, so while sign-in is off
  // (or its state cannot be read) making one needs the password.
  await requirePasswordWhileOff(db, { password: data.password, context });
  const created: CreatedApiToken = await createApiToken(
    db,
    userId,
    {
      name: data.name,
      scopes: data.scopes,
      expiresAt: expiryDate(data.expires, now),
    },
    now,
  );
  return {
    token: created.token,
    name: created.name,
    prefix: created.prefix,
    scopes: created.scopes,
    expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
  };
}

export async function revokeTokenForUser(
  db: Database,
  userId: string,
  data: z.output<typeof revokeTokenSchema>,
): Promise<null> {
  await revokeApiToken(db, userId, data.tokenId);
  return null;
}
