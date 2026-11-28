import "server-only";
import { cookies, headers } from "next/headers";
import {
  isSecureRequest,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth-paths";

import { DEVICE_TOKEN_MAX_AGE_SECONDS } from "./device";

/**
 * The session cookie. `cookies()` and `headers()` are async in this Next.js
 * version. Setting and clearing work only in a server action or a route
 * handler (never while a Server Component renders).
 */

export {
  SESSION_COOKIE_MAX_AGE_SECONDS,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-paths";

/**
 * Stores the session token in the browser. `Secure` is added only when the
 * request arrived over HTTPS (x-forwarded-proto), so signing in over plain
 * HTTP on a home network still works.
 */
export async function setSessionCookie(token: string): Promise<void> {
  const secure = isSecureRequest(await headers());
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(secure));
}

/** Removes the cookie, with the same attributes it was set with. */
export async function clearSessionCookie(): Promise<void> {
  const secure = isSecureRequest(await headers());
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(secure),
    maxAge: 0,
  });
}

/**
 * The known-device cookie (see device.ts): a year, HttpOnly, same-site. It
 * survives the session cookie's own expiry, which is the point.
 */
export const DEVICE_COOKIE_NAME = "bindex_device";

export async function setDeviceCookie(token: string): Promise<void> {
  const secure = isSecureRequest(await headers());
  const store = await cookies();
  store.set(DEVICE_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_TOKEN_MAX_AGE_SECONDS,
    secure,
  });
}

export async function readDeviceCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(DEVICE_COOKIE_NAME)?.value || undefined;
}

/** The token in the request's session cookie, if there is one. */
export async function readSessionCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value || undefined;
}

/** The value of a named cookie in a raw `Cookie` header, or undefined. */
export function parseCookieHeader(
  header: string | null | undefined,
  name: string,
): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    let value = part.slice(index + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1);
    }
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return value || undefined;
    }
  }
  return undefined;
}
