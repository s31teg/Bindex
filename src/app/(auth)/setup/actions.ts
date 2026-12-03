"use server";

import type { Route } from "next";
import { headers } from "next/headers";
import { RedirectType, redirect } from "next/navigation";
import {
  errorState,
  type FormState,
  formString,
} from "@/components/account/form-state";
import { runPublicAction } from "@/server/actions";
import { clientIp } from "@/server/auth/client-ip";
import { setSessionCookie } from "@/server/auth/cookies";
import { performSetup, setupSchema } from "./handlers";

/**
 * The first-run form: checks the one-time code, creates the owner account,
 * signs in and goes to the app. If an account appeared meanwhile, goes to
 * sign-in instead.
 */
export async function setupAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const code = formString(formData, "code");
  const username = formString(formData, "username");
  const requestHeaders = await headers();
  const result = await runPublicAction(
    setupSchema,
    {
      code,
      username,
      password: formString(formData, "password"),
      confirmPassword: formString(formData, "confirmPassword"),
    },
    (data, { db }) =>
      performSetup(db, data, {
        ip: clientIp(requestHeaders),
        userAgent: requestHeaders.get("user-agent"),
      }),
  );
  if (!result.ok) {
    if (result.error.code === "conflict")
      redirect("/login" as Route, RedirectType.replace);
    return errorState(result, { code, username });
  }
  await setSessionCookie(result.data.token);
  // Replace the setup page: it is not left behind in the history.
  redirect("/", RedirectType.replace);
}
