import "server-only";
import { ValidationError } from "@/server/errors";
import { PayloadTooLargeError, UnsupportedMediaTypeError } from "./errors";

/** Largest JSON body any endpoint accepts. Photos have their own route. */
export const MAX_BODY_BYTES = 1024 * 1024;

function tooLarge(): PayloadTooLargeError {
  return new PayloadTooLargeError(
    `The request body is larger than ${MAX_BODY_BYTES} bytes.`,
    { details: { maxBytes: MAX_BODY_BYTES } },
  );
}

/**
 * Reads at most MAX_BODY_BYTES from the request. A Content-Length above the
 * limit is refused before anything is read; the bytes actually received are
 * counted too, so a missing or false Content-Length cannot lift the limit.
 */
async function readLimited(request: Request): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isFinite(length) || length < 0) {
      throw new ValidationError("The Content-Length header is not valid.");
    }
    if (length > MAX_BODY_BYTES) throw tooLarge();
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

const JSON_TYPE = /^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i;

/**
 * The request's JSON body. An empty body is `{}`, so an endpoint whose fields
 * are all optional works with no body at all. Anything else must be a JSON
 * object sent with a JSON content type.
 */
export async function readJsonBody(request: Request): Promise<unknown> {
  const bytes = await readLimited(request);
  if (bytes.byteLength === 0) return {};
  const contentType = request.headers.get("content-type") ?? "";
  if (!JSON_TYPE.test(contentType)) {
    throw new UnsupportedMediaTypeError(
      "Send the body as JSON with Content-Type: application/json.",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    throw new ValidationError("The request body is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new ValidationError("The request body must be a JSON object.");
  }
  return parsed;
}
