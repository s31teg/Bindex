/**
 * Cleans a supplier product URL before it is stored: tracking parameters and
 * the fragment go, everything else stays. In particular `id` is kept, because
 * on a shop page it selects the product variant.
 */

export class InvalidUrlError extends Error {
  constructor(message = "Not a valid http(s) URL") {
    super(message);
    this.name = "InvalidUrlError";
  }
}

const TRACKING_PARAMS = new Set([
  "gclid",
  "fbclid",
  "msclkid",
  "srsltid",
  "oseid",
  "ls",
  "from",
  "ref",
  "tag",
  "aff",
  "affiliate",
]);

/** True for a query parameter that only tells the shop where the click came from. */
export function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.startsWith("utm_") ||
    lower.startsWith("aff_") ||
    TRACKING_PARAMS.has(lower)
  );
}

function paramName(pair: string): string {
  const raw = pair.split("=", 1)[0] ?? "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return raw;
  }
}

/**
 * The URL without tracking parameters, fragment or credentials, with a
 * lower-case host. The remaining query keeps its order and exact encoding.
 * Throws `InvalidUrlError` for anything that is not an http(s) URL.
 */
export function cleanStoreUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new InvalidUrlError();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new InvalidUrlError("Only http and https URLs are allowed");
  }
  if (!url.hostname) {
    throw new InvalidUrlError();
  }
  url.hash = "";
  url.username = "";
  url.password = "";
  const kept = url.search
    .slice(1)
    .split("&")
    .filter((pair) => pair !== "" && !isTrackingParam(paramName(pair)));
  url.search = kept.length > 0 ? `?${kept.join("&")}` : "";
  return url.toString();
}

/** `cleanStoreUrl` that returns null instead of throwing. */
export function tryCleanStoreUrl(input: string): string | null {
  try {
    return cleanStoreUrl(input);
  } catch {
    return null;
  }
}

/** The `id` query parameter, which selects a variant on a shop product page. */
export function variantIdFromUrl(url: string): string | null {
  try {
    const id = new URL(url).searchParams.get("id");
    return id && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}
