import "server-only";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { CODE_ALPHABET, normaliseCode } from "@/lib/codes";
import { appSettings, users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  translateDbError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import {
  clearSetting,
  getSetting,
  setSetting,
} from "@/server/services/settings";
import { canonicaliseClientIp } from "./client-ip";
import { passwordSchema, usernameSchema } from "./credentials";
import { hashPassword } from "./passwords";
import { type Clock, FailureCounter, RateLimitedError } from "./rate-limit";
import { createSession, type SessionIssue } from "./sessions";
import { hashesEqual, hashToken } from "./tokens";

/**
 * First run. While no user exists the app is "unclaimed": anyone who can
 * reach it could create the owner account. To stop that, the server prints a
 * one-time setup code to its log and /setup demands it, so only whoever can
 * read the log can claim the instance.
 *
 * Only the SHA-256 of the code and its expiry are stored (app_settings key
 * "setupCode"); the plaintext exists in the log and nowhere else. Because the
 * plaintext cannot be recovered, a restart, or an expiry while the process is
 * running, issues a fresh code.
 */

export const SETUP_CODE_LENGTH = 8;
export const SETUP_CODE_TTL_MS = 60 * 60 * 1000;
/**
 * Wrong-code guesses allowed per window, per client address, before /setup
 * refuses that address. The limit is per client on purpose: a single global
 * counter let anyone on the network lock the owner out of /setup by sending 10
 * wrong codes every 15 minutes. Guessing is not made easier by the split: the
 * code has 40 bits and lives for an hour.
 */
const SETUP_FAILURE_LIMIT = 10;
/**
 * Wrong codes allowed per window from requests whose address is unknown (the
 * default: the app does not believe X-Forwarded-For unless TRUSTED_PROXY_HOPS
 * says a proxy is in front). They share one counter, so it must be too high
 * for anyone to use it to lock the owner out of /setup, yet still finite. The
 * code has 40 bits and lives an hour: 500 guesses per 15 minutes is about
 * 2,000 an hour against 10^12.
 */
export const SETUP_UNKNOWN_FAILURE_LIMIT = 500;
const SETUP_FAILURE_WINDOW_MS = 15 * 60 * 1000;

const SETUP_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;
/** Serialises setup transactions; the value is arbitrary but fixed. */
const SETUP_LOCK = "bindex.setup";

export type Writer = (text: string) => void;
const stdout: Writer = (text) => {
  process.stdout.write(text);
};

/** True while there are no users, i.e. until the owner account exists. */
export async function isSetupRequired(db: Database): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).limit(1);
  return !row;
}

/** Eight random characters from the Crockford alphabet (unbiased: 32 symbols). */
export function generateSetupCode(): string {
  const bytes = randomBytes(SETUP_CODE_LENGTH);
  let code = "";
  for (const byte of bytes) code += CODE_ALPHABET[byte & 31];
  return code;
}

/** "ABCD1234" as "ABCD-1234". */
export function formatSetupCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The canonical 8-character code for typed input ("abcd-1234", "ABCD 1234"), or null. */
export function normaliseSetupCode(input: string): string | null {
  const code = normaliseCode(input);
  return SETUP_CODE_PATTERN.test(code) ? code : null;
}

/** The banner printed to the log. It contains the code and nothing derived from it. */
export function setupBanner(code: string, expiresAt: Date): string {
  const rule = "=".repeat(64);
  const minutes = Math.round(SETUP_CODE_TTL_MS / 60_000);
  return [
    "",
    rule,
    "  BINDEX FIRST-RUN SETUP",
    "",
    "  No account exists yet. Open /setup in your browser and enter",
    "  this one-time setup code:",
    "",
    `      ${formatSetupCode(code)}`,
    "",
    `  The code works once and expires in ${minutes} minutes (${expiresAt.toISOString()}).`,
    "  Restart the app, or run the setup-code command, for a new one.",
    rule,
    "",
  ].join("\n");
}

/** Replaces any stored setup code with a new one and prints the banner. */
export async function issueSetupCode(
  db: Database,
  options: { now?: Date; write?: Writer } = {},
): Promise<{ code: string; expiresAt: Date }> {
  const now = options.now ?? new Date();
  const code = generateSetupCode();
  const expiresAt = new Date(now.getTime() + SETUP_CODE_TTL_MS);
  await setSetting(db, "setupCode", {
    hash: hashToken(code),
    expiresAt: expiresAt.toISOString(),
  });
  (options.write ?? stdout)(setupBanner(code, expiresAt));
  return { code: formatSetupCode(code), expiresAt };
}

/**
 * Keeps the setup code in step with the setup state.
 *
 * - Setup no longer required: removes any leftover code, returns null.
 * - Required and the stored code is missing or expired, or `force` is set
 *   (a process start, when the old plaintext is gone): issues and prints a
 *   new one and returns it.
 * - Otherwise leaves the live code alone and returns null.
 */
export async function ensureSetupCode(
  db: Database,
  options: { now?: Date; write?: Writer; force?: boolean } = {},
): Promise<{ code: string; expiresAt: Date } | null> {
  const now = options.now ?? new Date();
  if (!(await isSetupRequired(db))) {
    await clearSetting(db, "setupCode");
    return null;
  }
  if (!options.force) {
    const stored = await getSetting(db, "setupCode");
    if (stored && new Date(stored.expiresAt).getTime() > now.getTime()) {
      return null;
    }
  }
  return issueSetupCode(db, { now, write: options.write });
}

/** True when `input` is the live setup code. Compares digests in constant time. */
async function setupCodeMatches(
  db: Database,
  input: string,
  now: Date,
): Promise<boolean> {
  const stored = await getSetting(db, "setupCode");
  const normalised = normaliseSetupCode(input);
  const candidate = hashToken(normalised ?? "");
  const expected = stored?.hash ?? hashToken("");
  const equal = hashesEqual(candidate, expected);
  const live = stored
    ? new Date(stored.expiresAt).getTime() > now.getTime()
    : false;
  return equal && live && normalised !== null && stored !== undefined;
}

const setupInput = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export type CompleteSetupInput = {
  code: string;
  username: string;
  password: string;
  userAgent?: string | null;
  /**
   * Client address: the result of `clientIp(headers)` from ./client-ip. Wrong
   * codes are counted per address; requests whose address is unknown share one
   * generous counter (SETUP_UNKNOWN_FAILURE_LIMIT) that cannot be used to lock
   * the owner out.
   */
  ip?: string | null;
};

export type SetupDeps = {
  now?: Clock;
  failures?: FailureCounter;
  /** Counter for requests with no known address. */
  unknownFailures?: FailureCounter;
};

const defaultFailures = new FailureCounter(
  SETUP_FAILURE_LIMIT,
  SETUP_FAILURE_WINDOW_MS,
  () => new Date(),
);

const defaultUnknownFailures = new FailureCounter(
  SETUP_UNKNOWN_FAILURE_LIMIT,
  SETUP_FAILURE_WINDOW_MS,
  () => new Date(),
);

function badCode(): ValidationError {
  return new ValidationError("That setup code is wrong or has expired", {
    details: {
      issues: [{ path: "code", message: "Wrong or expired setup code" }],
    },
  });
}

/**
 * Claims the instance: checks the setup code, creates the owner account and
 * returns a signed-in session. It can succeed at most once. Concurrent
 * submissions are serialised by an advisory lock held for the transaction, and
 * the second one finds a user already present and gets a ConflictError.
 */
export async function completeSetup(
  db: Database,
  input: CompleteSetupInput,
  deps: SetupDeps = {},
): Promise<SessionIssue & { username: string }> {
  const clock = deps.now ?? (() => new Date());
  const address = canonicaliseClientIp(input.ip);
  const failures = address
    ? (deps.failures ?? defaultFailures)
    : (deps.unknownFailures ?? defaultUnknownFailures);
  const guard = address ?? "unknown";

  const retryAfterMs = failures.retryAfterMs(guard);
  if (retryAfterMs > 0)
    throw new RateLimitedError(Math.ceil(retryAfterMs / 1000));

  const parsed = setupInput.safeParse({
    username: input.username,
    password: input.password,
  });
  if (!parsed.success) throw validationFromZod(parsed.error);
  const { username, password } = parsed.data;

  if (!(await isSetupRequired(db))) {
    throw new ConflictError("Setup has already been completed");
  }
  // Check the code before spending CPU hashing a password for someone who
  // does not have it; the transaction below checks again under the lock.
  if (!(await setupCodeMatches(db, input.code, clock()))) {
    failures.record(guard);
    throw badCode();
  }
  const passwordHash = await hashPassword(password);

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${SETUP_LOCK}))`,
      );
      if (!(await isSetupRequired(tx))) {
        throw new ConflictError("Setup has already been completed");
      }
      const now = clock();
      if (!(await setupCodeMatches(tx, input.code, now))) {
        failures.record(guard);
        throw badCode();
      }
      const [user] = await tx
        .insert(users)
        .values({ username, passwordHash, createdAt: now })
        .returning({ id: users.id });
      if (!user) throw new Error("user insert returned no row");
      await tx.delete(appSettings).where(eq(appSettings.key, "setupCode"));
      const session = await createSession(tx, user.id, {
        userAgent: input.userAgent,
        now,
      });
      return { ...session, username };
    });
  } catch (error) {
    throw translateDbError(error);
  }
}
