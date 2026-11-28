import "server-only";
import { z } from "zod";

/**
 * Building blocks for request schemas. Query-string values arrive as text, so
 * the parameter helpers convert them; JSON bodies use ordinary zod types.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A row id in a route. Anything else is a 404. */
export const uuidParam = z.string().regex(UUID, "Not a valid id");

/** An id or a short code in a route (the service decides which it is). */
export const idOrCodeParam = z.string().trim().min(1).max(100);

/** A whole number in a route (movement and print job ids). */
export const intParam = z
  .string()
  .regex(/^[1-9]\d{0,14}$/, "Not a valid id")
  .transform(Number);

/** An id in a body or query; the service reports an unknown one as 404. */
export const idString = z.string().min(1).max(64);

export const limitQuery = z
  .string()
  .regex(/^\d{1,4}$/, "limit must be a whole number")
  .transform(Number);

export const cursorQuery = z.string().min(1).max(2000);

export const boolQuery = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

/** `?q=` and similar free text. */
export const textQuery = z.string().max(500);

/** A date and time as ISO 8601 text, turned into a Date. */
export const isoDate = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const pageQuery = {
  limit: limitQuery.optional(),
  cursor: cursorQuery.optional(),
};
