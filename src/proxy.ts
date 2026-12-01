import { type NextRequest, NextResponse } from "next/server";
import {
  isPlausibleSessionToken,
  isPublicPath,
  isSecureRequest,
  loginLocation,
  RETURN_TO_HEADER,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth-paths";

/**
 * Request gate. It redirects a request that carries no usable session cookie
 * to /login?next=<path and query>, except for the public paths listed in
 * src/lib/auth-paths.ts. It checks only that a cookie is present and shaped
 * like a session token (a database lookup per request does not belong here);
 * whether the session is live is decided by requireUserOrRedirect() in the
 * page or by requireUser() in an action. REST (/api/v1) and MCP answer 401
 * themselves.
 *
 * A cookie that cannot be a session token (not 43 base64url characters) is
 * garbage: it is treated as no cookie and deleted, never re-issued.
 *
 * For a request that passes with a plausible cookie, the cookie is re-issued
 * with a fresh Max-Age. The session slides on the server (sessions.ts), but a
 * Server Component cannot set cookies, so without this the browser would drop
 * the cookie 90 days after sign-in however often the app was used. A revoked
 * but well-formed token is re-issued too until the person lands on /login and
 * signs in again, which replaces it; the pages it reaches redirect there.
 *
 * A response that sets or deletes the session cookie is never one a shared
 * cache may store, whatever the route under it says. A prerendered route (the
 * home address "/" is one, and answers "Cache-Control: s-maxage=31536000"), a
 * file from public/ and Next's own redirects are answered by Next with their
 * own Cache-Control, which would let a cache in front of the app keep the
 * response together with the visitor's token and hand it to the next person,
 * or keep a deletion and sign other people out. So the two places that write
 * the cookie (setSessionCookie and dropCookie) also write
 * "Cache-Control: private, no-store" on that response. Measured on a
 * production build (and pinned by e2e/89-cookie-and-caches.spec.ts), Next sends
 * the proxy's value in place of the route's own on pages, prerendered routes,
 * route handlers, files from public/, redirects and client navigations. On its
 * own not-found and error answers (a path no route owns, a 500) it writes its
 * own dynamic value instead ("private, no-cache, no-store, max-age=0,
 * must-revalidate"), which contains "private" and "no-store" too. The gate
 * adds no cookie to a server action call: an action's own answer carries
 * Next's "no-cache, no-store, max-age=0, must-revalidate", and an action that
 * redirects inside the app (setup, sign-in) answers with "private, no-store".
 * Either way the rule holds: the Cache-Control of a response that carries the
 * cookie contains "private" or "no-store". A response without the cookie, and
 * a server action call, keep what Next gives them.
 *
 * A public path never gets the cookie re-issued, so the files under public/
 * that are public (icons, logo files, the scanner's decoder in public/wasm)
 * keep Next's own Cache-Control and the browser can keep and revalidate them.
 * A malformed cookie is still deleted there, with "private, no-store". A file
 * added to public/ that needs a session would be fetched afresh each time
 * while the visitor is signed in (today only the empty placeholder
 * public/.gitkeep needs one, and nothing fetches it).
 *
 * Every forwarded request carries RETURN_TO_HEADER (the client's own value is
 * discarded) so that a page guard can build the /login redirect.
 *
 * The redirect's Location is absolute. Next's proxy adapter runs
 * `new NextURL(location)` without a base, so a relative Location throws and
 * the request fails with a 500. The adapter itself turns a same-host Location
 * back into a relative one before it reaches the client, so no internal host
 * leaks.
 *
 * The matcher leaves out /api/v1/photos entirely so that large uploads are not
 * buffered by the proxy, and the static asset routes that never need it. Each
 * exclusion ends at a path segment boundary: /favicon.icoX/secret and
 * /api/v1/photos-export still go through the proxy.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const secure = isSecureRequest(request.headers);
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value || undefined;
  const plausible = token !== undefined && isPlausibleSessionToken(token);

  const forwarded = new Headers(request.headers);
  forwarded.delete(RETURN_TO_HEADER);

  if (isPublicPath(pathname)) {
    const response = NextResponse.next({ request: { headers: forwarded } });
    if (token !== undefined && !plausible) dropCookie(response, secure);
    return response;
  }

  if (!plausible) {
    const response = NextResponse.redirect(
      new URL(loginLocation(pathname, search), request.nextUrl),
      307,
    );
    if (token !== undefined) dropCookie(response, secure);
    return response;
  }

  forwarded.set(RETURN_TO_HEADER, `${pathname}${search}`);
  const response = NextResponse.next({ request: { headers: forwarded } });
  if (!isServerAction(request)) setSessionCookie(response, token, secure);
  return response;
}

/** Next's own header on a server action call (NEXT_ACTION in next/dist/client/components/app-router-headers). */
const NEXT_ACTION_HEADER = "next-action";

function isServerAction(request: NextRequest): boolean {
  return request.headers.has(NEXT_ACTION_HEADER);
}

/**
 * What a response that carries the session cookie says to caches: only the
 * browser that asked may keep it. Written only together with the cookie.
 */
const COOKIE_CACHE_CONTROL = "private, no-store";

function setSessionCookie(
  response: NextResponse,
  token: string,
  secure: boolean,
): void {
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    sessionCookieOptions(secure),
  );
  response.headers.set("Cache-Control", COOKIE_CACHE_CONTROL);
}

function dropCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(secure),
    maxAge: 0,
  });
  response.headers.set("Cache-Control", COOKIE_CACHE_CONTROL);
}

export const config = {
  matcher: [
    "/((?!(?:api/v1/photos|_next/static|_next/image)(?:/|$)|(?:favicon\\.ico|manifest\\.webmanifest)$).*)",
  ],
};
