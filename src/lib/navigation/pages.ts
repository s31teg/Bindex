/*
 * The pages of Bindex a person can be sent to after signing in. The sign-in
 * page's `next` accepts only these: an address that is a page (not an API
 * route, the MCP endpoint, a file or a typed-in guess) is followed, anything
 * else becomes "/". Browser-safe: the proxy's bundle imports the file that
 * imports this one, so nothing here knows about the server or the window.
 *
 * A test walks `src/app/**\/page.tsx`, so a page added later cannot be left off
 * this list unnoticed.
 */

/** One path segment of a code or an id: letters, digits and hyphens. */
const SEG = "[A-Za-z0-9-]{1,64}";

const PAGE_PATHS: readonly RegExp[] = [
  /^\/$/,
  /^\/inventory$/,
  /^\/inventory\/new$/,
  /^\/inventory\/run$/,
  /^\/inventory\/run\/done$/,
  new RegExp(`^/i/${SEG}$`),
  new RegExp(`^/i/${SEG}/edit$`),
  new RegExp(`^/i/${SEG}/movements$`),
  // A printed label's address: next.config rewrites it to /i/<code>.
  new RegExp(`^/I/${SEG}$`),
  /^\/places$/,
  new RegExp(`^/places/${SEG}$`),
  new RegExp(`^/places/${SEG}/grid$`),
  new RegExp(`^/places/${SEG}/bins$`),
  /^\/scan$/,
  /^\/check$/,
  /^\/check\/start$/,
  new RegExp(`^/check/${SEG}$`),
  new RegExp(`^/check/${SEG}/review$`),
  /^\/labels$/,
  /^\/labels\/print$/,
  /^\/reorder$/,
  /^\/more$/,
  /^\/settings$/,
  /^\/settings\/(?:printer|labels|reorder|api|account)$/,
  /^\/add$/,
  new RegExp(`^/add/${SEG}$`),
];

/**
 * Whether `pathname` (no query) is a page of the app a signed-in person may be
 * sent to. `/login`, `/setup` and `/enter` are not: they are where people sign
 * in, and `safeNextPath` refuses them on its own.
 */
export function isAppPagePath(pathname: string): boolean {
  return PAGE_PATHS.some((pattern) => pattern.test(pathname));
}
