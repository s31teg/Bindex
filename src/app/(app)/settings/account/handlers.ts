import "server-only";
import { z } from "zod";
import { passwordSchema } from "@/server/auth/credentials";
import { changePassword } from "@/server/auth/login";
import { revokeOtherSessions, revokeSession } from "@/server/auth/sessions";
import type { Database } from "@/server/db/types";
import { NotFoundError, ValidationError } from "@/server/errors";

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match",
  });

export const revokeSessionSchema = z.object({ sessionId: z.uuid() });
export const revokeOthersSchema = z.object({});

/**
 * Changes the signed-in person's password and signs out every other device;
 * this device (`sessionId`) stays signed in.
 */
export async function changePasswordForUser(
  db: Database,
  userId: string,
  sessionId: string | null,
  data: z.output<typeof changePasswordSchema>,
): Promise<{ revokedSessions: number }> {
  return changePassword(db, userId, data.currentPassword, data.newPassword, {
    keepSessionId: sessionId,
  });
}

/** Signs out one of the person's other devices. This device signs out from the menu instead. */
export async function signOutDevice(
  db: Database,
  userId: string,
  currentSessionId: string | null,
  data: z.output<typeof revokeSessionSchema>,
): Promise<void> {
  if (data.sessionId === currentSessionId) {
    throw new ValidationError("Use Sign out to leave this device");
  }
  if (!(await revokeSession(db, userId, data.sessionId))) {
    throw new NotFoundError("That device is already signed out");
  }
}

/** Signs out every device except this one; returns how many were signed out. */
export async function signOutOtherDevices(
  db: Database,
  userId: string,
  currentSessionId: string | null,
): Promise<{ count: number }> {
  return { count: await revokeOtherSessions(db, userId, currentSessionId) };
}
