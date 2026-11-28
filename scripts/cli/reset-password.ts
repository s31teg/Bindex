import { eq } from "drizzle-orm";
import { normaliseUsername, passwordSchema } from "@/server/auth/credentials";
import { hashPassword } from "@/server/auth/passwords";
import { revokeOtherSessions } from "@/server/auth/sessions";
import { users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  NotFoundError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";

export type ResetPasswordResult = {
  username: string;
  /** Browser sessions that were signed out. */
  revokedSessions: number;
};

/**
 * Sets a new password for a user and signs the user out everywhere. Does not
 * ask for the old password: whoever can run the command owns the server.
 * API tokens are not touched.
 */
export async function resetPassword(
  db: Database,
  usernameInput: string,
  password: string,
): Promise<ResetPasswordResult> {
  const username = normaliseUsername(usernameInput);
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    throw validationFromZod(parsed.error, "The new password is not acceptable");
  }
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username));
  if (!user) {
    throw new NotFoundError(`No user is called "${username}"`);
  }
  const passwordHash = await hashPassword(parsed.data);
  const revokedSessions = await db.transaction(async (tx) => {
    const changed = await tx
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, user.id))
      .returning({ id: users.id });
    if (changed.length === 0) {
      throw new ValidationError(`User "${username}" was removed meanwhile`);
    }
    return revokeOtherSessions(tx, user.id, null);
  });
  return { username, revokedSessions };
}
