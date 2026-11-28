/**
 * Applies SQL migrations from ./drizzle and exits.
 *
 * Bundled by `npm run build:scripts` to dist/migrate.cjs so it runs in the
 * production image without node_modules. Deliberately independent of
 * src/server (those modules import "server-only", which only resolves inside
 * Next.js). The logic lives in migrate-core.ts so tests can reach it.
 *
 * Environment: DATABASE_URL (required), MIGRATIONS_DIR (default ./drizzle),
 * DB_WAIT_SECONDS (default 60, a non-negative integer).
 */
import { parseWaitSeconds, runMigrations } from "./migrate-core";

function log(message: string): void {
  console.log(`[migrate] ${new Date().toISOString()} ${message}`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  const waitSeconds = parseWaitSeconds(process.env.DB_WAIT_SECONDS);
  await runMigrations({
    url,
    folder: process.env.MIGRATIONS_DIR || "./drizzle",
    waitSeconds,
    log,
  });
}

main().then(
  () => process.exit(0),
  (error) => {
    log(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
