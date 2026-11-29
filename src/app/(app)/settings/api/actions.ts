"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import { readPasswordContext } from "@/server/auth/password-context";
import {
  createTokenForUser,
  createTokenSchema,
  type NewTokenResult,
  revokeTokenForUser,
  revokeTokenSchema,
} from "./handlers";

/**
 * Creates a token. The result carries the whole token back to the browser,
 * which shows it once and then drops it.
 */
export async function createTokenAction(
  input: unknown,
): Promise<ActionResult<NewTokenResult>> {
  const result = await runAction(
    createTokenSchema,
    input,
    async (data, { db, user }) =>
      createTokenForUser(
        db,
        user.id,
        data,
        undefined,
        await readPasswordContext(),
      ),
  );
  if (result.ok) refresh();
  return result;
}

/** Revokes a token; it stops working at once. */
export async function revokeTokenAction(
  input: unknown,
): Promise<ActionResult<null>> {
  const result = await runAction(
    revokeTokenSchema,
    input,
    (data, { db, user }) => revokeTokenForUser(db, user.id, data),
  );
  if (result.ok) refresh();
  return result;
}
