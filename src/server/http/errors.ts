import "server-only";
import { AppError, type ErrorCode } from "@/server/errors";

/**
 * Request-level failures that belong to the HTTP layer rather than to a
 * service. They use the standard error body; the `code` stays one of the
 * documented codes ("validation_error"), the HTTP status says what is wrong.
 */

/** The request body is bigger than the endpoint accepts. HTTP 413. */
export class PayloadTooLargeError extends AppError {
  readonly status = 413;
  readonly code: ErrorCode = "validation_error";
}

/** The body is not JSON. HTTP 415. */
export class UnsupportedMediaTypeError extends AppError {
  readonly status = 415;
  readonly code: ErrorCode = "validation_error";
}
