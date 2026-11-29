import { connection, NextResponse } from "next/server";
import {
  isSecureRequest,
  SESSION_COOKIE_NAME,
  safeNextPath,
  sessionCookieOptions,
} from "@/lib/auth-paths";
import { parseCookieHeader } from "@/server/auth/cookies";
import { validateSession } from "@/server/auth/sessions";
import {
  decideOpen,
  logMessage,
  openSessionWithoutPassword,
} from "@/server/auth/sign-in";
import { getDb } from "@/server/db/client";

/**
 * GET /enter?next=<path>: starts an ordinary session without the password
 * while sign-in is off, at an address the owner chose and, behind Cloudflare
 * Access, with an Access token Bindex has verified itself
 * (src/server/auth/sign-in.ts). Everything else, and every failure, goes to
 * /login: sign-in is needed unless this route is sure. It never caches, never
 * sets a bindex_device cookie (only a correct password earns one), and only a
 * page navigation, a same-origin request or a client that sends no Sec-Fetch
 * headers gets a session, so another site cannot mint one in the background.
 *
 * It never sends a browser round in a circle. A session is started on the
 * first request, which answers with the cookie and sends the browser to
 * /enter?next=<path>&back=1; only when that second request arrives carrying a
 * live session cookie does the browser go on to <path>. A browser that dropped
 * the cookie (cookies blocked, or a Secure cookie on a plain http page) gets
 * no second session: it goes to /login. Every redirect to /login carries
 * entered=0, which tells the sign-in page not to send the browser back here
 * (src/app/(auth)/login/login-content.tsx), so a failure to start a session
 * ends on the sign-in form instead of in a loop.
 */

const NO_STORE = "no-store";

function redirect(location: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": NO_STORE },
  });
}

/** To the sign-in page, which with entered=0 shows its form and never comes back here. */
const toLogin = (next: string) =>
  redirect(`/login?next=${encodeURIComponent(next)}&entered=0`);

/** Back to /enter, to see the new cookie come back before going on. */
const toCheck = (next: string) =>
  redirect(`/enter?next=${encodeURIComponent(next)}&back=1`);

/** A top-level navigation, a same-origin request, or a client with no Sec-Fetch headers. */
function mayStartSession(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site === null || site === "none" || site === "same-origin") return true;
  return headers.get("sec-fetch-mode") === "navigate";
}

function nextOf(request: Request): string {
  return safeNextPath(new URL(request.url).searchParams.get("next"));
}

/** Exactly back=1 (the first value when repeated); anything else is a first visit. */
function isReturn(request: Request): boolean {
  return new URL(request.url).searchParams.get("back") === "1";
}

export async function HEAD(request: Request): Promise<Response> {
  return toLogin(nextOf(request));
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  const next = nextOf(request);
  try {
    const db = getDb();
    const decision = await decideOpen(db, request.headers);
    if (!decision.open) return toLogin(next);

    if (!mayStartSession(request.headers)) {
      return new NextResponse("Bindex opens only as a page of its own.", {
        status: 403,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": NO_STORE,
        },
      });
    }

    const cookie = parseCookieHeader(
      request.headers.get("cookie"),
      SESSION_COOKIE_NAME,
    );
    if (cookie && (await validateSession(db, cookie))) return redirect(next);

    // Sent back here by a first visit, and the cookie did not come with it:
    // the browser does not keep cookies. Start nothing; show the form.
    if (isReturn(request)) return toLogin(next);

    const issued = await openSessionWithoutPassword(db, {
      headers: request.headers,
      userAgent: request.headers.get("user-agent"),
    });
    if (!issued) return toLogin(next);

    const response = toCheck(next);
    response.cookies.set(
      SESSION_COOKIE_NAME,
      issued.token,
      sessionCookieOptions(isSecureRequest(request.headers)),
    );
    return response;
  } catch (error) {
    console.error(
      "[bindex] /enter failed, so sign-in is needed:",
      logMessage(error),
    );
    return toLogin(next);
  }
}
