import "server-only";
import { eq, sql } from "drizzle-orm";
import { appSettings, users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { revokeOtherSessions } from "./sessions";
import { getSignInState, logMessage, SIGN_IN_LOCK } from "./sign-in";

/**
 * Start-up work for the sign-in setting (registered in src/server/boot.ts).
 *
 *  - BINDEX_SIGN_IN set: a leftover `signInOff` row is deleted and every
 *    session revoked, so the sessions of an off period do not outlive it. With
 *    no row nothing changes (otherwise every update, which restarts the
 *    container, would sign the owner out everywhere).
 *  - Otherwise, while sign-in is off or its row no longer matches the Access
 *    variables, one line says so in the log.
 *
 * The clean-up is retried every minute until it succeeds: meanwhile nothing
 * opens (the variable alone makes the state forced).
 */

type Source = Record<string, string | undefined>;

const RUN_SIGN_IN_ON =
  "or run: docker compose exec app node dist/cli.cjs sign-in on";
const HOW_TO_TURN_ON = `Turn it on in Settings > Account, ${RUN_SIGN_IN_ON}`;
// After "nothing opens without a password" there is no subject for "it".
const HOW_TO_TURN_ON_AFTER_MISMATCH = `Turn sign-in on in Settings > Account, ${RUN_SIGN_IN_ON}`;

/** One attempt. Throws when the database does not answer. */
export async function runSignInStartup(
  db: Database,
  options: { source: Source; write: (line: string) => void },
): Promise<void> {
  const { source, write } = options;
  if ((source.BINDEX_SIGN_IN?.trim() ?? "") !== "") {
    const revoked = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${SIGN_IN_LOCK}))`,
      );
      const deleted = await tx
        .delete(appSettings)
        .where(eq(appSettings.key, "signInOff"))
        .returning({ key: appSettings.key });
      if (deleted.length === 0) return null;
      let count = 0;
      for (const owner of await tx.select({ id: users.id }).from(users)) {
        count += await revokeOtherSessions(tx, owner.id, null);
      }
      return count;
    });
    if (revoked !== null) {
      write(
        `[bindex] BINDEX_SIGN_IN is set, so sign-in is on again and every browser was signed out (${revoked}).`,
      );
    }
    return;
  }
  const state = await getSignInState(db, source);
  // Unknown (the read failed, and getSignInState said so): nothing is open, and
  // there is nothing to clean up, so there is nothing to retry either.
  if (state.state === "off") {
    const where =
      state.addresses.length > 0 ? state.addresses.join(", ") : "no address";
    write(
      state.mode === "access"
        ? `[bindex] Sign-in is off behind Cloudflare Access (${state.access.teamDomain}): a browser with a valid Access token at ${where} can see and change everything in Bindex without a password. ${HOW_TO_TURN_ON}`
        : `[bindex] Sign-in is off for a home network: anything that can reach Bindex and names ${where} can see and change everything in it without a password. ${HOW_TO_TURN_ON}`,
    );
  } else if (state.state === "mismatch") {
    write(
      `[bindex] Sign-in was turned off, but the Cloudflare Access settings have changed since, so nothing opens without a password. ${HOW_TO_TURN_ON_AFTER_MISMATCH}`,
    );
  }
}

/**
 * Runs `runSignInStartup` once; when it fails, says so and tries again every
 * minute (an unref'd timer, never two attempts at once) until one succeeds.
 * Never throws. Returns a function that stops the retrying.
 */
export async function startSignInStartup(
  db: Database,
  options: {
    source: Source;
    write: (line: string) => void;
    intervalMs?: number;
  },
): Promise<() => void> {
  const intervalMs = options.intervalMs ?? 60_000;
  const describe = logMessage;
  try {
    await runSignInStartup(db, options);
    return () => {};
  } catch (error) {
    options.write(
      `[bindex] Could not apply the sign-in setting at start-up, trying again in a minute: ${describe(error)}`,
    );
  }
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runSignInStartup(db, options);
      clearInterval(timer);
    } catch (error) {
      options.write(
        `[bindex] Could not apply the sign-in setting at start-up, trying again in a minute: ${describe(error)}`,
      );
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
