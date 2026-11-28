import "server-only";
import { connection } from "next/server";
import type { z } from "zod";
import { type Actor, authenticateRequest } from "@/server/auth/guards";
import type { ApiScope } from "@/server/auth/tokens";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import {
  ForbiddenError,
  NotFoundError,
  validationFromZod,
} from "@/server/errors";
import { readJsonBody } from "./body";
import { errorResponse, jsonResponse, Reply } from "./response";
import { strictDeep } from "./strict";

/**
 * The one wrapper every v1 handler goes through. In order it:
 *
 *  1. awaits `connection()`, so the handler runs per request;
 *  2. authenticates with `authenticateRequest(request, { scope })` (or, for
 *     "session" routes, accepts a signed-in browser session only);
 *  3. parses the route params, the query string and the JSON body with zod
 *     schemas that reject unknown fields at every depth;
 *  4. calls the handler with the parsed values;
 *  5. serialises the result (Dates as ISO strings), or turns whatever was
 *     thrown into the standard error body with the right status.
 *
 * Authentication comes before the body is read, so a caller without a valid
 * token learns nothing, not even that a body was too large.
 */

type Out<T> = T extends z.ZodType ? z.output<T> : undefined;

export type RouteOptions<
  P extends z.ZodType | undefined,
  Q extends z.ZodType | undefined,
  B extends z.ZodType | undefined,
> = {
  /**
   * The scope a bearer token needs ("admin" holds every scope). "session"
   * means a signed-in browser session only: any bearer token is refused.
   */
  scope: ApiScope | "session";
  /** Route params. A value that does not fit answers 404. */
  params?: P;
  /** Query string. Unknown parameters are rejected. */
  query?: Q;
  /** JSON body. Unknown fields are rejected. An empty body is `{}`. */
  body?: B;
  /** Status of a successful answer (default 200). */
  status?: number;
  handler: (context: {
    request: Request;
    db: Database;
    actor: Actor;
    params: Out<P>;
    query: Out<Q>;
    body: Out<B>;
    /** The Idempotency-Key header of a write, when sent. */
    idempotencyKey: string | undefined;
  }) => unknown | Promise<unknown>;
};

/**
 * What Next.js passes as a route handler's second argument. Next's generated
 * type check wants the handler's context to extend `{ params: Promise<{ id:
 * string }> }` for that route's own segments, so the params are typed loosely
 * here and validated by the route's `params` schema instead.
 */
export type RouteParamsContext = {
  // biome-ignore lint/suspicious/noExplicitAny: see above
  params: Promise<any>;
};

export type RouteHandler = (
  request: Request,
  context: RouteParamsContext,
) => Promise<Response>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * A signed-in browser session; refuses an API token however it is scoped.
 * The token is still verified first, so a wrong, expired or revoked token is a
 * 401, not a hint. Any valid token then gets the session-only answer: asking
 * for the "admin" scope makes authenticateRequest verify it and refuse a
 * narrower one with a scope error, which is turned into the same answer here,
 * so a read or write token is not told that an admin token would work.
 */
async function authenticateSession(
  request: Request,
  db: Database,
): Promise<Actor> {
  let actor: Actor;
  try {
    actor = await authenticateRequest(request, { scope: "admin", db });
  } catch (error) {
    // Only a verified token can lack a scope; a cookie holds them all.
    if (
      error instanceof ForbiddenError &&
      error.details?.requiredScope === "admin"
    ) {
      throw sessionOnlyError();
    }
    throw error;
  }
  if (actor.kind === "token") throw sessionOnlyError();
  return actor;
}

function sessionOnlyError(): ForbiddenError {
  return new ForbiddenError(
    "This endpoint is only available to a signed-in browser session, not to API tokens",
    { details: { sessionOnly: true } },
  );
}

function queryObject(request: Request): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  const search = new URL(request.url).searchParams;
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    result[key] = values.length === 1 ? (values[0] as string) : values;
  }
  return result;
}

function idempotencyKeyOf(request: Request): string | undefined {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return undefined;
  const value = request.headers.get("idempotency-key")?.trim();
  return value ? value : undefined;
}

export function route<
  P extends z.ZodType | undefined = undefined,
  Q extends z.ZodType | undefined = undefined,
  B extends z.ZodType | undefined = undefined,
>(options: RouteOptions<P, Q, B>): RouteHandler {
  const querySchema = options.query ? strictDeep(options.query) : undefined;
  const bodySchema = options.body ? strictDeep(options.body) : undefined;

  return async (request, context) => {
    await connection();
    try {
      const db = getDb();
      const actor =
        options.scope === "session"
          ? await authenticateSession(request, db)
          : await authenticateRequest(request, { scope: options.scope, db });

      let params: unknown;
      if (options.params) {
        const parsed = options.params.safeParse((await context.params) ?? {});
        if (!parsed.success) {
          throw new NotFoundError("Not found", {
            details: {
              issues: parsed.error.issues.map((issue) => ({
                path: issue.path.join("."),
                message: issue.message,
              })),
            },
          });
        }
        params = parsed.data;
      }

      let query: unknown;
      if (querySchema) {
        const parsed = querySchema.safeParse(queryObject(request));
        if (!parsed.success) {
          throw validationFromZod(parsed.error, "Invalid query parameters");
        }
        query = parsed.data;
      }

      let body: unknown;
      if (bodySchema) {
        const parsed = bodySchema.safeParse(await readJsonBody(request));
        if (!parsed.success) {
          throw validationFromZod(parsed.error, "Invalid request body");
        }
        body = parsed.data;
      }

      const result = await options.handler({
        request,
        db,
        actor,
        params: params as Out<P>,
        query: query as Out<Q>,
        body: body as Out<B>,
        idempotencyKey: idempotencyKeyOf(request),
      });

      if (result instanceof Response) return result;
      if (result instanceof Reply) {
        return jsonResponse(result.data, result.init);
      }
      if (result === undefined) {
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        });
      }
      return jsonResponse(result, { status: options.status ?? 200 });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
