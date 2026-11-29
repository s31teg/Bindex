import "server-only";
import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import {
  loginLocation,
  RETURN_TO_HEADER,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-paths";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import {
  ForbiddenError,
  UnauthorisedError,
  UnavailableError,
} from "@/server/errors";
import { verifyPresentedApiToken } from "./api-tokens";
import { parseCookieHeader, readSessionCookie } from "./cookies";
import { type AuthUser, type ValidSession, validateSession } from "./sessions";
import { getSignInState } from "./sign-in";
import { API_SCOPES, type ApiScope, hasScope } from "./tokens";

/**
 * Who is making this request. Three entry points:
 *
 * - `requireUserOrRedirect()` for pages and layouts, `getCurrentUser()` /
 *   `requireUser()` for server actions (the session cookie, via `cookies()`);
 * - `authenticateRequest()` for route handlers (bearer API token, or the
 *   session cookie plus a same-origin check).
 */

// --- Pages and server actions ---------------------------------------------------

/**
 * The signed-in session, or null. Memoised for the duration of one request
 * with React's `cache()`, so a layout, a page and its actions validate the
 * cookie once. A page that needs the session id (to mark "this device" or keep
 * it when changing the password) uses this; most callers want `getCurrentUser`.
 */
export const getCurrentSession = cache(
  async (): Promise<ValidSession | null> => {
    const token = await readSessionCookie();
    if (!token) return null;
    return validateSession(getDb(), token);
  },
);

/** The signed-in user, or null when signed out. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  return (await getCurrentSession())?.user ?? null;
}

/**
 * The signed-in user; throws UnauthorisedError when signed out. For server
 * actions and anything that should answer with an error. A page or layout
 * should use `requireUserOrRedirect` instead: a throw in a Server Component
 * ends in an error boundary, not the sign-in page.
 */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorisedError("Sign in to continue");
  return user;
}

/**
 * The path and query to come back to after signing in: `returnTo` if given,
 * otherwise what the proxy recorded for this request (RETURN_TO_HEADER), and
 * "/" when neither is there. Always passed through safeNextPath by
 * loginLocation, so it can never point off-site.
 */
async function returnTarget(returnTo: string | undefined): Promise<string> {
  if (returnTo !== undefined) return returnTo;
  return (await headers()).get(RETURN_TO_HEADER) ?? "/";
}

/**
 * The signed-in session; when there is none (never signed in, expired, or
 * revoked from another device) redirects to `/login?next=<where you were>`.
 * Never returns for a signed-out visitor: `redirect()` throws Next's redirect
 * signal, so do not wrap it in try/catch.
 *
 * Call it from a Server Component (page or layout). `returnTo` is the current
 * path and query; leave it out to use the one the proxy recorded.
 */
export async function requireSessionOrRedirect(
  returnTo?: string,
): Promise<ValidSession> {
  // Session validity depends on the clock, which Cache Components will not let
  // a prerender read. Opting into request time here means no page has to.
  await connection();
  const session = await getCurrentSession();
  if (!session)
    redirect(loginLocation(await returnTarget(returnTo), "") as Route);
  return session;
}

/** `requireSessionOrRedirect`, for callers that only need the user. */
export async function requireUserOrRedirect(
  returnTo?: string,
): Promise<AuthUser> {
  return (await requireSessionOrRedirect(returnTo)).user;
}

// --- Route handlers -------------------------------------------------------------

export type Actor = {
  kind: "user" | "token";
  userId: string;
  tokenId?: string;
  scopes: ApiScope[];
  /** What goes in stock_movements.actor: "user:<id>" or "token:<id>". */
  label: string;
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function bearerToken(request: Request): string | null | undefined {
  const header = request.headers.get("authorization");
  if (header === null) return undefined;
  const match = /^bearer(?:\s+(.*))?$/i.exec(header.trim());
  // Another scheme (for example Basic auth added by a proxy in front) is not
  // ours; the request is then judged on its cookie.
  if (!match) return undefined;
  return match[1]?.trim() || null;
}

/** The first value of a possibly comma-separated forwarded header. */
function firstValue(value: string | null): string | null {
  const first = value?.split(",")[0]?.trim();
  return first ? first : null;
}

/**
 * Same-origin check for cookie-authenticated writes: the Origin header's host
 * must equal the request's host (x-forwarded-host behind a reverse proxy,
 * otherwise Host). A request with no Origin (some same-origin form posts and
 * non-browser clients) passes only when the browser says
 * `Sec-Fetch-Site: same-origin`.
 */
function isSameOrigin(request: Request): boolean {
  const host = (
    firstValue(request.headers.get("x-forwarded-host")) ??
    firstValue(request.headers.get("host"))
  )?.toLowerCase();
  if (!host) return false;
  const origin = request.headers.get("origin");
  if (origin === null) {
    return request.headers.get("sec-fetch-site") === "same-origin";
  }
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    // "null" (sandboxed or privacy-redacted contexts) and garbage.
    return false;
  }
}

/**
 * While sign-in is off, every browser that opens Bindex holds a session, so a
 * browser session may not use the admin and session-only endpoints (settings,
 * printers, tokens): they need an API token. The same while the setting is
 * mismatched (sessions from the off period may still be alive), and a setting
 * that cannot be read is a 503. While sign-in is needed or forced nothing
 * changes.
 */
async function refuseAdminWhileOff(db: Database): Promise<void> {
  const state = await getSignInState(db);
  if (state.state === "off" || state.state === "mismatch") {
    throw new ForbiddenError(
      "Sign-in is off, so a browser session cannot use this endpoint. Use an API token.",
      { details: { signInOff: true } },
    );
  }
  if (state.state === "unknown") {
    throw new UnavailableError(
      "Could not check the sign-in setting. Try again.",
    );
  }
}

/**
 * Authenticates a route handler's request and checks it may use `scope`.
 *
 * - `Authorization: Bearer <token>` present: it must be a valid API token
 *   holding the scope (an `admin` token holds every scope). A bad or missing
 *   token is a 401, a missing scope a 403. Tokens never fall back to cookies.
 * - Otherwise the session cookie is used. For any method except GET, HEAD and
 *   OPTIONS the request must also be same-origin (403 if not). The owner's
 *   session holds every scope, except that while sign-in is off it is refused
 *   `admin` (see refuseAdminWhileOff).
 *
 * Throws UnauthorisedError or ForbiddenError; adapters turn them into
 * responses with `httpStatus` and `toErrorBody`.
 */
export async function authenticateRequest(
  request: Request,
  options: { scope: ApiScope; db?: Database; now?: Date },
): Promise<Actor> {
  const db = options.db ?? getDb();
  const bearer = bearerToken(request);

  if (bearer !== undefined) {
    const verified = await verifyPresentedApiToken(db, bearer, options.now);
    if (!verified) throw new UnauthorisedError("Invalid or expired API token");
    if (!hasScope(verified.scopes, options.scope)) {
      throw new ForbiddenError(
        `This token does not have the "${options.scope}" scope`,
        { details: { requiredScope: options.scope } },
      );
    }
    return {
      kind: "token",
      userId: verified.userId,
      tokenId: verified.tokenId,
      scopes: verified.scopes,
      label: `token:${verified.tokenId}`,
    };
  }

  const cookie = parseCookieHeader(
    request.headers.get("cookie"),
    SESSION_COOKIE_NAME,
  );
  if (!cookie) throw new UnauthorisedError("Sign in to continue");
  if (
    !SAFE_METHODS.has(request.method.toUpperCase()) &&
    !isSameOrigin(request)
  ) {
    throw new ForbiddenError("Cross-origin requests are not allowed");
  }
  const valid = await validateSession(db, cookie, options.now);
  if (!valid) throw new UnauthorisedError("Sign in to continue");
  if (options.scope === "admin") await refuseAdminWhileOff(db);
  return {
    kind: "user",
    userId: valid.user.id,
    scopes: [...API_SCOPES],
    label: `user:${valid.user.id}`,
  };
}
