/**
 * The logic behind scripts/migrate.ts, kept apart from the entry point so tests
 * can call it without starting a process. Like the entry point it must not
 * import anything under src/server ("server-only" only resolves in Next.js).
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export type Log = (message: string) => void;

export const DEFAULT_WAIT_SECONDS = 60;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * DB_WAIT_SECONDS as a whole number of seconds (0 means try once). An unset or
 * empty value gives the default; anything else that is not a non-negative
 * integer throws, because `Date.now() >= NaN` is never true and the migrate
 * container would otherwise wait for ever instead of failing.
 */
export function parseWaitSeconds(value: string | undefined): number {
  const text = value?.trim() ?? "";
  if (text === "") return DEFAULT_WAIT_SECONDS;
  if (!/^\d+$/.test(text)) {
    throw new Error(
      `DB_WAIT_SECONDS must be a non-negative integer, got "${text}"`,
    );
  }
  const seconds = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(seconds)) {
    throw new Error(
      `DB_WAIT_SECONDS must be a non-negative integer, got "${text}"`,
    );
  }
  return seconds;
}

/**
 * Errors that waiting cannot fix: the server answered and said no. Everything
 * else (connection refused, DNS not ready yet, "the database system is
 * starting up") is retried until the deadline.
 */
const PERMANENT_SQLSTATE: Record<string, string> = {
  "3D000":
    "the database does not exist; create it, or fix the name in DATABASE_URL",
  "28P01":
    "the password was refused. PostgreSQL keeps the password it was first " +
    "started with: changing POSTGRES_PASSWORD later does not change it. " +
    "Put the original password back; or change it in the database " +
    "(docker compose exec db psql -U bindex -c '\\password bindex'; psql asks " +
    "for the new password twice); " +
    "or, on a new install with no data, remove the volume with " +
    "docker compose down -v and start again. Outside Compose, check the " +
    "password in DATABASE_URL (or PGPASSWORD)",
  "28000": "the user was refused; check the user name in DATABASE_URL",
};

/**
 * What to add when the wait ended on a host name that did not resolve. A
 * password with an @ or : or / in it, pasted raw into DATABASE_URL, makes the
 * URL parser read part of the password as the host, and the log then shows the
 * fragment ("ENOTFOUND ss") instead of anything about the password.
 */
function nameResolutionHint(error: unknown, reason: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code !== "ENOTFOUND" && code !== "EAI_AGAIN") return "";
  const named = (error as { hostname?: unknown } | null)?.hostname;
  const host =
    typeof named === "string" && named !== ""
      ? named
      : /(?:ENOTFOUND|EAI_AGAIN) (\S+)/.exec(reason)?.[1];
  if (!host) return "";
  return (
    ` The host name in DATABASE_URL was read as "${host}". If this is not ` +
    "the database host, the password probably contains a character with a " +
    "meaning in a URL (@ : / # ? % or a space): percent-encode it, or leave " +
    "the password out of the URL and set PGPASSWORD."
  );
}

export async function waitForDatabase(
  pool: Pick<Pool, "query">,
  seconds: number,
  log: Log,
): Promise<void> {
  const deadline = Date.now() + seconds * 1000;
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      await pool.query("select 1");
      log(`database is reachable (attempt ${attempt})`);
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const code = (error as { code?: unknown } | null)?.code;
      const permanent =
        typeof code === "string" ? PERMANENT_SQLSTATE[code] : undefined;
      if (permanent) {
        throw new Error(
          `database refused the connection (${code}): ${permanent} (${reason})`,
        );
      }
      if (Date.now() >= deadline) {
        const hint = nameResolutionHint(error, reason);
        throw new Error(
          `database not reachable after ${seconds}s (last error: ${reason})${hint && `.${hint}`}`,
        );
      }
      log(`waiting for database (attempt ${attempt}): ${reason}`);
      await sleep(1000);
    }
  }
}

export type MigrateOptions = {
  url: string;
  /** Folder holding the SQL files and meta/_journal.json. */
  folder: string;
  waitSeconds: number;
  log: Log;
};

/**
 * How many migrations the database has recorded: the rows of
 * drizzle.__drizzle_migrations, or 0 when the table or its schema does not
 * exist yet (a new database).
 */
export async function countAppliedMigrations(db: {
  query(text: string): Promise<{ rows: Array<Record<string, unknown>> }>;
}): Promise<number> {
  const present = await db.query(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present",
  );
  if (present.rows[0]?.present !== true) return 0;
  const counted = await db.query(
    "select count(*)::int as n from drizzle.__drizzle_migrations",
  );
  return Number(counted.rows[0]?.n ?? 0);
}

/** What `runMigrations` and `applyAndCount` report. */
export type MigrationOutcome = "applied" | "nothing-to-apply";

/**
 * Runs `apply` (the driver's own migrator) and says how many migrations it
 * added, by counting the rows of drizzle.__drizzle_migrations before and
 * after. Kept apart from `runMigrations` so the counting and its two log lines
 * can be tested on the in-memory database as well as on a real server.
 */
export async function applyAndCount(
  db: Parameters<typeof countAppliedMigrations>[0],
  apply: () => Promise<void>,
  log: Log,
): Promise<MigrationOutcome> {
  const before = await countAppliedMigrations(db);
  await apply();
  const applied = (await countAppliedMigrations(db)) - before;
  if (applied <= 0) {
    log("nothing to apply: the database is up to date");
    return "nothing-to-apply";
  }
  log(`applied ${applied} migration(s)`);
  return "applied";
}

/** Waits for the database, then applies pending migrations. Returns what happened. */
export async function runMigrations(
  options: MigrateOptions,
): Promise<MigrationOutcome> {
  const { url, waitSeconds, log } = options;
  const folder = resolve(options.folder);

  const pool = new Pool({ connectionString: url, max: 1 });
  pool.on("error", (error) => log(`pool error: ${error.message}`));
  try {
    await waitForDatabase(pool, waitSeconds, log);

    if (!existsSync(resolve(folder, "meta", "_journal.json"))) {
      log(`no migrations found in ${folder}; nothing to apply`);
      return "nothing-to-apply";
    }

    log(`applying migrations from ${folder}`);
    return await applyAndCount(
      pool,
      () => migrate(drizzle(pool), { migrationsFolder: folder }),
      log,
    );
  } finally {
    await pool.end();
  }
}
