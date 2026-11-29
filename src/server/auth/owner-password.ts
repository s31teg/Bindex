import "server-only";
import { eq } from "drizzle-orm";
import { users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { UnauthorisedError, ValidationError } from "@/server/errors";
import { canonicaliseClientIp } from "./client-ip";
import { isKnownDevice, issueDeviceToken } from "./device";
import { getLoginRateLimiter, type LoginRateLimiter } from "./login";
import { verifyPassword } from "./passwords";
import { gatesAct, getSignInState } from "./sign-in";

/**
 * Password checks for the changes that still need the password while sign-in
 * is off (docs/architecture.md, "Sign-in off"). They go through the same
 * limiter as the sign-in form, keyed by the owner's username with the client
 * address and the known-device allowance, so there is one allowance across
 * every channel. A correct password hands the browser a fresh known-device
 * cookie (`remember`), so a stranger who fills the unknown-browser allowance
 * cannot keep the owner from turning sign-in back on.
 */

export type PasswordContext = {
  ip: string | null;
  deviceToken: string | undefined;
  /** Stores a fresh bindex_device token on this browser; actions pass setDeviceCookie, tests leave it out. */
  remember?: (deviceToken: string) => Promise<void>;
};

/** What a handler is given when its caller has no request (tests, existing callers). */
export const NO_PASSWORD_CONTEXT: PasswordContext = {
  ip: null,
  deviceToken: undefined,
};

export const GATED_MISSING_MESSAGE =
  "Enter your password: sign-in is off, so this change needs it.";

function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(message, {
    details: { issues: [{ path, message }] },
  });
}

async function readOwner(db: Database) {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .limit(2);
  return rows.length === 1 ? (rows[0] ?? null) : null;
}

/** Checks the owner's password, through the sign-in limiter. Throws a field error, RateLimitedError or UnauthorisedError. */
export async function confirmOwnerPassword(
  db: Database,
  input: {
    password: string | undefined;
    /** The form field the errors belong to. */
    field: string;
    /** "Enter your password." or the gated-form message. */
    missingMessage: string;
    context: PasswordContext;
    /** Tests pass their own. */
    limiter?: LoginRateLimiter;
    now?: () => Date;
  },
): Promise<{ userId: string; username: string; passwordHash: string }> {
  if (!input.password) throw fieldError(input.field, input.missingMessage);
  const now = input.now ?? (() => new Date());
  const user = await readOwner(db);
  if (!user) throw new UnauthorisedError("Sign in to continue");
  const limiter = input.limiter ?? getLoginRateLimiter();
  const ip = canonicaliseClientIp(input.context.ip);
  const known = isKnownDevice(input.context.deviceToken, user, now());
  limiter.check(ip, user.username, known);
  if (!(await verifyPassword(input.password, user.passwordHash))) {
    limiter.fail(ip, user.username, known);
    throw fieldError(input.field, "Wrong password.");
  }
  limiter.succeed(ip, user.username);
  await input.context.remember?.(issueDeviceToken(user, now()));
  return {
    userId: user.id,
    username: user.username,
    passwordHash: user.passwordHash,
  };
}

/**
 * Stores a fresh known-device token on this browser, signed with the user's
 * current password hash. After a password change this is the first token that
 * is valid under the new hash (the change retired every older one).
 */
export async function rememberDevice(
  db: Database,
  userId: string,
  context: PasswordContext,
  now: Date = new Date(),
): Promise<void> {
  if (!context.remember) return;
  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (user) await context.remember(issueDeviceToken(user, now));
}

/**
 * Does nothing while sign-in is needed or forced. While the gates act (off,
 * mismatched, or the setting cannot be read), the password is checked with the
 * gated-form wording.
 */
export async function requirePasswordWhileOff(
  db: Database,
  input: {
    password: string | undefined;
    field?: string;
    context: PasswordContext;
  },
): Promise<void> {
  if (!gatesAct(await getSignInState(db))) return;
  await confirmOwnerPassword(db, {
    password: input.password,
    field: input.field ?? "password",
    missingMessage: GATED_MISSING_MESSAGE,
    context: input.context,
  });
}

/** True when this browser's bindex_device cookie is valid for the one account. */
export async function isKnownDeviceHere(
  db: Database,
  deviceToken: string | undefined,
  now: Date = new Date(),
): Promise<boolean> {
  if (!deviceToken) return false;
  const user = await readOwner(db);
  return isKnownDevice(deviceToken, user ?? undefined, now);
}
