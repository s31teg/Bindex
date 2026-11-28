import "server-only";
import { and, desc, eq, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import { apiTokens } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  NotFoundError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import {
  API_SCOPES,
  type ApiScope,
  generateApiToken,
  hashToken,
  isApiScope,
  parseApiToken,
} from "./tokens";

/**
 * API tokens for REST and MCP. The plaintext is returned once, at creation;
 * the database keeps only its SHA-256 and an 8-character prefix that lets a
 * person tell tokens apart.
 */

/** last_used_at is rewritten at most this often. */
export const API_TOKEN_TOUCH_INTERVAL_MS = 60 * 1000;

const createInput = z.object({
  name: z.string().trim().min(1, "Give the token a name").max(80),
  scopes: z
    .array(z.enum(API_SCOPES))
    .min(1, "Choose at least one scope")
    .transform((scopes) => [...new Set(scopes)]),
  expiresAt: z.date().nullable().optional(),
});

export type CreateApiTokenInput = {
  name: string;
  scopes: readonly ApiScope[];
  /** Optional expiry; must be in the future. */
  expiresAt?: Date | null;
};

export type ApiTokenSummary = {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type CreatedApiToken = ApiTokenSummary & {
  /** The full token. Shown exactly once; only its hash is stored. */
  token: string;
};

export type VerifiedApiToken = {
  tokenId: string;
  userId: string;
  scopes: ApiScope[];
};

const summaryColumns = {
  id: apiTokens.id,
  name: apiTokens.name,
  prefix: apiTokens.prefix,
  scopes: apiTokens.scopes,
  lastUsedAt: apiTokens.lastUsedAt,
  expiresAt: apiTokens.expiresAt,
  revokedAt: apiTokens.revokedAt,
  createdAt: apiTokens.createdAt,
};

function toSummary(row: {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}): ApiTokenSummary {
  return { ...row, scopes: row.scopes.filter(isApiScope) };
}

/** Creates a token for a user and returns the plaintext (once). */
export async function createApiToken(
  db: Database,
  userId: string,
  input: CreateApiTokenInput,
  now: Date = new Date(),
): Promise<CreatedApiToken> {
  const parsed = createInput.safeParse(input);
  if (!parsed.success) throw validationFromZod(parsed.error);
  const { name, scopes } = parsed.data;
  const expiresAt = parsed.data.expiresAt ?? null;
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    throw new ValidationError("The expiry must be in the future", {
      details: {
        issues: [{ path: "expiresAt", message: "Must be in the future" }],
      },
    });
  }
  const { token, prefix, hash } = generateApiToken();
  const [row] = await db
    .insert(apiTokens)
    .values({
      userId,
      name,
      prefix,
      tokenHash: hash,
      scopes,
      expiresAt,
      createdAt: now,
    })
    .returning(summaryColumns);
  if (!row) throw new Error("api token insert returned no row");
  return { ...toSummary(row), token };
}

/** A user's tokens, newest first. Never includes the hash. */
export async function listApiTokens(
  db: Database,
  userId: string,
): Promise<ApiTokenSummary[]> {
  const rows = await db
    .select(summaryColumns)
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));
  return rows.map(toSummary);
}

/**
 * Revokes a token. Revoking an already revoked token keeps its first
 * revocation time. Throws NotFoundError for a token the user does not own.
 */
export async function revokeApiToken(
  db: Database,
  userId: string,
  tokenId: string,
  now: Date = new Date(),
): Promise<void> {
  const [row] = await db
    .select({ id: apiTokens.id })
    .from(apiTokens)
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)));
  if (!row) throw new NotFoundError("Token not found");
  await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.id, tokenId), isNull(apiTokens.revokedAt)));
}

/**
 * Checks a presented token (the `Authorization: Bearer` value). Returns null
 * for anything malformed, unknown, revoked or expired. Records use at most
 * once a minute.
 */
export async function verifyPresentedApiToken(
  db: Database,
  presented: string | null | undefined,
  now: Date = new Date(),
): Promise<VerifiedApiToken | null> {
  if (!presented || !parseApiToken(presented)) return null;
  const [row] = await db
    .select({
      id: apiTokens.id,
      userId: apiTokens.userId,
      scopes: apiTokens.scopes,
      lastUsedAt: apiTokens.lastUsedAt,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hashToken(presented)));
  if (!row) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;

  const staleBefore = new Date(now.getTime() - API_TOKEN_TOUCH_INTERVAL_MS);
  if (!row.lastUsedAt || row.lastUsedAt.getTime() <= staleBefore.getTime()) {
    await db
      .update(apiTokens)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(apiTokens.id, row.id),
          or(
            isNull(apiTokens.lastUsedAt),
            lte(apiTokens.lastUsedAt, staleBefore),
          ),
        ),
      );
  }
  return {
    tokenId: row.id,
    userId: row.userId,
    scopes: row.scopes.filter(isApiScope),
  };
}
