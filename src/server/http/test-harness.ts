import "server-only";
import { SESSION_COOKIE_NAME } from "@/lib/auth-paths";
import type { ApiScope } from "@/lib/domain";
import { createApiToken } from "@/server/auth/api-tokens";
import { createSession } from "@/server/auth/sessions";
import type { Database } from "@/server/db/types";
import type { RouteHandler } from "./route";

/**
 * Test-only helpers for the API: a user with one token per scope and a session
 * cookie, and a `call` that builds a Request, runs an exported route handler and
 * reads the answer. Not imported by application code.
 */

export const ORIGIN = "https://bindex.example.com";

export type CallInit = {
  method?: string;
  /** Path under /api/v1, with an optional query string, e.g. "/items?kind=part". */
  path: string;
  /** JSON-serialised unless it is a string (sent as is). */
  body?: unknown;
  /** Route params, as Next.js passes them. */
  params?: Record<string, string>;
  /** "read" | "write" | "print" | "admin" token, "session", or "none". Default "admin". */
  as?: ApiScope | "session" | "none";
  headers?: Record<string, string>;
  /** Raw Authorization header; overrides `as`. */
  authorization?: string;
};

// biome-ignore lint/suspicious/noExplicitAny: tests read fields of arbitrary bodies
export type Answer<T = any> = {
  status: number;
  body: T;
  headers: Headers;
  text: string;
};

export async function createApiFixtures(db: Database, userId: string) {
  const tokens = {} as Record<ApiScope, string>;
  for (const scope of ["read", "write", "print", "admin"] as const) {
    tokens[scope] = (
      await createApiToken(db, userId, {
        name: `${scope} token`,
        scopes: [scope],
      })
    ).token;
  }
  const cookie = `${SESSION_COOKIE_NAME}=${(await createSession(db, userId)).token}`;

  // biome-ignore lint/suspicious/noExplicitAny: tests read fields of arbitrary bodies
  async function call<T = any>(
    handler: RouteHandler,
    init: CallInit,
  ): Promise<Answer<T>> {
    const method = init.method ?? "GET";
    const headers: Record<string, string> = { ...init.headers };
    const as = init.as ?? "admin";
    if (init.authorization !== undefined) {
      headers.authorization = init.authorization;
    } else if (as === "session") {
      headers.cookie = cookie;
      headers.origin ??= ORIGIN;
      headers.host ??= "bindex.example.com";
    } else if (as !== "none") {
      headers.authorization = `Bearer ${tokens[as]}`;
    }
    let body: BodyInit | undefined;
    if (init.body !== undefined) {
      body =
        typeof init.body === "string" ? init.body : JSON.stringify(init.body);
      headers["content-type"] ??= "application/json";
    }
    const response = await handler(
      new Request(`${ORIGIN}/api/v1${init.path}`, { method, headers, body }),
      { params: Promise.resolve(init.params ?? {}) },
    );
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text === "" ? null : JSON.parse(text);
    } catch {
      // Not JSON (CSV); the text is in `text`.
    }
    return {
      status: response.status,
      body: parsed as T,
      headers: response.headers,
      text,
    };
  }

  return { tokens, cookie, call };
}
