import "server-only";
import { z } from "zod";
import { passwordSchema } from "@/server/auth/credentials";
import { changePassword } from "@/server/auth/login";
import {
  confirmOwnerPassword,
  NO_PASSWORD_CONTEXT,
  type PasswordContext,
  rememberDevice,
} from "@/server/auth/owner-password";
import { revokeOtherSessions, revokeSession } from "@/server/auth/sessions";
import {
  addOpenAddresses,
  forgetOpenAddress,
  gatesAct,
  getSignInState,
  type SignInDeps,
  type SignInMode,
  turnSignInOff,
  turnSignInOn,
} from "@/server/auth/sign-in";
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

export const turnOffSchema = z.object({
  password: z.string().max(1024),
  addresses: z.array(z.string().max(260)).max(25),
});
export const turnOnSchema = z.object({ password: z.string().max(1024) });
export const addAddressSchema = z.object({ password: z.string().max(1024) });
export const forgetAddressSchema = z.object({
  address: z.string().min(1).max(260),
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
  context: PasswordContext = NO_PASSWORD_CONTEXT,
  now: Date = new Date(),
): Promise<{ revokedSessions: number }> {
  // While sign-in is needed (or forced) nothing here changes: changePassword
  // alone checks the current password, as it always has. While the gates act
  // the check goes through the sign-in limiter first, and after the change
  // this browser gets a device cookie signed with the new password hash.
  const gated = gatesAct(await getSignInState(db));
  if (gated) {
    await confirmOwnerPassword(db, {
      password: data.currentPassword,
      field: "currentPassword",
      missingMessage: "Enter your current password.",
      context: { ...context, remember: undefined },
    });
  }
  const result = await changePassword(
    db,
    userId,
    data.currentPassword,
    data.newPassword,
    { keepSessionId: sessionId },
  );
  if (gated) await rememberDevice(db, userId, context, now);
  return result;
}

type Owner = { id: string };

/** Turns sign-in off: the password first, then the token check and the addresses. */
export async function turnSignInOffHandler(
  db: Database,
  user: Owner,
  sessionId: string | null,
  data: z.output<typeof turnOffSchema>,
  headers: Headers,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
  deps?: SignInDeps,
): Promise<{ addresses: string[]; mode: SignInMode }> {
  await confirmOwnerPassword(db, {
    password: data.password,
    field: "password",
    missingMessage: "Enter your password.",
    context,
  });
  return turnSignInOff(
    db,
    {
      ownerId: user.id,
      headers,
      chosen: data.addresses,
      keepSessionId: sessionId,
    },
    deps,
  );
}

/**
 * Turns sign-in on and signs every other browser out. While it is already on
 * (needed or forced) there is nothing to do and no password is asked.
 */
export async function turnSignInOnHandler(
  db: Database,
  _user: Owner,
  sessionId: string | null,
  data: z.output<typeof turnOnSchema>,
  _headers: Headers,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
  deps?: SignInDeps,
): Promise<{ revokedSessions: number }> {
  const state = await getSignInState(db, deps?.source);
  if (state.state === "needed" || state.state === "forced") {
    return { revokedSessions: 0 };
  }
  await confirmOwnerPassword(db, {
    password: data.password,
    field: "password",
    missingMessage: "Enter your password.",
    context,
  });
  const { revokedSessions } = await turnSignInOn(db, {
    keepSessionId: sessionId,
    source: deps?.source,
  });
  return { revokedSessions };
}

/** Adds this request's address to the list (the password first). */
export async function addAddressHandler(
  db: Database,
  _user: Owner,
  _sessionId: string | null,
  data: z.output<typeof addAddressSchema>,
  headers: Headers,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
  deps?: SignInDeps,
): Promise<{ addresses: string[] }> {
  await confirmOwnerPassword(db, {
    password: data.password,
    field: "password",
    missingMessage: "Enter your password.",
    context,
  });
  return addOpenAddresses(db, { headers }, deps);
}

/** Forgets an address. Needs no password: it only takes access away. */
export async function forgetAddressHandler(
  db: Database,
  _user: Owner,
  _sessionId: string | null,
  data: z.output<typeof forgetAddressSchema>,
  _headers: Headers,
  _context: PasswordContext = NO_PASSWORD_CONTEXT,
  deps?: SignInDeps,
): Promise<{ addresses: string[] }> {
  return forgetOpenAddress(db, { address: data.address, source: deps?.source });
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
