import "server-only";
import { and, eq } from "drizzle-orm";
import { users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  NotFoundError,
  UnauthorisedError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { canonicaliseClientIp } from "./client-ip";
import { normaliseUsername, passwordSchema } from "./credentials";
import { isKnownDevice, issueDeviceToken } from "./device";
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from "./passwords";
import { type Clock, FailureCounter, RateLimitedError } from "./rate-limit";
import {
  createSession,
  revokeOtherSessions,
  revokeSessionByToken,
  type SessionIssue,
} from "./sessions";

/** Failures allowed per window for one IP + username pair. */
export const LOGIN_PAIR_LIMIT = 5;
/** Failures allowed per window for one IP, whatever username it tries. */
export const LOGIN_IP_LIMIT = 20;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/**
 * Failures allowed per hour for one username, from anywhere. This is the brake
 * on online guessing against the owner account when an attacker rotates source
 * addresses (or none can be told); the per-IP limits cannot help then.
 */
export const LOGIN_USER_LIMIT = 50;
export const LOGIN_USER_WINDOW_MS = 60 * 60 * 1000;
/**
 * The short tier of the same per-username limit: a burst of failures is held
 * for a minute instead of waiting for the hour's count, so guessing is slowed
 * to 10 a minute, then stopped at 50 an hour.
 */
export const LOGIN_USER_BURST_LIMIT = 10;
export const LOGIN_USER_BURST_WINDOW_MS = 60 * 1000;

/**
 * Failures allowed per window for one username on a browser that has signed in
 * before (see device.ts). Only such a browser can reach this counter, so it
 * cannot be used to lock anybody out; it exists so a stolen device token is
 * not a free guessing channel.
 */
export const LOGIN_KNOWN_DEVICE_LIMIT = 30;

export type LoginRateLimiter = {
  /**
   * Throws RateLimitedError when this username is over its limit, or this IP,
   * or this IP + username. `ip` is a key from `clientIp()`; null means the
   * address is unknown, in which case only the per-username limits apply (a
   * request with no address never shares an IP bucket with real clients).
   *
   * `knownDevice` marks a sign-in from a browser that has signed in as this
   * user before: it is held to the per-address limits and to its own, wider
   * per-username limit, never to the one unknown browsers share. Otherwise
   * anyone who knows the username could keep the owner out for ever.
   */
  check(ip: string | null, username: string, knownDevice?: boolean): void;
  fail(ip: string | null, username: string, knownDevice?: boolean): void;
  /**
   * A successful login forgets the pair's failures. The IP's and the
   * username's counts stay: they are what stops guessing, and a correct
   * password must not wipe them.
   */
  succeed(ip: string | null, username: string): void;
};

/**
 * In-memory limiter. Per IP + username 5 failures and per IP 20 in 15 minutes;
 * per username, across all IPs, 10 a minute and 50 an hour.
 */
export function createLoginRateLimiter(
  options: {
    now?: Clock;
    pairLimit?: number;
    ipLimit?: number;
    windowMs?: number;
    userLimit?: number;
    userWindowMs?: number;
    userBurstLimit?: number;
    userBurstWindowMs?: number;
  } = {},
): LoginRateLimiter {
  const now = options.now ?? (() => new Date());
  const windowMs = options.windowMs ?? LOGIN_WINDOW_MS;
  const pairs = new FailureCounter(
    options.pairLimit ?? LOGIN_PAIR_LIMIT,
    windowMs,
    now,
  );
  const ips = new FailureCounter(
    options.ipLimit ?? LOGIN_IP_LIMIT,
    windowMs,
    now,
  );
  const usersHourly = new FailureCounter(
    options.userLimit ?? LOGIN_USER_LIMIT,
    options.userWindowMs ?? LOGIN_USER_WINDOW_MS,
    now,
  );
  const usersBurst = new FailureCounter(
    options.userBurstLimit ?? LOGIN_USER_BURST_LIMIT,
    options.userBurstWindowMs ?? LOGIN_USER_BURST_WINDOW_MS,
    now,
  );
  const usersKnown = new FailureCounter(
    LOGIN_KNOWN_DEVICE_LIMIT,
    windowMs,
    now,
  );
  // "\n" cannot appear in an IP or a (trimmed, validated-length) username.
  const pairKey = (ip: string, username: string) => `${ip}\n${username}`;
  return {
    check(ip, username, knownDevice = false) {
      const wait = Math.max(
        knownDevice
          ? usersKnown.retryAfterMs(username)
          : Math.max(
              usersHourly.retryAfterMs(username),
              usersBurst.retryAfterMs(username),
            ),
        ip === null ? 0 : pairs.retryAfterMs(pairKey(ip, username)),
        ip === null ? 0 : ips.retryAfterMs(ip),
      );
      if (wait > 0) throw new RateLimitedError(Math.ceil(wait / 1000));
    },
    fail(ip, username, knownDevice = false) {
      if (knownDevice) {
        usersKnown.record(username);
      } else {
        usersHourly.record(username);
        usersBurst.record(username);
      }
      if (ip === null) return;
      pairs.record(pairKey(ip, username));
      ips.record(ip);
    },
    succeed(ip, username) {
      if (ip !== null) pairs.reset(pairKey(ip, username));
    },
  };
}

// The limiter lives on globalThis so that every bundle of this module in the
// one Node process (route handlers, server actions) shares the same counters.
const globalForLimiter = globalThis as typeof globalThis & {
  __bindexLoginLimiter?: LoginRateLimiter;
};

/** The process-wide limiter `login` uses unless given another. */
export function getLoginRateLimiter(): LoginRateLimiter {
  globalForLimiter.__bindexLoginLimiter ??= createLoginRateLimiter();
  return globalForLimiter.__bindexLoginLimiter;
}

export type LoginInput = {
  username: string;
  password: string;
  /**
   * Client address: the result of `clientIp(headers)` from ./client-ip. Every
   * adapter derives it that way, never from x-forwarded-for directly. Null or
   * absent means unknown; an unknown address is not pooled with others.
   */
  ip?: string | null;
  userAgent?: string | null;
  /** The known-device cookie the browser sent, if any (see device.ts). */
  deviceToken?: string | null;
};

export type LoginDeps = { limiter?: LoginRateLimiter; now?: Clock };

const GENERIC_FAILURE = "Invalid username or password";
const MAX_KEY_PART = 64;

/**
 * Signs a user in and returns a new session. Wrong credentials throw
 * UnauthorisedError with one message for every cause, an unknown username
 * costs the same time as a wrong password, and repeated failures throw
 * RateLimitedError (429) before any password work is done.
 */
export async function login(
  db: Database,
  input: LoginInput,
  deps: LoginDeps = {},
): Promise<SessionIssue & { username: string; deviceToken: string }> {
  const limiter = deps.limiter ?? getLoginRateLimiter();
  const now = deps.now ?? (() => new Date());
  const username = normaliseUsername(input.username).slice(0, MAX_KEY_PART);
  const ip = canonicaliseClientIp(input.ip);

  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.username, username));
  const known = isKnownDevice(input.deviceToken, user, now());

  limiter.check(ip, username, known);

  const ok = user
    ? await verifyPassword(input.password, user.passwordHash)
    : await verifyAgainstDummy(input.password);
  if (!user || !ok) {
    limiter.fail(ip, username, known);
    throw new UnauthorisedError(GENERIC_FAILURE);
  }
  limiter.succeed(ip, username);

  let currentHash = user.passwordHash;
  if (needsRehash(user.passwordHash)) {
    try {
      const fresh = await hashPassword(input.password);
      // Only replace the hash we verified, so a concurrent password change wins.
      const updated = await db
        .update(users)
        .set({ passwordHash: fresh })
        .where(
          and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)),
        )
        .returning({ id: users.id });
      if (updated.length > 0) currentHash = fresh;
    } catch (error) {
      // A failed upgrade must not block a correct login.
      console.error(
        "[auth] could not upgrade a password hash:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }

  const session = await createSession(db, user.id, {
    userAgent: input.userAgent,
    now: now(),
  });
  return {
    ...session,
    username: user.username,
    // Sent back as a cookie so this browser is recognised next time.
    deviceToken: issueDeviceToken(
      { id: user.id, passwordHash: currentHash },
      now(),
    ),
  };
}

/** Ends the session a cookie token belongs to. Unknown tokens are ignored. */
export async function logout(db: Database, token: string): Promise<void> {
  await revokeSessionByToken(db, token);
}

/**
 * Changes a user's password after checking the current one, and signs out
 * every other session. Pass the caller's own session id as `keepSessionId` to
 * keep that one signed in; without it every session of the user is revoked.
 */
export async function changePassword(
  db: Database,
  userId: string,
  current: string,
  next: string,
  options: { keepSessionId?: string | null } = {},
): Promise<{ revokedSessions: number }> {
  const parsed = passwordSchema.safeParse(next);
  if (!parsed.success) {
    throw validationFromZod(parsed.error, "The new password is not acceptable");
  }
  const [user] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) throw new NotFoundError("User not found");
  if (!(await verifyPassword(current, user.passwordHash))) {
    throw new ValidationError("The current password is wrong", {
      details: {
        issues: [{ path: "currentPassword", message: "Wrong password" }],
      },
    });
  }
  const passwordHash = await hashPassword(parsed.data);
  return db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    const revokedSessions = await revokeOtherSessions(
      tx,
      userId,
      options.keepSessionId ?? null,
    );
    return { revokedSessions };
  });
}
