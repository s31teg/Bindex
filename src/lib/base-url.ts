import { z } from "zod";

/**
 * A site address: http or https, a host, nothing after it. It is encoded into
 * label QR codes, so it is stored in a canonical form: the origin, lower-case
 * host, no trailing slash. One schema for the PUBLIC_BASE_URL environment
 * variable and the stored setting, so the two cannot disagree.
 */
function parseOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const plain =
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.pathname === "/" &&
      url.search === "" &&
      url.hash === "" &&
      url.username === "" &&
      url.password === "";
    return plain && url.hostname !== "" ? url.origin : null;
  } catch {
    return null;
  }
}

export const baseUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => parseOrigin(value) !== null,
    "Must be an http(s) address with no path, e.g. https://bindex.example.com",
  )
  .transform((value) => parseOrigin(value) as string);
