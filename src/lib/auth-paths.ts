/**
 * Pure helpers shared by the request gate (src/proxy.ts) and the server-side
 * auth modules: the session cookie's name and attributes, and the rules for
 * which paths need a session.
 *
 * It lives in src/lib, not src/server: the proxy bundle imports it, and
 * everything here is plain string handling (no `server-only`, no Node
 * built-ins).
 */

import { isAppPagePath } from "@/lib/navigation/pages";

export const SESSION_COOKIE_NAME = "bindex_session";

/**
 * Request header the proxy sets on every request it forwards: the path and
 * query the browser asked for. A Server Component cannot see its own URL, and
 * requireUserOrRedirect() needs it for `/login?next=`. The proxy overwrites any
 * value the client sent, and the value always goes through safeNextPath.
 */
export const RETURN_TO_HEADER = "x-bindex-return-to";

/**
 * True when `value` could be a session token: 32 random bytes as base64url,
 * which is exactly 43 characters. Whether it is a *live* session is decided
 * against the database (validateSession); this cheap check lets the proxy
 * refuse and drop obvious garbage without a query.
 */
export function isPlausibleSessionToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** 90 days, in seconds (the cookie's Max-Age). */
export const SESSION_COOKIE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

type HeaderReader = { get(name: string): string | null };

/**
 * True when the request reached the app over HTTPS: the first value of
 * `x-forwarded-proto` (set by a reverse proxy or tunnel that terminates TLS).
 * The app itself speaks plain HTTP, so without the header it is not secure.
 */
export function isSecureRequest(headers: HeaderReader): boolean {
  const forwarded = headers.get("x-forwarded-proto");
  if (!forwarded) return false;
  return (forwarded.split(",")[0] ?? "").trim().toLowerCase() === "https";
}

export type SessionCookieOptions = {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  maxAge: number;
  secure: boolean;
};

/**
 * Cookie attributes. SameSite=Lax (not Strict) on purpose: a tap on a label
 * link opened from the phone's camera is a top-level navigation from another
 * app, and it must carry the session.
 */
export function sessionCookieOptions(secure: boolean): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
    secure,
  };
}

// --- Which paths need a session -------------------------------------------------

/** Exact paths (and their trailing-slash forms) that answer without a session. */
const PUBLIC_PATHS = new Set([
  "/login",
  // Starts a session without the password while sign-in is off (it decides
  // itself and sends everyone else to /login).
  "/enter",
  "/setup",
  "/api/health",
  "/mcp",
  "/.well-known",
]);

/** Prefixes that answer without a session. */
const PUBLIC_PREFIXES = [
  "/_next/",
  // REST answers 401 JSON itself; a redirect to an HTML page would be wrong.
  "/api/v1/",
  // The MCP endpoint authenticates with a bearer token.
  "/mcp/",
  // App icons and logo files shipped in public/.
  "/icons/",
  "/brand/",
  // The scanner's barcode and QR decoder (zxing_reader.wasm and its licence),
  // copied from the open-source zxing-wasm package. Nothing of the owner's
  // lives here, exactly like the icons and logo files above. It is public so
  // the gate does not re-issue the session cookie on it (a malformed cookie is
  // still deleted): a response that re-issues the cookie must say
  // "private, no-store" (src/proxy.ts), and the browser would then download
  // the 946 KB decoder afresh on every cold load of the scanner. Public,
  // Next's own header for a file from public/ stands and the browser keeps
  // the file and revalidates it.
  "/wasm/",
  // Discovery files (OAuth metadata and the like). Bindex has none, and a
  // client that probes for them after a 401 from /mcp must get the app's own
  // 404, not a redirect to the HTML sign-in page. Nothing private lives here.
  "/.well-known/",
];

/**
 * Photo bytes: `/media/<photoId>/full.jpg` and `/media/<photoId>/thumb.webp`.
 * The route handler authenticates first (a session cookie or a bearer token
 * with the "read" scope) and answers 401 JSON itself, so the proxy must not
 * turn an API client's request into a redirect to /login. Only these two file
 * names are let through; anything else under /media/ still needs a session.
 */
const PUBLIC_MEDIA = /^\/media\/[^/]+\/(?:full\.jpg|thumb\.webp)$/;

/**
 * Static files browsers and installers fetch without credentials: favicons,
 * app icons, the web manifest. An explicit list rather than "anything with a
 * file extension", because `/media/<key>.jpg` has an extension and must stay
 * private.
 */
const PUBLIC_FILE =
  /^\/(?:favicon\.ico|(?:icon|apple-icon)\d*\.(?:ico|png|jpe?g|svg)|apple-touch-icon(?:-precomposed)?\.png|manifest\.(?:webmanifest|json)|robots\.txt)$/;

/** True when a request for `pathname` is let through without a session cookie. */
export function isPublicPath(pathname: string): boolean {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (PUBLIC_PATHS.has(path)) return true;
  if (PUBLIC_FILE.test(path)) return true;
  if (PUBLIC_MEDIA.test(path)) return true;
  if (isDevToolPath(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * /dev/* holds development-only tools such as the component gallery. Outside a
 * production build they are reachable without signing in; in production the
 * pages answer 404 themselves and the gate treats the path like any other.
 */
function isDevToolPath(path: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return path === "/dev" || path.startsWith("/dev/");
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f\\]/;

/**
 * A post-login destination that is safe to redirect to: a same-site relative
 * path that is a page of the app ("/inventory?q=m3"). Anything else ("//host",
 * "https://host", "/\host", a path that loops back into /login, /setup or
 * /enter, control characters, an address that is no page: /api/v1/items, /mcp,
 * a file) becomes "/". Use it for every `next` value, from the proxy and the
 * login form.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return "/";
  }
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (CONTROL_OR_BACKSLASH.test(value)) return "/";
  let parsed: URL;
  try {
    parsed = new URL(value, "http://bindex.invalid");
  } catch {
    return "/";
  }
  if (parsed.origin !== "http://bindex.invalid") return "/";
  if (/^\/(?:login|setup|enter)(?:\/|$)/.test(parsed.pathname)) return "/";
  const result = `${parsed.pathname}${parsed.search}`;
  // Dot segments can collapse "/a/..//host" into "//host".
  if (result.startsWith("//")) return "/";
  // Only a page: signing in is not followed into an API route, the MCP endpoint or a file.
  return isAppPagePath(parsed.pathname) ? result : "/";
}

/** The `Location` for a signed-out request: `/login?next=<path and query>`. */
export function loginLocation(pathname: string, search: string): string {
  return `/login?next=${encodeURIComponent(safeNextPath(`${pathname}${search}`))}`;
}
