"use server";

import type { Route } from "next";
import { headers } from "next/headers";
import { RedirectType, redirect } from "next/navigation";
import {
  errorState,
  type FormState,
  formString,
} from "@/components/account/form-state";
import { safeNextPath } from "@/lib/auth-paths";
import { runPublicAction } from "@/server/actions";
import { clientIp } from "@/server/auth/client-ip";
import {
  clearSessionCookie,
  readDeviceCookie,
  readSessionCookie,
  setDeviceCookie,
  setSessionCookie,
} from "@/server/auth/cookies";
import { getDb } from "@/server/db/client";
import { isLiveSessionToken, loginSchema, performLogin } from "./handlers";

/** The sign-in form. On success the session cookie is set and the person goes to `next`. */
export async function loginAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const username = formString(formData, "username");
  const next = safeNextPath(formString(formData, "next"));
  const requestHeaders = await headers();
  const deviceToken = await readDeviceCookie();
  const result = await runPublicAction(
    loginSchema,
    { username, password: formString(formData, "password") },
    (data, { db }) =>
      performLogin(db, data, {
        ip: clientIp(requestHeaders),
        userAgent: requestHeaders.get("user-agent"),
        deviceToken,
      }),
  );
  if (!result.ok) {
    return errorState(
      result,
      { username },
      {
        unauthorised: "Wrong username or password.",
      },
    );
  }
  await setSessionCookie(result.data.token);
  await setDeviceCookie(result.data.deviceToken);
  // Replace the sign-in page: the browser's back must not bounce forward through /login.
  redirect(next as Route, RedirectType.replace);
}

/**
 * Drops a session cookie that is not a live session (revoked, expired, or from
 * another database). A Server Component cannot set cookies, so the sign-in page
 * asks for this from the browser. A live session is left alone.
 */
export async function clearStaleSessionAction(): Promise<void> {
  const token = await readSessionCookie();
  if (!token) return;
  if (await isLiveSessionToken(getDb(), token)) return;
  await clearSessionCookie();
}
