import "server-only";
import type { ZodError } from "zod";

/**
 * Typed domain errors. Services throw these; server actions, REST handlers and
 * MCP tools turn them into responses with `httpStatus()` and `toErrorBody()`.
 * The `code` is part of the API contract and must stay stable.
 */

export type ErrorCode =
  | "not_found"
  | "conflict"
  | "insufficient_stock"
  | "validation_error"
  | "unauthorised"
  | "forbidden"
  | "rate_limited"
  | "unavailable";

export type ErrorDetails = Record<string, unknown>;

export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly code: ErrorCode;
  readonly details?: ErrorDetails;

  constructor(
    message: string,
    options?: { details?: ErrorDetails; cause?: unknown },
  ) {
    super(
      message,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = new.target.name;
    this.details = options?.details;
  }
}

export class NotFoundError extends AppError {
  readonly status = 404;
  readonly code: ErrorCode = "not_found";
}

export class ConflictError extends AppError {
  readonly status = 409;
  readonly code: ErrorCode = "conflict";
}

/**
 * A label of one size was refused because no printer it could go to holds a
 * roll of that size. Nothing was recorded or sent. `details` says which size,
 * and (for one candidate printer) which printer and what roll it holds.
 */
export class RollMismatchError extends ConflictError {}

/** A removal would take stock below zero. A conflict with a more specific code. */
export class InsufficientStockError extends ConflictError {
  override readonly code: ErrorCode = "insufficient_stock";
}

export class ValidationError extends AppError {
  readonly status = 400;
  readonly code: ErrorCode = "validation_error";
}

/** Not signed in, or the credentials or token are wrong. */
export class UnauthorisedError extends AppError {
  readonly status = 401;
  readonly code: ErrorCode = "unauthorised";
}

/** Signed in, but not allowed (for example a token without the needed scope). */
export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly code: ErrorCode = "forbidden";
}

/** An outside dependency (printer, supplier site, vision model) is not usable right now. */
export class UnavailableError extends AppError {
  readonly status = 503;
  readonly code: ErrorCode = "unavailable";
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** HTTP status for any thrown value: the error's own, or 500 for anything unexpected. */
export function httpStatus(error: unknown): number {
  return isAppError(error) ? error.status : 500;
}

export type ErrorBody = {
  error: {
    code: ErrorCode | "internal_error";
    message: string;
    details?: ErrorDetails;
  };
};

/**
 * JSON body for an error response. Unexpected errors are reported generically
 * so internals never leak; log them where they are caught.
 */
export function toErrorBody(error: unknown): ErrorBody {
  if (isAppError(error)) {
    return {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  return {
    error: { code: "internal_error", message: "Something went wrong." },
  };
}

/** A ValidationError listing every zod issue by path. */
export function validationFromZod(
  error: ZodError,
  message = "Invalid input",
): ValidationError {
  return new ValidationError(message, {
    details: {
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    },
    cause: error,
  });
}

export type PgErrorInfo = {
  /** SQLSTATE, e.g. "23505" unique violation, "23514" check, "23503" foreign key. */
  code: string;
  constraint?: string;
  message: string;
};

/**
 * Finds the PostgreSQL error inside whatever a driver threw. Drizzle wraps
 * driver errors in a DrizzleQueryError whose `cause` is the original, and both
 * `pg` and PGlite put the SQLSTATE in `code` and the constraint in `constraint`.
 */
export function pgErrorInfo(error: unknown): PgErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const candidate = current as Error & {
      code?: unknown;
      constraint?: unknown;
    };
    if (
      typeof candidate.code === "string" &&
      /^[0-9A-Z]{5}$/.test(candidate.code)
    ) {
      return {
        code: candidate.code,
        constraint:
          typeof candidate.constraint === "string"
            ? candidate.constraint
            : undefined,
        message: candidate.message,
      };
    }
    current = candidate.cause;
  }
  return undefined;
}

export const PG_UNIQUE_VIOLATION = "23505";
export const PG_CHECK_VIOLATION = "23514";
export const PG_FOREIGN_KEY_VIOLATION = "23503";
export const PG_DEADLOCK_DETECTED = "40P01";
export const PG_SERIALIZATION_FAILURE = "40001";
export const PG_NUMERIC_OUT_OF_RANGE = "22003";
export const PG_INVALID_TEXT_REPRESENTATION = "22P02";

/** Constraint that rejects an overdraw (stock.qty >= 0). */
export const STOCK_QTY_CONSTRAINT = "stock_qty_non_negative";

/**
 * Turns a recognised database constraint failure into a domain error, and
 * returns anything else unchanged. Use it in a catch block:
 * `throw translateDbError(error)`.
 */
export function translateDbError(error: unknown): unknown {
  if (isAppError(error)) {
    return error;
  }
  const info = pgErrorInfo(error);
  if (!info) {
    return error;
  }
  if (
    info.code === PG_CHECK_VIOLATION &&
    info.constraint === STOCK_QTY_CONSTRAINT
  ) {
    return new InsufficientStockError("Not enough stock", { cause: error });
  }
  if (info.code === PG_UNIQUE_VIOLATION) {
    return new ConflictError("That already exists", {
      details: info.constraint ? { constraint: info.constraint } : undefined,
      cause: error,
    });
  }
  if (info.code === PG_FOREIGN_KEY_VIOLATION) {
    return new ConflictError("Related records prevent this change", {
      details: info.constraint ? { constraint: info.constraint } : undefined,
      cause: error,
    });
  }
  if (info.code === PG_CHECK_VIOLATION) {
    return new ValidationError("A value is out of range", {
      details: info.constraint ? { constraint: info.constraint } : undefined,
      cause: error,
    });
  }
  if (
    info.code === PG_DEADLOCK_DETECTED ||
    info.code === PG_SERIALIZATION_FAILURE
  ) {
    // Two changes collided; nothing was written, so the caller may simply retry.
    return new ConflictError("Another change was in progress; try again", {
      details: { retryable: true },
      cause: error,
    });
  }
  if (info.code === PG_NUMERIC_OUT_OF_RANGE) {
    return new ValidationError("A number is out of range", { cause: error });
  }
  if (info.code === PG_INVALID_TEXT_REPRESENTATION) {
    return new ValidationError("An id or number is not valid", {
      cause: error,
    });
  }
  return error;
}
