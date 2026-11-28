import "server-only";
import { getPool } from "@/server/db/client";
import { EnvError, getEnv } from "@/server/env";

/**
 * Readiness for the health endpoint. The one place that decides whether the
 * app counts as healthy, so the route handler stays an adapter. A setting that
 * is invalid is told apart from a database that cannot be reached: the first
 * needs a change in `.env`, the second a look at the database.
 */

export type Health = {
  status: "ok" | "degraded" | "misconfigured";
  /** "unknown" when the configuration is invalid, so the database was not tried. */
  db: "up" | "down" | "unknown";
};

/** Strips credentials from any connection URL that ended up in an error message. */
function redact(message: string): string {
  return message.replace(/\b(postgres(?:ql)?:\/\/)[^\s/@]*@/gi, "$1***@");
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return redact(String(error));
  const code = (error as { code?: unknown }).code;
  const suffix = typeof code === "string" ? ` (${code})` : "";
  return redact(`${error.name}: ${error.message}${suffix}`);
}

/**
 * True when a trivial query succeeds. A failure (an unreachable or missing
 * database) returns false and is logged once with its message, never the
 * connection string's credentials, so the reason for a 503 shows up in the
 * server log and not in the public reply. checkHealth looks at the
 * configuration first, so an invalid setting is not reported as this.
 *
 * `run` exists so tests can supply the query; production uses the shared pool.
 */
export async function checkDatabase(
  run: () => Promise<unknown> = () => getPool().query("select 1"),
): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    console.error(`[health] database check failed: ${describe(error)}`);
    return false;
  }
}

/**
 * The state of the app: the configuration first, then the database.
 *
 * - invalid environment: `misconfigured`, db `unknown`. The log line
 *   "[health] configuration invalid" names each variable and why, never the
 *   value it holds.
 * - database unreachable: `degraded`, db `down` (logged by checkDatabase).
 * - otherwise `ok`, db `up`.
 *
 * `run` exists so tests can supply the query, as for checkDatabase.
 */
export async function checkHealth(
  run?: () => Promise<unknown>,
): Promise<Health> {
  try {
    getEnv();
  } catch (error) {
    const reasons =
      error instanceof EnvError
        ? error.issues
            .map((issue) => `${issue.variable} (${issue.reason})`)
            .join("; ")
        : "the environment could not be read";
    console.error(`[health] configuration invalid: ${reasons}`);
    return { status: "misconfigured", db: "unknown" };
  }
  return (await checkDatabase(run))
    ? { status: "ok", db: "up" }
    : { status: "degraded", db: "down" };
}
