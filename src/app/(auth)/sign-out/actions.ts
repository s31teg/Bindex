"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { runPublicAction } from "@/server/actions";
import { clearSessionCookie, readSessionCookie } from "@/server/auth/cookies";
import { performSignOut, signOutSchema } from "./handlers";

/**
 * Signs out: revokes this browser's session, clears the cookie and goes to
 * /login. It works with a session that is already gone, and always ends at
 * /login. The other devices stay signed in.
 */
export async function signOutAction(): Promise<void> {
  const token = await readSessionCookie();
  await runPublicAction(signOutSchema, {}, (_data, { db }) =>
    performSignOut(db, token),
  );
  await clearSessionCookie();
  redirect("/login" as Route);
}
