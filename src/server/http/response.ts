import "server-only";
import { ZodError } from "zod";
import { retryAfterHeaders } from "@/server/auth/rate-limit";
import {
  type ErrorBody,
  httpStatus,
  isAppError,
  toErrorBody,
  validationFromZod,
} from "@/server/errors";

/**
 * Response building shared by every v1 handler. Errors always look like
 * `{"error": {"code", "message", "details"?}}`; lists like
 * `{"items": [...], "nextCursor": string | null}`.
 */

export const NO_STORE = "no-store";

export type ListBody<T> = { items: T[]; nextCursor: string | null };

/** The standard list body. */
export function list<T>(
  items: readonly T[],
  nextCursor: string | null = null,
): ListBody<T> {
  return { items: [...items], nextCursor };
}

/** A success with its own status or headers (for example 201 and a Location). */
export class Reply {
  constructor(
    readonly data: unknown,
    readonly init: { status?: number; headers?: Record<string, string> } = {},
  ) {}
}

export function reply(
  data: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Reply {
  return new Reply(data, init);
}

/**
 * JSON text for a result. Dates become ISO 8601 strings (their own toJSON);
 * a bigint becomes a number when it is safe and a string when it is not.
 */
export function toJson(data: unknown): string {
  return JSON.stringify(data, (_key, value: unknown) => {
    if (typeof value === "bigint") {
      return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
        value >= BigInt(Number.MIN_SAFE_INTEGER)
        ? Number(value)
        : value.toString();
    }
    return value;
  });
}

export function jsonResponse(
  data: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(toJson(data), {
    status: init.status ?? 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": NO_STORE,
      ...init.headers,
    },
  });
}

/**
 * The response for anything thrown. A domain error keeps its status, code and
 * message; anything else is logged and reported as a generic 500, so internals
 * never leak. A 429 carries Retry-After and a 401 says which scheme to use.
 */
export function errorResponse(error: unknown): Response {
  const failure = error instanceof ZodError ? validationFromZod(error) : error;
  if (!isAppError(failure)) {
    console.error("[api] unexpected error:", failure);
  }
  const status = httpStatus(failure);
  const body: ErrorBody = toErrorBody(failure);
  return jsonResponse(body, {
    status,
    headers: {
      ...retryAfterHeaders(failure),
      ...(status === 401
        ? { "WWW-Authenticate": 'Bearer realm="bindex"' }
        : {}),
    },
  });
}

/** 201 for a write that happened, 200 for a replay of an Idempotency-Key. */
export function written(data: unknown, replayed: boolean): Reply {
  return new Reply(data, { status: replayed ? 200 : 201 });
}
