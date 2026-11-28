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
  if (!isServerAction(request)) {
    response.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      sessionCookieOptions(secure),
    );
  }
  return response;
}

/** Next's own header on a server action call (NEXT_ACTION in next/dist/client/components/app-router-headers). */
const NEXT_ACTION_HEADER = "next-action";

function isServerAction(request: NextRequest): boolean {
  return request.headers.has(NEXT_ACTION_HEADER);
}

function dropCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(secure),
    maxAge: 0,
  });
}

export const config = {
  matcher: [
    "/((?!(?:api/v1/photos|_next/static|_next/image)(?:/|$)|(?:favicon\\.ico|manifest\\.webmanifest)$).*)",
  ],
};
