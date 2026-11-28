import { isSetupRequired, issueSetupCode } from "@/server/auth/setup";
import type { Database } from "@/server/db/types";
import { ConflictError } from "@/server/errors";

/**
 * Issues a fresh first-run setup code and returns it (formatted ABCD-1234).
 * The code replaces any earlier one, so a running app accepts the new code at
 * once and refuses the old one. Refuses when an account exists: setup is over
 * then, use reset-password instead. The start-up box is not printed: the
 * command says what it needs to in its own short text.
 */
export async function setupCode(
  db: Database,
  options: { now?: Date } = {},
): Promise<{ code: string; expiresAt: Date }> {
  if (!(await isSetupRequired(db))) {
    throw new ConflictError(
      "An account already exists, so there is nothing to set up. To regain access, run: reset-password <username>",
    );
  }
  return issueSetupCode(db, { now: options.now, write: () => {} });
}
