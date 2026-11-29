import { getSignInState, turnSignInOn } from "@/server/auth/sign-in";
import type { Database } from "@/server/db/types";

/**
 * `sign-in on` and `sign-in status`. Turning sign-in off is not here: it is
 * done in Settings > Account, with the password. The shell can only turn it on
 * (it needs no password: whoever can run this already owns the server).
 */

const plural = (count: number) => `${count} browser${count === 1 ? "" : "s"}`;

/** Turns sign-in on, deleting the setting and signing every browser out. */
export async function signInOn(
  db: Database,
  environment: Record<string, string | undefined>,
): Promise<string> {
  const result = await turnSignInOn(db, {
    keepSessionId: null,
    source: environment,
  });
  if (!result.cleared) return "Sign-in was already on.\n";
  return `Sign-in is on. Signed out ${plural(result.revokedSessions)}.\n`;
}

/** One line saying whether sign-in is needed, off or forced. */
export async function signInStatus(
  db: Database,
  environment: Record<string, string | undefined>,
): Promise<string> {
  const state = await getSignInState(db, environment);
  switch (state.state) {
    case "forced":
      return "Sign-in always needed (BINDEX_SIGN_IN is set).\n";
    case "needed":
      return "Sign-in needed.\n";
    case "mismatch":
      return 'Sign-in was turned off, but the Cloudflare Access settings have changed since, so it is needed. Run "sign-in on" to clear it.\n';
    case "unknown":
      return "Sign-in is needed: the setting could not be read.\n";
    case "off": {
      const since = state.since.toISOString().slice(0, 10);
      const where =
        state.addresses.length > 0 ? state.addresses.join(", ") : "no address";
      return state.mode === "access"
        ? `Sign-in off since ${since}, behind Cloudflare Access (${state.access.teamDomain}). A valid Access token gets in without a password at: ${where}.\n`
        : `Sign-in off since ${since}, for a home network. Anything that can reach Bindex gets in without a password at: ${where}.\n`;
    }
  }
}
