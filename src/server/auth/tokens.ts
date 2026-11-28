import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { API_SCOPES, type ApiScope } from "@/lib/domain";

/**
 * Random credentials. Only the SHA-256 (hex) of a token is stored, so a copy
 * of the database cannot be used to sign in. The tokens carry 256 bits of
 * randomness, so a fast hash is appropriate here (unlike passwords).
 */

export { API_SCOPES, type ApiScope };

/** Hex SHA-256 of a token. This is what is stored and looked up. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** A browser session token (the cookie value) and the hash to store for it. */
export function generateSessionToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const API_TOKEN_PATTERN = /^bdx_([0-9a-f]{8})_([A-Za-z0-9_-]{43})$/;

/**
 * An API token for REST and MCP: `bdx_<8-char prefix>_<secret>`. The prefix is
 * not secret; it is stored and shown so a person can tell tokens apart. The
 * secret is 256 random bits. The whole token is shown once and never stored.
 */
export function generateApiToken(): {
  token: string;
  prefix: string;
  hash: string;
} {
  const prefix = randomBytes(4).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const token = `bdx_${prefix}_${secret}`;
  return { token, prefix, hash: hashToken(token) };
}

/** Splits a presented API token; null when it is not shaped like one. */
export function parseApiToken(
  value: string,
): { prefix: string; secret: string } | null {
  const match = API_TOKEN_PATTERN.exec(value);
  return match
    ? { prefix: match[1] as string, secret: match[2] as string }
    : null;
}

/** Cheap shape check, to tell an API token from a session token. */
export function looksLikeApiToken(value: string): boolean {
  return API_TOKEN_PATTERN.test(value);
}

/** Constant-time comparison of two hex digests. */
export function hashesEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** True when `token` is well formed and hashes to `storedHash`. */
export function verifyApiToken(token: string, storedHash: string): boolean {
  return looksLikeApiToken(token) && hashesEqual(hashToken(token), storedHash);
}

/** True when `token` hashes to `storedHash` (session tokens). */
export function verifySessionToken(token: string, storedHash: string): boolean {
  return hashesEqual(hashToken(token), storedHash);
}

export function isApiScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value);
}

/**
 * Whether granted scopes allow an operation needing `required`. `admin`
 * implies every other scope.
 */
export function hasScope(
  granted: readonly string[],
  required: ApiScope,
): boolean {
  return granted.includes("admin") || granted.includes(required);
}
